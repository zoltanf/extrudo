/**
 * The recompute engine (architecture §5.1, ADR-0024): walks the timeline in
 * the kernel worker, evaluates each active feature or takes its result from
 * the cache, and meshes the bodies at the marker.
 *
 * A feature's cache key hashes everything its result depends on: its type,
 * ID and inputs, the values of its expressions, the keys of the features it
 * refers to and, unless it ignores bodies, the key of the body set before
 * it (an `add` feature none; a `view` or `read` feature with a view the
 * versions of the bodies its references name). An edit therefore
 * re-evaluates the edited feature and what depends on it; undo and
 * scrubbing back to an earlier value hit the cache.
 *
 * Shapes in the cache are reference-counted: a body passed on unchanged is
 * shared by the entries of every feature it passes through, and goes back to
 * the kernel when the last entry holding it is evicted.
 */

import {
  type Annotation,
  type AnnotationId,
  type AnnotationReport,
  type AttachmentId,
  type BlamedEdge,
  type BodyId,
  type EvaluateResult,
  type ExtrudoDocument,
  evaluateParameters,
  type Feature,
  type FeatureId,
  type FeatureRegistry,
  type FeatureStatus,
  GENERATED_SEPARATOR,
  type GeneratedFeatureStatus,
  type GeomRef,
  type Joint,
  type JointId,
  type JointReport,
  type ParameterEvaluation,
  type ReferenceIssue,
  referencedFeatures,
  type Sheet,
  type SheetAnchoredItem,
  type SheetAnchorReport,
  type SheetAnchors,
  type SheetItemId,
  type SheetParts,
  type SheetRefAnchor,
  type SheetSilhouetteAnchor,
  scriptOfGenerated,
  sheetBaseFrame,
  sheetItemAnchors,
  sheetViewFrame,
  valuesByName,
} from '@extrudo/core';
import type { ScadCompiler } from '@extrudo/openscad';
import type { z } from 'zod';
import { resolveAnnotation as annotationAt } from '../annotations/resolve';
import { type SmoothFaces, smoothFaces } from '../features/offset-face';
import { farOver, reachOver, touchingBodies } from '../features/operation';
import { kernelSurface, removeFacesPick } from '../features/remove-faces';
import { corners } from '../features/vec';
import type { SmoothKind, SubShapeKind } from '../history';
import { resolveJoint } from '../joints/frames';
import { type Kernel, KernelError, type MeshRegions, type ShapeHandle, type Vec3 } from '../kernel';
import type { MeshOptions } from '../mesh';
import type { ShapeDescription } from '../naming/description';
import { fingerprintOf } from '../naming/fingerprint';
import { namesOf, positionalNames, type TopoNames } from '../naming/names';
import {
  LostReferenceError,
  type ResolvedRef,
  type ResolveOptions,
  resolveRef,
} from '../naming/resolve';
import { type ScadExportOptions, writeScad } from '../scad-export/file';
import { liveScalar, scadParameters } from '../scad-export/live';
import type { ScadSource, ScadStep } from '../scad-export/versions';
import { type ScriptHost, ScriptRunError } from '../script-host';
import { faceAs, lostFeature, resolveSheetAnchor } from '../sheets/anchors';
import { exactView, quickView, type ViewBody } from '../sheets/evaluate';
import type { SkippedBody, ViewGeometry } from '../sheets/geometry';
import {
  type SheetViewRequest,
  type SheetViewResult,
  sheetListBodies,
  shownBodies,
} from '../sheets/views';
import { hashOf } from './hash';
import {
  type BodyResult,
  type EvalContext,
  type FeatureOutput,
  type ImportedFile,
  type KernelFeatureDefinition,
  MissingFileError,
  OutsideError,
  type PrepareContext,
  type PreviewRequest,
  type PreviewToolMesh,
  type ProgressListener,
  type RecomputeRequest,
  type RecomputeResult,
  STOPPED_DRAFT_MESSAGE,
  STOPPED_MESSAGE,
} from './types';

export const DEFAULT_TESSELLATION: MeshOptions = { linearDeflection: 0.05, angularDeflection: 0.3 };

/** Sheet views the engine keeps (plain data, no shapes): a few sheets' worth of views. */
export const SHEET_VIEW_CACHE = 64;

export interface EngineOptions {
  /** Cache entries kept besides those the latest recompute and preview use. Default 256. */
  maxEntries?: number;
  /**
   * The files the worker holds (P4-06, ADR-0066 §0): an `import` reads its
   * STEP or mesh file through `ctx.file`. The service keeps the map the app
   * fills with `addFile` and hands it here.
   */
  files?: (id: AttachmentId) => ImportedFile | undefined;
  /**
   * The OpenSCAD compiler, once the service has one (P5-04, ADR-0071 §3):
   * an `import` of a `.scad` file compiles it in its `prepare`.
   */
  openscad?: () => ScadCompiler | undefined;
  /**
   * Throw when an evaluator leaves shapes behind (tests). Otherwise the
   * leak is reported through `onLeak` (default: `console.warn`).
   */
  strictLeaks?: boolean;
  onLeak?(feature: Feature, shapes: number): void;
  /**
   * The script runner (P5-02, ADR-0070), once the service has one
   * (`KernelApi.enableScripts`). Without it a Script feature is an error.
   */
  scripts?: () => ScriptHost | undefined;
}

/** How many script runs the engine remembers (they hold no shapes, only features). */
const SCRIPT_RUNS = 32;

/** A script's run: the features it made, with their expression values, or its failure. */
type ScriptRun =
  | {
      ok: true;
      key: string;
      features: readonly Feature[];
      log: readonly string[];
      /** The generated features' expression inputs, evaluated with them in the document. */
      inputs: ReadonlyMap<FeatureId, ReadonlyMap<string, EvaluateResult>>;
      /** What the feature itself warned about (a plugin feature's guessed reference). */
      warnings: readonly string[];
      /** Its features see only their own bodies (an inserted design, ADR-0140 §3). */
      isolated: boolean;
    }
  | {
      ok: false;
      status: FeatureStatus;
      /** The script's own failure (a `ScriptRunError`), which the same inputs repeat. */
      answer: boolean;
    };

interface Entry {
  key: string;
  status: FeatureStatus;
  /** Absent when the feature failed. */
  output: FeatureOutput | undefined;
  /** Shapes this entry holds a reference to. */
  handles: ShapeHandle[];
  /** Set when the feature failed for a cause outside the document (`OutsideError`). */
  retry?: OutsideError['retry'];
}

/** What the walk knows about a feature it has passed. */
type Passed = { state: 'done'; entry: Entry } | { state: 'failed' } | { state: 'suppressed' };

type Channel = 'recompute' | 'preview';

/** What a definition's `prepare` resolved to, or what it threw (ADR-0071 §3). */
type Prepared = { value: unknown } | { error: unknown };

/** A `touch` evaluator's call of `ctx.reach`, or of `ctx.farthest` (no `along`; rule B). */
type Probe = { point: Vec3; along?: Vec3; ids?: readonly BodyId[] };
/** A feature's `ctx.reach` and `ctx.farthest` calls and their hash, made once (none: no hash). */
type Asked = { list: readonly Probe[]; hash: string };
const askedOf = (list: readonly Probe[]): Asked => ({
  list,
  hash: list.length === 0 ? '' : hashOf(list),
});

const EMPTY_BODIES = 'bodies:none';

/**
 * What a joint's frames resolve against (P6-05, ADR-0081 §4): the last
 * finished recompute at its marker, as a feature appended there would see it.
 */
interface AtMarker {
  doc: ExtrudoDocument;
  bodies: ReadonlyMap<BodyId, ShapeHandle>;
  outputs: ReadonlyMap<FeatureId, FeatureOutput>;
  featureName(id: FeatureId): string | undefined;
  /**
   * The features that wrote the body set, in walk order, with the bodies
   * before them (P6-09, ADR-0088 §2): what the OpenSCAD export replays.
   * References only, kept as the walk passes; nothing is computed for it.
   */
  steps: readonly ScadStep[];
  /**
   * The features whose status was an error in that recompute (a script's
   * own, not its generated ones'): a sheet anchor on their geometry is
   * detached (P6-24 S3, `lostFeature`).
   */
  failed: ReadonlySet<FeatureId>;
}

export class RecomputeEngine {
  readonly #kernel: Kernel;
  readonly #registry: FeatureRegistry<KernelFeatureDefinition>;
  readonly #options: EngineOptions;
  /** In least-recently-used order: a hit moves its entry to the end. */
  readonly #entries = new Map<string, Entry>();
  readonly #refs = new Map<ShapeHandle, number>();
  /** Version of each body shape the cache holds (see BodyResult.version). */
  readonly #versions = new Map<ShapeHandle, string>();
  /**
   * `add` keys whose evaluation read a body: those features run as `write` (ADR-0024, `add`
   * access). In least-recently-used order and at most `maxEntries` long: a key it forgets costs one
   * more `add` evaluation that falls back again, never a different result.
   */
  readonly #readsBodies = new Set<string>();
  /**
   * A `touch` feature's tool by its tool key (its inputs and upstream outputs, and the versions of
   * the bodies it is built on: rule R), the entry it came from (the tool lives as long as that
   * entry) and whether it touches a body, by the body's version.
   */
  readonly #touched = new Map<
    string,
    { entry: Entry; tool: ShapeHandle; answers: Map<string, boolean> }
  >();
  /**
   * Each body version's box, as its eight corners (ADR-0024's rule B: a version is one shape, so
   * it has one box; `reachOver` and `farOver` read the corners).
   */
  readonly #boxes = new Map<string, readonly Vec3[]>();
  /**
   * A `touch` feature's calls of `ctx.reach` and `ctx.farthest` by its tool key without them (rule
   * B): what its last evaluation with every body asked, worked out again from the boxes on a later
   * walk.
   */
  readonly #probes = new Map<string, Asked>();
  /** Which feature made each body shape, for mesh errors. */
  readonly #makers = new Map<ShapeHandle, FeatureId>();
  /** Naming table of each body shape the cache holds (ADR-0005). */
  readonly #names = new Map<ShapeHandle, TopoNames>();
  /** Descriptions of shapes the cache holds, made on first use. */
  readonly #descriptions = new Map<ShapeHandle, ShapeDescription>();
  /** The bodies at the marker of the last finished recompute (not preview). */
  #latest: ReadonlyMap<BodyId, ShapeHandle> = new Map();
  /** The bodies before the draft of the last finished preview (pinned with it). */
  #previewBase: ReadonlyMap<BodyId, ShapeHandle> = new Map();
  readonly #pinned: Record<Channel, Set<string>> = { recompute: new Set(), preview: new Set() };
  readonly #generation: Record<Channel, number> = { recompute: 0, preview: 0 };
  /** Keys used by walks still running: eviction must not free shapes they hold. */
  readonly #inFlight = new Set<Set<string>>();
  /** Recent script runs by their key (code, the document before, the parameters), oldest first. */
  readonly #runs = new Map<string, ScriptRun>();
  /** The last finished recompute at its marker, for joints (`resolveJoint`). */
  #atMarker: AtMarker | undefined;
  /** Shapes this engine gave a display mesh (`#meshAll`): their faces carry its triangulation. */
  readonly #meshed = new Set<ShapeHandle>();
  /** The tessellation of the last recompute's display meshes. */
  #tessellation: MeshOptions = DEFAULT_TESSELLATION;
  /** Sheet views by bodies, versions, frame and method, least recently used first (P6-24 S2). */
  readonly #sheetViews = new Map<string, ViewGeometry>();

  constructor(
    kernel: Kernel,
    registry: FeatureRegistry<KernelFeatureDefinition>,
    options: EngineOptions = {},
  ) {
    this.#kernel = kernel;
    this.#registry = registry;
    this.#options = options;
  }

  /** Cache entries held, and shapes they hold. */
  get size(): { entries: number; shapes: number } {
    return { entries: this.#entries.size, shapes: this.#refs.size };
  }

  /**
   * Recomputes the document up to its timeline marker. A newer call cancels
   * this one between two features; it then resolves `cancelled`.
   */
  recompute(request: RecomputeRequest, onFeature?: ProgressListener): Promise<RecomputeResult> {
    const generation = ++this.#generation.recompute;
    const { doc } = request;
    return this.#walk(
      doc,
      doc.timelineMarker,
      request,
      'recompute',
      generation,
      onFeature,
      undefined,
    );
  }

  /**
   * Evaluates the timeline before `index` and then `draft` in its place:
   * the live preview of a feature dialog. Its results stay in the cache, so
   * pressing OK with the same inputs costs nothing. A newer preview cancels
   * this one; recomputes don't.
   */
  preview(request: PreviewRequest, onFeature?: ProgressListener): Promise<RecomputeResult> {
    const generation = ++this.#generation.preview;
    const { doc, draft, index } = request;
    const features = [...doc.features.slice(0, index), draft];
    const trial: ExtrudoDocument = { ...doc, features, timelineMarker: features.length };
    return this.#walk(trial, features.length, request, 'preview', generation, onFeature, draft.id);
  }

  /** The dialog closed: cancels a running preview and lets the cache evict its results. */
  endPreview(): void {
    this.#generation.preview++;
    this.#pinned.preview = new Set();
    this.#previewBase = new Map();
  }

  /**
   * A reference to one face, edge or vertex of a body of the last finished
   * recompute (its sub-shape index as in the body's mesh), or with `base`
   * of the last preview's bodies before its draft (editing a feature): its
   * persistent name and fingerprint, ready to store in a feature's `ref`
   * input. Undefined if there is no such body or sub-shape.
   */
  reference(
    body: BodyId,
    kind: SubShapeKind,
    index: number | string,
    base = false,
  ): GeomRef | undefined {
    const shape = (base ? this.#previewBase : this.#latest).get(body);
    const names = shape === undefined ? undefined : this.#names.get(shape);
    if (shape === undefined || !names) return undefined;
    const all = namesOf(names, kind);
    // By its persistent name (a sheet view's curve, P6-24 S3), or by its index.
    const at = typeof index === 'string' ? all.indexOf(index) : index;
    const id = all[at];
    if (id === undefined) return undefined;
    const fingerprint = fingerprintOf(this.#describe(shape), names, kind, at);
    return { kind, id, fingerprint };
  }

  /**
   * A body of the last finished recompute (the bodies at the marker) with its
   * naming table and description (ADR-0171's slice 2 amendment): what measuring
   * by persistent name reads. The shape stays the cache's: don't release it. A
   * `KernelError` when the model has no such body.
   */
  namedBody(body: BodyId): { shape: ShapeHandle; names: TopoNames; description: ShapeDescription } {
    const shape = this.#latest.get(body);
    if (shape === undefined) throw new KernelError(`There is no body ${body}.`);
    const names = this.#names.get(shape) ?? { faces: [], edges: [], vertices: [] };
    return { shape, names, description: this.#describe(shape) };
  }

  /**
   * The sub-shape index of a body's face, edge or vertex by its persistent name,
   * in the body of the last finished recompute, as `reference` reads names. A
   * `KernelError` that says which when there is no such body or name.
   */
  indexOfName(body: BodyId, kind: SubShapeKind, name: string): number {
    const shape = this.#latest.get(body);
    if (shape === undefined) throw new KernelError(`There is no body ${body}.`);
    const names = this.#names.get(shape);
    const at = names ? namesOf(names, kind).indexOf(name) : -1;
    if (at < 0) throw new KernelError(`${body} has no ${kind} named ${name}.`);
    return at;
  }

  /**
   * The edges (sub-shape indices, the edge itself included) of the chain of
   * tangent-continuous edges around one edge of a body of the last finished
   * recompute, or with `base` of the last preview's base: what a fillet
   * rounds together (P3-01). With `kind` `face`, the faces that run
   * smoothly into one face, which an offset moves together (P3-08).
   * Undefined if there is no such body.
   */
  tangentChain(
    body: BodyId,
    index: number,
    base = false,
    kind: SmoothKind = 'edge',
  ): number[] | undefined {
    const shape = (base ? this.#previewBase : this.#latest).get(body);
    if (shape === undefined || index < 0 || index >= this.#kernel.count(shape, kind)) {
      return undefined;
    }
    return kind === 'face'
      ? this.#kernel.tangentFaces(shape, index)
      : this.#kernel.tangentChain(shape, index);
  }

  /**
   * The faces the Offset Face dialog picks for a click on each of `faces` of a
   * body of the last finished recompute (or with `base` of the last preview's
   * base), and the rounds next to them that keep their radius: their smooth
   * chains, which with `keepRounds` stop at fillet rounds (`smoothFaces`,
   * ADR-0051's second amendment). Undefined if there is no such body or face.
   */
  smoothFaces(
    body: BodyId,
    faces: readonly number[],
    base = false,
    keepRounds = false,
  ): SmoothFaces | undefined {
    const shape = (base ? this.#previewBase : this.#latest).get(body);
    const names = shape === undefined ? undefined : this.#names.get(shape);
    if (shape === undefined || !names) return undefined;
    const count = this.#kernel.count(shape, 'face');
    if (faces.length === 0 || faces.some((f) => f < 0 || f >= count)) return undefined;
    return smoothFaces(
      faces,
      namesOf(names, 'face'),
      (face) => this.#kernel.tangentFaces(shape, face),
      () => this.#describe(shape),
      keepRounds,
    );
  }

  /**
   * Mesh to Solid's region preview (ADR-0097 §5) of a mesh body of the last
   * finished recompute, or with `base` of the last preview's base (editing
   * the feature that replaced it): prismatic's segmentation within
   * `tolerance`, no solid built. Undefined if there is no such body; a solid
   * body throws `KernelError`.
   */
  meshRegions(body: BodyId, tolerance: number, base = false): MeshRegions | undefined {
    const shape = (base ? this.#previewBase : this.#latest).get(body);
    return shape === undefined ? undefined : this.#kernel.meshRegions(shape, tolerance);
  }

  /**
   * The faces the Remove Faces dialog and Delete take for a click on each of
   * `faces` of a body of the last finished recompute (or with `base` of the
   * last preview's base): a hole whole, a round's smooth run, else the face
   * (`removeFacesPick`, ADR-0099 §5). Undefined if there is no such body or
   * face, or the body is a mesh.
   */
  removeFacesPick(body: BodyId, faces: readonly number[], base = false): number[] | undefined {
    const shape = (base ? this.#previewBase : this.#latest).get(body);
    if (shape === undefined || this.#kernel.isMesh(shape)) return undefined;
    const count = this.#kernel.count(shape, 'face');
    if (faces.length === 0 || faces.some((f) => f < 0 || f >= count)) return undefined;
    const description = this.#describe(shape);
    return removeFacesPick(
      faces,
      description,
      kernelSurface(this.#kernel, shape, description),
      (face) => this.#kernel.tangentFaces(shape, face),
    );
  }

  /**
   * A joint's frames resolved against the last finished recompute (P6-05,
   * ADR-0081 §4): the Joint dialog's live readout. Nothing is evaluated or
   * cached; `inactive` with no recompute yet.
   */
  resolveJoint(joint: Joint): JointReport {
    const at = this.#atMarker;
    if (!at) return { status: 'inactive', message: 'The model is still being computed.' };
    return this.#joint(joint, at);
  }

  /**
   * Where an annotation is against the last finished recompute (P6-23,
   * ADR-0126 §4): what the agent tools read to store a reference with its
   * fingerprint. Nothing is evaluated or cached; `detached` with no recompute yet.
   */
  resolveAnnotation(annotation: Annotation): AnnotationReport {
    const at = this.#atMarker;
    if (!at) return { id: annotation.id, status: 'detached' };
    return this.#annotation(annotation, at);
  }

  /**
   * A sheet's anchors (`sheetItemAnchors`: dimensions, leader notes, centre
   * marks and lines, balloons) against the bodies at the marker of the last finished
   * recompute (P6-24 S3 and S4, ADR-0143's S3 and S4 amendments), resolved
   * like an annotation's (`ok`, `moved`, `detached`), each with the 3D
   * geometry it stands for, except that an anchor on a deleted, suppressed
   * or failed feature is `detached` with no search (`lostFeature`).
   * Nothing is evaluated or cached, and nothing throws for a lost anchor:
   * everything is `detached` before the first recompute.
   */
  resolveSheet(sheet: Sheet): SheetAnchors {
    const at = this.#atMarker;
    const out: SheetAnchors = {};
    for (const item of sheet.items) {
      const anchors = sheetItemAnchors(item);
      if (anchors.length === 0 || !('view' in item)) continue;
      const kind = item.kind as SheetAnchoredItem['kind'];
      const frame = sheetViewFrame(sheet, item.view);
      out[item.id] = anchors.map((anchor): SheetAnchorReport => {
        if ('free' in anchor) return { status: 'ok' };
        if (!at) return { status: 'detached' };
        // An item is never worth a failed call: whatever goes wrong
        // resolving an anchor leaves it detached, and the rest stand.
        try {
          return this.#sheetAnchor(item.id, kind, anchor, frame, at);
        } catch {
          return { status: 'detached' };
        }
      });
    }
    return out;
  }

  /**
   * What a sheet's parts lists need of the bodies at the marker of the last
   * finished recompute (P6-24 S5, ADR-0143's S5 amendment): per list, its
   * view's bodies in order (`sheetListBodies`), and each one's volume and
   * tight box, as Print Info measures them (`Kernel.properties`). A body
   * whose measure fails has none (its row has no size). Nothing is
   * evaluated or cached; empty before the first recompute.
   */
  sheetParts(sheet: Sheet): SheetParts {
    const out: SheetParts = { lists: {}, bodies: {} };
    const at = this.#atMarker;
    if (!at) return out;
    const live = new Set(this.#latest.keys());
    for (const item of sheet.items) {
      if (item.kind !== 'partsList') continue;
      const ids = sheetListBodies(at.doc, sheet, item.view, live);
      out.lists[item.id] = ids;
      for (const id of ids) {
        const shape = this.#latest.get(id);
        if (!shape || id in out.bodies) continue;
        try {
          // `properties`: its volume is 0 for a shape without a solid, as Print Info reports it.
          const { volume, bbox } = this.#kernel.properties(shape);
          out.bodies[id] = { volume, box: { min: [...bbox.min], max: [...bbox.max] } };
        } catch (error) {
          if (!(error instanceof KernelError)) throw error;
        }
      }
    }
    return out;
  }

  #sheetAnchor(
    id: SheetItemId,
    kind: SheetAnchoredItem['kind'],
    anchor: SheetRefAnchor | SheetSilhouetteAnchor,
    frame: ReturnType<typeof sheetViewFrame>,
    at: AtMarker,
  ): SheetAnchorReport {
    const { doc } = at;
    const feature: Feature = {
      id: id as unknown as FeatureId,
      type: 'annotation',
      name: 'Sheet item',
      suppressed: false,
      inputs: { anchor: { kind: 'ref', refs: [anchor.ref] } },
    };
    // On geometry of a feature the marker has rolled back: nothing there yet.
    const ids = new Set<string>(doc.features.map((f) => f.id));
    const position = new Map<string, number>(doc.features.map((f, i) => [f.id, i]));
    const rolledBack = referencedFeatures(feature, ids).some(
      (fid) => (position.get(fid) ?? 0) >= doc.timelineMarker,
    );
    if (rolledBack) return { status: 'detached' };
    // On geometry of a deleted, suppressed or failed feature: detached, never
    // a closest match (the owner, 2026-11-11; annotations still look for one).
    const lost = lostFeature(anchor.ref, doc.features, kind, at.failed);
    if (lost) return lost;
    const { names, resolve } = this.#references(feature, at.bodies);
    return resolveSheetAnchor(
      { kernel: this.#kernel, describe: (shape) => this.#describe(shape), names, resolve },
      anchor,
      frame,
      faceAs(kind),
    );
  }

  /**
   * One sheet view of the bodies at the marker of the last finished
   * recompute (P6-24 S2, ADR-0143's S2 amendment): its 2D lines, exact
   * (`hlrSpans`) or with `quick` the polygonal placeholder. Cached by the
   * bodies' versions, the frame and the method; scale and position aren't in
   * the key (the app applies them), and every kind of line comes back, so
   * the style and the tangent-edge switch are the app's filters too. A mesh
   * body or one the model no longer has is skipped (`partial`), never an
   * error. One synchronous kernel run: nothing interrupts it.
   */
  sheetView(request: SheetViewRequest): SheetViewResult {
    const at = this.#atMarker;
    if (!at) return { id: request.id, error: 'The model is still being computed.' };
    let frame: ReturnType<typeof sheetBaseFrame>;
    try {
      frame = sheetBaseFrame(request.direction, request.up);
    } catch (error) {
      return { id: request.id, error: error instanceof Error ? error.message : String(error) };
    }
    const ids = request.bodies
      ? [...new Set(request.bodies)].sort()
      : shownBodies(at.doc, this.#latest.keys());
    const bodies: ViewBody[] = [];
    const skipped: SkippedBody[] = [];
    const versions: Record<BodyId, string> = {};
    for (const id of ids) {
      const shape = this.#latest.get(id);
      if (shape === undefined) skipped.push({ body: id, reason: 'missing' });
      else if (this.#kernel.isMesh(shape)) skipped.push({ body: id, reason: 'mesh' });
      else {
        const names = this.#names.get(shape);
        bodies.push({ id, shape, ...(names && { names }) });
        versions[id] = this.#versions.get(shape) ?? hashOf('shape', shape);
      }
    }
    const keyOf = (quick: boolean) =>
      hashOf('sheet-view', quick, frame.direction, frame.up, versions, skipped);
    const exactKey = keyOf(false);
    const key = request.quick ? keyOf(true) : exactKey;
    // A quick request takes the exact lines when they are there.
    for (const k of request.quick ? [exactKey, key] : [key]) {
      const hit = this.#sheetViews.get(k);
      if (!hit) continue;
      this.#sheetViews.delete(k);
      this.#sheetViews.set(k, hit);
      return { id: request.id, geometry: hit, versions, ms: 0 };
    }
    const start = performance.now();
    let geometry: ViewGeometry;
    try {
      if (request.quick) {
        // hlrPolySpans meshes a face that has no triangulation and leaves that
        // mesh on it, which the display mesh would then keep (finer or coarser
        // than asked): give such a body its display mesh first.
        for (const body of bodies) {
          if (this.#meshed.has(body.shape)) continue;
          this.#kernel.mesh(body.shape, this.#tessellation);
          this.#meshed.add(body.shape);
        }
        geometry = quickView(
          this.#kernel,
          bodies,
          frame,
          this.#tessellation.linearDeflection,
          skipped,
        );
      } else {
        geometry = exactView(this.#kernel, bodies, frame, skipped);
      }
    } catch (error) {
      if (!(error instanceof KernelError)) throw error;
      return { id: request.id, error: error.message };
    }
    const ms = performance.now() - start;
    this.#sheetViews.set(key, geometry);
    while (this.#sheetViews.size > SHEET_VIEW_CACHE) {
      const oldest = this.#sheetViews.keys().next().value;
      if (oldest === undefined) break;
      this.#sheetViews.delete(oldest);
    }
    return { id: request.id, geometry, versions, ms };
  }

  /**
   * Bodies of the last finished recompute as an OpenSCAD file (P6-09,
   * ADR-0088): the timeline replayed as body versions through the features'
   * `csg` hooks, polyhedra where they can't follow. Synchronous, so the
   * shapes it reads stay the cache's throughout; nothing is cached. Scalars
   * are live over the marker's parameters (`liveScalar`) unless `scalar`
   * (tests) says otherwise.
   */
  exportScad(options: ScadExportOptions, scalar?: ScadSource['scalar']): string {
    const at = this.#atMarker;
    if (!at) throw new KernelError('The model is still being computed. Try again.');
    const parameters = scadParameters(at.doc);
    return writeScad(
      {
        kernel: this.#kernel,
        steps: at.steps,
        bodies: at.bodies,
        resolver: (feature, bodies) => this.#references(feature, bodies).resolve,
        output: (id) => at.outputs.get(id),
        describe: (shape) => this.#describe(shape),
        featureName: at.featureName,
        bodyName: (id) => at.doc.bodies[id]?.name,
        scalar: scalar ?? liveScalar(parameters),
        parameters,
      },
      options,
    );
  }

  /**
   * The shape of a body of the last finished recompute (what the model
   * store shows), for export. It stays the cache's: don't release it.
   */
  latestBody(body: BodyId): ShapeHandle | undefined {
    return this.#latest.get(body);
  }

  /**
   * Holds the shapes of bodies of the last finished recompute until
   * `release` (P3-13): work that yields between kernel calls (a chunked
   * export) keeps them even if a recompute meanwhile drops them from the
   * cache. Undefined for a body that isn't in the model.
   */
  hold(bodies: readonly BodyId[]): { shapes: (ShapeHandle | undefined)[]; release(): void } {
    const shapes = bodies.map((id) => this.#latest.get(id));
    const held = shapes.filter((h): h is ShapeHandle => h !== undefined);
    for (const h of held) this.#refs.set(h, (this.#refs.get(h) ?? 0) + 1);
    let released = false;
    return {
      shapes,
      release: () => {
        if (released) return;
        released = true;
        for (const h of held) this.#unref(h);
      },
    };
  }

  /** Empties the cache and gives every shape back to the kernel. */
  clear(): void {
    for (const entry of this.#entries.values()) this.#drop(entry);
    this.#entries.clear();
    this.#readsBodies.clear();
    this.#touched.clear();
    this.#boxes.clear();
    this.#probes.clear();
    this.#runs.clear();
    this.#latest = new Map();
    this.#atMarker = undefined;
    this.#sheetViews.clear();
    this.#previewBase = new Map();
    this.#pinned.recompute.clear();
    this.#pinned.preview.clear();
  }

  async #walk(
    doc: ExtrudoDocument,
    end: number,
    request: RecomputeRequest,
    channel: Channel,
    generation: number,
    onFeature: ProgressListener | undefined,
    draft: FeatureId | undefined,
  ): Promise<RecomputeResult> {
    const used = new Set<string>();
    this.#inFlight.add(used);
    try {
      return await this.#run(doc, end, request, channel, generation, onFeature, used, draft);
    } finally {
      this.#inFlight.delete(used);
    }
  }

  async #run(
    doc: ExtrudoDocument,
    end: number,
    request: RecomputeRequest,
    channel: Channel,
    generation: number,
    onFeature: ProgressListener | undefined,
    used: Set<string>,
    draft: FeatureId | undefined,
  ): Promise<RecomputeResult> {
    const start = performance.now();
    const cancelled = () => this.#generation[channel] !== generation;
    const parameters = evaluateParameters(doc);
    const crashed = new Set(request.crashed ?? []);
    const stopped = new Set(request.stopped ?? []);
    // Where each feature stands in the timeline: a stored one at its index, a
    // feature a script made (P5-02) at a fraction past its script's.
    const index = new Map<FeatureId, number>(doc.features.map((f, i) => [f.id, i]));
    const byId = new Map<FeatureId, Feature>(doc.features.map((f) => [f.id, f]));
    const inputValues = new Map<FeatureId, ReadonlyMap<string, EvaluateResult>>(parameters.inputs);
    /** Features scripts made, and the script that made each (ADR-0070 §1). */
    const madeBy = new Map<FeatureId, FeatureId>();
    /** Each script that ran, and what it made. */
    const scriptRuns = new Map<
      FeatureId,
      { features: readonly Feature[]; log: readonly string[]; warnings: readonly string[] }
    >();
    const passed = new Map<FeatureId, Passed>();
    const features: Record<FeatureId, FeatureStatus> = {};
    const reports: Record<FeatureId, unknown> = {};
    const evaluated: FeatureId[] = [];
    const viewed: FeatureId[] = [];
    let reused = 0;
    let bodies: ReadonlyMap<BodyId, ShapeHandle> = new Map();
    let bodiesKey = EMPTY_BODIES;
    // Where each piece came from (P6-05, ADR-0081 §2), collected from every
    // feature's output as the walk passes it; never pruned within a walk.
    const origins = new Map<BodyId, BodyId>();
    const steps: ScadStep[] = [];

    /** The bodies before the draft (previews). */
    let base: ReadonlyMap<BodyId, ShapeHandle> | undefined;
    /**
     * Isolated expansions (an inserted design, ADR-0140 §3) by owner: the key of
     * the last body set their own features made, which their cache keys use in
     * place of the whole design's.
     */
    const scopes = new Map<FeatureId, string>();

    // What a script makes joins the walk right after it (`expand`).
    const queue = doc.features.slice(0, end);
    for (let at = 0; at < queue.length; at++) {
      const feature = queue[at] as Feature;
      const script = madeBy.get(feature.id);
      if (feature.id === draft) base = bodies;
      if (feature.suppressed) {
        passed.set(feature.id, { state: 'suppressed' });
        continue;
      }
      const fail = (message: string) => {
        features[feature.id] = { status: 'error', message };
        passed.set(feature.id, { state: 'failed' });
      };
      if (stopped.has(feature.id) && !script) {
        fail(feature.id === draft ? STOPPED_DRAFT_MESSAGE : STOPPED_MESSAGE);
        continue;
      }
      if (crashed.has(feature.id) && !script) {
        fail('The kernel stopped while computing this feature. Change it to try again.');
        continue;
      }
      const definition = this.#registry.get(feature.type);
      if (!definition) {
        fail(`This version of Extrudo can't compute ${typeLabel(feature.type)} features.`);
        continue;
      }
      let parsed = definition.inputsSchema.safeParse(feature.inputs);
      // Input names this version doesn't know (a newer Extrudo added them, P3-13) are left out.
      const ignored = unknownInputs(parsed);
      if (ignored.length > 0) {
        const known = Object.entries(feature.inputs).filter(([name]) => !ignored.includes(name));
        parsed = definition.inputsSchema.safeParse(Object.fromEntries(known));
      }
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        fail(`Invalid inputs: ${issue?.path.join('.') || 'inputs'} ${issue?.message ?? ''}`.trim());
        continue;
      }
      const values = expressionValues(inputValues.get(feature.id));
      if (typeof values === 'string') {
        fail(values);
        continue;
      }
      const dependencies = featureDependencies(feature, index);
      const problem = dependencyProblem(dependencies, passed, index, byId, index.get(feature.id));
      if (problem) {
        fail(problem);
        continue;
      }
      const upstream = dependencies.map((id) => (passed.get(id) as { entry: Entry }).entry);
      const access = definition.bodyAccess?.(parsed.data) ?? 'write';

      // A script (P5-02): its run gives the features to walk next.
      if (definition.expand) {
        if (script) {
          fail("A script can't add a script.");
          continue;
        }
        const run = this.#expand(
          definition,
          feature,
          parsed.data,
          doc,
          parameters,
          values,
          bodies,
          () => {
            // A trap in the runner's own WASM ends the worker like an OCCT one;
            // the app then holds the script as the feature that crashed it.
            onFeature?.(feature.id);
            evaluated.push(feature.id);
          },
        );
        if (!run.ok) {
          features[feature.id] = run.status;
          passed.set(feature.id, { state: 'failed' });
          continue;
        }
        const own = index.get(feature.id) ?? at;
        const clash = run.features.find((f) => index.has(f.id));
        if (clash) {
          fail(`The script made a feature with the ID ${clash.id}, which another feature has.`);
          continue;
        }
        run.features.forEach((made, k) => {
          index.set(made.id, own + (k + 1) / (run.features.length + 1));
          byId.set(made.id, made);
          madeBy.set(made.id, feature.id);
        });
        for (const [id, values] of run.inputs) inputValues.set(id, values);
        if (run.isolated) scopes.set(feature.id, EMPTY_BODIES);
        queue.splice(at + 1, 0, ...run.features);
        scriptRuns.set(feature.id, run);
        // Its own status comes from its features' once they are walked (below).
        const status: FeatureStatus = { status: 'ok' };
        features[feature.id] = status;
        passed.set(feature.id, {
          state: 'done',
          entry: { key: run.key, status, output: {}, handles: [] },
        });
        continue;
      }
      // A feature of an isolated expansion (ADR-0140 §3) sees only the bodies
      // its own expansion made, and its key holds their key, not the design's.
      const scope = script === undefined ? undefined : scopes.get(script);
      // No font and no file in the key: their bytes never change under their
      // IDs (content-addressed, ADR-0061 §1), and the worker has every one
      // before the recompute or preview that needs it (ADR-0058 §4, ADR-0066 §0).
      const keyOf = (bodyPart: string | null) =>
        hashOf(
          feature.type,
          feature.id,
          feature.inputs,
          values,
          upstream.map((e) => e.key),
          bodyPart,
        );
      // A feature that only adds bodies (ADR-0024's amendment on `add` access) sees none and keys
      // none; not inside an isolated expansion (its merge moves the expansion's bodies), not when
      // a body with its own ID prefix exists (its IDs would clash), and not once its evaluation
      // has read a body.
      const addKey = access === 'add' ? keyOf('add') : undefined;
      let adds =
        addKey !== undefined &&
        scope === undefined &&
        !this.#readBodies(addKey) &&
        !hasOwnBodies(bodies, feature.id);
      // A feature that reads only the bodies its references name (ADR-0024's amendment on `view`
      // access) sees those and keys their versions; `write` when the view can't be worked out
      // (`#viewOf`), inside an isolated expansion, and once its evaluation looked outside it. A
      // `read` feature too (its amendment on `read` features): it changes no body, so it keys
      // the bodies its references name, or every body before it as `read` did.
      // A feature that changes only the bodies its tool touches (`touch`, the amendment on
      // operations) sees those and keys their versions, once a walk has shown its tool: the
      // bodies are asked again against that tool (`#touching`).
      // Not while a body before it has no version (a shape another output holds): no key could
      // name it, so the feature keeps today's key, and its cache hit.
      // The bodies its references name are in its view too: the ones it picks (a picked join asks
      // every body which it touches) and the ones its tool is built on, whose versions are in the
      // tool's key (rule R: a tool kept only while they are unchanged). A reference the view can't
      // carry, or one no body has by its exact name, keeps today's key, as for `view`.
      const named = access === 'touch' ? this.#named(feature, bodies) : undefined;
      const picked = named ? [...named.ids] : [];
      const built = named && this.#viewOfIds(bodies, named.built);
      const bare =
        named &&
        built &&
        scope === undefined &&
        !hasOwnBodies(bodies, feature.id) &&
        [...bodies.values()].every((shape) => this.#versions.has(shape))
          ? keyOf(hashOf('touch', built.versions))
          : undefined;
      // Rule B: what the tool took from the bodies' boxes (its calls of `ctx.reach` and their
      // answers, from the boxes now) is in its key and its view's, so a tool is kept only while
      // that is the same. The calls are its last evaluation's with every body.
      let probes = (bare !== undefined && this.#probes.get(bare)) || askedOf([]);
      let reached: (number | null)[] = [];
      if (probes.list.length > 0) {
        // A box for a new version is this feature's kernel work: reported first, so a Stop or a
        // crash names it. A failure keeps no calls: the evaluation with every body asks again and
        // fails there as a cleared engine's would.
        onFeature?.(script ?? feature.id);
        try {
          reached = probes.list.map((probe) => this.#reach(bodies, probe) ?? null);
        } catch (error) {
          if (error instanceof WebAssembly.RuntimeError) throw error;
          probes = askedOf([]);
        }
      }
      // The calls by their hash, made once when they were kept; the answers as worked out now.
      const reachPart = (asked: Asked, got: readonly (number | null)[]) =>
        asked.list.length === 0 ? [] : [asked.hash, got];
      const toolKeyOf = (asked: Asked, got: readonly (number | null)[]) =>
        bare &&
        (asked.list.length
          ? keyOf(hashOf('touch', built?.versions, ...reachPart(asked, got)))
          : bare);
      let toolKey = toolKeyOf(probes, reached);
      const recorded: Probe[] = [];
      let calls: Asked | undefined;
      const madeCalls = () => (calls ??= askedOf(recorded));
      const answers: (number | null)[] = [];
      const ask = (probe: Probe) => {
        const answer = this.#reach(bodies, probe);
        recorded.push(probe);
        answers.push(answer ?? null);
        return answer;
      };
      const reach =
        bare === undefined
          ? undefined
          : (point: Vec3, along: Vec3, ids?: readonly BodyId[]) =>
              ask({ point: [...point], along: [...along], ...(ids && { ids: [...ids] }) });
      const farthest = bare === undefined ? undefined : (point: Vec3) => ask({ point: [...point] });
      const memo = toolKey === undefined ? undefined : this.#touched.get(toolKey);
      let looked =
        (access === 'view' || access === 'read') && scope === undefined
          ? this.#viewOf(feature, bodies)
          : undefined;
      if (toolKey !== undefined && memo && this.#entries.get(memo.entry.key) === memo.entry) {
        // Asking the bodies again is this feature's kernel work: reported first, so a Stop or a
        // crash names it (ADR-0155). An ask that fails keeps no tool: the feature is evaluated
        // with every body, as at first, and fails there as a cleared engine's would.
        onFeature?.(script ?? feature.id);
        try {
          looked = this.#touching(bodies, memo, picked);
        } catch (error) {
          if (error instanceof WebAssembly.RuntimeError) throw error;
          this.#touched.delete(toolKey);
        }
      }
      const viewKey =
        looked && keyOf(hashOf('view', looked.versions, ...reachPart(probes, reached)));
      // Not when a body has the feature's own ID prefix: its fresh IDs (`<feature>:<n>`) are
      // picked among the bodies it sees, so they could meet one outside the view (as for `add`).
      let view =
        looked &&
        viewKey !== undefined &&
        !this.#readBodies(viewKey) &&
        !hasOwnBodies(bodies, feature.id)
          ? looked.bodies
          : undefined;
      const seen = adds
        ? new NoBodies()
        : (view ?? (scope === undefined ? bodies : ownBodies(bodies, script as FeatureId)));
      let key =
        adds && addKey !== undefined
          ? addKey
          : view && viewKey !== undefined
            ? viewKey
            : keyOf(access === 'none' ? null : (scope ?? bodiesKey));

      let entry = this.#entries.get(key);
      if (!entry) {
        await yieldToEvents();
        if (cancelled()) return { status: 'cancelled' };
        // Another walk (a preview, say) may have computed it meanwhile.
        entry = this.#entries.get(key);
      }
      // Work outside the kernel's thread first (ADR-0071 §3: an OpenSCAD
      // compile), awaited like the yield above and checked the same way.
      let prepared: Prepared | undefined;
      if (!entry && definition.prepare) {
        onFeature?.(script ?? feature.id);
        prepared = await this.#prepare(definition, feature, parsed.data, values, doc);
        if (cancelled()) return { status: 'cancelled' };
        entry = this.#entries.get(key);
      }
      // A cache hit: counted, and moved to the most recently used end.
      const hit = (found: Entry): Entry => {
        reused++;
        this.#entries.delete(found.key);
        this.#entries.set(found.key, found);
        return found;
      };
      const outputs = new Map(dependencies.map((id, i) => [id, upstream[i]?.output]));
      // Whether this walk evaluated it (a cache hit's entry may be another walk's too), and whether
      // a `touch` feature's evaluation asked every body.
      let made = false;
      let whole = false;
      let asked = false;
      // Whether the result of an evaluation with every body, keyed again, was in the cache already
      // (`#evaluate` hands back that entry): not this walk's to drop.
      let there = false;
      if (entry) {
        hit(entry);
      } else {
        // A crash in a script's feature is the script's (the app keys crashes by stored features).
        if (!prepared) onFeature?.(script ?? feature.id);
        whole = toolKey !== undefined && !view;
        entry = this.#evaluate(
          definition,
          feature,
          parsed.data,
          values,
          seen,
          outputs,
          key,
          (id) => byId.get(id)?.name,
          doc,
          prepared,
          // A `touch` feature evaluated with every body: keyed by the bodies it touched, as if
          // with a view of them, its result cut down to those and the new ones.
          toolKey !== undefined && !view
            ? (output) => {
                const touched =
                  output.touched &&
                  this.#viewOfIds(bodies, new Set([...output.touched.bodies, ...picked]));
                const viewed =
                  touched &&
                  keyOf(hashOf('view', touched.versions, ...reachPart(madeCalls(), answers)));
                if (!touched || !viewed || this.#readBodies(viewed) || !output.bodies) return;
                view = touched.bodies;
                asked = true;
                there = this.#entries.has(viewed);
                const kept = [...output.bodies].filter(
                  ([id]) => view?.holds(id) || !bodies.has(id),
                );
                return { key: viewed, bodies: new Map(kept) };
              }
            : undefined,
          // With a kept tool: the answers it was asked, by the bodies' versions.
          toolKey !== undefined && view && memo
            ? (id) => {
                const shape = bodies.get(id);
                const version = shape && this.#versions.get(shape);
                return version === undefined ? undefined : memo.answers.get(version);
              }
            : undefined,
          reach,
          farthest,
        );
        // What an evaluation with every body asked of the boxes keys its tool from now on.
        if (whole) {
          [probes, reached] = [madeCalls(), answers];
          toolKey = toolKeyOf(probes, reached);
        }
        evaluated.push(feature.id);
        made = !there;
        key = entry.key;
      }
      if (toolKey !== undefined && view && entry.output?.touched) {
        // The tool and the answers so far; an evaluation with every body asked every body.
        const kept = memo?.answers ?? new Map<string, boolean>();
        const hit = new Set(entry.output.touched.bodies);
        for (const [id, shape] of asked ? bodies : []) {
          const version = this.#versions.get(shape);
          if (version !== undefined) kept.set(version, hit.has(id));
        }
        this.#touched.delete(toolKey);
        this.#touched.set(toolKey, { entry, tool: entry.output.touched.tool, answers: kept });
        for (const old of this.#touched.keys()) {
          if (this.#touched.size <= (this.#options.maxEntries ?? 256)) break;
          this.#touched.delete(old);
        }
        // Its calls, used again as its tool is: kept as long (empty, none kept).
        this.#probes.delete(bare as string);
        if (probes.list.length > 0) this.#probes.set(bare as string, probes);
        for (const old of this.#probes.keys()) {
          if (this.#probes.size <= (this.#options.maxEntries ?? 256)) break;
          this.#probes.delete(old);
        }
      }
      // A view's result that `mergeInPlace` can't take (`fitsView`: a property of the result for
      // any evaluator that keeps the rules), or whose new bodies' places under `write` depend on
      // the bodies outside the view (`placedAsWrite`: decided again at each walk).
      const misfit =
        view !== undefined &&
        entry.output?.bodies !== undefined &&
        !fitsView(bodies, view, entry.output);
      const unplaced =
        view !== undefined &&
        !misfit &&
        entry.output?.bodies !== undefined &&
        !placedAsWrite(bodies, view, entry.output, (h) => this.#kernel.isMesh(h));
      // An evaluation in a `touch` view that asked the boxes other than its key says (rule B's
      // induction, checked): as a result that doesn't fit its view.
      const strayed =
        bare !== undefined &&
        made &&
        !whole &&
        view !== undefined &&
        (madeCalls().hash !== probes.hash || hashOf(answers) !== hashOf(reached));
      const wrong =
        ((seen instanceof NoBodies || seen instanceof BodyView) &&
          (seen.read || entry.retry === 'bodies')) ||
        misfit ||
        strayed;
      if (wrong || unplaced) {
        // It read a body after all: its `add` or `view` answer (or a `read` feature's view) was
        // wrong for these inputs, or a view's result doesn't fit its view. Its result goes, and it
        // runs as `write` (`read` keyed by every body), now and whenever the same key comes again
        // while `#readsBodies` holds it. So does an error to try again once the bodies before it
        // change, as main's `write` key did. A result that only can't be placed here stays cached
        // under its view key, for a walk where it can be, and runs as `write` this walk.
        if (wrong) {
          this.#readsBodies.add(key);
          const max = this.#options.maxEntries ?? 256;
          for (const old of this.#readsBodies) {
            if (this.#readsBodies.size <= max) break;
            this.#readsBodies.delete(old);
          }
        }
        if (made && wrong) {
          // Made by this walk; a result from the cache stays for the walks that still use it.
          this.#entries.delete(key);
          this.#drop(entry);
        }
        const writeKey = keyOf(bodiesKey);
        const cached = this.#entries.get(writeKey);
        if (cached) {
          // Evaluated as `write` by another walk meanwhile (a preview), or before this key was
          // forgotten.
          entry = hit(cached);
        } else {
          entry = this.#evaluate(
            definition,
            feature,
            parsed.data,
            values,
            bodies,
            outputs,
            writeKey,
            (id) => byId.get(id)?.name,
            doc,
            prepared,
          );
          evaluated.push(feature.id);
        }
        adds = false;
        view = undefined;
        key = entry.key;
      }
      if (view) viewed.push(feature.id);
      used.add(key);
      features[feature.id] = ignored.length > 0 ? withIgnored(entry.status, ignored) : entry.status;
      if (!entry.output) {
        passed.set(feature.id, { state: 'failed' });
        continue;
      }
      passed.set(feature.id, { state: 'done', entry });
      if (entry.output.origins) {
        for (const [piece, source] of entry.output.origins) origins.set(piece, source);
      }
      if (entry.output.report !== undefined) reports[feature.id] = entry.output.report;
      if (access !== 'none' && access !== 'read' && entry.output.bodies) {
        // An isolated feature's result replaces only the bodies it saw; an `add` result goes
        // after the bodies before it; a `view` result (a `touch` one too) takes its bodies' places.
        const after = adds
          ? mergeBodies(bodies, new Map(), entry.output.bodies)
          : view
            ? mergeInPlace(bodies, view, entry.output.bodies, entry.output.origins)
            : scope === undefined
              ? entry.output.bodies
              : mergeBodies(bodies, seen, entry.output.bodies);
        if (channel === 'recompute') {
          steps.push({
            feature,
            definition,
            inputs: parsed.data,
            values,
            before: bodies,
            after,
            output: entry.output,
            ...(script !== undefined && { script }),
          });
        }
        bodies = after;
        if (adds) {
          // Every later feature that reads bodies keys the set with this one in it.
          bodiesKey = hashOf('add', bodiesKey, key);
        } else if (view) {
          bodiesKey = hashOf('view', bodiesKey, key);
        } else if (scope === undefined) {
          bodiesKey = key;
        } else {
          scopes.set(script as FeatureId, key);
          bodiesKey = hashOf('isolated', bodiesKey, key);
        }
      }
    }

    if (cancelled()) return { status: 'cancelled' };
    // No feature runs from here on (ADR-0155: nothing left to stop).
    onFeature?.(undefined);
    for (const [id, run] of scriptRuns) features[id] = scriptStatus(run, features);
    this.#pinned[channel] = new Set(used);
    let joints: Record<JointId, JointReport> | undefined;
    let annotations: Record<AnnotationId, AnnotationReport> | undefined;
    if (channel === 'recompute') {
      this.#latest = bodies;
      this.#tessellation = request.tessellation ?? DEFAULT_TESSELLATION;
      // The joint pass (ADR-0081 §4): every unsuppressed joint's frames at the
      // marker. Not cached and in no key, so editing a joint recomputes nothing.
      const outputs = new Map<FeatureId, FeatureOutput>();
      for (const [id, p] of passed) {
        if (p.state === 'done' && p.entry.output) outputs.set(id, p.entry.output);
      }
      const failed = new Set<FeatureId>();
      for (const [id, status] of Object.entries(features) as [FeatureId, FeatureStatus][]) {
        if (status.status === 'error') failed.add(id);
      }
      this.#atMarker = {
        doc,
        bodies,
        outputs,
        featureName: (id) => byId.get(id)?.name,
        steps,
        failed,
      };
      joints = {};
      for (const joint of doc.joints ?? []) {
        if (!joint.suppressed) joints[joint.id] = this.#joint(joint, this.#atMarker);
      }
      // The annotation pass (ADR-0126 §4), in no key either: an edit recomputes nothing.
      annotations = {};
      for (const annotation of doc.annotations ?? []) {
        if (annotation.anchor.kind !== 'model') continue;
        annotations[annotation.id] = this.#annotation(annotation, this.#atMarker);
      }
    }
    if (channel === 'preview') this.#previewBase = base ?? new Map();
    const results = this.#meshAll(bodies, request, features, madeBy);
    const tools = draft === undefined ? undefined : this.#toolMeshes(passed.get(draft), request);
    const wantsBase = channel === 'preview' && (request as PreviewRequest).base === true;
    const baseResults = wantsBase
      ? this.#meshAll(base ?? new Map(), request, features, madeBy)
      : undefined;
    // A script's features are the script's: their statuses are in its own.
    for (const id of madeBy.keys()) delete features[id];
    this.#evict();
    return {
      status: 'done',
      features,
      bodies: results,
      origins: Object.fromEntries(origins) as Record<BodyId, BodyId>,
      ...(joints && { joints }),
      ...(annotations && { annotations }),
      reports,
      ...(tools && { tools }),
      ...(baseResults && { base: baseResults }),
      stats: {
        evaluated,
        reused,
        viewed,
        ms: performance.now() - start,
        liveShapes: this.#kernel.stats().liveShapes,
      },
    };
  }

  /** Meshes of bodies, left out where the caller `have`s their version. */
  #meshAll(
    bodies: ReadonlyMap<BodyId, ShapeHandle>,
    request: RecomputeRequest,
    features: Record<FeatureId, FeatureStatus>,
    madeBy: ReadonlyMap<FeatureId, FeatureId>,
  ): BodyResult[] {
    const results: BodyResult[] = [];
    for (const [id, shape] of bodies) {
      const version = this.#versions.get(shape) ?? hashOf('shape', shape);
      if (request.have?.[id] === version) {
        results.push({ id, version });
        continue;
      }
      try {
        const mesh = this.#kernel.mesh(shape, request.tessellation ?? DEFAULT_TESSELLATION);
        this.#meshed.add(shape);
        const names = this.#names.get(shape);
        if (names) {
          mesh.faceIds = [...names.faces];
          mesh.edgeIds = [...names.edges];
          mesh.vertexIds = [...names.vertices];
        }
        results.push({ id, version, mesh });
      } catch (error) {
        if (!(error instanceof KernelError)) throw error;
        const made = this.#makers.get(shape);
        // A body a script's feature made is the script's to report.
        const maker = made === undefined ? undefined : (madeBy.get(made) ?? made);
        if (maker) {
          features[maker] = {
            status: 'error',
            message: `Couldn't display a body this feature made: ${error.message}`,
          };
        }
      }
    }
    return results;
  }

  /**
   * The preview tools of a preview's draft, meshed. A tool that can't be
   * meshed is left out: the preview is a hint, the feature's status says
   * what went wrong with the feature itself.
   */
  #toolMeshes(state: Passed | undefined, request: RecomputeRequest): PreviewToolMesh[] | undefined {
    const tools = state?.state === 'done' ? state.entry.output?.previewTools : undefined;
    if (!tools?.length) return undefined;
    const out: PreviewToolMesh[] = [];
    for (const { shape, style } of tools) {
      try {
        out.push({
          mesh: this.#kernel.mesh(shape, request.tessellation ?? DEFAULT_TESSELLATION),
          style,
        });
      } catch (error) {
        if (!(error instanceof KernelError)) throw error;
      }
    }
    return out;
  }

  /**
   * Runs a feature that makes features (a script, ADR-0070 §1) against the
   * document before it, or takes the run from the last few: the same code over
   * the same document and parameters makes the same features (the API's IDs
   * are deterministic, ADR-0068 §2), so a recompute that changed something
   * after the script doesn't run it again.
   */
  #expand(
    definition: KernelFeatureDefinition,
    feature: Feature,
    inputs: Feature['inputs'],
    doc: ExtrudoDocument,
    parameters: ParameterEvaluation,
    values: Record<string, number>,
    bodies: ReadonlyMap<BodyId, ShapeHandle>,
    starting: () => void,
  ): ScriptRun {
    const own = doc.features.findIndex((f) => f.id === feature.id);
    // Annotations may name sketches after the script (ADR-0126) and sheets bodies after
    // it (ADR-0143); the script can't read either.
    const { annotations: _notes, annotationCounter: _counter, sheets: _sheets, ...rest } = doc;
    const before: ExtrudoDocument = {
      ...rest,
      features: doc.features.slice(0, Math.max(own, 0)),
      timelineMarker: Math.max(own, 0),
      // A group may name features after the script; the script can't group anyway.
      groups: [],
    };
    const params = valuesByName(parameters);
    // What the run can read: never the clock in `meta` or the bodies' names.
    const key = hashOf(
      'expand',
      feature.type,
      feature.id,
      feature.name,
      feature.inputs,
      before.settings,
      before.parameters,
      before.attachments,
      before.features,
      params,
      // A plugin feature's expression inputs (ADR-0077 §3); its references
      // resolve among bodies the document before it decides, which is above.
      values,
    );
    const known = this.#runs.get(key);
    if (known) {
      this.#runs.delete(key);
      this.#runs.set(key, known);
      return known;
    }
    starting();
    const references = this.#references(feature, bodies);
    let run: ScriptRun;
    try {
      // biome-ignore lint/style/noNonNullAssertion: only called for a definition with `expand`.
      const expansion = definition.expand!({
        feature,
        inputs,
        doc: before,
        params,
        scripts: this.#options.scripts?.(),
        value(input) {
          const value = values[input];
          if (value === undefined) throw new Error(`${feature.name} has no expression "${input}".`);
          return value;
        },
        ...this.#files(doc),
        resolve: references.resolve,
        warn: (message) => references.warnings.push(message),
      });
      // Their expressions are evaluated with them in the document: a sketch's
      // named dimensions are parameters, and the features use them.
      const evaluation = evaluateParameters({
        ...before,
        features: [...before.features, ...expansion.features],
        timelineMarker: before.features.length + expansion.features.length,
      });
      const evaluated = new Map<FeatureId, ReadonlyMap<string, EvaluateResult>>();
      for (const made of expansion.features) {
        const found = evaluation.inputs.get(made.id);
        if (found) evaluated.set(made.id, found);
      }
      run = {
        ok: true,
        key,
        features: expansion.features,
        log: expansion.log,
        inputs: evaluated,
        warnings: [...new Set(references.warnings)],
        isolated: expansion.isolated === true,
      };
    } catch (error) {
      if (error instanceof WebAssembly.RuntimeError) throw error;
      if (error instanceof LostReferenceError) references.note(error.ref, 'lost');
      if (!(error instanceof KernelError)) console.error(error);
      const message = error instanceof Error ? error.message : String(error);
      const failure = error instanceof ScriptRunError ? error : undefined;
      run = {
        ok: false,
        // A lost reference is the document's answer too: the same inputs lose it again.
        answer: failure !== undefined || error instanceof LostReferenceError,
        status: {
          status: 'error',
          message: error instanceof KernelError ? message : `Internal error: ${message}`,
          ...(references.issues.size > 0 && { refs: [...references.issues.values()] }),
          script: {
            generated: [],
            log: [...(failure?.log ?? [])],
            ...(failure?.line !== undefined && { line: failure.line }),
            ...(failure?.column !== undefined && { column: failure.column }),
          },
        },
      };
    }
    // A run that failed for want of a runner, or on a bug, is not the script's
    // answer: only what the code itself made or said is remembered.
    if (run.ok || run.answer) {
      this.#runs.set(key, run);
    }
    while (this.#runs.size > SCRIPT_RUNS) {
      const oldest = this.#runs.keys().next().value;
      if (oldest === undefined) break;
      this.#runs.delete(oldest);
    }
    return run;
  }

  #evaluate(
    definition: KernelFeatureDefinition,
    feature: Feature,
    inputs: Feature['inputs'],
    values: Record<string, number>,
    bodies: ReadonlyMap<BodyId, ShapeHandle>,
    outputs: ReadonlyMap<FeatureId, FeatureOutput | undefined>,
    key: string,
    featureName: (id: FeatureId) => string | undefined,
    doc: ExtrudoDocument,
    prepared?: Prepared,
    rekey?: (
      output: FeatureOutput,
    ) => { key: string; bodies: Map<BodyId, ShapeHandle> } | undefined,
    touched?: (body: BodyId) => boolean | undefined,
    reach?: EvalContext['reach'],
    farthest?: EvalContext['farthest'],
  ): Entry {
    const kernel = this.#kernel;
    const references = this.#references(feature, bodies);
    const { warnings, issues, note } = references;
    let { names: bodyNames, resolve } = references;
    if (bodies instanceof NoBodies) {
      // An `add` evaluator has no bodies to name or to resolve a reference in: a try is a read.
      bodyNames = () => bodies.noticed();
      resolve = () => bodies.noticed();
    } else if (bodies instanceof BodyView) {
      // A `view` evaluator resolves by exact name only: every reference `#viewOf` read has an exact
      // match in the view, so a reference resolved some other way (a related name, a fingerprint,
      // lost) is one the view wasn't made for, and the bodies outside it might answer otherwise.
      const inView = resolve;
      resolve = (ref, options) => {
        let resolved: ResolvedRef;
        try {
          resolved = inView(ref, options);
        } catch (error) {
          if (error instanceof LostReferenceError) bodies.noticed();
          throw error;
        }
        return resolved.via === 'name' ? resolved : bodies.noticed();
      };
    }
    const describe = (shape: ShapeHandle) => this.#describe(shape);
    const files = this.#files(doc);
    // The edges warnings left out, by name (ADR-0171): `FeatureStatus.edges`.
    const blamed: BlamedEdge[] = [];
    const ctx: EvalContext = {
      kernel,
      ...(touched && { touched }),
      ...(reach && { reach }),
      ...(farthest && { farthest }),
      feature,
      inputs,
      bodies,
      names: bodyNames,
      describe,
      resolve,
      warn(message, edges) {
        warnings.push(message);
        if (edges) blamed.push(...edges);
      },
      value(input) {
        const value = values[input];
        if (value === undefined) throw new Error(`${feature.name} has no expression "${input}".`);
        return value;
      },
      output(id) {
        const output = outputs.get(id);
        if (!output) throw new Error(`${feature.name} doesn't refer to feature ${id}.`);
        return output;
      },
      ...files,
      featureName,
      bodyId: (n = 0) => `${feature.id}:${n}` as BodyId,
      ...(prepared && 'value' in prepared && { prepared: prepared.value }),
    };

    const before = kernel.stats().liveShapes;
    let output: FeatureOutput | undefined;
    let status: FeatureStatus;
    let retry: Entry['retry'];
    try {
      // What `prepare` failed with is the feature's error, as if thrown here.
      if (prepared && 'error' in prepared) throw prepared.error;
      output = definition.evaluate(ctx);
      this.#checkNames(output, bodies);
      this.#checkSound(output, bodies, feature, definition, ctx.warn);
      const all = [...new Set([...warnings, ...(output.warnings ?? [])])];
      status = all.length
        ? {
            status: 'warning',
            message: all.join(' '),
            ...(blamed.length > 0 && { edges: uniqueEdges(blamed) }),
          }
        : { status: 'ok' };
    } catch (error) {
      // A WASM abort kills the kernel; the service turns it into a crash.
      if (error instanceof WebAssembly.RuntimeError) throw error;
      if (error instanceof LostReferenceError) note(error.ref, 'lost');
      if (!(error instanceof KernelError)) console.error(error);
      if (error instanceof OutsideError) retry = error.retry;
      const message = error instanceof Error ? error.message : String(error);
      status = {
        status: 'error',
        message: error instanceof KernelError ? message : `Internal error: ${message}`,
        ...(error instanceof KernelError &&
          error.edges &&
          error.edges.length > 0 && { edges: error.edges }),
      };
      output = undefined;
    }
    if (status.status !== 'ok' && issues.size > 0)
      status = { ...status, refs: [...issues.values()] };
    // A result keyed again by what it read (a `touch` feature evaluated with every body).
    const re = output && rekey?.(output);
    if (output && re) {
      key = re.key;
      output = { ...output, bodies: re.bodies };
    }

    const handles = output ? outputHandles(output) : [];
    const fresh = handles.filter((h) => !this.#refs.has(h));
    const leaked = kernel.stats().liveShapes - before - fresh.length;
    if (leaked !== 0) {
      if (this.#options.strictLeaks) {
        throw new Error(`${feature.type} "${feature.name}" left ${leaked} shape(s) behind.`);
      }
      (this.#options.onLeak ?? warnLeak)(feature, leaked);
    }
    for (const h of handles) this.#refs.set(h, (this.#refs.get(h) ?? 0) + 1);
    for (const [id, h] of output?.bodies ?? []) {
      // A shape another output holds (a profile face as a sheet body) has
      // no table yet either.
      if (!this.#names.has(h)) {
        const names = output?.names?.get(id) ?? this.#positional(feature, h);
        if (names) this.#names.set(h, names);
      }
      if (!fresh.includes(h)) continue;
      this.#versions.set(h, hashOf(key, id));
      this.#makers.set(h, feature.id);
    }
    const entry: Entry = { key, status, output, handles, ...(retry && { retry }) };
    // An entry already under the key it was keyed again by holds the same result.
    const there = re && this.#entries.get(key);
    if (there) {
      this.#drop(entry);
      return there;
    }
    // Not the document's answer (the bytes not there yet, say): the next recompute asks again.
    if (retry !== 'next') this.#entries.set(key, entry);
    return entry;
  }

  /**
   * One joint at the marker: `inactive` when a frame is on a feature the
   * marker has rolled back, else its frames resolved like a feature's
   * references there (`#references`), a guess adding its warning and `refs`.
   */
  #joint(joint: Joint, at: AtMarker): JointReport {
    const { doc } = at;
    const frames: Pick<Feature, 'id' | 'inputs'> = {
      id: joint.id as unknown as FeatureId,
      inputs: { frames: { kind: 'ref', refs: [joint.a.ref, joint.b.ref] } },
    };
    const ids = new Set<string>(doc.features.map((f) => f.id));
    const index = new Map<string, number>(doc.features.map((f, i) => [f.id, i]));
    const rolledBack = referencedFeatures(frames, ids).find(
      (id) => (index.get(id) ?? 0) >= doc.timelineMarker,
    );
    if (rolledBack !== undefined) {
      return {
        status: 'inactive',
        message: `${joint.name} uses ${at.featureName(rolledBack) ?? rolledBack}, which is rolled back.`,
      };
    }
    const feature: Feature = {
      id: joint.id as unknown as FeatureId,
      type: 'joint',
      name: joint.name,
      suppressed: false,
      inputs: frames.inputs,
    };
    const { warnings, issues, names, resolve } = this.#references(feature, at.bodies);
    const ctx: EvalContext = {
      kernel: this.#kernel,
      feature,
      inputs: feature.inputs,
      bodies: at.bodies,
      names,
      describe: (shape) => this.#describe(shape),
      resolve,
      warn: (message) => warnings.push(message),
      value: (input) => {
        throw new Error(`${joint.name} has no expression "${input}".`);
      },
      output: (id) => {
        const output = at.outputs.get(id);
        if (!output) throw new Error(`${joint.name} can't use feature ${id}.`);
        return output;
      },
      ...this.#files(doc),
      featureName: at.featureName,
      bodyId: (n = 0) => `${joint.id}:${n}` as BodyId,
    };
    const report = resolveJoint(ctx, joint);
    if (report.status === 'error') {
      // A lost frame resolve noted, or the one the report names.
      const refs = issues.size > 0 ? [...issues.values()] : report.refs;
      return { ...report, ...(refs && refs.length > 0 && { refs }) };
    }
    const all = [...new Set([...(report.message ? [report.message] : []), ...warnings])];
    if (all.length === 0 && issues.size === 0) return report;
    return {
      ...report,
      ...(all.length > 0 && { status: 'warning', message: all.join(' ') }),
      ...(issues.size > 0 && { refs: [...issues.values()] }),
    };
  }

  /**
   * One `model` annotation at the marker (ADR-0126 §4): `detached` when its
   * reference is on a feature the marker has rolled back, else resolved like
   * a feature's references there.
   */
  #annotation(annotation: Annotation, at: AtMarker): AnnotationReport {
    // A note is never worth a failed recompute: whatever goes wrong resolving
    // one leaves it detached (its geometry can't be told), and the rest stand.
    try {
      return this.#resolveAnnotation(annotation, at);
    } catch {
      return { id: annotation.id, status: 'detached' };
    }
  }

  #resolveAnnotation(annotation: Annotation, at: AtMarker): AnnotationReport {
    const { doc } = at;
    const { anchor } = annotation;
    if (anchor.kind !== 'model') return { id: annotation.id, status: 'ok' };
    const feature: Feature = {
      id: annotation.id as unknown as FeatureId,
      type: 'annotation',
      name: `Annotation #${annotation.number}`,
      suppressed: false,
      inputs: { anchor: { kind: 'ref', refs: [anchor.ref] } },
    };
    const ids = new Set<string>(doc.features.map((f) => f.id));
    const index = new Map<string, number>(doc.features.map((f, i) => [f.id, i]));
    const rolledBack = referencedFeatures(feature, ids).some(
      (id) => (index.get(id) ?? 0) >= doc.timelineMarker,
    );
    if (rolledBack) return { id: annotation.id, status: 'detached' };
    const { names, resolve } = this.#references(feature, at.bodies);
    return annotationAt(
      {
        kernel: this.#kernel,
        bodies: at.bodies,
        names,
        describe: (shape) => this.#describe(shape),
        resolve,
        output: (id) => {
          const output = at.outputs.get(id);
          if (!output) throw new KernelError(`There is no feature ${id} at the marker.`);
          return output;
        },
      },
      annotation,
    );
  }

  /**
   * How a feature resolves its face, edge and vertex references among the
   * bodies before it (ADR-0005), and what it collects doing so: the warnings of
   * a guess and the references it lost or guessed (ADR-0033), by kind and ID —
   * a loss outranks a guess. An evaluator's `resolve` and a plugin feature's
   * (`expand`, ADR-0077 §3) are this one.
   */
  /**
   * The bodies a `view` or `read` feature sees (ADR-0024's amendments on `view` access and on
   * `read` features): every body a `body` reference names and every body whose naming table holds
   * the exact name of a face, edge or vertex reference (a sketch's projections included), in walk
   * order, with their versions for its key. `undefined`, so the feature runs as `write` (`read`
   * keyed by every body before it), when it has no such reference, a reference of another kind,
   * a body reference to no body, a face, edge or vertex reference no body has by that name (lost,
   * or found only by a related name or a fingerprint), a body before it without a naming table,
   * or a view body without a version. A `plane`, `axis`, `point`, `sketchEntity` or `profile`
   * reference (an origin one, a construction feature's output or a sketch's) reads no body and is
   * passed over.
   */
  #viewOf(
    feature: Feature,
    bodies: ReadonlyMap<BodyId, ShapeHandle>,
  ): { bodies: BodyView; versions: [BodyId, string][] } | undefined {
    const named = this.#named(feature, bodies);
    if (!named || named.ids.size === 0) return undefined;
    return this.#viewOfIds(bodies, named.ids);
  }

  /**
   * The bodies a feature's references name (`#viewOf`'s rule): `ids`, every one, and `built`, the
   * ones a face, edge or vertex reference names by its exact name (a `touch` tool is built on
   * those, rule R of ADR-0024's amendment on tools built on a body). Undefined for a reference of
   * another kind, a body reference to no body or a reference no body has by its exact name.
   */
  #named(feature: Feature, bodies: ReadonlyMap<BodyId, ShapeHandle>) {
    const ids = new Set<BodyId>();
    const built = new Set<BodyId>();
    for (const input of Object.values(feature.inputs)) {
      // A sketch's projections are references too (as `featureDependencies` finds them).
      const refs =
        input.kind === 'ref'
          ? input.refs
          : input.kind === 'sketchData'
            ? Object.values(input.sketch.projections ?? {}).map((p) => p.ref)
            : [];
      for (const ref of refs) {
        if (ref.kind === 'body') {
          if (!bodies.has(ref.id as BodyId)) return undefined;
          ids.add(ref.id as BodyId);
          continue;
        }
        // A plane, an axis or a point is an origin one or a construction feature's output, and a
        // sketch entity or profile a sketch's: no body is read, and that feature's key is in this
        // feature's key already (an upstream feature).
        if (PASSED_OVER.has(ref.kind)) continue;
        if (ref.kind !== 'face' && ref.kind !== 'edge' && ref.kind !== 'vertex') return undefined;
        let found = false;
        for (const [id, shape] of bodies) {
          const names = this.#names.get(shape);
          if (!names) return undefined;
          if (namesOf(names, ref.kind).includes(ref.id)) {
            ids.add(id);
            built.add(id);
            found = true;
          }
        }
        if (!found) return undefined;
      }
    }
    return { ids, built };
  }

  /** A view of the bodies `ids` names, in walk order, with their versions (undefined without). */
  #viewOfIds(bodies: ReadonlyMap<BodyId, ShapeHandle>, ids: ReadonlySet<BodyId>) {
    const view = new BodyView();
    const versions: [BodyId, string][] = [];
    for (const [id, shape] of bodies) {
      if (!ids.has(id)) continue;
      const version = this.#versions.get(shape);
      if (version === undefined) return undefined;
      view.set(id, shape);
      versions.push([id, version]);
    }
    return { bodies: view, versions };
  }

  /** `reachAlong` over the boxes of `bodies` (or of `ids`): one box per version (rule B). */
  #reach(bodies: ReadonlyMap<BodyId, ShapeHandle>, { point, along, ids }: Probe) {
    if (this.#boxes.size > 8 * bodies.size + 256) this.#boxes.clear();
    const sets: (readonly Vec3[])[] = [];
    for (const shape of ids ? ids.map((id) => bodies.get(id) as ShapeHandle) : bodies.values()) {
      // Asked only with a tool key: every body before the feature has a version.
      const version = this.#versions.get(shape) as string;
      let set = this.#boxes.get(version);
      if (!set) {
        const { min, max } = this.#kernel.measureBox(shape);
        set = corners(min as Vec3, max as Vec3);
        this.#boxes.set(version, set);
      }
      sets.push(set);
    }
    return along ? reachOver(sets, point, along) : farOver(sets, point);
  }

  /**
   * The bodies a `touch` feature's tool touches, asked again, and the ones it picks (ADR-0024's
   * amendment on operations): a body whose version this tool was asked of keeps its answer (a
   * version is one shape); the others are asked as the evaluator asks (`touchingBodies`), boxes
   * first.
   */
  #touching(
    bodies: ReadonlyMap<BodyId, ShapeHandle>,
    memo: { tool: ShapeHandle; answers: Map<string, boolean> },
    picked: readonly BodyId[],
  ) {
    // Bounded: a long session's edits leave answers for versions no walk will meet again.
    if (memo.answers.size > 8 * bodies.size + 256) memo.answers.clear();
    const ask = new Map<BodyId, ShapeHandle>();
    for (const [id, shape] of bodies) {
      const version = this.#versions.get(shape);
      if (version === undefined) return undefined;
      if (!memo.answers.has(version)) ask.set(id, shape);
    }
    if (ask.size > 0) {
      using scope = this.#kernel.scope();
      const ctx = { kernel: this.#kernel, bodies: ask } as unknown as EvalContext;
      const hit = new Set(touchingBodies(ctx, scope, memo.tool));
      for (const [id, shape] of ask)
        memo.answers.set(this.#versions.get(shape) as string, hit.has(id));
    }
    const ids = new Set<BodyId>(picked);
    for (const [id, shape] of bodies) {
      if (memo.answers.get(this.#versions.get(shape) as string)) ids.add(id);
    }
    return this.#viewOfIds(bodies, ids);
  }

  #references(feature: Feature, bodies: ReadonlyMap<BodyId, ShapeHandle>) {
    const warnings: string[] = [];
    const issues = new Map<string, ReferenceIssue>();
    const note = (ref: GeomRef, state: ReferenceIssue['state'], now?: GeomRef) => {
      const key = `${ref.kind} ${ref.id}`;
      if (issues.get(key)?.state === 'lost') return;
      issues.set(key, { ref: { kind: ref.kind, id: ref.id }, state, ...(now && { now }) });
    };
    const names = (id: BodyId): TopoNames => {
      const shape = bodies.get(id);
      const found = shape === undefined ? undefined : this.#names.get(shape);
      if (!found) throw new Error(`${feature.name} has no body ${id} before it.`);
      return found;
    };
    const describe = (shape: ShapeHandle) => this.#describe(shape);
    const resolve = (ref: GeomRef, options?: ResolveOptions): ResolvedRef => {
      const named = [...bodies].map(([id, shape]) => ({ id, shape, names: names(id) }));
      let resolved: ReturnType<typeof resolveRef>;
      try {
        resolved = resolveRef(ref, named, describe, options);
      } catch (error) {
        if (error instanceof LostReferenceError) note(error.ref, 'lost');
        throw error;
      }
      if (resolved.warning) {
        warnings.push(resolved.warning);
        // What it took instead, as a reference that would resolve exactly ("Keep closest match").
        const now: GeomRef | undefined =
          resolved.id === ref.id
            ? undefined
            : {
                kind: resolved.kind,
                id: resolved.id,
                fingerprint: fingerprintOf(
                  describe(resolved.shape),
                  names(resolved.body),
                  resolved.kind,
                  resolved.index,
                ),
              };
        note(ref, 'guessed', now);
      }
      return resolved;
    };
    return { warnings, issues, note, names, resolve };
  }

  /**
   * A design's files as an evaluator reads them (P4-06): what the app sent
   * with `addFile`, named by the attachment ID. Missing bytes are the
   * feature's error, worded with the file's own name.
   */
  #files(doc: ExtrudoDocument): Pick<EvalContext, 'file' | 'fileType' | 'fileName'> {
    const held = (id: AttachmentId) => {
      const found = this.#options.files?.(id);
      if (!found) throw new MissingFileError(id, doc.attachments?.[id]?.fileName ?? id);
      return found;
    };
    return {
      file: (id) => held(id).bytes,
      fileType: (id) => held(id).mediaType,
      // The file's own name first: a dialog's previewed file has no record in
      // the document yet (ADR-0061 §2 writes the bytes first).
      fileName: (id) =>
        this.#options.files?.(id)?.fileName ?? doc.attachments?.[id]?.fileName ?? id,
    };
  }

  /** Runs a definition's `prepare` (ADR-0071 §3); what it threw is kept for `evaluate`. */
  async #prepare(
    definition: KernelFeatureDefinition,
    feature: Feature,
    inputs: Feature['inputs'],
    values: Record<string, number>,
    doc: ExtrudoDocument,
  ): Promise<Prepared> {
    const ctx: PrepareContext = {
      feature,
      inputs,
      value(input) {
        const value = values[input];
        if (value === undefined) throw new Error(`${feature.name} has no expression "${input}".`);
        return value;
      },
      ...this.#files(doc),
      openscad: () => {
        const compiler = this.#options.openscad?.();
        if (!compiler) {
          throw new OutsideError(
            "OpenSCAD isn't loaded in this kernel, so .scad files can't be compiled here.",
            'next',
          );
        }
        return compiler;
      },
    };
    try {
      return { value: await definition.prepare?.(ctx) };
    } catch (error) {
      return { error };
    }
  }

  /** Names by position for a body its feature didn't name; none if OCCT can't describe it. */
  #positional(feature: Feature, shape: ShapeHandle): TopoNames | undefined {
    try {
      return positionalNames(feature.type, feature.id, this.#describe(shape));
    } catch (error) {
      if (!(error instanceof KernelError)) throw error;
      return undefined;
    }
  }

  /** A shape's description; kept while the cache holds the shape. */
  #describe(shape: ShapeHandle): ShapeDescription {
    const known = this.#descriptions.get(shape);
    if (known) return known;
    const description = this.#kernel.describe(shape);
    if (this.#refs.has(shape)) this.#descriptions.set(shape, description);
    return description;
  }

  /**
   * Checks that the naming tables an output gives match its bodies. A
   * mismatch is a bug in the evaluator; its new shapes are released and the
   * feature fails.
   */
  #checkNames(output: FeatureOutput, before: ReadonlyMap<BodyId, ShapeHandle>): void {
    for (const [id, names] of output.names ?? []) {
      const shape = output.bodies?.get(id);
      const problem =
        shape === undefined
          ? `names a body it doesn't output (${id})`
          : (['face', 'edge', 'vertex'] as const).find(
                (kind) => namesOf(names, kind).length !== this.#kernel.count(shape, kind),
              )
            ? `gives body ${id} a naming table that doesn't match its shape`
            : undefined;
      if (!problem) continue;
      const known = new Set([...before.values(), ...this.#refs.keys()]);
      for (const h of outputHandles(output)) if (!known.has(h)) this.#kernel.release(h);
      throw new Error(problem);
    }
  }

  /**
   * Every body a feature made or changed must be a sound shape
   * (`Kernel.isValid`: BRepCheck_Analyzer, or manifold's status for a mesh).
   * One broken body kept here breaks every step after it, and OCCT's
   * chamfer crashed the WASM on one (a join whose face merge left
   * unorientable faces, ADR-0051's 2026-10-29 amendment), so the feature
   * fails instead and the bodies stay as they were before it. Bodies passed
   * on unchanged were checked when they were made, so only fresh handles
   * are asked: one check per new body in the timeline.
   */
  #checkSound(
    output: FeatureOutput,
    before: ReadonlyMap<BodyId, ShapeHandle>,
    feature: Feature,
    definition: KernelFeatureDefinition,
    warn: (message: string) => void,
  ): void {
    const kernel = this.#kernel;
    let broken = 0;
    let empty = 0;
    for (const shape of output.bodies?.values() ?? []) {
      if (this.#refs.has(shape)) continue;
      // A B-rep body with no face at all (a boolean that lost everything) is as useless as a broken one.
      if (!kernel.isMesh(shape) && kernel.count(shape, 'face') === 0) empty++;
      else if (!kernel.isValid(shape)) broken++;
    }
    if (broken === 0 && empty === 0) return;
    if (definition.keepsBrokenBodies) {
      // A file's body is the user's data: kept, and said so.
      const n = broken + empty;
      warn(
        `${n === 1 ? 'A body' : `${n} bodies`} this ${featureNoun(feature).slice(4)} read ${
          n === 1 ? "isn't" : "aren't"
        } a sound solid (faces that don't close up), so later steps on ${n === 1 ? 'it' : 'them'} may fail.`,
      );
      return;
    }
    const known = new Set([...before.values(), ...this.#refs.keys()]);
    for (const h of outputHandles(output)) if (!known.has(h)) kernel.release(h);
    const what =
      broken > 0
        ? "a broken body (its faces don't close up into a sound solid)"
        : 'an empty body (nothing is left of it)';
    const one = broken + empty === 1;
    throw new KernelError(
      `${featureNoun(feature)} made ${what}, so the ${one ? 'body was' : 'bodies were'} left as ${
        one ? 'it was' : 'they were'
      } before this step. Change the step a little, or report the model.`,
    );
  }

  /** Drops least recently used entries that no current result uses, down to `maxEntries`. */
  #evict(): void {
    const max = this.#options.maxEntries ?? 256;
    let excess = this.#entries.size - max;
    if (excess <= 0) return;
    for (const [key, entry] of this.#entries) {
      if (excess <= 0) break;
      if (this.#pinned.recompute.has(key) || this.#pinned.preview.has(key)) continue;
      if ([...this.#inFlight].some((keys) => keys.has(key))) continue;
      this.#entries.delete(key);
      this.#drop(entry);
      excess--;
    }
  }

  /** Whether an `add` key's evaluation read a body; a key found moves to the recently used end. */
  #readBodies(key: string): boolean {
    if (!this.#readsBodies.delete(key)) return false;
    this.#readsBodies.add(key);
    return true;
  }

  #drop(entry: Entry): void {
    for (const h of entry.handles) this.#unref(h);
  }

  /** One holder less; the last one gives the shape back to the kernel. */
  #unref(h: ShapeHandle): void {
    const refs = (this.#refs.get(h) ?? 0) - 1;
    if (refs > 0) {
      this.#refs.set(h, refs);
      return;
    }
    this.#refs.delete(h);
    this.#meshed.delete(h);
    this.#versions.delete(h);
    this.#makers.delete(h);
    this.#names.delete(h);
    this.#descriptions.delete(h);
    this.#kernel.release(h);
  }
}

/** "The extrude", "The fillet": a feature's type as the subject of a message. */
function featureNoun(feature: Feature): string {
  const words = feature.type.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  return `The ${words}`;
}

/** Every shape an output holds, once each: bodies, named shapes and preview tools. */
function outputHandles(output: FeatureOutput): ShapeHandle[] {
  return [
    ...new Set([
      ...(output.bodies?.values() ?? []),
      ...Object.values(output.shapes ?? {}),
      ...(output.previewTools ?? []).map((t) => t.shape),
    ]),
  ];
}

/** The bodies of an isolated expansion (ADR-0140 §3): those whose IDs start with its owner's ID and `.`. */
function ownBodies(
  bodies: ReadonlyMap<BodyId, ShapeHandle>,
  owner: FeatureId,
): ReadonlyMap<BodyId, ShapeHandle> {
  const prefix = `${owner}${GENERATED_SEPARATOR}`;
  return new Map([...bodies].filter(([id]) => id.startsWith(prefix)));
}

/**
 * The bodies an `add` evaluator is given (ADR-0024's amendment on `add` access): none. Looking one
 * up (`get`, `has`, `size`, or through the context's `names` and `resolve`) is noticed and fails
 * the evaluation, and the engine then evaluates the feature as `write`. Iterating over it (an
 * evaluator copying the map, or checking which handles are new) gives nothing and is not noticed.
 */
class NoBodies extends Map<BodyId, ShapeHandle> {
  read = false;
  noticed(): never {
    this.read = true;
    throw new KernelError('A feature that only adds bodies looked at a body before it.');
  }
  override get(_id: BodyId): ShapeHandle | undefined {
    return this.noticed();
  }
  override has(_id: BodyId): boolean {
    return this.noticed();
  }
  override get size(): number {
    return this.noticed();
  }
}

/**
 * Reference kinds that name no body: `#viewOf` passes them over. A sketch's profile, like its
 * entities, is that sketch's output (`ctx.output`), whose key is upstream.
 */
const PASSED_OVER: ReadonlySet<string> = new Set([
  'plane',
  'axis',
  'point',
  'sketchEntity',
  'profile',
]);

/**
 * The bodies a `view` or `read` feature sees (ADR-0024's amendments on `view` access and on `read`
 * features). A look-up of a body outside them (`get`, `has`) or of their number (`size`, which
 * differs from the design's) is noticed, and the engine evaluates the feature again as `write`
 * (`read` keyed by every body before it); so are `names` of such a body and a reference resolved
 * by anything but its exact name. Iterating gives the view's bodies and is not noticed: an
 * evaluator copies its input map that way.
 */
class BodyView extends Map<BodyId, ShapeHandle> {
  read = false;
  noticed(): never {
    this.read = true;
    throw new KernelError('A feature that reads only the bodies it refers to looked at another.');
  }
  /** `has` without noticing, for the engine. */
  holds(id: BodyId): boolean {
    return super.has(id);
  }
  override get(id: BodyId): ShapeHandle | undefined {
    return super.has(id) ? super.get(id) : this.noticed();
  }
  override has(id: BodyId): boolean {
    return super.has(id) ? true : this.noticed();
  }
  override get size(): number {
    return this.noticed();
  }
}

/**
 * The design's bodies after a `view` feature whose result fits its view (`fitsView`,
 * `placedAsWrite`): each body in walk order, a view body replaced by the result's body of that ID
 * or left out when the result has none, and right after it the new bodies the result holds right
 * after it: pieces
 * `splitSolids` placed after the body they came from (after the result's last view body, those
 * whose `origins` entry is that body); then the result's other new bodies, at the end, in its
 * order (where a `set` of a new ID puts them). What `new Map(bodies)` changed by `set` and
 * `delete` and taken apart by `splitSolids` gives under `write`.
 */
function mergeInPlace(
  bodies: ReadonlyMap<BodyId, ShapeHandle>,
  view: BodyView,
  made: ReadonlyMap<BodyId, ShapeHandle>,
  origins?: ReadonlyMap<BodyId, BodyId>,
): ReadonlyMap<BodyId, ShapeHandle> {
  const { after, trailing } = newPlaces(view, made, origins);
  // A plain map: an evaluator may hand back the view itself, whose look-ups would be noticed.
  const result = new Map(made);
  const out = new Map<BodyId, ShapeHandle>();
  for (const [id, shape] of bodies) {
    if (!view.holds(id)) out.set(id, shape);
    else {
      const now = result.get(id);
      if (now !== undefined) out.set(id, now);
      for (const piece of after.get(id) ?? []) out.set(piece, result.get(piece) as ShapeHandle);
    }
  }
  for (const id of trailing) out.set(id, result.get(id) as ShapeHandle);
  return out;
}

/**
 * The new bodies of a `view` result (IDs that aren't the view's), by where they stand: `after` a
 * view body when a view body comes after them in the result too, or when they are pieces of the
 * result's `last` view body right after it (their `origins` entry); else `trailing`, at the end.
 */
function newPlaces(
  view: BodyView,
  made: ReadonlyMap<BodyId, ShapeHandle>,
  origins?: ReadonlyMap<BodyId, BodyId>,
) {
  const after = new Map<BodyId, BodyId[]>();
  let group: BodyId[] = [];
  let last: BodyId | undefined;
  for (const id of made.keys()) {
    if (!view.holds(id)) group.push(id);
    else {
      if (last !== undefined && group.length > 0) after.set(last, group);
      group = [];
      last = id;
    }
  }
  let pieces = 0;
  while (
    last !== undefined &&
    pieces < group.length &&
    origins?.get(group[pieces] as BodyId) === last
  ) {
    pieces++;
  }
  if (last !== undefined && pieces > 0) after.set(last, group.slice(0, pieces));
  return { after, trailing: group.slice(pieces), last, pieces: group.slice(0, pieces) };
}

/**
 * Whether a `view` result can be merged in place (`mergeInPlace`), from the result alone: its view
 * bodies in the view's order (no ID put back after its `delete` before a later view body), no ID
 * of a body outside the view (it would replace a body the feature didn't see), and no new body
 * before its first view body (a view of none, a join that touched nothing, puts its new bodies at
 * the end, as `write` does). Only the second looks at the bodies outside the view, and only
 * an evaluator that breaks the rules (an ID that isn't its own `<feature>:` prefix) trips it.
 */
function fitsView(
  bodies: ReadonlyMap<BodyId, ShapeHandle>,
  view: BodyView,
  output: FeatureOutput,
): boolean {
  const made = output.bodies as ReadonlyMap<BodyId, ShapeHandle>;
  const order = new Map([...view.keys()].map((id, i) => [id, i]));
  let at = -1;
  for (const id of made.keys()) {
    const i = order.get(id);
    if (i === undefined) {
      if (bodies.has(id)) return false;
      if (at < 0 && order.size > 0) return false;
      continue;
    }
    if (i < at) return false;
    at = i;
  }
  return true;
}

/**
 * Whether `mergeInPlace` puts a fitting `view` result's new bodies where `write` would. The one
 * place the result can't tell: a mesh piece of its last view body (an `origins` entry for that
 * body). `splitSolids` puts a piece right after its body, while Split Body gives a mesh's second
 * side an `origins` entry and a `set`, at the end; the two places differ when a body outside the
 * view comes after that last body in this walk. (A B-rep piece with an `origins` entry comes from
 * `splitSolids` alone.)
 */
function placedAsWrite(
  bodies: ReadonlyMap<BodyId, ShapeHandle>,
  view: BodyView,
  output: FeatureOutput,
  isMesh: (shape: ShapeHandle) => boolean,
): boolean {
  const made = output.bodies as ReadonlyMap<BodyId, ShapeHandle>;
  const { pieces, last } = newPlaces(view, made, output.origins);
  if (last === undefined || !pieces.some((id) => isMesh(made.get(id) as ShapeHandle))) return true;
  const walk = [...bodies.keys()];
  return walk.slice(walk.indexOf(last) + 1).every((id) => view.holds(id));
}

/** Whether a body with the feature's own ID prefix (`<feature>:`) is there already. */
function hasOwnBodies(bodies: ReadonlyMap<BodyId, ShapeHandle>, feature: FeatureId): boolean {
  const prefix = `${feature}:`;
  for (const id of bodies.keys()) if (id.startsWith(prefix)) return true;
  return false;
}

/**
 * The design's bodies after an isolated feature: every body it didn't see, in
 * order, then what it made of those it saw.
 */
function mergeBodies(
  bodies: ReadonlyMap<BodyId, ShapeHandle>,
  seen: ReadonlyMap<BodyId, ShapeHandle>,
  made: ReadonlyMap<BodyId, ShapeHandle>,
): ReadonlyMap<BodyId, ShapeHandle> {
  const out = new Map<BodyId, ShapeHandle>();
  for (const [id, shape] of bodies) if (!seen.has(id)) out.set(id, shape);
  for (const [id, shape] of made) out.set(id, shape);
  return out;
}

/** The values of a feature's `expr` inputs, or the first error as a message. */
function expressionValues(
  inputs: ReadonlyMap<string, EvaluateResult> | undefined,
): Record<string, number> | string {
  const values: Record<string, number> = {};
  for (const [name, result] of inputs ?? []) {
    if (!result.ok) return `${inputLabel(name)}: ${result.error.message}`;
    values[name] = result.value;
  }
  return values;
}

/**
 * Features this one refers to through `ref` inputs: references whose ID
 * starts with a feature's ID and a slash (a profile is `<sketch>/<region>`).
 * A sketch's projections count too (ADR-0125): a `sketchEntity` ref
 * `<sketch>/<entity>` or a `feature` ref to a sketch makes the source sketch a
 * dependency. Faces and edges come from the body set instead.
 */
export function featureDependencies(
  feature: Feature,
  index: ReadonlyMap<FeatureId, number>,
): FeatureId[] {
  const found = new Set<FeatureId>();
  const add = (refId: string) => {
    const slash = refId.indexOf('/');
    const source = (slash > 0 ? refId.slice(0, slash) : refId) as FeatureId;
    if (source !== feature.id && (slash > 0 || index.has(source))) found.add(source);
  };
  for (const input of Object.values(feature.inputs)) {
    if (input.kind === 'ref') {
      for (const ref of input.refs) add(ref.id);
    } else if (input.kind === 'sketchData') {
      for (const record of Object.values(input.sketch.projections ?? {})) add(record.ref.id);
    }
  }
  return [...found];
}

function dependencyProblem(
  dependencies: readonly FeatureId[],
  passed: ReadonlyMap<FeatureId, Passed>,
  index: ReadonlyMap<FeatureId, number>,
  byId: ReadonlyMap<FeatureId, Feature>,
  own: number | undefined,
): string | undefined {
  for (const id of dependencies) {
    const at = index.get(id);
    if (at === undefined) return missingProblem(id, passed, index, byId, own);
    const name = byId.get(id)?.name ?? id;
    const state = passed.get(id);
    if (!state || (own !== undefined && at > own)) {
      return `Refers to ${name}, which comes later in the timeline.`;
    }
    if (state.state === 'suppressed') return `Needs ${name}, which is suppressed.`;
    if (state.state === 'failed') return `Needs ${name}, which has an error.`;
  }
  return undefined;
}

/**
 * Why a feature this one refers to isn't there. A feature a script makes
 * (`<script>.f3`) is missing when the script didn't run or no longer makes it,
 * so the message names the script.
 */
function missingProblem(
  id: FeatureId,
  passed: ReadonlyMap<FeatureId, Passed>,
  index: ReadonlyMap<FeatureId, number>,
  byId: ReadonlyMap<FeatureId, Feature>,
  own: number | undefined,
): string {
  const script = scriptOfGenerated(id, new Set(byId.keys()));
  const name = script === undefined ? undefined : byId.get(script)?.name;
  if (script === undefined || name === undefined) {
    return 'Refers to a feature that no longer exists.';
  }
  const state = passed.get(script);
  const at = index.get(script);
  if (!state || (own !== undefined && at !== undefined && at > own)) {
    return `Refers to ${name}, which comes later in the timeline.`;
  }
  if (state.state === 'suppressed') return `Needs ${name}, which is suppressed.`;
  if (state.state === 'failed') return `Needs ${name}, which has an error.`;
  return `Refers to a feature ${name} no longer makes.`;
}

/**
 * A script's status once its features are walked (ADR-0070 §1): an error or a
 * warning of any of them is the script's, each message naming the feature it
 * came from ("Script1 › Fillet1: Radius 50 mm is too large…"), and the list of
 * what it made, with each one's own status, is there for the editor.
 */
function scriptStatus(
  run: { features: readonly Feature[]; log: readonly string[]; warnings?: readonly string[] },
  features: Readonly<Record<FeatureId, FeatureStatus>>,
): FeatureStatus {
  const generated: GeneratedFeatureStatus[] = run.features.map((made) => {
    const own = features[made.id];
    return {
      id: made.id,
      name: made.name,
      type: made.type,
      status: own?.status ?? 'error',
      ...(own?.message !== undefined && { message: own.message }),
    };
  });
  const script = { generated, log: [...run.log] };
  const said = (status: 'error' | 'warning') =>
    generated
      .filter((g) => g.status === status)
      .map((g) => `${g.name}: ${g.message ?? (status === 'error' ? 'it has an error.' : '')}`);
  const errors = said('error');
  // The feature's own first (a plugin feature's guessed reference), then its features'.
  const warnings = [...(run.warnings ?? []), ...said('warning')];
  if (errors.length > 0) {
    return { status: 'error', message: [...errors, ...warnings].join(' '), script };
  }
  if (warnings.length > 0) return { status: 'warning', message: warnings.join(' '), script };
  return { status: 'ok', script };
}

/** "extrude" → "Extrude", "sweep-path" → "Sweep path". */
function typeLabel(type: string): string {
  const words = type.replace(/[-_]+/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** "distance" → "Distance", "taperAngle" → "Taper angle". */
function inputLabel(name: string): string {
  const words = name.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function warnLeak(feature: Feature, shapes: number): void {
  console.warn(`[kernel] ${feature.type} "${feature.name}" left ${shapes} shape(s) behind.`);
}

/**
 * Lets queued messages run: a newer request arrives here and cancels this
 * one. A message channel instead of setTimeout, which browsers clamp to 4 ms
 * when nested.
 */
export function yieldToEvents(): Promise<void> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(null);
  });
}

/**
 * The input names a feature's inputs schema didn't recognise, when those are
 * its only complaints: inputs a newer Extrudo added to the feature type.
 */
function unknownInputs(parsed: { success: boolean; error?: z.ZodError }): string[] {
  if (parsed.success || !parsed.error) return [];
  const { issues } = parsed.error;
  const unknown = issues.every((i) => i.code === 'unrecognized_keys' && i.path.length === 0);
  return unknown ? issues.flatMap((i) => (i.code === 'unrecognized_keys' ? i.keys : [])) : [];
}

/** A status that also says which inputs were left out (a warning unless it is an error). */
function withIgnored(status: FeatureStatus, ignored: readonly string[]): FeatureStatus {
  if (status.status === 'error') return status;
  const note = `This version of Extrudo doesn't know ${ignored.length === 1 ? 'the input' : 'the inputs'} ${ignored.map((n) => `"${n}"`).join(', ')} and left ${ignored.length === 1 ? 'it' : 'them'} out.`;
  const message = status.status === 'warning' ? `${status.message} ${note}` : note;
  return { ...status, status: 'warning', message };
}

/** Edges once each (by body and name), in the order first given. */
function uniqueEdges(edges: readonly BlamedEdge[]): BlamedEdge[] {
  const seen = new Set<string>();
  return edges.filter((edge) => {
    const key = `${edge.body} ${edge.name}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
