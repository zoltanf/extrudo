import {
  type BodyId,
  type FilletInputs,
  type FilletSet,
  filletFeature,
  filletSets,
  skipsLostEdges,
} from '@extrudo/core';
import { FilletError, type FilletProblem, KernelError, type ShapeHandle } from '../kernel';
import type { TopoNames } from '../naming/names';
import { type NamedShape, withHistory } from '../naming/ops';
import type { EvalContext, FeatureOutput, KernelFeatureDefinition } from '../recompute/types';
import { blamedEdges, withEdges } from './blamed-edges';
import { edgeResolver } from './lost-edges';
import {
  buildRound,
  CUT_SHORT,
  diagnosisCost,
  type RoundBudget,
  type RoundLimit,
} from './round-fallback';

/**
 * The fillet feature in the kernel (P3-01, ADR-0038): rounds the picked
 * edges, each set with its own constant radius. Edges are resolved by name
 * (ADR-0005), so a fillet follows its edges through earlier edits and a
 * lost one is a `LostReferenceError` (Fix References). Edges of several
 * bodies fillet each body on its own. The fillet faces are named
 * `fillet:<id>:from:(<edge name>)`, so later features can refer to them and
 * they keep their names when a radius changes.
 *
 * A set with an end radius (P4-10, ADR-0064) is **variable**: the radius runs
 * from the set's `radius` to its `radiusEnd` along the tangent chain, and
 * `swap` exchanges the two ends. Then every edge is staged with a pair and the
 * facade's `filletVariable` builds it; without one the constant `fillet` runs
 * exactly as before, so existing documents compute the same shapes.
 *
 * A failure is turned into a message a person can act on (FR-UX-06): which
 * edge, and the largest radius that works ("radius too large for edge 12,
 * max ≈ 2.4 mm"). The kernel finds that number (facade `fillet`).
 *
 * With `skipLostEdges` (ADR-0038's amendment, 2026-10-11) a lost edge is
 * left out with a warning instead (`edgeResolver`); with none found the
 * fillet fails as without.
 */
export const kernelFillet: KernelFeatureDefinition<FilletInputs> = {
  ...filletFeature,
  // Reads and changes only the bodies of its edges (ADR-0024's amendment on `view`
  // access): it resolves its references, looks those bodies up and copies the map it is given; the
  // engine works out which bodies hold them, or runs it as `write`.
  bodyAccess: () => 'view',
  evaluate: evaluateFillet,
};

/** One edge to round: where it is and with what radius. */
interface EdgePick {
  index: number;
  radius: number;
  /** The radius at the chain's other end; the same as `radius` for a constant set. */
  radiusEnd: number;
  /** The set it came from (1-based), for messages. */
  set: number;
}

/**
 * The edges a fillet failure blames, for the chain-dropping retry: a
 * `too-large` or `unfilletable` chain's edges. `[]` when the diagnosis blames
 * no chain (each works alone: tried together, status 4), and `undefined` for a
 * mixed-radii or unknown failure, which is not a size problem and is rethrown.
 */
function blameFillet(error: unknown): number[] | undefined {
  if (!(error instanceof FilletError)) return undefined;
  const out = new Set<number>();
  for (const problem of error.problems) {
    if (problem.kind === 'too-large' || problem.kind === 'unfilletable')
      for (const edge of problem.edges) out.add(edge);
    else if (problem.kind === 'mixed-radii' || problem.kind === 'other') return undefined;
  }
  return [...out];
}

/**
 * The chains a fillet failure blames and the smallest share of their radius
 * the diagnosis found working, when every problem is `too-large` with a
 * maximum, or the chains only fail together (`together`: the factor of every
 * radius that works); the at-limit retry, `round-fallback.ts`. `undefined`
 * otherwise.
 */
function filletLimit(error: unknown, picks: readonly EdgePick[]): RoundLimit | undefined {
  if (!(error instanceof FilletError) || error.problems.length === 0) return undefined;
  const [only] = error.problems;
  if (error.problems.length === 1 && only?.kind === 'together') {
    return { edges: only.edges, share: only.factor, together: true };
  }
  const edges: number[] = [];
  let share = 1;
  for (const problem of error.problems) {
    if (problem.kind !== 'too-large') return undefined;
    const pick = picks.find((p) => problem.edges.includes(p.index));
    if (!pick || pick.radius !== pick.radiusEnd) return undefined;
    share = Math.min(share, problem.max / pick.radius);
    edges.push(...problem.edges);
  }
  return { edges, share };
}

/** The edges a fillet failure says OCCT can't round at any size (`unfilletable`). */
function stuckEdges(error: unknown): number[] {
  if (!(error instanceof FilletError)) return [];
  return error.problems.flatMap((p) => (p.kind === 'unfilletable' ? p.edges : []));
}

function evaluateFillet(ctx: EvalContext<FilletInputs>): FeatureOutput {
  const { kernel } = ctx;
  const sets = filletSets(ctx.inputs);
  if (sets.length === 0) throw new KernelError('Pick at least one edge to fillet.');

  // Edges by body, each with its set's radii.
  const byBody = new Map<BodyId, EdgePick[]>();
  const skip = skipsLostEdges(ctx.inputs);
  const edges = edgeResolver(ctx, {
    label: 'an edge to fillet',
    feature: 'fillet',
    skip,
  });
  for (const set of sets) {
    const radii = setRadii(ctx, set);
    for (const ref of set.edges) {
      const hit = edges.resolve(ref);
      if (!hit) continue;
      const picks = byBody.get(hit.body) ?? [];
      const same = picks.find((p) => p.index === hit.index);
      if (same) {
        if (!sameRadii(same, radii)) {
          throw new KernelError(
            `Edge ${hit.index + 1} is in edge sets ${same.set} and ${set.n} with different radii. Keep it in one set.`,
          );
        }
        continue;
      }
      picks.push({ index: hit.index, radius: radii[0], radiusEnd: radii[1], set: set.n });
      byBody.set(hit.body, picks);
    }
  }
  edges.finish();
  const variable = sets.some((set) => set.radiusEnd !== undefined);

  using scope = kernel.scope();
  // One budget of builds for the feature's retries, across its bodies.
  const budget: RoundBudget = { builds: 0 };
  const bodies = new Map(ctx.bodies);
  const names = new Map<BodyId, TopoNames>();
  const made = new Map<BodyId, NamedShape>();
  for (const [body, picks] of byBody) {
    const shape = ctx.bodies.get(body) as ShapeHandle;
    // Edges of this body by name, for the status (ADR-0171).
    const edgesOf = (indices: readonly number[]) => blamedEdges(ctx, body, shape, indices);
    const build = (kept: readonly EdgePick[]): ReturnType<typeof kernel.fillet> =>
      variable
        ? kernel.filletVariable(
            shape,
            kept.map((p) => p.index),
            kept.map((p) => [p.radius, p.radiusEnd] as [number, number]),
          )
        : kernel.fillet(
            shape,
            kept.map((p) => p.index),
            kept.map((p) => p.radius),
          );
    let result: ReturnType<typeof kernel.fillet>;
    try {
      result = buildRound(picks, {
        build,
        blame: blameFillet,
        reason: (error) => (error instanceof FilletError ? filletMessage(error, picks) : ''),
        feature: 'fillet',
        skip,
        budget,
        cost: (error) => (error instanceof FilletError ? diagnosisCost(error.problems) : 1),
        warn: (message, left) => ctx.warn(message, left && edgesOf(left.map((p) => p.index))),
        limit: (error) => filletLimit(error, picks),
        stuck: (error) => stuckEdges(error),
        under: (pick, factor) => ({
          ...pick,
          radius: pick.radius * factor,
          radiusEnd: pick.radiusEnd * factor,
        }),
        size: (pick) => pick.radius,
        sizeName: 'radius',
      });
    } catch (error) {
      if (error instanceof FilletError) {
        const message = filletMessage(error, picks);
        throw withEdges(
          new KernelError(budget.cutShort ? `${message} ${CUT_SHORT}` : message),
          edgesOf(filletBlamed(error, picks)),
        );
      }
      throw error;
    }
    scope.track(result);
    const named = withHistory(kernel, result, [ctx.names(body)], {
      op: 'fillet',
      feature: ctx.feature.id,
    });
    made.set(body, named);
  }
  // Kept only when every body worked: a failure releases them all with the scope.
  for (const [body, named] of made) {
    bodies.set(body, scope.keep(named.shape));
    names.set(body, named.names);
  }
  return { bodies, names };
}

/**
 * The set's two radii: its own `radius`, and the same one twice while it has no
 * end radius. An end radius of zero or less is refused with the set's number,
 * as a missing radius is.
 */
function setRadii(ctx: EvalContext<FilletInputs>, set: FilletSet): [number, number] {
  if (set.radius === undefined) {
    throw new KernelError(`Enter a radius for edge set ${set.n}.`);
  }
  const radius = ctx.value(set.radius);
  if (!(radius > 0)) {
    throw new KernelError(
      `The radius of edge set ${set.n} is ${formatLength(radius)}. Enter a radius greater than 0.`,
    );
  }
  if (set.radiusEnd === undefined) return [radius, radius];
  const radiusEnd = ctx.value(set.radiusEnd);
  if (!(radiusEnd > 0)) {
    throw new KernelError(
      `The end radius of edge set ${set.n} is ${formatLength(radiusEnd)}. Enter a radius greater than 0.`,
    );
  }
  return set.swap ? [radiusEnd, radius] : [radius, radiusEnd];
}

/** Whether two picks of the same edge would round it the same way. */
function sameRadii(pick: EdgePick, radii: readonly [number, number]): boolean {
  return Math.abs(pick.radius - radii[0]) < 1e-9 && Math.abs(pick.radiusEnd - radii[1]) < 1e-9;
}

/**
 * The edges a fillet failure blames, for `FeatureStatus.edges` (ADR-0171): each
 * `too-large`, `unfilletable` or `mixed-radii` chain, the edge its sentence
 * names first, then the rest of the chain.
 */
function filletBlamed(error: FilletError, picks: readonly EdgePick[]): number[] {
  return error.problems.flatMap((problem) => {
    if (
      problem.kind !== 'too-large' &&
      problem.kind !== 'unfilletable' &&
      problem.kind !== 'mixed-radii'
    )
      return [];
    const named = problem.edges.find((e) => picks.some((p) => p.index === e));
    return named === undefined ? problem.edges : [named, ...problem.edges];
  });
}

// ----------------------------------------------------------------- messages

/**
 * A fillet failure as a message (FR-UX-06): one sentence per problem, edges
 * counted from 1 as the app's selection lists them ("Edge 12"), radii in mm.
 */
export function filletMessage(error: FilletError, picks: readonly EdgePick[]): string {
  const edgeOf = (edges: readonly number[]) => {
    const picked = edges.find((e) => picks.some((p) => p.index === e)) ?? edges[0] ?? 0;
    return picked + 1;
  };
  const radiusOf = (edges: readonly number[]) =>
    picks.find((p) => edges.includes(p.index))?.radius ?? picks[0]?.radius ?? 0;
  const sentences = error.problems.map((problem) =>
    problemMessage(problem, edgeOf, radiusOf, picks),
  );
  return [...new Set(sentences)].join(' ');
}

function problemMessage(
  problem: FilletProblem,
  edgeOf: (edges: readonly number[]) => number,
  radiusOf: (edges: readonly number[]) => number,
  picks: readonly EdgePick[],
): string {
  switch (problem.kind) {
    case 'too-large': {
      const edge = edgeOf(problem.edges);
      const radius = formatLength(radiusOf(problem.edges));
      return problem.max > 0
        ? `Radius ${radius} is too large for edge ${edge} (max ≈ ${formatLength(floorTo2(problem.max))}).`
        : `Edge ${edge} can't be rounded with radius ${radius}, or with any smaller one. Pick other edges, or check the faces around it.`;
    }
    case 'unfilletable':
      return `Edge ${edgeOf(problem.edges)} can't be filleted: it isn't a sharp edge between two faces of the body.`;
    case 'mixed-radii': {
      const list = problem.edges.filter((e) => picks.some((p) => p.index === e)).map((e) => e + 1);
      return `Edges ${listOf(list)} are one chain of tangent edges, so they take one radius. Give them the same radius, or keep them in one set.`;
    }
    case 'together': {
      // The factor scales every radius, an end radius of a variable set included.
      const largest = Math.max(...picks.map((p) => Math.max(p.radius, p.radiusEnd)));
      return `These fillets can't all be built where they meet. ${
        problem.factor > 0
          ? `Try radii up to about ${formatLength(floorTo2(problem.factor * largest))}, or `
          : 'Try '
      }fewer edges at once.`;
    }
    case 'other':
      return "The fillet couldn't be built. Try a smaller radius or other edges.";
  }
}

/** Rounds down to two significant digits, so the number given still works. */
function floorTo2(value: number): number {
  if (!(value > 0)) return 0;
  const step = 10 ** (Math.floor(Math.log10(value)) - 1);
  return Math.floor(value / step + 1e-9) * step;
}

/** "2.4 mm", "10 mm", "0.35 mm": at most three decimals, no trailing zeros. */
function formatLength(value: number): string {
  const text = Number.parseFloat(value.toFixed(3)).toString();
  return `${text} mm`;
}

/** "3", "3 and 8", "3, 8 and 12". */
function listOf(numbers: readonly number[]): string {
  if (numbers.length < 2) return numbers.join('');
  return `${numbers.slice(0, -1).join(', ')} and ${numbers.at(-1)}`;
}
