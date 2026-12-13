/**
 * Building a fillet or chamfer whose one failing tangent chain used to fail the
 * whole round (ADR-0038's/ADR-0043's amendment, 2026-10-12): with
 * `skipLostEdges` on, the edges the diagnosis blames are dropped and the rest
 * built once, with a warning, as a lost edge is. The facade's diagnosis has
 * already probed each chain alone (that is how it names the largest radius that
 * works), so a `too-large`/`unfilletable` failure names its failing chain.
 *
 * When the rebuild fails, or more than a third of the feature's edges would be
 * left out, the feature fails with the original error. There is
 * no greedy one-by-one pass: leaving out most of a round is not better than
 * failing it.
 *
 * **At its limit (2026-10-14).** Before any chain is dropped, a round whose
 * every failing chain is `too-large` with the facade's largest working size at
 * least `NEAR_LIMIT` of the size asked for is built once more with those
 * chains a hair smaller (× `UNDER_LIMIT`), with a warning, and if that fails
 * too at the size the diagnosis found working. A round that eats a whole
 * neighbouring face fails at exactly that face's size, and the facade's
 * bisection (7 halvings) can only name 127/128 of it; the round a hair under
 * is the same shape to well within any print or measurement tolerance. Where
 * the limit lies between the two, the round is built at 127/128 of its size
 * (0.8 % under) rather than not at all.
 *
 * **Where they meet, at their limit (2026-10-14).** The same retry runs when
 * the diagnosis is that the chains build alone but not together, with the
 * largest scale of every size that works at least `NEAR_LIMIT`: two rounds
 * that between them eat a face fail at exactly that face's size too. Every
 * edge is built a hair smaller.
 *
 * **Edges no round can take (2026-10-14).** An edge OCCT can't round at any
 * size (`stuck`: its faces meet smoothly, or it isn't between two faces) is
 * left out first, with a warning, and the rest goes through the rules above.
 * It doesn't count toward the third: leaving it out changes nothing the
 * round would build on the other edges.
 *
 * Without `skipLostEdges` nothing here runs: the error is rethrown and the
 * feature fails as before.
 *
 * **A budget of builds (2026-11-10).** A failed build costs the facade's
 * diagnosis too: each chain built alone, and a bisection of each that fails
 * (about nine builds a chain), and every failed retry diagnoses again. A
 * feature's retries (all its bodies, the stuck, hair-under and drop builds)
 * share `MAX_ROUND_BUILDS`, counted from what each failure's diagnosis shows
 * it took at least (`diagnosisCost`): a retry that would pass it is not tried,
 * the original error stands, and `budget.cutShort` is set for the message.
 * The first build of each body always runs.
 */

/**
 * The builds a round feature's failures and retries may take, counted by
 * `diagnosisCost` (at least, per failure). The dearest round of the kernel
 * and f3d tests takes 37, of the f3d corpus's replay 181 (ADR-0038's
 * amendment of 2026-11-10).
 */
export const MAX_ROUND_BUILDS = 1000;

/** What a round feature has spent of `MAX_ROUND_BUILDS`, shared by its bodies. */
export interface RoundBudget {
  builds: number;
  /** Set when a retry was not tried for the budget. */
  cutShort?: true;
}

/**
 * At least how many builds a failed build took, the facade's diagnosis
 * included: the build itself; for each chain too large alone, its build
 * alone and the bisection (one probe at 1/128 of the size, then seven when
 * that works); for chains that only fail together, the bisection of the
 * common scale. Chains that build alone cost one more each, which the
 * diagnosis doesn't list (so this is a lower bound).
 */
export function diagnosisCost(
  problems: readonly { kind: string; max?: number; factor?: number }[],
): number {
  let n = 1;
  for (const p of problems) {
    const works = (p.max ?? p.factor ?? 0) > 0;
    if (p.kind === 'too-large') n += works ? 9 : 2;
    else if (p.kind === 'together') n += works ? 8 : 1;
  }
  return n;
}

/** The sentence a round's error message gets when its retries were cut short. */
export const CUT_SHORT =
  'The diagnosis was cut short: the round took too many builds to try the rest.';

/** The share of the asked size the diagnosis must find working for the hair-under retry. */
export const NEAR_LIMIT = 0.99;
/** The scale of the hair-under retry. */
export const UNDER_LIMIT = 1 - 1e-4;

export interface RoundBuild<P extends { index: number }, R> {
  /** Builds the round from these picks; throws a `FilletError`/`ChamferError` on failure. */
  build: (kept: readonly P[]) => R;
  /**
   * The edge indices the diagnosis blames (its failing chains), `[]` when it
   * blames none (every chain works alone), or `undefined` for anything that is
   * not a size/geometry failure — a mixed-setting or unknown error is rethrown.
   */
  blame: (error: unknown) => number[] | undefined;
  /** A sentence saying why, for the warning ("Radius 3 mm is too large for edge 12 (max ≈ 1.2 mm)."). */
  reason: (error: unknown) => string;
  /** The feature's word in the warning: "fillet", "chamfer". */
  feature: string;
  /** The feature's `skipLostEdges`. */
  skip: boolean;
  /** Adds the warning; with `left`, the picks it left out (their names go into the status). */
  warn: (message: string, left?: readonly P[]) => void;
  /**
   * The edge indices of the chains a failure blames and their smallest share
   * (0..1) of the asked size that works, when every problem is `too-large`;
   * `undefined` otherwise. With it and `under`, a round at its limit is
   * retried a hair smaller first.
   */
  limit?: (error: unknown) => RoundLimit | undefined;
  /**
   * The edge indices a failure says can't be rounded at any size (OCCT
   * won't take them: smooth, or not between two faces); `[]` when none.
   */
  stuck?: (error: unknown) => number[];
  /** The pick with its sizes scaled by `factor`. */
  under?: (pick: P, factor: number) => P;
  /** The pick's size in mm, for the warning, and what it is ("radius", "distance"). */
  size?: (pick: P) => number;
  sizeName?: string;
  /** At least how many builds a failure took (`diagnosisCost`); 1 when not given. */
  cost?: (error: unknown) => number;
  /** The feature's budget of builds, shared by its bodies; no budget when not given. */
  budget?: RoundBudget;
}

/** The chains at their limit and the smallest share of their size that works. */
export interface RoundLimit {
  edges: number[];
  share: number;
  /** The chains build alone, not together: the share scales every edge. */
  together?: boolean;
}

export function buildRound<P extends { index: number }, R>(
  picks: readonly P[],
  given: RoundBuild<P, R>,
): R {
  const { budget } = given;
  // Every build is counted, a failure by what its diagnosis took.
  const options: RoundBuild<P, R> = {
    ...given,
    build: (kept) => {
      try {
        const result = given.build(kept);
        if (budget) budget.builds += 1;
        return result;
      } catch (error) {
        if (budget) budget.builds += given.cost?.(error) ?? 1;
        throw error;
      }
    },
  };
  try {
    return options.build(picks);
  } catch (error) {
    if (!options.skip) throw error;
    // A retry is expected to cost what this failure did.
    const affordable = () => {
      if (!budget || budget.builds + (given.cost?.(error) ?? 1) <= MAX_ROUND_BUILDS) return true;
      budget.cutShort = true;
      return false;
    };
    const stuck = options.stuck?.(error) ?? [];
    if (stuck.length > 0) {
      const kept = picks.filter((p) => !stuck.includes(p.index));
      if (kept.length === 0 || kept.length === picks.length) throw error;
      if (!affordable()) throw error;
      // Once: the facade names every such edge at once, before it builds.
      const result = buildRound(kept, { ...given, stuck: undefined });
      options.warn(
        leftOutWarning(
          picks.length - kept.length,
          picks.length,
          options.feature,
          options.reason(error),
        ),
        picks.filter((p) => stuck.includes(p.index)),
      );
      return result;
    }
    const hair = underLimit(picks, error, options, affordable);
    if (hair) return hair;
    const blamed = options.blame(error);
    if (blamed === undefined || blamed.length === 0) throw error;
    const kept = picks.filter((p) => !blamed.includes(p.index));
    const dropped = picks.length - kept.length;
    // Leave out at most a third of the edges: dropping much of a round changed
    // downstream geometry in the corpus (a later cut removed a whole body).
    if (kept.length === 0 || dropped * 3 > picks.length) throw error;
    if (!affordable()) throw error;
    try {
      const result = options.build(kept);
      options.warn(
        leftOutWarning(dropped, picks.length, options.feature, options.reason(error)),
        picks.filter((p) => blamed.includes(p.index)),
      );
      return result;
    } catch {
      // The rest can't all be built either: fail with the original error.
      throw error;
    }
  }
}

/**
 * The round built with its failing chains a hair under their size (× `UNDER_LIMIT`)
 * or, when that fails too, at the share the diagnosis found working, when every
 * failing chain is at its limit; `undefined` when not, or when both fail.
 */
function underLimit<P extends { index: number }, R>(
  picks: readonly P[],
  error: unknown,
  options: RoundBuild<P, R>,
  affordable: () => boolean,
): R | undefined {
  const { limit, under, size } = options;
  const near = limit?.(error);
  if (!near || !under || !size || near.share < NEAR_LIMIT || near.edges.length === 0) return;
  const blamed = picks.filter((p) => near.edges.includes(p.index));
  const first = blamed[0];
  if (!first) return;
  for (const [factor, how] of [
    [UNDER_LIMIT, 'a hair under'],
    [near.share, 'just under'],
  ] as const) {
    if (!affordable()) return undefined;
    let result: R;
    try {
      result = options.build(picks.map((p) => (blamed.includes(p) ? under(p, factor) : p)));
    } catch {
      continue;
    }
    const asked = size(first);
    const edges =
      blamed.length === 1
        ? `edge ${first.index + 1}`
        : `edges ${listOf(blamed.map((p) => p.index + 1))}`;
    const what = options.sizeName ? `${options.sizeName} ` : '';
    const where = near.together ? `where its edges meet` : `for ${edges}`;
    options.warn(
      `${capitalized(options.feature)} built at ${what}${formatSize(asked * factor)}, ${how} the ${formatSize(asked)} asked for, which is just too large ${where}.`,
    );
    return result;
  }
  return undefined;
}

const capitalized = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** "3.9996 mm": enough decimals to tell it from the size asked for (five significant digits). */
function formatSize(value: number): string {
  return `${Number.parseFloat(value.toPrecision(5)).toString()} mm`;
}

/** "3", "3 and 8", "3, 8 and 12". */
function listOf(numbers: readonly number[]): string {
  if (numbers.length < 2) return numbers.join('');
  return `${numbers.slice(0, -1).join(', ')} and ${numbers.at(-1)}`;
}

/** "2 of 9 edges left out of the fillet: Radius 3 mm is too large for edge 12 (max ≈ 1.2 mm). Use …" */
function leftOutWarning(left: number, total: number, feature: string, reason: string): string {
  const sentence = reason.trim().replace(/\s+/g, ' ');
  return `${left} of ${total} edges left out of the ${feature}: ${sentence} Use Fix References to pick other edges or a smaller size.`;
}
