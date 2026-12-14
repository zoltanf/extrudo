/**
 * A test host for the agent tools over the real kernel (Node): every change to
 * the document is recomputed by a `RecomputeEngine`, and the model store gets
 * what the app's `Recomputer` gives it (statuses, bodies, sketch and
 * construction reports), so the tools see the kernel's body IDs and frames;
 * `apply` re-solves the sketches as the shell's does (a parameter that drives a
 * dimension moves the geometry). Test-only: it loads OCCT and planegcs.
 */
import type { BodyId, Command, ExtrudoDocument, FeatureId, SketchReport } from '@extrudo/core';
import { CommandError, isConstructionType, setSketchGeometry } from '@extrudo/core';
import { interferences, Kernel } from '@extrudo/kernel';
import {
  bodyTopology,
  inspectShapes,
  kernelFeatures,
  loadOcct,
  RecomputeEngine,
} from '@extrudo/kernel/node';
import { loadPlanegcs, SketchSolver } from '@extrudo/sketch';
import { SketchSettleError, settleSketches } from '@extrudo/sketch/inference';
import { bodyEntries } from '../shell/bodies';
import type { AgentBody, AgentSheetKernel } from './host';
import { solveSketchWith } from './sketchSolve';
import { fakeHost } from './testing';

let shared: Promise<Kernel> | undefined;

/** One kernel for the test file: loading OCCT takes a while. */
const kernelOnce = () => {
  shared ??= loadOcct().then((occt) => new Kernel(occt));
  return shared;
};

export async function kernelHost(doc: ExtrudoDocument, designId = doc.id) {
  const kernel = await kernelOnce();
  const engine = new RecomputeEngine(kernel, kernelFeatures());
  const fake = fakeHost(doc, designId);
  const { store, model, host } = fake;
  const solver = new SketchSolver(await loadPlanegcs());

  host.apply = (commands: readonly Command<unknown>[]) => {
    const before = store.getState().doc;
    store.getState().beginTransaction(commands[0]?.label ?? '');
    try {
      for (const command of commands) store.getState().dispatch(command);
      let changes: ReturnType<typeof settleSketches>;
      try {
        changes = settleSketches({ solver, before, after: store.getState().doc });
      } catch (error) {
        // The shell's host turns a sketch that can't take the change into a refusal.
        if (error instanceof SketchSettleError) throw new CommandError(error.message);
        throw error;
      }
      for (const { feature, points, radii } of changes) {
        store.getState().dispatch(setSketchGeometry({ feature, points, radii }));
      }
      store.getState().commitTransaction();
    } catch (error) {
      store.getState().cancelTransaction();
      throw error;
    }
  };
  host.solveSketch = (feature, data) =>
    solveSketchWith(solver, store.getState().doc, feature, data);

  // What the last finished recompute made of each body, as `Recomputer.bodyVersions`.
  let versions: Record<BodyId, string> = {};

  // Latest wins, as the app's recomputer: a burst of changes is one recompute of the final document.
  let recomputes = 0;
  let computedDoc: ExtrudoDocument | undefined;
  const recompute = async () => {
    const current = store.getState().doc;
    if (current === computedDoc) return;
    computedDoc = current;
    recomputes += 1;
    model.getState().computing();
    const result = await engine.recompute({ doc: current });
    if (result.status !== 'done') return;
    versions = Object.fromEntries(result.bodies.map((b) => [b.id, b.version])) as Record<
      BodyId,
      string
    >;
    const sketches: Record<string, SketchReport> = {};
    const construction: Record<string, unknown> = {};
    for (const [id, report] of Object.entries(result.reports)) {
      const type = current.features.find((f) => f.id === id)?.type;
      if (type === 'sketch') sketches[id] = report as SketchReport;
      else if (type !== undefined && isConstructionType(type)) construction[id] = report;
    }
    model.getState().computed({
      features: result.features,
      bodies: Object.fromEntries(result.bodies.map((b) => [b.id, {}])),
      sketches: sketches as Record<FeatureId, SketchReport>,
      construction: construction as never,
      origins: result.origins,
      ...(result.annotations && { annotations: result.annotations }),
      doc: current,
    });
  };

  // One recompute at a time, each of the document as it is when it starts.
  let queue = recompute();
  store.subscribe((state, previous) => {
    if (state.doc !== previous.doc) queue = queue.then(recompute);
  });
  await queue;

  host.bodies = async (): Promise<AgentBody[]> => {
    const state = model.getState();
    return bodyEntries(store.getState().doc, state.bodies, state.origins).map((entry) => {
      const shape = engine.latestBody(entry.id);
      const measured = shape ? kernel.measure(shape) : undefined;
      // The box as the app's host gives it (`inspect`, exact), not `measure`'s loose one.
      const box = shape ? kernel.exactBox(shape) : undefined;
      return {
        id: entry.id,
        name: entry.meta.name,
        ...(entry.meta.color !== undefined && { color: entry.meta.color }),
        ...(entry.meta.opacity !== undefined && { opacity: entry.meta.opacity }),
        volume: measured ? Math.round(measured.volume * 1000) / 1000 : Number.NaN,
        box: box ? { min: [...box.min], max: [...box.max] } : undefined,
        visible: entry.display !== 'hidden',
      };
    });
  };

  host.resolveAnnotation = async (annotation) => engine.resolveAnnotation(annotation);

  host.interference = async (ids) =>
    interferences(
      kernel,
      ids.map((id) => {
        const shape = engine.latestBody(id as BodyId);
        if (shape === undefined) throw new Error(`no body ${id}`);
        return { id: id as BodyId, shape };
      }),
    );

  // Measuring by name, as `KernelService.inspectNamed` and `topology` do on the engine's bodies.
  host.measure = async (targets) =>
    inspectShapes(
      kernel,
      targets.map((target) => {
        const { shape } = engine.namedBody(target.body);
        const index =
          target.kind === 'body' ? 0 : engine.indexOfName(target.body, target.kind, target.name);
        return { body: shape, target: { kind: target.kind, body: target.body, index } };
      }),
    );
  host.topology = async (body, options = {}) => {
    const { shape, names, description } = engine.namedBody(body);
    return bodyTopology(kernel, body, shape, names, description, {
      ...(options.edges && { edges: true }),
    });
  };

  // The sheet tools' kernel: the engine's sheet calls, as the app's `Recomputer` answers them.
  const sheetKernel: AgentSheetKernel = {
    async sheetViews(requests, onView) {
      const out = [];
      for (const [i, request] of requests.entries()) {
        const result = engine.sheetView(request);
        out.push(result);
        await onView?.(result, i + 1, requests.length);
      }
      return out;
    },
    cancelSheetViews: () => {},
    bodyVersions: () => versions,
    resolveSheet: async (sheet) => engine.resolveSheet(sheet),
    sheetParts: async (sheet) => engine.sheetParts(sheet),
    reference: async (body, kind, name) => engine.reference(body, kind, name),
  };
  host.sheetKernel = () => sheetKernel;
  host.sheetFields = async () => ({ version: 'V2' });

  return { ...fake, sheetKernel, recomputes: () => recomputes, dispose: () => engine.clear() };
}
