// The Recomputer against an in-process kernel with the test features. The
// worker path (Comlink, transfers) is covered by e2e/recompute.spec.ts.
import {
  type AnnotationId,
  type AttachmentId,
  AttachmentIdSchema,
  type BodyId,
  canvasInputs,
  createDocumentStore,
  createModelStore,
  type DocumentStore,
  type ExtrudeInputOptions,
  type ExtrudoDocument,
  extrudeInputs,
  type Feature,
  type FeatureId,
  type GeomRef,
  importInputs,
  type ModelStore,
  meshToSolidInputs,
  originPlaneRef,
  renameFeature,
  type SheetId,
  type SheetViewId,
  type SketchData,
  sketchInputs,
} from '@extrudo/core';
import { SketchBuilder } from '@extrudo/sketch/fixtures';
import { detectProfiles } from '@extrudo/sketch/profiles';
import { afterEach, describe, expect, it, vi } from 'vitest';
import cubeStl from '../../../fixtures/imports/cube.stl?url&inline';
import interRegular from '../fonts/fonts/inter-regular.ttf?url&inline';
import type { KernelConnection } from './client';
import type { BodyMesh } from './mesh';
import { loadOcct } from './occt/load';
import {
  chainDocument,
  testDocument,
  testFeature,
  testFeatures,
  withExpr,
} from './recompute/testing';
import type { RecomputeRequest } from './recompute/types';
import { type FileSource, type FontSource, MAX_CRASHED_FEATURES, Recomputer } from './recomputer';
import { NO_SCRIPT_HOST } from './script-host';
import { KernelService } from './service';

const until = async (condition: () => boolean, ms = 20_000) => {
  const end = Date.now() + ms;
  while (!condition()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 5));
  }
};

/** A promise whose settling the test controls. */
function deferred() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

let recomputer: Recomputer | undefined;
afterEach(() => recomputer?.dispose());

function setup(
  doc: ExtrudoDocument,
  options: {
    fonts?: FontSource;
    files?: FileSource;
    /** Holds each preview in the kernel until it resolves. */
    previewGate?: () => Promise<void>;
    /** Holds each `reference` in the kernel until it resolves (P6-17). */
    referenceGate?: () => Promise<void>;
    /** Holds a recompute's result after its features reported (P6-17). */
    recomputeGate?: () => Promise<void>;
    /** Whether a reported feature is forwarded to the Recomputer's `onFeature`. */
    reportFeature?: (id: FeatureId) => boolean;
    /** Forwards each reported feature twice, as the engine does for one with a prepare step. */
    reportTwice?: boolean;
  } = {},
) {
  const requests: RecomputeRequest[] = [];
  /** What went to each kernel, in order: a font or file, then `recompute`. */
  const events: string[] = [];
  let spawned = 0;
  const spawn = (): KernelConnection => {
    spawned++;
    const service = new KernelService(() => loadOcct(), { features: testFeatures().registry });
    return {
      api: {
        ...bind(service),
        addFont: (id: string, bytes: ArrayBuffer) => {
          events.push(`font:${id}:${bytes.byteLength}`);
          return service.addFont(id, bytes);
        },
        addFile: (id: AttachmentId, bytes: ArrayBuffer, mediaType: string, fileName?: string) => {
          events.push(`file:${id}:${mediaType}:${fileName}:${bytes.byteLength}`);
          return service.addFile(id, bytes, mediaType, fileName);
        },
        enableMeshes: () => {
          events.push('meshes');
          return service.enableMeshes();
        },
        enableScripts: () => {
          events.push('scripts');
          return service.enableScripts();
        },
        // This kernel has no compiler: the test hears the call and goes on.
        enableOpenscad: async () => {
          events.push('openscad');
        },
        scadParameters: async (id: AttachmentId) => {
          events.push(`scad-parameters:${id}`);
          return {
            ok: true as const,
            parameters: [{ name: 'width', type: 'number', initial: 40 }],
          };
        },
        runPluginCommand: (request) => {
          events.push(
            `command:${request.fileId}:${request.commandId}:${request.doc.features.map((f) => f.id).join(',')}:${request.selection.map((r) => r.id).join(',')}`,
          );
          // What the command's document carries of the annotations (ADR-0126) and the
          // sheets (ADR-0143): nothing.
          if ('annotations' in request.doc || 'annotationCounter' in request.doc) {
            events.push('command-doc:annotations');
          }
          if ('sheets' in request.doc) events.push('command-doc:sheets');
          return service.runPluginCommand(request);
        },
        reference: async (...args: Parameters<KernelService['reference']>) => {
          await options.referenceGate?.();
          return service.reference(...args);
        },
        recompute: async (request, onFeature) => {
          requests.push(request);
          events.push('recompute');
          const report = options.reportFeature;
          const result = await service.recompute(
            request,
            report
              ? (id) => {
                  if (id === undefined) return onFeature?.(id);
                  if (!report(id)) return;
                  onFeature?.(id);
                  // A feature with a prepare step is reported twice (engine.ts).
                  if (options.reportTwice) onFeature?.(id);
                }
              : onFeature,
          );
          await options.recomputeGate?.();
          return result;
        },
        preview: async (request, onFeature) => {
          events.push(`preview:${request.draft.id}`);
          await options.previewGate?.();
          return service.preview(request, onFeature);
        },
      },
      terminate: () => {},
      onFatal: () => {},
    };
  };
  const document = createDocumentStore(doc);
  const model = createModelStore<BodyMesh>();
  recomputer = new Recomputer({
    spawn,
    document,
    model,
    delayMs: 5,
    previewDelayMs: 5,
    ...(options.fonts && { fonts: options.fonts }),
    ...(options.files && { files: options.files }),
  });
  recomputer.start();
  return { document, model, requests, events, spawned: () => spawned };
}

function bind(service: KernelService) {
  return {
    init: () => service.init(),
    addFont: service.addFont.bind(service),
    recompute: service.recompute.bind(service),
    preview: service.preview.bind(service),
    endPreview: () => service.endPreview(),
    reference: service.reference.bind(service),
    tangentChain: service.tangentChain.bind(service),
    smoothFaces: service.smoothFaces.bind(service),
    meshRegions: service.meshRegions.bind(service),
    removeFacesPick: service.removeFacesPick.bind(service),
    exportMeshes: service.exportMeshes.bind(service),
    exportStep: service.exportStep.bind(service),
    storedShapeToStep: service.storedShapeToStep.bind(service),
    measureStoredShape: service.measureStoredShape.bind(service),
    measureBodies: service.measureBodies.bind(service),
    describeStoredShape: service.describeStoredShape.bind(service),
    describeBodies: service.describeBodies.bind(service),
    exportScad: service.exportScad.bind(service),
    inspect: service.inspect.bind(service),
    inspectNamed: service.inspectNamed.bind(service),
    topology: service.topology.bind(service),
    interference: service.interference.bind(service),
    resolveJoint: service.resolveJoint.bind(service),
    resolveAnnotation: service.resolveAnnotation.bind(service),
    checkJoint: service.checkJoint.bind(service),
    cancelCheck: () => service.cancelCheck(),
    sheetViews: service.sheetViews.bind(service),
    cancelSheetViews: () => service.cancelSheetViews(),
    resolveSheet: service.resolveSheet.bind(service),
    sheetParts: service.sheetParts.bind(service),
    debugTestPart: () => service.debugTestPart(),
    debugCrash: () => service.debugCrash(),
    stats: () => service.stats(),
    heap: () => service.heap(),
  };
}

/** Replaces the document through a command-free path, like undo does. */
function edit(document: DocumentStore, change: (doc: ExtrudoDocument) => ExtrudoDocument) {
  document.setState({ doc: change(document.getState().doc) });
}

const ready = (model: ModelStore<BodyMesh>) => model.getState().status === 'ready';

function rectangle(x: number, y: number, w: number, h: number): SketchData {
  const b = new SketchBuilder();
  b.line(x, y, x + w, y);
  b.line(x + w, y, x + w, y + h);
  b.line(x + w, y + h, x, y + h);
  b.line(x, y + h, x, y);
  return b.sketch;
}

function sketch(id: string, data: SketchData): Feature {
  return { ...testFeature(id, 'sketch'), inputs: sketchInputs(originPlaneRef('origin:xy'), data) };
}

function extrude(
  id: string,
  sketchId: string,
  data: SketchData,
  options: ExtrudeInputOptions,
): Feature {
  const [largest] = detectProfiles(data).sort((a, b) => b.area - a.area);
  if (!largest) throw new Error('no profile');
  const ref: GeomRef = { kind: 'profile', id: `${sketchId}/${largest.id}` };
  return { ...testFeature(id, 'extrude'), inputs: extrudeInputs([ref], options) };
}

describe('Recomputer', () => {
  describe('pending (a recompute asked for, not sent yet)', () => {
    const pending = (model: ModelStore<BodyMesh>) => model.getState().pending;
    /**
     * Every (status, pending) the store goes through, repeats dropped. A "ready" with
     * nothing pending must be the current document's result: `wrong` lists any that isn't.
     */
    const watch = (model: ModelStore<BodyMesh>, document: DocumentStore) => {
      const seen: string[] = [];
      const wrong: string[] = [];
      model.subscribe(({ status, pending, doc }) => {
        const now = pending ? `${status}+pending` : status;
        if (seen.at(-1) !== now) seen.push(now);
        if (status === 'ready' && !pending && doc !== document.getState().doc) wrong.push(now);
      });
      return { seen, wrong };
    };
    const rename = (document: DocumentStore, name: string) =>
      document.getState().dispatch(renameFeature({ id: 'f2' as FeatureId, name }));

    it('is set by a change and cleared by the send; the result keeps it clear', {
      timeout: 30_000,
    }, async () => {
      const { model, document } = setup(chainDocument(3));
      // The first recompute is asked for by start().
      expect(pending(model)).toBe(true);
      await until(() => ready(model));
      const { seen, wrong } = watch(model, document);
      rename(document, 'A');
      // Synchronously: the status still says the old result's "ready".
      expect(model.getState().status).toBe('ready');
      expect(pending(model)).toBe(true);
      await until(() => ready(model) && model.getState().doc === document.getState().doc);
      expect(seen).toEqual(['ready+pending', 'computing', 'ready']);
      expect(wrong).toEqual([]);
    });

    it('stays set through a result that lands while a newer change waits', {
      timeout: 30_000,
    }, async () => {
      let gate: ReturnType<typeof deferred> | undefined;
      const { model, document } = setup(chainDocument(3), {
        recomputeGate: () => gate?.promise ?? Promise.resolve(),
      });
      await until(() => ready(model));
      const held = deferred();
      gate = held;
      rename(document, 'A');
      await until(() => model.getState().status === 'computing');
      const { seen, wrong } = watch(model, document);
      // B lands while the kernel holds A's result; A's result comes back at once, in
      // microtasks, before B's gather timer fires: "ready", B still pending.
      rename(document, 'B');
      gate = undefined;
      held.resolve();
      await until(() => ready(model) && model.getState().doc?.features[1]?.name === 'B');
      expect(seen).toEqual(['computing+pending', 'ready+pending', 'computing', 'ready']);
      expect(wrong).toEqual([]);
    });

    it('is cleared when the gathered changes need no send, and by a cached recompute', {
      timeout: 30_000,
    }, async () => {
      const { model, document, requests } = setup(chainDocument(3));
      await until(() => ready(model));
      const sent = requests.length;
      // The document goes back to the very one the kernel has: nothing to send.
      const { doc } = document.getState();
      rename(document, 'A');
      document.setState({ doc });
      expect(pending(model)).toBe(true);
      await until(() => !pending(model));
      expect(model.getState().status).toBe('ready');
      await new Promise((r) => setTimeout(r, 50));
      expect(requests.length).toBe(sent);
      // A rename and its undo: an equal document, sent, and computed from the cache.
      const { seen, wrong } = watch(model, document);
      rename(document, 'A');
      document.getState().undo();
      await until(() => ready(model) && model.getState().doc === document.getState().doc);
      expect(requests.length).toBe(sent + 1);
      expect(seen).toEqual(['ready+pending', 'computing', 'ready']);
      expect(wrong).toEqual([]);
    });

    it('stays set through a failed recompute when a change waits, and the next send clears it', {
      timeout: 30_000,
    }, async () => {
      let gate: ReturnType<typeof deferred> | undefined;
      const { model, document } = setup(chainDocument(3), {
        recomputeGate: () => gate?.promise ?? Promise.resolve(),
      });
      await until(() => ready(model));
      const held = deferred();
      gate = held;
      rename(document, 'A');
      await until(() => model.getState().status === 'computing');
      const { seen, wrong } = watch(model, document);
      // B is gathered while A's recompute runs; A then fails (not a crash).
      rename(document, 'B');
      gate = undefined;
      held.reject(new Error('the kernel refused'));
      await until(() => ready(model) && model.getState().doc?.features[1]?.name === 'B');
      expect(seen).toEqual(['computing+pending', 'failed+pending', 'computing', 'ready']);
      expect(wrong).toEqual([]);
    });

    it('is cleared after a Cancel that goes back to the shown model (ADR-0111)', {
      timeout: 30_000,
    }, async () => {
      const { model, document } = setup(chainDocument(3));
      await until(() => ready(model));
      const { seen, wrong } = watch(model, document);
      rename(document, 'A');
      expect(recomputer?.revertToShown()).toBe(true);
      expect(pending(model)).toBe(true);
      await until(() => ready(model) && model.getState().doc === document.getState().doc);
      expect(seen).toEqual(['ready+pending', 'computing', 'ready']);
      expect(wrong).toEqual([]);
    });
  });

  it('reverts the document to the step the shown model was computed at (ADR-0111)', {
    timeout: 30_000,
  }, async () => {
    const { model, document, requests } = setup(chainDocument(3));
    const rename = (name: string) =>
      document.getState().dispatch(renameFeature({ id: 'f2' as FeatureId, name }));
    rename('A');
    // No recompute has finished yet: nothing to go back to.
    expect(recomputer?.canRevertToShown()).toBe(false);
    await until(() => ready(model));
    const a = document.getState().lastStepId();
    expect(recomputer?.canRevertToShown()).toBe(false);

    rename('B');
    expect(recomputer?.canRevertToShown()).toBe(true);
    const sent = requests.length;
    expect(recomputer?.revertToShown()).toBe(true);
    expect(document.getState().lastStepId()).toBe(a);
    expect(document.getState().canRedo).toBe(true);
    await until(() => ready(model) && requests.length > sent);
    expect(model.getState().doc?.features[1]?.name).toBe('A');
    expect(recomputer?.canRevertToShown()).toBe(false);
  });

  it('computes the document and fills the model store', { timeout: 30_000 }, async () => {
    const { model, document } = setup(chainDocument(3));
    expect(model.getState().status).toBe('idle');
    await until(() => ready(model));
    const state = model.getState();
    expect(Object.keys(state.bodies)).toEqual(['f1:0']);
    expect(state.bodies['f1:0' as never]?.positions.length).toBeGreaterThan(0);
    expect(state.features).toEqual({
      f1: { status: 'ok' },
      f2: { status: 'ok' },
      f3: { status: 'ok' },
    });
    expect(state.stats).toMatchObject({ evaluated: 3, reused: 0 });
    // The result says which document it is for (body names follow it, ADR-0030).
    expect(state.doc).toBe(document.getState().doc);
  });

  it('sends a burst of edits as one request, and keeps unchanged meshes', {
    timeout: 30_000,
  }, async () => {
    const doc = testDocument([
      testFeature('a', 'test-box', { size: '10 mm' }),
      testFeature('b', 'test-box', { size: '5 mm' }),
      testFeature('grow', 'test-grow', { height: '1 mm' }),
    ]);
    const { document, model, requests } = setup(doc);
    await until(() => ready(model));
    const before = model.getState().bodies;

    for (const h of ['2 mm', '3 mm', '4 mm'])
      edit(document, (d) => withExpr(d, 'grow', 'height', h));
    await until(() => ready(model) && requests.length === 2);
    await new Promise((r) => setTimeout(r, 30));
    expect(requests).toHaveLength(2);
    expect(requests[1]?.have).toEqual({
      'a:0': expect.any(String),
      'b:0': expect.any(String),
    });
    const after = model.getState().bodies;
    // b didn't change: the very same mesh object; a was rebuilt.
    expect(after['b:0' as never]).toBe(before['b:0' as never]);
    expect(after['a:0' as never]).not.toBe(before['a:0' as never]);
    expect(model.getState().stats).toMatchObject({ evaluated: 1, reused: 2 });
  });

  it('keeps the model records when a recompute changes nothing in them', {
    timeout: 30_000,
  }, async () => {
    const { document, model, requests } = setup(chainDocument(2));
    await until(() => ready(model));
    const { features, bodies } = model.getState();
    // A rename is a new document, but no new geometry or status.
    document.getState().dispatch(renameFeature({ id: 'f2' as FeatureId, name: 'Grow' }));
    await until(() => ready(model) && requests.length === 2);
    expect(model.getState().features).toBe(features);
    expect(model.getState().bodies).toBe(bodies);
  });

  it("doesn't send when something other than the document changes", {
    timeout: 30_000,
  }, async () => {
    const { document, model, requests } = setup(chainDocument(2));
    await until(() => ready(model));
    document.getState().beginTransaction('Sketch');
    await new Promise((r) => setTimeout(r, 30));
    expect(requests).toHaveLength(1);
  });

  it('shows the feature that crashed the kernel as an error until it changes', {
    timeout: 60_000,
  }, async () => {
    const doc = testDocument([
      testFeature('a', 'test-box', { size: '10 mm' }),
      testFeature('boom', 'test-crash'),
      testFeature('grow', 'test-grow', { height: '1 mm' }),
    ]);
    const { document, model, requests, spawned } = setup(doc);
    await until(() => ready(model));
    expect(spawned()).toBe(2);
    expect(requests.at(-1)?.crashed).toEqual(['boom']);
    expect(model.getState().features).toEqual({
      a: { status: 'ok' },
      boom: { status: 'error', message: expect.stringMatching(/^The kernel stopped/) },
      grow: { status: 'ok' },
    });
    expect(Object.keys(model.getState().bodies)).toEqual(['a:0']);

    // Renaming isn't a change the kernel sees, but it is a new feature object: tried again.
    document.getState().dispatch(renameFeature({ id: 'boom' as FeatureId, name: 'Boom' }));
    await until(() => spawned() === 3 && ready(model));
    expect(requests.at(-1)?.crashed).toEqual(['boom']);
  });

  // Review finding: four features that trap the kernel used to spend the
  // restart budget (3 a minute) and leave it failed, on every open (the
  // crashed list lives in memory only).
  it('goes past more crashing features than the restart budget, naming each once', {
    timeout: 120_000,
  }, async () => {
    const booms = ['boom1', 'boom2', 'boom3', 'boom4', 'boom5'];
    const doc = testDocument([
      testFeature('a', 'test-box', { size: '10 mm' }),
      ...booms.map((id) => testFeature(id, 'test-crash')),
      testFeature('grow', 'test-grow', { height: '1 mm' }),
    ]);
    const { model, requests, spawned } = setup(doc);
    await until(() => ready(model) || model.getState().status === 'failed', 100_000);
    expect(model.getState().status).toBe('ready');
    // One kernel per crash, and the one that built the rest.
    expect(spawned()).toBe(booms.length + 1);
    expect(requests.at(-1)?.crashed).toEqual(booms);
    for (const id of booms)
      expect(model.getState().features[id as FeatureId]).toEqual({
        status: 'error',
        message: expect.stringMatching(/^The kernel stopped/),
      });
    expect(model.getState().features['grow' as FeatureId]).toEqual({ status: 'ok' });
  });

  it('gives up once more features crash than MAX_CRASHED_FEATURES and the budget allow', {
    timeout: 120_000,
  }, async () => {
    const booms = Array.from({ length: MAX_CRASHED_FEATURES + 4 }, (_, i) => `boom${i + 1}`);
    const doc = testDocument([
      testFeature('a', 'test-box', { size: '10 mm' }),
      ...booms.map((id) => testFeature(id, 'test-crash')),
    ]);
    const { model, spawned } = setup(doc);
    await until(() => model.getState().status === 'failed', 100_000);
    // The named ones were free; the next three are the budget; the fourth gives up.
    expect(spawned()).toBe(MAX_CRASHED_FEATURES + 4);
    expect(model.getState().error).toMatch(/^The kernel stopped/);
  });

  it('sends a font once, before the recompute that needs it, and again after a restart', {
    timeout: 60_000,
  }, async () => {
    const doc = testDocument([
      testFeature('a', 'test-box', { size: '10 mm' }),
      testFeature('boom', 'test-crash'),
    ]);
    // Real font bytes: the kernel parses them (ADR-0058 §3: bytes never change under an ID).
    const binary = atob(interRegular.slice(interRegular.indexOf(',') + 1));
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0)).buffer as ArrayBuffer;
    const fonts: FontSource = {
      used: () => ['inter-regular@1', 'nobody-has@1'],
      bytes: async (id) => (id === 'nobody-has@1' ? undefined : bytes),
    };
    const { document, model, events, spawned } = setup(doc, { fonts });
    await until(() => ready(model) && spawned() >= 2);
    // Once per kernel, before its first recompute; a font no source knows is left out.
    expect(events.filter((e) => e.startsWith('font:'))).toEqual([
      `font:inter-regular@1:${bytes.byteLength}`,
      `font:inter-regular@1:${bytes.byteLength}`,
    ]);
    expect(events[0]?.startsWith('font:')).toBe(true);
    const firstRecompute = events.indexOf('recompute');
    expect(events.slice(0, firstRecompute)).toContain(`font:inter-regular@1:${bytes.byteLength}`);

    // A later edit doesn't send it again: the kernel has it.
    const before = events.length;
    edit(document, (d) => withExpr(d, 'a', 'size', '12 mm'));
    await until(() => events.length > before);
    expect(events.slice(before).filter((e) => e.startsWith('font:'))).toEqual([]);
  });

  it('sends a file once, before the recompute that needs it, and a preview its own', {
    timeout: 60_000,
  }, async () => {
    const bytes = Uint8Array.from([1, 2, 3]).buffer as ArrayBuffer;
    const attachment = (fileName: string) => ({
      name: fileName.replace(/\..*$/, ''),
      fileName,
      mediaType: 'model/step' as const,
      sha256: 'b'.repeat(64),
      size: bytes.byteLength,
    });
    const file = 'a1' as AttachmentId;
    // The design's own import, and one only the preview's draft names.
    const importer: Feature = { ...testFeature('imp', 'import'), inputs: importInputs({ file }) };
    const doc: ExtrudoDocument = {
      ...testDocument([testFeature('a', 'test-box', { size: '10 mm' }), importer]),
      attachments: { [file]: attachment('bracket.step') },
    };
    const files: FileSource = {
      bytes: async (id) => (id === ('a-nobody-has' as AttachmentId) ? undefined : bytes),
    };
    const { document, model, events } = setup(doc, { files });
    await until(() => ready(model));
    // Once, before the recompute that names it: the evaluator gets its bytes
    // (this test registry can't compute an import, but the file went out).
    expect(events.filter((e) => e.startsWith('file:'))).toEqual([
      `file:${file}:model/step:bracket.step:3`,
    ]);
    expect(events[0]).toBe(`file:${file}:model/step:bracket.step:3`);

    // An edit doesn't send it again.
    const before = events.length;
    edit(document, (d) => withExpr(d, 'a', 'size', '12 mm'));
    await until(() => events.length > before);
    expect(events.slice(before).filter((e) => e.startsWith('file:'))).toEqual([]);

    // A preview's draft isn't in the document yet, so its file goes first too.
    const other = 'a2' as AttachmentId;
    edit(document, (d) => ({
      ...d,
      attachments: { ...d.attachments, [other]: attachment('other.step') },
    }));
    const marked = events.length;
    await (recomputer as Recomputer).preview(
      { ...importer, id: 'draft' as FeatureId, inputs: importInputs({ file: other }) },
      2,
    );
    await until(() => events.slice(marked).some((e) => e.startsWith('preview:')));
    const slice = events.slice(marked);
    expect(slice).toContain(`file:${other}:model/step:other.step:3`);
    expect(slice.indexOf(`file:${other}:model/step:other.step:3`)).toBeLessThan(
      slice.indexOf('preview:draft'),
    );
  });

  it('asks for manifold-3d only for a document that imports a mesh', {
    timeout: 60_000,
  }, async () => {
    const bytes = Uint8Array.from([1, 2, 3]).buffer as ArrayBuffer;
    const file = 'm1' as AttachmentId;
    const importer: Feature = { ...testFeature('imp', 'import'), inputs: importInputs({ file }) };
    const attachment = (mediaType: 'model/step' | 'model/stl') => ({
      name: 'part',
      fileName: mediaType === 'model/step' ? 'part.step' : 'part.stl',
      mediaType,
      sha256: 'b'.repeat(64),
      size: bytes.byteLength,
    });
    const files: FileSource = { bytes: async () => bytes };

    // A STEP import needs no mesh kernel.
    const step: ExtrudoDocument = {
      ...testDocument([testFeature('a', 'test-box', { size: '10 mm' }), importer]),
      attachments: { [file]: attachment('model/step') },
    };
    const first = setup(step, { files });
    await until(() => ready(first.model));
    expect(first.events).not.toContain('meshes');

    // The same document with an STL does: once, before the recompute.
    const mesh: ExtrudoDocument = {
      ...step,
      attachments: { [file]: attachment('model/stl') },
    };
    const second = setup(mesh, { files });
    await until(() => ready(second.model));
    expect(second.events.filter((e) => e === 'meshes')).toEqual(['meshes']);
    const recompute = second.events.indexOf('recompute');
    expect(second.events.indexOf('meshes')).toBeLessThan(recompute);
    // Once per kernel: an edit doesn't ask again.
    const before = second.events.length;
    edit(second.document, (d) => withExpr(d, 'a', 'size', '12 mm'));
    await until(() => second.events.length > before);
    expect(second.events.slice(before)).not.toContain('meshes');
  });

  it('asks for the script runner only for a document with a script, once per kernel', {
    timeout: 60_000,
  }, async () => {
    const box = testFeature('a', 'test-box', { size: '10 mm' });
    const plain = setup(testDocument([box]));
    await until(() => ready(plain.model));
    expect(plain.events).not.toContain('scripts');

    // This kernel was started without a runner: it refuses, the Recomputer
    // carries on, and the script's own status says why (ADR-0070 §2).
    const script: Feature = {
      ...testFeature('s', 'script'),
      inputs: { code: { kind: 'code', value: 'design.box({});' } },
    };
    const withScript = setup(testDocument([box, script]));
    await until(() => ready(withScript.model));
    expect(withScript.events.filter((e) => e === 'scripts')).toEqual(['scripts']);
    expect(withScript.events.indexOf('scripts')).toBeLessThan(
      withScript.events.indexOf('recompute'),
    );
    const before = withScript.events.length;
    edit(withScript.document, (d) => withExpr(d, 'a', 'size', '12 mm'));
    await until(() => withScript.events.length > before);
    expect(withScript.events.slice(before)).not.toContain('scripts');
  });

  it("runs a plugin command on the features before the marker, sending the plugin's file once per kernel", {
    timeout: 60_000,
  }, async () => {
    const doc: ExtrudoDocument = {
      ...testDocument([
        testFeature('a', 'test-box', { size: '10 mm' }),
        testFeature('b', 'test-box', { size: '20 mm' }),
      ]),
      timelineMarker: 1,
      // A note on b, past the marker: the command's document must not name it.
      annotations: [
        {
          id: 'n1' as AnnotationId,
          number: 1,
          text: 'On b',
          anchor: { kind: 'model', ref: { kind: 'body', id: 'b:0' }, at: [0, 0, 0] },
        },
      ],
      annotationCounter: 1,
      // A sheet whose view shows b: the command's document leaves the sheets out too.
      sheets: [
        {
          id: 'sh1' as SheetId,
          name: 'Sheet 1',
          size: 'A4',
          orientation: 'landscape',
          scale: [1, 1],
          projection: 'first',
          decimals: 1,
          views: [
            {
              id: 'v1' as SheetViewId,
              name: 'Front',
              at: [100, 100],
              from: { kind: 'base', direction: [0, 1, 0], up: [0, 0, 1] },
              bodies: ['b:0' as BodyId],
            },
          ],
          items: [],
        },
      ],
    };
    const { model, events, spawned } = setup(doc);
    await until(() => ready(model));
    let asked = 0;
    const request = {
      plugin: { id: 'tiny', name: 'Tiny', version: '1.0.0' },
      bytes: async () => {
        asked++;
        return new Uint8Array([1, 2, 3]);
      },
      commandId: 'box',
      selection: [{ kind: 'body', id: 'a:0' }] as GeomRef[],
    };
    // This kernel has no script runner: the command fails as data, worded.
    const first = await recomputer?.runPluginCommand(request);
    expect(first).toEqual({ ok: false, error: { message: NO_SCRIPT_HOST }, log: [] });
    await recomputer?.runPluginCommand(request);
    expect(events.filter((e) => e.startsWith('file:') || e.startsWith('command:'))).toEqual([
      'file:plugin:tiny@1.0.0:application/x-extrudo-plugin:tiny.extrudo-plugin:3',
      'command:plugin:tiny@1.0.0:box:a:a:0',
      'command:plugin:tiny@1.0.0:box:a:a:0',
    ]);
    expect(asked).toBe(1);
    expect(events).not.toContain('command-doc:annotations');
    expect(events).not.toContain('command-doc:sheets');
    // A new kernel has none of it: the next command sends the file again.
    await recomputer?.client.restart();
    await until(() => spawned() >= 2);
    await recomputer?.runPluginCommand(request);
    expect(asked).toBe(2);
    expect(events.filter((e) => e.startsWith('file:plugin:'))).toHaveLength(2);
  });

  it('loads OpenSCAD once for a document that imports a .scad file (ADR-0071 §3)', {
    timeout: 60_000,
  }, async () => {
    const bytes = new TextEncoder().encode('cube(10);').buffer as ArrayBuffer;
    const file = 's1' as AttachmentId;
    const importer: Feature = { ...testFeature('imp', 'import'), inputs: importInputs({ file }) };
    const doc: ExtrudoDocument = {
      ...testDocument([testFeature('a', 'test-box', { size: '10 mm' }), importer]),
      attachments: {
        [file]: {
          name: 'part',
          fileName: 'part.scad',
          mediaType: 'application/x-openscad',
          sha256: 'c'.repeat(64),
          size: bytes.byteLength,
        },
      },
    };
    const { model, events, document } = setup(doc, { files: { bytes: async () => bytes } });
    await until(() => ready(model));
    // OpenSCAD (which brings manifold-3d with it), after the file, before the recompute.
    expect(events.filter((e) => e === 'openscad')).toEqual(['openscad']);
    expect(events).not.toContain('meshes');
    expect(events.indexOf(`file:${file}:application/x-openscad:part.scad:9`)).toBeLessThan(
      events.indexOf('openscad'),
    );
    expect(events.indexOf('openscad')).toBeLessThan(events.indexOf('recompute'));
    const before = events.length;
    edit(document, (d) => withExpr(d, 'a', 'size', '12 mm'));
    await until(() => events.length > before);
    expect(events.slice(before)).not.toContain('openscad');

    // The Import dialog's rows: the kernel lists the file's variables.
    const listed = await recomputer?.scadParameters(file);
    expect(listed).toEqual({
      ok: true,
      parameters: [{ name: 'width', type: 'number', initial: 40 }],
    });
    expect(events.at(-1)).toBe(`scad-parameters:${file}`);
  });

  it('sends a just-picked .scad file before listing its variables', {
    timeout: 30_000,
  }, async () => {
    const bytes = new TextEncoder().encode('width = 4;').buffer as ArrayBuffer;
    const file = 'picked' as AttachmentId;
    const { model, events } = setup(
      testDocument([testFeature('a', 'test-box', { size: '10 mm' })]),
      {
        files: {
          bytes: async () => bytes,
          mediaType: (id) => (id === file ? 'application/x-openscad' : undefined),
          fileName: (id) => (id === file ? 'gear.scad' : undefined),
        },
      },
    );
    await until(() => ready(model));
    expect(events).not.toContain('openscad');
    await recomputer?.scadParameters(file);
    const slice = events.filter((e) => e !== 'recompute');
    expect(slice).toEqual([
      `file:${file}:application/x-openscad:gear.scad:10`,
      'openscad',
      `scad-parameters:${file}`,
    ]);
  });

  it("collects the canvases' frames, and never sends an image to the worker", {
    timeout: 30_000,
  }, async () => {
    const image = AttachmentIdSchema.parse('a-1');
    const doc: ExtrudoDocument = {
      ...testDocument([
        testFeature(
          'plane',
          'offsetPlane',
          { distance: '15 mm' },
          {
            plane: { kind: 'ref', refs: [originPlaneRef('origin:xy')] },
          },
        ),
        {
          ...testFeature('canvas', 'canvas'),
          inputs: canvasInputs({ image, plane: { kind: 'plane', id: 'plane' } }),
        },
      ]),
      attachments: {
        [image]: {
          name: 'plan',
          fileName: 'plan.png',
          mediaType: 'image/png',
          sha256: 'a'.repeat(64),
          size: 10,
        },
      },
    };
    const { document, model, events, requests } = setup(doc);
    await until(() => ready(model));
    // The report is the plane's frame, in the model store's own `canvases`.
    expect(model.getState().canvases).toEqual({
      canvas: {
        kind: 'canvas',
        frame: expect.objectContaining({ origin: [0, 0, 15], normal: [0, 0, 1] }),
      },
    });
    // A canvas makes no body, and its image is the view's business (ADR-0066 §5).
    expect(model.getState().bodies).toEqual({});
    expect(events.filter((e) => e.startsWith('file:'))).toEqual([]);

    // Unchanged reports keep their object, so the view doesn't redraw the image.
    const { canvases } = model.getState();
    document.getState().dispatch(renameFeature({ id: 'plane' as FeatureId, name: 'Above' }));
    await until(() => ready(model) && requests.length === 2);
    expect(model.getState().canvases).toBe(canvases);

    // A dialog's preview of a canvas carries its own frame (ADR-0066 §5).
    const r = recomputer as Recomputer;
    const preview = await r.preview(
      {
        ...testFeature('canvas2', 'canvas'),
        inputs: canvasInputs({ image }),
      },
      2,
    );
    expect(preview?.canvas?.frame.origin).toEqual([0, 0, 0]);
    expect(preview?.construction).toBeUndefined();
  });

  it('previews a draft after it settles; a newer draft supersedes the older', {
    timeout: 30_000,
  }, async () => {
    const { model } = setup(chainDocument(2));
    await until(() => ready(model));
    const r = recomputer as Recomputer;
    const older = r.preview(testFeature('f3', 'test-hole', { radius: '1 mm' }), 2);
    const newer = r.preview(testFeature('f3', 'test-hole', { radius: '2 mm' }), 2);
    expect(await older).toBeUndefined();
    const preview = await newer;
    expect(preview?.features['f3' as FeatureId]).toEqual({ status: 'ok' });
    expect(Object.keys(preview?.bodies ?? {})).toEqual(['f1:0']);

    const ended = r.preview(testFeature('f3', 'test-hole', { radius: '3 mm' }), 2);
    r.endPreview();
    expect(await ended).toBeUndefined();
  });

  it('runs one preview at a time: the newest draft waits, the running one still answers', {
    timeout: 30_000,
  }, async () => {
    let open: (() => void) | undefined;
    const { model, events } = setup(chainDocument(2), {
      previewGate: () => new Promise((resolve) => (open = resolve)),
    });
    await until(() => ready(model));
    const r = recomputer as Recomputer;
    const hole = (id: string, radius: string) => testFeature(id, 'test-hole', { radius });
    const first = r.preview(hole('a', '1 mm'), 2);
    await until(() => events.includes('preview:a'));
    // A handle drag (issue #76): drafts come while the kernel works on the first.
    const skipped = r.preview(hole('b', '2 mm'), 2);
    const last = r.preview(hole('c', '3 mm'), 2);
    expect(await skipped).toBeUndefined();
    open?.();
    expect((await first)?.features['a' as FeatureId]).toEqual({ status: 'ok' });
    await until(() => events.includes('preview:c'));
    open?.();
    expect((await last)?.features['c' as FeatureId]).toEqual({ status: 'ok' });
    expect(events.filter((e) => e.startsWith('preview:'))).toEqual(['preview:a', 'preview:c']);

    // Closing the dialog drops the running preview's answer.
    const ended = r.preview(hole('d', '4 mm'), 2);
    await until(() => events.includes('preview:d'));
    r.endPreview();
    open?.();
    expect(await ended).toBeUndefined();
  });

  it("hands over a draft's preview tools, and references with fingerprints", {
    timeout: 30_000,
  }, async () => {
    const { model } = setup(testDocument([testFeature('box', 'test-box', { size: '10 mm' })]));
    await until(() => ready(model));
    const r = recomputer as Recomputer;
    const refs = await Promise.all(
      [0, 1, 2, 3, 4, 5].map((i) => r.reference('box:0' as BodyId, 'face', i)),
    );
    const top = refs.find((ref) => ref?.fingerprint?.dir?.[2] === 1);
    expect(top?.kind).toBe('face');
    expect(await r.reference('nothing' as BodyId, 'face', 0)).toBeUndefined();

    const draft = testFeature(
      'press',
      'test-press',
      { distance: '-3 mm' },
      { faces: { kind: 'ref', refs: [top as GeomRef] }, operation: { kind: 'enum', value: 'cut' } },
    );
    const preview = await r.preview(draft, 1);
    expect(preview?.features['press' as FeatureId]).toEqual({ status: 'ok' });
    expect(preview?.tools.map((t) => t.style)).toEqual(['cut']);
    // The cut changed the box: a new mesh, not the model store's.
    expect(preview?.bodies['box:0' as BodyId]).not.toBe(model.getState().bodies['box:0' as BodyId]);
  });

  it("keeps Mesh to Solid's report on its status and its preview, and gives a mesh body's regions (ADR-0097)", {
    timeout: 60_000,
  }, async () => {
    const data = cubeStl.slice(cubeStl.indexOf(',') + 1);
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0)).buffer as ArrayBuffer;
    const file = 'cube' as AttachmentId;
    const doc: ExtrudoDocument = {
      ...testDocument([{ ...testFeature('Import1', 'import'), inputs: importInputs({ file }) }]),
      attachments: {
        [file]: {
          name: 'cube',
          fileName: 'cube.stl',
          mediaType: 'model/stl',
          sha256: 'c'.repeat(64),
          size: bytes.byteLength,
        },
      },
    };
    const { model, document } = setup(doc, { files: { bytes: async () => bytes } });
    await until(() => ready(model));
    const r = recomputer as Recomputer;
    const body = 'Import1:0' as BodyId;
    const regions = await r.meshRegions(body, 0.01);
    expect(Array.from(regions?.kinds ?? [])).toEqual([0, 0, 0, 0, 0, 0]);
    expect(regions?.surfaceOf).toHaveLength(12);
    expect(await r.meshRegions('nothing' as BodyId, 0.01)).toBeUndefined();
    // A tolerance of 0 means Auto now (ADR-0097, slice D2): it segments.
    expect((await r.meshRegions(body, 0))?.auto).toBe(true);

    const convert: Feature = {
      ...testFeature('toSolid', 'meshToSolid'),
      inputs: meshToSolidInputs('Import1:0'),
    };
    const preview = await r.preview(convert, 1);
    expect(preview?.meshToSolid).toMatchObject({ method: 'prismatic', faces: 6, planes: 6 });
    r.endPreview();

    edit(document, (d) => ({ ...d, features: [...d.features, convert], timelineMarker: 2 }));
    await until(() => model.getState().features['toSolid' as FeatureId] !== undefined);
    const status = model.getState().features['toSolid' as FeatureId];
    expect(status).toEqual({
      status: 'ok',
      meshToSolid: {
        method: 'prismatic',
        faces: 6,
        planes: 6,
        cylinders: 0,
        cones: 0,
        spheres: 0,
        tori: 0,
        unfit: { regions: 0, triangles: 0, fraction: 0 },
        rebuild: 'exact',
        facets: 0,
        auto: true,
        tolerance: 0.01,
      },
    });
    // The solid is no mesh any more: no regions.
    expect(await r.meshRegions(body, 0.01)).toBeUndefined();
  });

  it('fills ModelState.origins with where each piece came from (ADR-0081 §2)', {
    timeout: 30_000,
  }, async () => {
    const block = rectangle(0, 0, 40, 30);
    const cutter = rectangle(15, -5, 5, 40);
    const doc = testDocument([
      sketch('SB', block),
      extrude('B', 'SB', block, { distance: '20 mm' }),
      sketch('SC', cutter),
      extrude('C', 'SC', cutter, {
        direction: 'symmetric',
        extent: 'through-all',
        operation: 'cut',
      }),
    ]);
    const { model } = setup(doc);
    await until(() => ready(model));
    expect(Object.keys(model.getState().bodies).sort()).toEqual(['B:0', 'C:0']);
    // The cut broke a piece off B:0; the model store carries that for the app.
    expect(model.getState().origins).toEqual({ 'C:0': 'B:0' });
  });

  it('lists a wait while a kernel call runs, with its label, and drops it (ADR-0105 §1)', {
    timeout: 30_000,
  }, async () => {
    const gate = deferred();
    const { model } = setup(chainDocument(1), { referenceGate: () => gate.promise });
    await until(() => ready(model));
    const r = recomputer as Recomputer;
    expect(r.waits.get()).toEqual([]);
    const call = r.reference('f1:0' as BodyId, 'face', 0);
    await until(() => r.waits.get().length === 1);
    expect(r.waits.get()[0]).toMatchObject({ label: 'Reading the pick…', quiet: false });
    gate.resolve();
    await call;
    expect(r.waits.get()).toEqual([]);
  });

  it('drops a wait when its call rejects (ADR-0105 §1)', async () => {
    const gate = deferred();
    const { model } = setup(chainDocument(1), { referenceGate: () => gate.promise });
    await until(() => ready(model));
    const r = recomputer as Recomputer;
    const call = r.reference('f1:0' as BodyId, 'face', 0);
    await until(() => r.waits.get().length === 1);
    gate.reject(new Error('no'));
    await expect(call).resolves.toBeUndefined();
    expect(r.waits.get()).toEqual([]);
  });

  it('lets a caller override the label and quiet the wait (ADR-0105 §1)', async () => {
    const gate = deferred();
    const { model } = setup(chainDocument(1), { referenceGate: () => gate.promise });
    await until(() => ready(model));
    const r = recomputer as Recomputer;
    const call = r.reference('f1:0' as BodyId, 'face', 0, false, {
      label: 'Picking a face…',
      quiet: true,
    });
    await until(() => r.waits.get().length === 1);
    expect(r.waits.get()[0]).toMatchObject({ label: 'Picking a face…', quiet: true });
    gate.resolve();
    await call;
  });

  it('lists two concurrent waits, oldest first (ADR-0105 §1)', async () => {
    const gates: Array<() => void> = [];
    const { model } = setup(chainDocument(1), {
      referenceGate: () => new Promise<void>((resolve) => gates.push(resolve)),
    });
    await until(() => ready(model));
    const r = recomputer as Recomputer;
    const a = r.reference('f1:0' as BodyId, 'face', 0);
    const b = r.reference('f1:0' as BodyId, 'face', 1);
    await until(() => r.waits.get().length === 2);
    const [first, second] = r.waits.get();
    expect(first?.id).toBeLessThan(second?.id ?? 0);
    expect(r.waits.get().map((w) => w.label)).toEqual(['Reading the pick…', 'Reading the pick…']);
    for (const resolve of gates) resolve();
    await Promise.all([a, b]);
    expect(r.waits.get()).toEqual([]);
  });

  it("reports a running recompute's progress and clears it with the result (ADR-0105 §3)", {
    timeout: 30_000,
  }, async () => {
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      cb(0);
      return 0;
    });
    const gate = deferred();
    try {
      const { model } = setup(chainDocument(3), {
        reportFeature: (id) => id === 'f2',
        recomputeGate: () => gate.promise,
      });
      const before = Date.now();
      await until(() => model.getState().progress !== undefined);
      expect(model.getState().progress).toEqual({
        done: 1,
        total: 3,
        feature: 'f2',
        since: expect.any(Number),
      });
      expect(model.getState().progress?.since).toBeGreaterThanOrEqual(before);
      expect(model.getState().progress?.since).toBeLessThanOrEqual(Date.now());
      gate.resolve();
      await until(() => ready(model));
      expect(model.getState().progress).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("keeps a feature's start time while it is reported again, and takes a new one for the next (ADR-0105's amendment of 2026-11-19)", {
    timeout: 30_000,
  }, async () => {
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      cb(0);
      return 0;
    });
    // Each read of the clock is a second later, so two reads never agree by chance.
    let clock = 0;
    const now = vi.spyOn(Date, 'now').mockImplementation(() => (clock += 1000));
    const gate = deferred();
    try {
      const { model } = setup(chainDocument(3), {
        reportFeature: (id) => id === 'f2' || id === 'f3',
        reportTwice: true,
        recomputeGate: () => gate.promise,
      });
      const seen: Array<{ feature: string; since: number }> = [];
      model.subscribe((state) => {
        const p = state.progress;
        if (p) seen.push({ feature: p.feature, since: p.since });
      });
      // `until` reads the clock this test moves, so wait by turns instead (2,000 × 5 ms).
      for (let turn = 0; turn < 2000 && seen.length < 4; turn++) {
        await new Promise((r) => setTimeout(r, 5));
      }
      const [a, b, c, d] = seen;
      expect([a?.feature, b?.feature, c?.feature, d?.feature]).toEqual(['f2', 'f2', 'f3', 'f3']);
      expect(b?.since).toBe(a?.since);
      expect(d?.since).toBe(c?.since);
      expect(c?.since).toBeGreaterThan(a?.since ?? Number.POSITIVE_INFINITY);
      now.mockRestore();
      gate.resolve();
      await until(() => ready(model));
    } finally {
      now.mockRestore();
      vi.unstubAllGlobals();
    }
  });
});
