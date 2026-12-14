import type {
  Annotation,
  AnnotationReport,
  AttachmentId,
  BodyId,
  FeatureRegistry,
  GeomRef,
  Joint,
  JointReport,
  Sheet,
  SheetAnchors,
  SheetParts,
} from '@extrudo/core';
import type { ScadCompiler, ScadParametersResult } from '@extrudo/openscad';
import { kernelFeatures } from './features';
import type { SmoothFaces } from './features/offset-face';
import type { SmoothKind, SubShapeKind } from './history';
import {
  type BodyTopology,
  bodyTopology,
  type Inspection,
  type InspectTarget,
  inspectShapes,
  type NamedTarget,
} from './inspect';
import { type Interference, interferences } from './interference';
import { checkJoint, type JointCheck, type JointCheckRequest } from './joints/check';
import {
  type HeapUsage,
  Kernel,
  KernelError,
  type KernelStats,
  type MeshRegions,
  type ShapeHandle,
} from './kernel';
import { loadManifold, type ManifoldLoadOptions } from './manifold';
import type { ExportMesh, MeshOptions } from './mesh';
import { type StepBody, stepGroups } from './model-export';
import type { OcctModule } from './occt/types';
import {
  type PluginCommandRequest,
  type PluginCommandResult,
  runPluginCommand,
} from './plugin-command';
import { type EngineOptions, RecomputeEngine, yieldToEvents } from './recompute/engine';
import type {
  ImportedFile,
  KernelFeatureDefinition,
  PreviewRequest,
  ProgressListener,
  RecomputeRequest,
  RecomputeResult,
} from './recompute/types';
import type { ScadExportOptions } from './scad-export/file';
import { NO_SCRIPT_HOST, type ScriptHost, type ScriptHostLoader } from './script-host';
import {
  type SheetViewProgress,
  type SheetViewRequest,
  type SheetViewResult,
  SheetViewsCancelledError,
} from './sheets/views';
import {
  type DetailNear,
  describeShapes,
  describeStoredShape,
  type ElementRequest,
  measureShape,
  measureStoredShape,
  type ShapeElements,
  type ShapePlacement,
  type StoredShapeMeasure,
  type StoredShapeOptions,
  type StoredShapeStep,
  storedShapeToStep,
} from './stored-shape';
import { makeTestPart, type TestPart } from './test-part';

export interface KernelInfo {
  /** Time to fetch, compile and instantiate the WASM, in ms. */
  initMs: number;
  heapBytes: number;
}

/**
 * The kernel worker's RPC surface (architecture §5.1). P0-09 has the plumbing
 * and the debug commands, P2-01 recompute and preview, P2-12 export.
 */
export interface KernelApi {
  init(): Promise<KernelInfo>;
  /**
   * Registers a font for sketch text under its versioned ID (P4-03,
   * ADR-0058 §4): the sketch evaluator shapes text with the fonts sent here.
   * The first call imports the shaper; a repeated ID is a no-op. The app
   * sends every font a document uses before it recomputes, so no font is
   * part of a cache key.
   */
  addFont(id: string, bytes: ArrayBuffer): Promise<void>;
  /**
   * Registers a file of the design (P4-06, ADR-0066 §0): the bytes of the
   * attachment `id`, with its media type and (for a message about it) its file
   * name, for an `import` feature to read through `ctx.file`. The app sends
   * every file a document names before it recomputes, so no file is part of a
   * cache key. A repeated ID replaces the bytes (an attachment ID never
   * changes its content, but a fresh preview may send them again).
   */
  addFile(
    id: AttachmentId,
    bytes: ArrayBuffer,
    mediaType: string,
    fileName?: string,
  ): Promise<void>;
  /**
   * Loads manifold-3d in the worker (P4-06, ADR-0066 §3): mesh bodies are
   * `Manifold`s instead of OCCT shapes, and only a design that imports a mesh
   * file pays for the second WASM. The app's `Recomputer` calls this before
   * the first recompute or preview with a mesh `import`; calling it again is a
   * no-op, so it can be asked for every such request.
   */
  enableMeshes(): Promise<void>;
  /**
   * Loads the script runner in the worker (P5-02, ADR-0070 §2): QuickJS is a
   * WASM of its own, so only a design with a Script feature pays for it. The
   * app's `Recomputer` calls this before the first recompute or preview of
   * such a design (and again after a restart); calling it again is a no-op.
   * Rejects when the kernel was started without a loader for one, and a
   * script is then the feature's error.
   */
  enableScripts(): Promise<void>;
  /**
   * Loads the OpenSCAD compiler (P5-04, ADR-0071 §3) and manifold-3d with it,
   * since a compiled `.scad` file is a mesh body: only a design that imports
   * a `.scad` file pays for OpenSCAD's WASM. Calling it again is a no-op.
   */
  enableOpenscad(): Promise<void>;
  /**
   * The customizer variables of a `.scad` file the worker has (`addFile`),
   * as OpenSCAD lists them (P5-04 slice 2, ADR-0071 §5): what the Import
   * dialog shows a row for. Loads OpenSCAD like `enableOpenscad()`. A file the
   * worker lacks, or one OpenSCAD can't read, is `{ ok: false, error }`.
   */
  scadParameters(id: AttachmentId): Promise<ScadParametersResult>;
  /**
   * Runs an installed plugin's command (P6-03 slice 2, ADR-0077 §5): the
   * plugin's file must have been sent with `addFile` under `request.fileId`;
   * loads the script runner like `enableScripts()` and gives back the features
   * the handler added, or why it couldn't (a failure is data, never a throw:
   * the app words it in a toast). Nothing is stored or cached.
   */
  runPluginCommand(request: PluginCommandRequest): Promise<PluginCommandResult>;
  /**
   * Recomputes the document (ADR-0024). A newer call cancels a running one
   * between features. `onFeature` hears of each feature before it is
   * evaluated, so the caller knows which one crashed the kernel.
   */
  recompute(request: RecomputeRequest, onFeature?: ProgressListener): Promise<RecomputeResult>;
  /** Evaluates a feature dialog's draft in its place in the timeline. */
  preview(request: PreviewRequest, onFeature?: ProgressListener): Promise<RecomputeResult>;
  /** The dialog closed: cancels a running preview and releases its results to the cache. */
  endPreview(): Promise<void>;
  /**
   * A reference to a face, edge or vertex of a body the last recompute
   * returned (its index in the body's mesh, or its persistent name: a sheet
   * view's curve carries that), or with `base` one the last preview returned
   * as its base (editing a feature), with its persistent name and fingerprint
   * (ADR-0005): what a feature's `ref` input stores. Undefined if the body or
   * the sub-shape is gone.
   */
  reference(
    body: BodyId,
    kind: SubShapeKind,
    index: number | string,
    base?: boolean,
  ): Promise<GeomRef | undefined>;
  /**
   * The edges of the chain of tangent-continuous edges around an edge of a
   * body (indices in the body's mesh, the edge itself included; `base` as
   * for `reference`): what a fillet rounds together (P3-01, ADR-0038).
   * Undefined if the body is gone.
   */
  tangentChain(
    body: BodyId,
    index: number,
    base?: boolean,
    kind?: SmoothKind,
  ): Promise<number[] | undefined>;
  /**
   * The faces the Offset Face dialog picks for a click on each of `faces` of
   * a body, and the fillet rounds next to them that keep their radius
   * (`keepRounds`: the chains stop at them; ADR-0051's second amendment).
   * `base` as for `reference`. Undefined if the body or a face is gone.
   */
  smoothFaces(
    body: BodyId,
    faces: readonly number[],
    base?: boolean,
    keepRounds?: boolean,
  ): Promise<SmoothFaces | undefined>;
  /**
   * Mesh to Solid's region preview (ADR-0097 §5) of a mesh body (`base` as
   * for `reference`): one surface per triangle and a kind per surface, no
   * solid built. Undefined if the body is gone; a solid body throws.
   */
  meshRegions(body: BodyId, tolerance: number, base?: boolean): Promise<MeshRegions | undefined>;
  /**
   * The faces the Remove Faces dialog and Delete take for a click on each of
   * `faces` of a body: a hole whole, a round's smooth run, else the face
   * (ADR-0099 §5). `base` as for `reference`. Undefined if the body or a
   * face is gone.
   */
  removeFacesPick(
    body: BodyId,
    faces: readonly number[],
    base?: boolean,
  ): Promise<number[] | undefined>;
  /**
   * Bodies of the last finished recompute tessellated for STL and 3MF
   * (P2-12, ADR-0034): welded meshes at `tessellation`, in the order
   * asked. Rejects if a body is no longer in the model. Meshes one body at
   * a time (P3-13) and lets other calls in between (a recompute waits for
   * one body, not the whole export); before each body and at the end it
   * calls `onProgress(done, total)`, and a `false` from it stops the export
   * with an `ExportCancelledError`.
   */
  exportMeshes(
    bodies: readonly BodyId[],
    tessellation: MeshOptions,
    onProgress?: ExportProgress,
  ): Promise<BodyExportMesh[]>;
  /** Bodies of the last finished recompute as one STEP AP242 file, each a named product. */
  exportStep(bodies: readonly StepBody[]): Promise<string>;
  /**
   * A third-party file's stored B-rep text as STEP (P6-25 S3, ADR-0144
   * decision 5): read, placed by `chain` (outermost first), written with our
   * STEP writer and read back in the same call; the result measures both, so
   * the caller can compare them. Only a kernel started as an import kernel
   * (`KernelServiceOptions.importKernel`) runs it: any other refuses with a
   * `KernelError`, so B-rep text never reaches a project's kernel.
   */
  storedShapeToStep(
    text: string,
    chain: readonly ShapePlacement[],
    options?: StoredShapeOptions,
  ): Promise<StoredShapeStep>;
  /**
   * A third-party file's stored B-rep text, placed by `chain` and measured
   * (solids, volume, area, tight box), with no STEP (P6-25 S5, ADR-0144): the
   * shape a file stores for a feature, to compare with the body rebuilt for
   * it. Refused like `storedShapeToStep` unless this is an import kernel.
   */
  measureStoredShape(text: string, chain: readonly ShapePlacement[]): Promise<StoredShapeMeasure>;
  /**
   * Bodies of the last finished recompute measured as `measureStoredShape`
   * measures a stored shape (the same code), by ID (P6-25 S5, ADR-0144).
   * Rejects if a body is no longer in the model.
   */
  measureBodies(bodies: readonly BodyId[]): Promise<Record<BodyId, StoredShapeMeasure>>;
  /**
   * A third-party file's stored B-rep text, placed by `chain`, with the edges
   * and faces `ask` names described for matching (P6-25 S6, ADR-0144
   * decision 4), and their neighbours: the faces each edge bounds, the edges
   * of each face. Refused like `storedShapeToStep` unless this is an import
   * kernel.
   */
  describeStoredShape(
    text: string,
    chain: readonly ShapePlacement[],
    ask: ElementRequest,
  ): Promise<ShapeElements>;
  /**
   * Every edge and face of bodies of the last finished recompute described
   * as `describeStoredShape` describes a stored shape's (the same code), by
   * ID, in detail the edges `near` the points given (P6-25 S6): an import
   * looks a file's edges up among them, then takes
   * `reference` of the one it found. Rejects if a body is no longer in the
   * model; past a cap (shared by the bodies of one call: `describeShapes`)
   * every body comes back with its counts only (`over`, `limit`).
   */
  describeBodies(
    bodies: readonly BodyId[],
    near?: DetailNear,
  ): Promise<Record<BodyId, ShapeElements>>;
  /**
   * Bodies of the last finished recompute as an OpenSCAD file (P6-09,
   * ADR-0088): OpenSCAD code where the features translate, polyhedra at the
   * options' tessellation where they don't. Rejects if a body is no longer
   * in the model.
   */
  exportScad(options: ScadExportOptions): Promise<string>;
  /**
   * Measures bodies, faces, edges and vertices of the last finished
   * recompute (P2-13, ADR-0035): each item's properties, the box around
   * them and, for two, their distance and angle. Rejects if a body is no
   * longer in the model.
   */
  inspect(targets: readonly InspectTarget[]): Promise<Inspection>;
  /**
   * Measures as `inspect` does, each target a body or a face, edge or vertex
   * of one by its persistent name (ADR-0171's slice 2 amendment): names are
   * read with the body's naming table at the marker, as `reference` reads
   * them. Two bodies give the clearance between them. Rejects with a
   * `KernelError` that says which when a body or a name isn't in the model.
   */
  inspectNamed(targets: readonly NamedTarget[]): Promise<Inspection>;
  /**
   * A body's faces, and with `edges` its edges, of the last finished
   * recompute, each with its persistent name and its measure; an edge also
   * names the faces it lies between (ADR-0171's slice 2 amendment). Past
   * 2000 faces and edges asked for, the counts only (`over`, `limit`). A
   * mesh body has one face. Rejects when the model has no such body.
   */
  topology(body: BodyId, options?: { edges?: boolean }): Promise<BodyTopology>;
  /**
   * The pairs of the given bodies of the last finished recompute that share
   * volume, with that volume and its box (#89); touching pairs aren't listed.
   * Rejects if a body is no longer in the model.
   */
  interference(bodies: readonly BodyId[]): Promise<Interference[]>;
  /**
   * A joint's frames resolved against the last finished recompute (P6-05,
   * ADR-0081 §4), for the Joint dialog's live readout. Evaluates nothing.
   */
  resolveJoint(joint: Joint): Promise<JointReport>;
  /**
   * Where an annotation is against the last finished recompute (P6-23,
   * ADR-0126 §4), for the agent tools. Evaluates nothing.
   */
  resolveAnnotation(annotation: Annotation): Promise<AnnotationReport>;
  /**
   * The clearance check along a joint's motion (P6-05 J3, ADR-0081 §4) on the
   * bodies of the last finished recompute, held for the run. A newer check,
   * `cancelCheck()` or a recompute stops it with a
   * `CancelledError` (`isCheckCancelled`). `onProgress(done, of)` hears the
   * coarse pass.
   */
  checkJoint(request: JointCheckRequest, onProgress?: CheckProgress): Promise<JointCheck>;
  /** Stops a running `checkJoint`. */
  cancelCheck(): Promise<void>;
  /**
   * Sheet views of the bodies at the marker of the last finished recompute
   * (P6-24 S2, ADR-0143's S2 amendment), one at a time in the order asked:
   * each view is one kernel run that nothing interrupts, and other calls (a
   * recompute) get their turn between views, so a view after a recompute
   * draws the new bodies (`versions` tells). `onView` hears each result as it
   * is done; a `false` from it, or `cancelSheetViews()`, stops the run before
   * the next view with a `SheetViewsCancelledError` (`isSheetViewsCancelled`).
   * Results are cached (`RecomputeEngine.sheetView`). A view that fails is an
   * `error` result; the others still come.
   */
  sheetViews(
    requests: readonly SheetViewRequest[],
    onView?: SheetViewProgress,
  ): Promise<SheetViewResult[]>;
  /** Stops every running `sheetViews` before its next view. */
  cancelSheetViews(): Promise<void>;
  /**
   * A sheet's dimension anchors against the bodies at the marker of the last
   * finished recompute (P6-24 S3, ADR-0143's S3 amendment): per dimension, per
   * anchor, `ok`, `moved` or `detached` and the 3D geometry it stands for,
   * which `@extrudo/sheets` measures and lays out. Never rejects for a lost
   * anchor. Evaluates nothing.
   */
  resolveSheet(sheet: Sheet): Promise<SheetAnchors>;
  /**
   * What a sheet's parts lists need that the document doesn't hold (P6-24
   * S5, ADR-0143's S5 amendment), against the bodies at the marker of the
   * last finished recompute: per list, its view's bodies in order, and each
   * one's volume and box (as Print Info measures them). `@extrudo/sheets`
   * merges them into rows. Evaluates nothing.
   */
  sheetParts(sheet: Sheet): Promise<SheetParts>;
  /** Builds, measures and meshes the P0-02 test part. */
  debugTestPart(): Promise<TestPart>;
  /** Aborts the WASM instance, to exercise crash recovery (NFR-03). */
  debugCrash(): Promise<void>;
  stats(): Promise<KernelStats>;
  /**
   * How much of the WASM heap is in use (P4-12 H4, ADR-0067 §H4): the top of
   * its malloc heap and the size of the WASM memory. The Recomputer asks after
   * each recompute and replaces the worker when the top passes its limit, so
   * this has to be cheap.
   */
  heap(): Promise<HeapUsage>;
}

/** Hears how far an export is; returns `false` to stop it (it may be async, across the worker). */
export type ExportProgress = (
  done: number,
  total: number,
) => boolean | undefined | Promise<boolean | undefined>;

/** Hears how far a clearance check is (it may be async, across the worker). */
export type CheckProgress = (done: number, of: number) => void | Promise<void>;

/** An export stopped by its `onProgress` (P3-13). */
export class ExportCancelledError extends Error {
  override name = 'ExportCancelledError';
  constructor() {
    super('The export was cancelled.');
  }
}

export function isExportCancelled(error: unknown): boolean {
  return error instanceof Error && error.name === 'ExportCancelledError';
}

/** A body's export mesh (`KernelApi.exportMeshes`). */
export interface BodyExportMesh {
  id: BodyId;
  mesh: ExportMesh;
}

/**
 * The WASM instance aborted (or the worker died). The kernel can't be used
 * again; KernelClient starts a new one.
 */
export class KernelCrashError extends Error {
  override name = 'KernelCrashError';
}

export function isKernelCrash(error: unknown): boolean {
  return error instanceof Error && error.name === 'KernelCrashError';
}

/**
 * Runs the kernel in the current thread: inside the worker in the app, or
 * directly in Node tests. Any WebAssembly.RuntimeError (an OCCT abort, an out
 * of memory trap) marks the instance dead and surfaces as KernelCrashError.
 */
export interface KernelServiceOptions {
  /** The feature types to compute. Default: every type the kernel knows. */
  features?: FeatureRegistry<KernelFeatureDefinition>;
  engine?: EngineOptions;
  /**
   * Where manifold-3d's `.wasm` is (P4-06, ADR-0066 §3): the app's worker
   * imports it with `?url`. Node finds it next to the glue by itself.
   */
  manifold?: ManifoldLoadOptions;
  /**
   * Loads the script runner (P5-02, ADR-0070 §2) when `enableScripts` is first
   * called: the kernel never imports it, so whoever starts the kernel gives
   * it — the app's worker entry, the CLI. Without one, scripts are errors.
   */
  scripts?: ScriptHostLoader;
  /**
   * Makes the OpenSCAD compiler (P5-04, ADR-0071 §3), called by the first
   * `enableOpenscad()`: the app's worker loads `@extrudo/openscad/browser`
   * with a dynamic `import()`, Node passes `createNodeCompiler`. Without it,
   * `enableOpenscad()` refuses and a `.scad` import says it can't compile.
   */
  openscad?: () => ScadCompiler | Promise<ScadCompiler>;
  /**
   * Starts the kernel as an import's throwaway kernel (P6-25 S3, ADR-0144
   * decision 5): only then does `storedShapeToStep` read third-party B-rep
   * text. Set only by the import's own worker entry and by tests; a project's
   * kernel never sets it.
   */
  importKernel?: boolean;
}

/** Why a project's kernel refuses third-party B-rep text (ADR-0144 decision 5). */
const notAnImportKernel = () =>
  new KernelError(
    "This kernel doesn't read stored shapes: only an import's own kernel does (ADR-0144).",
  );

export class KernelService implements KernelApi {
  readonly #load: () => Promise<OcctModule>;
  readonly #options: KernelServiceOptions;
  #kernel: Promise<Kernel> | undefined;
  #engine: RecomputeEngine | undefined;
  #initMs = 0;
  #crashed: Error | undefined;
  /** The design's files for this session (ADR-0066 §0), by attachment ID. */
  readonly #files = new Map<AttachmentId, ImportedFile>();
  /** manifold-3d, once a design needs it (ADR-0066 §3). */
  #meshes: Promise<void> | undefined;
  /** The script runner, once a design needs it (ADR-0070 §2). */
  #scriptHost: ScriptHost | undefined;
  #scripts: Promise<void> | undefined;
  /** OpenSCAD's compiler, once a design needs it (ADR-0071 §3). */
  #openscad: Promise<ScadCompiler> | undefined;
  #compiler: ScadCompiler | undefined;
  /** Bumped by every request that stops a running clearance check. */
  #checks = 0;
  /** Bumped by `cancelSheetViews`. */
  #sheetRuns = 0;

  constructor(load: () => Promise<OcctModule>, options: KernelServiceOptions = {}) {
    this.#load = load;
    this.#options = options;
  }

  async init(): Promise<KernelInfo> {
    const kernel = await this.#ready();
    return { initMs: this.#initMs, heapBytes: kernel.stats().heapBytes };
  }

  /**
   * Font bytes for sketch text (ADR-0058 §4). The shaper (`@extrudo/sketch/
   * text`, opentype.js) loads lazily on the first font, so a worker without
   * text never parses fonts. Doesn't touch the kernel: parsing can't crash
   * the WASM, and a font may arrive before `init`.
   */
  async addFont(id: string, bytes: ArrayBuffer): Promise<void> {
    const text = await import('@extrudo/sketch/text');
    // A second call with the same ID is a no-op: the bytes never change
    // under an ID (ADR-0058 §3).
    if (!text.hasFont(id)) text.loadFont(id, new Uint8Array(bytes));
  }

  /**
   * File bytes for an `import` (P4-06, ADR-0066 §0). Kept for the session (a
   * kernel restart starts an empty one, and the app sends them again), and
   * never in the OCCT heap: the bytes are ordinary JavaScript, read by the
   * evaluator.
   */
  addFile(
    id: AttachmentId,
    bytes: ArrayBuffer,
    mediaType: string,
    fileName?: string,
  ): Promise<void> {
    // A copy in its own buffer: the transferred one may be a view into a bigger one.
    const own = new Uint8Array(bytes.byteLength);
    own.set(new Uint8Array(bytes));
    this.#files.set(id, {
      bytes: own,
      mediaType,
      // A previewed file isn't in the document yet, so the app's name is the
      // only one a message can use.
      ...(fileName !== undefined && { fileName }),
    });
    return Promise.resolve();
  }

  async enableMeshes(): Promise<void> {
    this.#meshes ??= (async () => {
      const kernel = await this.#ready();
      const manifold = await loadManifold(this.#options.manifold ?? {});
      kernel.enableMeshes(manifold);
    })();
    await this.#meshes;
  }

  async enableScripts(): Promise<void> {
    const load = this.#options.scripts;
    if (!load) throw new KernelError(NO_SCRIPT_HOST);
    this.#scripts ??= (async () => {
      this.#scriptHost = await load();
    })();
    try {
      await this.#scripts;
    } catch (error) {
      // A failed load may be tried again by the next design that needs it.
      this.#scripts = undefined;
      throw error;
    }
  }

  async runPluginCommand(request: PluginCommandRequest): Promise<PluginCommandResult> {
    try {
      await this.enableScripts();
    } catch (error) {
      return {
        ok: false,
        error: { message: error instanceof Error ? error.message : String(error) },
        log: [],
      };
    }
    const host = this.#scriptHost;
    if (!host) return { ok: false, error: { message: NO_SCRIPT_HOST }, log: [] };
    return runPluginCommand(host, this.#files.get(request.fileId as AttachmentId), request);
  }

  async enableOpenscad(): Promise<void> {
    const make = this.#options.openscad;
    if (!make) throw new Error('This kernel has no OpenSCAD compiler to load.');
    await this.enableMeshes();
    this.#openscad ??= (async () => {
      const compiler = await make();
      this.#compiler = compiler;
      return compiler;
    })();
    await this.#openscad;
  }

  async scadParameters(id: AttachmentId): Promise<ScadParametersResult> {
    const file = this.#files.get(id);
    if (!file) return { ok: false, error: 'The file is missing from this design.' };
    await this.enableOpenscad();
    const compiler = this.#compiler;
    if (!compiler) return { ok: false, error: "OpenSCAD isn't loaded in this kernel." };
    return compiler.parameters({ fileName: file.fileName ?? 'model.scad', source: file.bytes });
  }

  recompute(request: RecomputeRequest, onFeature?: ProgressListener): Promise<RecomputeResult> {
    this.#checks++;
    return this.#run(() => this.#engineOf().recompute(request, onFeature));
  }

  preview(request: PreviewRequest, onFeature?: ProgressListener): Promise<RecomputeResult> {
    return this.#run(() => this.#engineOf().preview(request, onFeature));
  }

  async endPreview(): Promise<void> {
    this.#engine?.endPreview();
  }

  reference(
    body: BodyId,
    kind: SubShapeKind,
    index: number | string,
    base = false,
  ): Promise<GeomRef | undefined> {
    return this.#run(() => this.#engineOf().reference(body, kind, index, base));
  }

  tangentChain(
    body: BodyId,
    index: number,
    base = false,
    kind: SmoothKind = 'edge',
  ): Promise<number[] | undefined> {
    return this.#run(() => this.#engineOf().tangentChain(body, index, base, kind));
  }

  smoothFaces(
    body: BodyId,
    faces: readonly number[],
    base = false,
    keepRounds = false,
  ): Promise<SmoothFaces | undefined> {
    return this.#run(() => this.#engineOf().smoothFaces(body, faces, base, keepRounds));
  }

  meshRegions(body: BodyId, tolerance: number, base = false): Promise<MeshRegions | undefined> {
    return this.#run(() => this.#engineOf().meshRegions(body, tolerance, base));
  }

  removeFacesPick(
    body: BodyId,
    faces: readonly number[],
    base = false,
  ): Promise<number[] | undefined> {
    return this.#run(() => this.#engineOf().removeFacesPick(body, faces, base));
  }

  exportMeshes(
    bodies: readonly BodyId[],
    tessellation: MeshOptions,
    onProgress?: ExportProgress,
  ): Promise<BodyExportMesh[]> {
    return this.#run(async (kernel) => {
      const held = this.#engineOf().hold(bodies);
      try {
        if (held.shapes.some((h) => h === undefined)) {
          throw new KernelError('A body to export is no longer in the model. Try again.');
        }
        const out: BodyExportMesh[] = [];
        for (const [i, id] of bodies.entries()) {
          if ((await onProgress?.(i, bodies.length)) === false) throw new ExportCancelledError();
          out.push({ id, mesh: kernel.exportMesh(held.shapes[i] as ShapeHandle, tessellation) });
          // A recompute, or the caller's cancel, gets its turn between bodies.
          if (i < bodies.length - 1) await yieldToEvents();
        }
        await onProgress?.(bodies.length, bodies.length);
        return out;
      } finally {
        held.release();
      }
    });
  }

  exportStep(bodies: readonly StepBody[]): Promise<string> {
    const { groups, of } = stepGroups(bodies);
    return this.#run((kernel) =>
      kernel.writeStep(
        bodies.map(({ id, name, color }, i) => {
          const group = of[i];
          return {
            shape: this.#bodyShape(id),
            name,
            ...(color !== undefined && { color }),
            ...(group !== undefined && { group }),
          };
        }),
        groups,
      ),
    );
  }

  storedShapeToStep(
    text: string,
    chain: readonly ShapePlacement[],
    options: StoredShapeOptions = {},
  ): Promise<StoredShapeStep> {
    if (!this.#options.importKernel) return Promise.reject(notAnImportKernel());
    return this.#run((kernel) => storedShapeToStep(kernel, text, chain, options));
  }

  measureStoredShape(text: string, chain: readonly ShapePlacement[]): Promise<StoredShapeMeasure> {
    if (!this.#options.importKernel) return Promise.reject(notAnImportKernel());
    return this.#run((kernel) => measureStoredShape(kernel, text, chain));
  }

  measureBodies(bodies: readonly BodyId[]): Promise<Record<BodyId, StoredShapeMeasure>> {
    return this.#run((kernel) => {
      // No prototype: the IDs are the caller's strings.
      const out = Object.create(null) as Record<BodyId, StoredShapeMeasure>;
      for (const id of bodies) out[id] = measureShape(kernel, this.#bodyShape(id, 'measure'));
      return out;
    });
  }

  describeStoredShape(
    text: string,
    chain: readonly ShapePlacement[],
    ask: ElementRequest,
  ): Promise<ShapeElements> {
    if (!this.#options.importKernel) return Promise.reject(notAnImportKernel());
    return this.#run((kernel) => describeStoredShape(kernel, text, chain, ask));
  }

  describeBodies(
    bodies: readonly BodyId[],
    near?: DetailNear,
  ): Promise<Record<BodyId, ShapeElements>> {
    return this.#run((kernel) => {
      // No prototype: the IDs are the caller's strings.
      const out = Object.create(null) as Record<BodyId, ShapeElements>;
      // One call, one set of caps: the bodies share them (`describeShapes`).
      const unique = [...new Set(bodies)];
      const described = describeShapes(
        kernel,
        unique.map((id) => this.#bodyShape(id, 'measure')),
        undefined,
        near,
      );
      unique.forEach((id, i) => {
        out[id] = described[i] as ShapeElements;
      });
      return out;
    });
  }

  exportScad(options: ScadExportOptions): Promise<string> {
    return this.#run(() => this.#engineOf().exportScad(options));
  }

  inspect(targets: readonly InspectTarget[]): Promise<Inspection> {
    return this.#run((kernel) =>
      inspectShapes(
        kernel,
        targets.map((target) => ({ body: this.#bodyShape(target.body, 'measure'), target })),
      ),
    );
  }

  inspectNamed(targets: readonly NamedTarget[]): Promise<Inspection> {
    return this.#run((kernel) => {
      const engine = this.#engineOf();
      return inspectShapes(
        kernel,
        targets.map((target) => {
          const { shape } = engine.namedBody(target.body);
          const index =
            target.kind === 'body' ? 0 : engine.indexOfName(target.body, target.kind, target.name);
          return { body: shape, target: { kind: target.kind, body: target.body, index } };
        }),
      );
    });
  }

  topology(body: BodyId, options: { edges?: boolean } = {}): Promise<BodyTopology> {
    return this.#run((kernel) => {
      const { shape, names, description } = this.#engineOf().namedBody(body);
      return bodyTopology(kernel, body, shape, names, description, {
        ...(options.edges && { edges: true }),
      });
    });
  }

  interference(bodies: readonly BodyId[]): Promise<Interference[]> {
    return this.#run((kernel) =>
      interferences(
        kernel,
        bodies.map((id) => ({ id, shape: this.#bodyShape(id, 'check') })),
      ),
    );
  }

  resolveJoint(joint: Joint): Promise<JointReport> {
    return this.#run(() => this.#engineOf().resolveJoint(joint));
  }

  resolveAnnotation(annotation: Annotation): Promise<AnnotationReport> {
    return this.#run(() => this.#engineOf().resolveAnnotation(annotation));
  }

  checkJoint(request: JointCheckRequest, onProgress?: CheckProgress): Promise<JointCheck> {
    const generation = ++this.#checks;
    return this.#run(async (kernel) => {
      const engine = this.#engineOf();
      const report = engine.resolveJoint(request.joint);
      const ids = [...request.moving, ...request.others];
      const held = engine.hold(ids);
      try {
        const bodies = new Map<BodyId, ShapeHandle>();
        for (const [i, id] of ids.entries()) {
          const shape = held.shapes[i];
          if (shape === undefined) {
            throw new KernelError('A body to check is no longer in the model. Try again.');
          }
          bodies.set(id, shape);
        }
        return await checkJoint(
          kernel,
          bodies,
          report,
          request,
          async () => {
            await yieldToEvents();
            return generation === this.#checks;
          },
          // Across the worker the callback is a proxy: don't wait for it.
          onProgress && ((done, of) => void Promise.resolve(onProgress(done, of)).catch(() => {})),
        );
      } finally {
        held.release();
      }
    });
  }

  async cancelCheck(): Promise<void> {
    this.#checks++;
  }

  async sheetViews(
    requests: readonly SheetViewRequest[],
    onView?: SheetViewProgress,
  ): Promise<SheetViewResult[]> {
    const run = this.#sheetRuns;
    const out: SheetViewResult[] = [];
    for (const [i, request] of requests.entries()) {
      if (run !== this.#sheetRuns) throw new SheetViewsCancelledError();
      const result = await this.#run(() => this.#engineOf().sheetView(request));
      out.push(result);
      if ((await onView?.(result, i + 1, requests.length)) === false) {
        if (i < requests.length - 1) throw new SheetViewsCancelledError();
      }
      // A recompute, or the caller's cancel, gets its turn between views.
      if (i < requests.length - 1) await yieldToEvents();
    }
    return out;
  }

  async cancelSheetViews(): Promise<void> {
    this.#sheetRuns++;
  }

  resolveSheet(sheet: Sheet): Promise<SheetAnchors> {
    return this.#run(() => this.#engineOf().resolveSheet(sheet));
  }

  sheetParts(sheet: Sheet): Promise<SheetParts> {
    return this.#run(() => this.#engineOf().sheetParts(sheet));
  }

  async debugTestPart(): Promise<TestPart> {
    return this.#run((kernel) => makeTestPart(kernel));
  }

  async debugCrash(): Promise<void> {
    await this.#run((kernel) => kernel.debugAbort());
  }

  async stats(): Promise<KernelStats> {
    return this.#run((kernel) => kernel.stats());
  }

  async heap(): Promise<HeapUsage> {
    return this.#run((kernel) => kernel.heap());
  }

  /**
   * Frees the kernel's shapes. The OCCT instance itself goes with its worker.
   * What the engine held as it went is returned, which is 0 when nothing
   * leaked (the tests' `strictLeaks` asserts the same, and the headless CLI's
   * `dispose` reports it to a script).
   */
  async dispose(): Promise<{ liveShapes: number }> {
    this.#compiler?.dispose();
    if (this.#crashed || !this.#kernel) return { liveShapes: 0 };
    this.#engine?.clear();
    const kernel = await this.#kernel;
    const { liveShapes } = kernel.stats();
    kernel.dispose();
    return { liveShapes };
  }

  /** A body of the last recompute. Only called inside #run. */
  #bodyShape(id: BodyId, purpose: 'export' | 'measure' | 'check' = 'export') {
    const shape = this.#engineOf().latestBody(id);
    if (shape === undefined) {
      throw new KernelError(`A body to ${purpose} is no longer in the model. Try again.`);
    }
    return shape;
  }

  /** Only called inside #run, once the kernel is ready. */
  #engineOf(): RecomputeEngine {
    if (!this.#engine) throw new Error('The kernel is not ready.');
    return this.#engine;
  }

  #ready(): Promise<Kernel> {
    this.#kernel ??= (async () => {
      const start = performance.now();
      const kernel = new Kernel(await this.#load());
      this.#engine = new RecomputeEngine(kernel, this.#options.features ?? kernelFeatures(), {
        ...this.#options.engine,
        files: (id) => this.#files.get(id),
        scripts: () => this.#scriptHost,
        openscad: () => this.#compiler,
      });
      this.#initMs = performance.now() - start;
      return kernel;
    })();
    return this.#kernel;
  }

  async #run<T>(task: (kernel: Kernel) => T | Promise<T>): Promise<T> {
    if (this.#crashed) throw new KernelCrashError(`The kernel stopped: ${this.#crashed.message}`);
    const kernel = await this.#ready();
    try {
      return await task(kernel);
    } catch (error) {
      if (error instanceof WebAssembly.RuntimeError) {
        this.#crashed = error;
        throw new KernelCrashError(`The kernel stopped: ${error.message}`);
      }
      throw error;
    }
  }
}
