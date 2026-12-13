import type {
  AnnotationId,
  AnnotationReport,
  AttachmentId,
  BlamedEdge,
  BodyId,
  ExtrudoDocument,
  Feature,
  FeatureDefinition,
  FeatureId,
  FeatureInputs,
  FeatureStatus,
  GeomRef,
  JointId,
  JointReport,
} from '@extrudo/core';
import type { ScadCompiler } from '@extrudo/openscad';
import { type Kernel, KernelError, type ShapeHandle, type Vec3 } from '../kernel';
import type { BodyMesh, MeshOptions } from '../mesh';
import type { ShapeDescription } from '../naming/description';
import type { TopoNames } from '../naming/names';
import type { ResolvedRef, ResolveOptions } from '../naming/resolve';
import type { CsgContext, CsgResult } from '../scad-export/context';
import type { ScriptHost } from '../script-host';

/**
 * A feature's error whose cause is outside the document (ADR-0024's amendment on errors from
 * outside the document): the same inputs may do better another time. `next`: cheap to ask again,
 * so the engine keeps no entry and the next recompute tries again (a file whose bytes haven't
 * arrived, OpenSCAD not loaded or not downloaded yet). `bodies`: costly to ask again, so it is
 * kept like a `write` feature's result, keyed with the bodies before it, and an edit there tries
 * again (a compile stopped by its time or memory limit, or by its worker dying).
 */
export class OutsideError extends KernelError {
  override name = 'OutsideError';
  readonly retry: 'next' | 'bodies';
  constructor(message: string, retry: 'next' | 'bodies') {
    super(message);
    this.retry = retry;
  }
}

/**
 * A file of the design that the worker doesn't have (P4-06, ADR-0066 §0): the
 * design names it but its bytes never arrived (an attachment record without
 * its file, or a file the app couldn't read). A `KernelError`, so the engine
 * makes it the feature's error and not an internal one; from outside the
 * document, so the next recompute asks for the bytes again.
 */
export class MissingFileError extends OutsideError {
  override name = 'MissingFileError';
  // A field and not a constructor parameter, so Node can run this package's
  // TypeScript as it is (P5-03's CLI loads the kernel through it).
  readonly id: AttachmentId;
  constructor(id: AttachmentId, fileName: string) {
    super(`The file ${fileName} is missing from this design.`, 'next');
    this.id = id;
  }
}

/** A file the worker holds for the session (`KernelApi.addFile`). */
export interface ImportedFile {
  bytes: Uint8Array;
  /** As the document's attachment record has it (`model/step`, `model/stl`…). */
  mediaType: string;
  /**
   * What the file is called ("bracket.stl"), for a message about it. The app
   * sends it with the bytes, because a file a dialog previews is not in the
   * document yet; the document's own record is the fallback.
   */
  fileName?: string;
}

/**
 * How a feature uses the bodies made before it. It decides what the
 * feature's cache key includes and whether its result replaces the body set.
 *
 * - `none`: doesn't look at bodies (a sketch on an origin plane).
 * - `read`: looks, doesn't change them (a sketch on a face). The engine gives it the view a `view`
 *   feature gets (ADR-0024's amendment on `read` features): the bodies its face, edge, vertex and
 *   `body` references (a sketch's projections too) name by their exact names, keyed by their
 *   versions; else, and once its evaluation looks outside them, every body before it. Answer it
 *   only for inputs whose evaluation reads bodies through its references alone.
 * - `write`: changes the body set (extrude, fillet, a boolean).
 * - `add` (ADR-0024's amendment on `add` access): only adds new bodies and reads none of the
 *   bodies before it (a New Body extrude of sketch profiles by distances). The engine hands it
 *   no bodies, leaves them out of its key and appends what it makes. Answer it only for inputs
 *   that provably read no body: by ID, by name, by reference, by measuring them, by going
 *   through them or by counting them. A read of the empty body map by ID (`get`, `has`, `size`),
 *   `names` or `resolve` makes the engine evaluate the feature again as `write`; a read by
 *   iterating over the bodies is not noticed. Treated as `write` inside an isolated expansion
 *   and when a body with the feature's own ID prefix exists already.
 * - `view` (ADR-0024's amendment on `view` access): reads and changes only the bodies its
 *   references name (a fillet of picked edges). The engine hands it those bodies, the ones whose
 *   naming tables hold a face, edge or vertex reference's exact name and the ones a `body`
 *   reference names, in order (`ctx.bodies`), keys their versions instead of every earlier
 *   body-writing feature, and puts its result in their places. Answer it only for inputs whose
 *   evaluation reads no other body: a look-up of another body (`get`, `has`), `size`, `names`
 *   of another body, or a reference resolved other than by its exact name makes the engine
 *   evaluate the feature again as `write`; a read by iterating gives the view's bodies and is
 *   not noticed, and neither is a `delete` of a body outside the view from the evaluator's copy.
 *   Its result must be a copy of `ctx.bodies` changed by `set` and `delete` of view bodies and
 *   `set` of new bodies with its own IDs (`ctx.bodyId`), with no ID put back after its `delete`,
 *   then taken apart by `splitSolids` if it splits. A result out of the view's order, with an ID
 *   of a body outside the view, or with a new body before its first view body runs as `write`
 *   again. A new body goes where `write` puts it: a piece `splitSolids` split off right after its
 *   body, any other at the end. A mesh piece of the view's last body with a body outside the view
 *   after that body runs as `write` for that walk (its place can't be told from the result).
 *   A `plane`, `axis`, `point`, `sketchEntity` or `profile` reference (an origin one, a
 *   construction feature's output or a sketch's) reads no body and takes no part in the view.
 *   Treated as `write` inside an isolated expansion, when a face, edge or vertex reference has no exact
 *   match among the bodies (or a reference is of another kind), when a body with the feature's
 *   own ID prefix exists already, and after an error
 *   to try again once the bodies before it change (`OutsideError` `retry: 'bodies'`), as `add`
 *   is.
 * - `touch` (ADR-0024's amendments on operations): joins, cuts or intersects the bodies its tool
 *   touches (automatic participants, or a join of picked bodies) and reads no other but the ones it
 *   picks and the ones its tool is built on: an extrude, revolve, sweep, loft, coil, primitive or
 *   hole whose tool reads no body, or reads one only through a face, edge or vertex reference
 *   (`operationAccess`; the hole always). Its view is the bodies the tool touches, the ones it
 *   picks and the ones those references name: the engine keeps the tool by its inputs, upstream
 *   keys and the versions of the bodies it is built on (rule R) and asks it again of each body
 *   whose version it hasn't asked about (`touchingBodies`), and hands the evaluator those answers
 *   (`EvalContext.touched`); the first walk evaluates with every body and keys the result by the
 *   bodies it touched (`output.touched`). Then as `view`. A tool sized from the bodies' boxes (an
 *   extrude through all or up to a curved face, a through hole, a revolve up to an object) asks
 *   `EvalContext.reach` or `farthest`, and the engine keys it by what it asked and the answers
 *   (rule B). Answer it only for inputs whose tool reads no body but through such references,
 *   `reach` and `farthest`, and whose evaluation reads the others only through
 *   `touchingBodies` and `explicitBodies` (and the hole's count of holes that reach no body, which
 *   ADR-0024's amendment on the hole shows follows from the touched bodies). An evaluation that
 *   can't show its other reads follow from the touch test hands back no `output.touched` (the hole
 *   with holes that overlap or touch): no tool is kept, and it is keyed by every body.
 */
export type BodyAccess = 'none' | 'read' | 'write' | 'add' | 'view' | 'touch';

/**
 * A feature definition as the kernel sees it: core's data part plus the
 * evaluator (architecture §4.2). One per feature type, in a
 * `FeatureRegistry<KernelFeatureDefinition>`.
 */
export interface KernelFeatureDefinition<I extends FeatureInputs = FeatureInputs>
  extends FeatureDefinition<I> {
  /** Defaults to `write`. */
  bodyAccess?(inputs: I): BodyAccess;
  /**
   * A body this feature outputs that isn't a sound solid is kept, with a
   * warning, instead of failing the feature (the engine's `#checkSound`,
   * ADR-0051's 2026-10-29 amendment): for bodies read from a file, which are
   * the user's data as it is. Defaults to false: Extrudo's own operations
   * must make sound solids.
   */
  keepsBrokenBodies?: boolean;
  /**
   * Builds the feature's result. Synchronous: the engine yields to the event
   * loop between features, not inside one. Throw `KernelError` with a
   * message for the user when the feature can't be built; release every
   * shape you don't return (use `kernel.scope()` and `keep`).
   */
  evaluate(ctx: EvalContext<I>): FeatureOutput;
  /**
   * A feature that **makes features** instead of a result (P5-02's Script,
   * ADR-0070 §1): the engine calls this instead of `evaluate` and evaluates
   * what it returns right after it, in order, each under its own cache key, as
   * if they stood in the timeline there. The generated features' IDs must start
   * with this feature's ID and `.` (`<id>.f3`). Throw `KernelError` (a
   * `ScriptRunError` with its line) when nothing can be made.
   */
  expand?(ctx: ExpandContext<I>): Expansion;
  /**
   * Work outside the kernel's thread before evaluation (ADR-0071 §3).
   * Awaited on a cache miss for stored and generated features; no shapes.
   * Evaluation reads the result as `ctx.prepared`, or reports a thrown error.
   */
  prepare?(ctx: PrepareContext<I>): Promise<unknown>;
  /**
   * The feature as OpenSCAD code (P6-09, ADR-0088 §3), run at export time only,
   * against the last recompute at the feature's place: a node per body it made
   * or changed, built from the versions before it (`ctx.body`), or `null`
   * (`ctx.unsupported`) when these inputs have no OpenSCAD equivalent. Without
   * it, or for a body it leaves out, the body's new version is a polyhedron.
   * Must not change anything; a `KernelError` it throws means `null`.
   */
  csg?(ctx: CsgContext<I>): CsgResult;
}

/** What `expand` is given. */
export interface ExpandContext<I extends FeatureInputs = FeatureInputs> {
  feature: Feature;
  inputs: I;
  /** The document as it is before this feature: the features before it, every parameter. */
  doc: ExtrudoDocument;
  /** Every parameter's value by name (mm, degrees, plain), of the whole document. */
  params: Readonly<Record<string, number>>;
  /** The script runner, when the kernel has one (`KernelApi.enableScripts`). */
  scripts: ScriptHost | undefined;
  /**
   * What a plugin feature reads besides (P6-03, ADR-0077 §3): its expression
   * inputs' values, the design's files (its plugin file), and its references
   * resolved among the bodies before it — a guess warns, a reference that
   * can't be found throws `LostReferenceError`, so Fix References offers it.
   */
  value(input: string): number;
  file(id: AttachmentId): Uint8Array;
  fileType(id: AttachmentId): string;
  fileName(id: AttachmentId): string;
  resolve(ref: GeomRef, options?: ResolveOptions): ResolvedRef;
  /** Adds a warning to the feature's status. */
  warn(message: string): void;
}

/** What `expand` gives back. */
export interface Expansion {
  /** The features to evaluate after this one, in order. */
  features: readonly Feature[];
  /** What the feature printed (a script's `console.log`). */
  log: readonly string[];
  /**
   * The features see only the bodies they make themselves (an inserted
   * design, ADR-0140 §3): each is evaluated on the bodies whose IDs start with
   * the owner's ID and `.`, its result merged back after the others, and its
   * cache key leaves the bodies before the owner out.
   */
  isolated?: boolean;
}

/** What `prepare` may read: the inputs, their values, the design's files and the compilers. */
export type PrepareContext<I extends FeatureInputs = FeatureInputs> = Pick<
  EvalContext<I>,
  'feature' | 'inputs' | 'value' | 'file' | 'fileType' | 'fileName'
> & {
  /**
   * The OpenSCAD compiler (ADR-0071 §3). A `KernelError` when the worker has
   * none: `KernelApi.enableOpenscad()` was not called for this design.
   */
  openscad(): ScadCompiler;
};

export interface EvalContext<I extends FeatureInputs = FeatureInputs> {
  kernel: Kernel;
  /**
   * For a `touch` feature with a kept tool: whether its tool touches a body, as the engine asked
   * it of that body's version (same tool key, same shape: the same answer); undefined when not
   * asked. `touchingBodies` takes it instead of asking again.
   */
  touched?: (body: BodyId) => boolean | undefined;
  /**
   * For a `touch` feature (ADR-0024's rule B): how far the boxes of every body before it (or of
   * `bodies` alone) reach past `point` along the unit `along`, by `reachAlong`, from the engine's
   * box of each body version, whichever bodies the feature sees: unclamped (negative when every
   * box lies behind `point`; the caller clamps if it needs to). The engine keys the tool by what it
   * answered, so a tool whose size comes from the bodies' boxes asks here alone.
   */
  reach?: (point: Vec3, along: Vec3, bodies?: readonly BodyId[]) => number | undefined;
  /**
   * For a `touch` feature (rule B): how far from `point` the lowest and highest corners of every
   * body's box before it lie at most (`farOver`), from the engine's boxes; keyed as `reach` is.
   */
  farthest?: (point: Vec3) => number | undefined;
  feature: Feature;
  /** The inputs, checked against the definition's schema. */
  inputs: I;
  /**
   * The value of an `expr` input, in mm, degrees or plain units. The engine
   * checks every expression before evaluating, so this doesn't fail for an
   * input that exists.
   */
  value(input: string): number;
  /**
   * The bytes of a file of the design (P4-06, ADR-0066 §0), by its
   * attachment ID: an `import` reads its STEP file with this. A `MissingFileError`
   * when the worker doesn't have it, which is the feature's error.
   */
  file(id: AttachmentId): Uint8Array;
  /** The media type of such a file, to tell a STEP file from a mesh. */
  fileType(id: AttachmentId): string;
  /**
   * The name the design's record gives such a file ("bracket.stl"), for a
   * message about it: an `import` says which file it couldn't read or use.
   */
  fileName(id: AttachmentId): string;
  /** The bodies before this feature, in creation order. Don't release them. */
  bodies: ReadonlyMap<BodyId, ShapeHandle>;
  /**
   * The output of a feature this one refers to (through a `ref` input).
   * The engine has checked it exists and succeeded.
   */
  output(feature: FeatureId): FeatureOutput;
  /** The name of a feature of the document ("Extrude1"), for messages; undefined if there is none. */
  featureName(feature: FeatureId): string | undefined;
  /** A stable body ID for the `n`th body this feature creates. */
  bodyId(n?: number): BodyId;
  /** The naming table of a body before this feature (ADR-0005). */
  names(body: BodyId): TopoNames;
  /** Geometry and adjacency of a shape's sub-shapes (cached for bodies). */
  describe(shape: ShapeHandle): ShapeDescription;
  /**
   * Finds the face, edge or vertex a reference names among the bodies
   * before this feature (`resolveRef`, ADR-0005). A guess (fingerprint, or
   * a split face) adds its warning to the feature's status; a reference
   * that can't be found throws a `KernelError` for the user.
   */
  resolve(ref: GeomRef, options?: ResolveOptions): ResolvedRef;
  /**
   * Adds a warning to the feature's status, with the edges it left out by name
   * (`FeatureStatus.edges`, ADR-0171): a fillet or chamfer that dropped chains.
   */
  warn(message: string, edges?: readonly BlamedEdge[]): void;
  /** What the definition's `prepare` resolved to (ADR-0071 §3); undefined without one. */
  prepared?: unknown;
}

export interface FeatureOutput {
  /**
   * The whole body set after this feature (features with `write` access):
   * bodies passed on unchanged keep their handles. The cache owns new ones.
   */
  bodies?: ReadonlyMap<BodyId, ShapeHandle>;
  /**
   * Naming tables of the bodies this feature made or changed (ADR-0005),
   * in step with their shapes' sub-shapes (`namedPrism`, `namedBoolean`…).
   * A body passed on unchanged keeps its table. A new shape without one is
   * named by position (`<type>:<feature>:face#n`), which only lasts as long
   * as its geometry does.
   */
  names?: ReadonlyMap<BodyId, TopoNames>;
  /** Other shapes later features use (a sketch's profile faces), by name. The cache owns them. */
  shapes?: Readonly<Record<string, ShapeHandle>>;
  /** Plain data for later features (plane frames, region IDs). Must be JSON-like. */
  data?: unknown;
  /**
   * Plain data for the UI thread (P2-09): the recompute result carries it
   * per feature (`reports`), and the app reads it from the model store (a
   * sketch's `SketchReport`: its frame and projections). JSON-like.
   */
  report?: unknown;
  /**
   * A `touch` feature's tool and the bodies it touched among every body it was given, in their
   * order (`operate`): what the engine asks the bodies again on a later walk.
   */
  touched?: { tool: ShapeHandle; bodies: readonly BodyId[] };
  /** Turns the status to `warning`. */
  warnings?: readonly string[];
  /**
   * The bodies this feature broke off another (P6-05, ADR-0081 §2): a fresh
   * body ID → the body it was cut from, **only for pieces of a body that
   * existed before this feature** (a copy or a body the feature itself made
   * has no origin). `splitSolids` and Split Body fill it; the engine collects
   * it into `RecomputeResult.origins` (a piece stays with its source's
   * component).
   */
  origins?: ReadonlyMap<BodyId, BodyId>;
  /**
   * Shapes a feature dialog's live preview draws over the model (UI spec
   * §3.4, ADR-0027): an extrude's prism, styled by what it does to the
   * bodies. The cache owns them like the other shapes (they may be the same
   * handles as a new body). Only previews mesh them; a recompute ignores them.
   */
  previewTools?: readonly PreviewTool[];
}

/**
 * How a preview tool is drawn: new bodies and joins translucent, cuts red
 * (UI spec §3.4), an intersection violet, and `skip` a faint ghost of what a
 * pattern's skipped instance would have been (P4-12). A `skip` tool is drawn
 * beside whatever else the preview shows, never instead of it.
 */
export type PreviewToolStyle = 'new' | 'join' | 'cut' | 'intersect' | 'skip';

export interface PreviewTool {
  shape: ShapeHandle;
  style: PreviewToolStyle;
  /**
   * The naming table of `shape` (P3-07): patterns and mirrors replay a
   * feature's tool, and name the copies' faces from it.
   */
  names?: TopoNames;
  /**
   * `shape` holds solids that overlap each other (P3-17: a pattern's instances, which a
   * boolean applies one colour class at a time instead of fusing them): it is for drawing,
   * and not a valid argument of a boolean, so replaying it is refused.
   */
  interferes?: boolean;
}

/** A preview tool as a preview result carries it. */
export interface PreviewToolMesh {
  mesh: BodyMesh;
  style: PreviewToolStyle;
}

/**
 * The error a feature the person stopped carries, while the design opened
 * (ADR-0155) or during an update (ADR-0161): on its timeline chip, in the
 * browser and in the notification history, in the user's words.
 */
export const STOPPED_MESSAGE = 'Stopped: this feature took too long. Try again to build it.';

/**
 * What a stopped feature's own dialog says while its values are still the ones
 * that were stopped (ADR-0155): it isn't built until a value changes. True of a
 * Stop at open and in an update alike (ADR-0161).
 */
export const STOPPED_DRAFT_MESSAGE =
  'Stopped because it took too long, so there is no preview yet. Change a value to build it.';

export interface RecomputeRequest {
  doc: ExtrudoDocument;
  /**
   * Bodies the caller already holds meshes of, by the version it got them
   * with. Results leave out meshes the caller has.
   */
  have?: Readonly<Record<BodyId, string>>;
  /** Features that crashed the kernel before: they are reported as errors, not evaluated again. */
  crashed?: readonly FeatureId[];
  /**
   * Features the person stopped while the design opened (ADR-0155): reported as
   * errors with `STOPPED_MESSAGE`, not evaluated, until the app forgets them.
   */
  stopped?: readonly FeatureId[];
  tessellation?: MeshOptions;
}

export interface PreviewRequest extends RecomputeRequest {
  /** The feature being edited in a dialog: a new one or an edited copy. */
  draft: Feature;
  /** Where it goes in the timeline (for an edited feature, its own index). */
  index: number;
  /**
   * Also mesh the bodies before the draft (`base` in the result): what the
   * view shows and picks while a feature is edited, rolled back to it.
   */
  base?: boolean;
}

export interface BodyResult {
  id: BodyId;
  /** Changes whenever the body's shape does; the same for the same shape across kernel restarts. */
  version: string;
  /** Left out when the request's `have` lists this version. */
  mesh?: BodyMesh;
}

export interface RecomputeStats {
  /** Features evaluated (cache misses), in order. Cache hits aren't listed. */
  evaluated: FeatureId[];
  /** Features whose result came from the cache. */
  reused: number;
  /**
   * Features that took their result with a view of the bodies (`view` and `touch` access, and
   * `read` features with a view), evaluated or from the cache, in order; a `view` or `touch`
   * feature not listed ran as `write`, a `read` feature not listed was keyed by every body before
   * it. Absent from engines before it.
   */
  viewed?: FeatureId[];
  ms: number;
  /** Shapes held by the kernel afterwards (the cache and the current bodies). */
  liveShapes: number;
}

export type RecomputeResult =
  | {
      status: 'done';
      /** Status of every active feature, suppressed ones left out. */
      features: Record<FeatureId, FeatureStatus>;
      /** The bodies at the timeline marker, in creation order. */
      bodies: BodyResult[];
      /**
       * Where each body the walk broke off another came from (P6-05,
       * ADR-0081 §2): a piece → the body it came from, at the marker. A plain
       * record; the app reads it to place a new piece in its source's
       * component. Previews carry it too but nothing reads it there.
       */
      origins: Record<BodyId, BodyId>;
      /**
       * What each unsuppressed joint's frames resolved to at the marker
       * (P6-05, ADR-0081 §4). Recomputes only; never cached.
       */
      joints?: Record<JointId, JointReport>;
      /**
       * Where each `model` annotation resolved at the marker (P6-23, ADR-0126
       * §4). Recomputes only; never cached.
       */
      annotations?: Record<AnnotationId, AnnotationReport>;
      /** `FeatureOutput.report` of every feature that computed and has one. */
      reports: Record<FeatureId, unknown>;
      /**
       * Previews only: the draft's `previewTools`, meshed (absent when it
       * has none or failed). Always meshed, never left out like bodies.
       */
      tools?: PreviewToolMesh[];
      /** Previews with `base`: the bodies before the draft (meshes left out as for `bodies`). */
      base?: BodyResult[];
      stats: RecomputeStats;
    }
  /** A newer request came in; this one stopped between two features. */
  | { status: 'cancelled' };

/**
 * Called with each feature just before it is evaluated (not for cache hits),
 * and once with `undefined` when the walk is past its features (the joint and
 * annotation passes, the meshes): from then on no feature is running, so none
 * can be stopped (ADR-0155).
 */
export type ProgressListener = (feature: FeatureId | undefined) => void;
