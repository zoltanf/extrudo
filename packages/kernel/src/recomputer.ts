/**
 * Keeps the model store in step with the document (architecture §5.1,
 * ADR-0024). Runs on the UI thread and owns the kernel client of one open
 * document.
 *
 * Changes are gathered for `delayMs` and sent together; a request sent
 * while another runs cancels it in the worker. Meshes of bodies that didn't
 * change stay here: each request says which versions it has. When a feature
 * crashes the kernel, it is marked as an error and skipped until it changes.
 * Such a crash doesn't count against the kernel client's restart budget, for
 * up to `MAX_CRASHED_FEATURES` features: each is one feature fewer to try.
 */
import {
  type Annotation,
  type AnnotationReport,
  type AttachmentId,
  activeFeatures,
  type BodyId,
  type CanvasReport,
  type ConstructionReport,
  type DocumentStore,
  type EmbossReport,
  type ExtrudoDocument,
  type Feature,
  type FeatureId,
  type FeatureStatus,
  type GeomRef,
  IMPORT_TYPE,
  type ImportReport,
  importFileOf,
  isCanvasReport,
  isConstructionReport,
  isEmbossReport,
  isImportReport,
  isMeshMediaType,
  isPatternReport,
  isScadMediaType,
  isSweepReport,
  isThreadReport,
  type Joint,
  type JointReport,
  type MeshToSolidReport,
  MODEL_MEDIA_TYPES,
  type ModelProgress,
  type ModelStore,
  makesFeatures,
  type PatternReport,
  PLUGIN_MEDIA_TYPE,
  pluginFileOf,
  type Sheet,
  type SheetAnchors,
  type SheetParts,
  type SimplifyReport,
  type SketchReport,
  type SweepReport,
  type ThreadReport,
} from '@extrudo/core';
import type { ScadParametersResult } from '@extrudo/openscad';
import {
  KernelClient,
  type KernelClientOptions,
  type KernelStatus,
  type SpawnKernel,
} from './client';
import { isMeshToSolidReport, type MeshToSolidFeatureReport } from './features/mesh-to-solid';
import type { SmoothFaces } from './features/offset-face';
import { isOperationReport, type OperationReport } from './features/operation';
import { isSimplifyReport, type SimplifyFeatureReport } from './features/simplify-for-print';
import type { SmoothKind, SubShapeKind } from './history';
import type { BodyTopology, Inspection, InspectTarget, NamedTarget } from './inspect';
import type { Interference } from './interference';
import type { JointCheck, JointCheckRequest } from './joints/check';
import type { MeshRegions } from './kernel';
import { type BodyMesh, type MeshOptions, sameMesh } from './mesh';
import type { StepBody } from './model-export';
import { type PluginCommandResult, pluginCommandFileId } from './plugin-command';
import { canonicalJson, hashString } from './recompute/hash';
import type { BodyResult, PreviewToolMesh, RecomputeResult } from './recompute/types';
import type { ScadExportOptions } from './scad-export/file';
import {
  type BodyExportMesh,
  type CheckProgress,
  type ExportProgress,
  isKernelCrash,
} from './service';
import type { SheetViewProgress, SheetViewRequest, SheetViewResult } from './sheets/views';

export interface RecomputerOptions {
  spawn: SpawnKernel;
  document: DocumentStore;
  model: ModelStore<BodyMesh>;
  /** Changes within this time go out as one request. Default 30 ms. */
  delayMs?: number;
  /**
   * A preview asked for while none is running waits this long, so drafts
   * made in one go send only the last. Default 0 (the next task).
   */
  previewDelayMs?: number;
  /**
   * Heap top, in bytes, over which the kernel worker is replaced between
   * recomputes (P4-12 H4, ADR-0067 §H4). Default `HEAP_RECYCLE_BYTES`;
   * 0 never recycles.
   */
  heapRecycleBytes?: number;
  /**
   * How long one feature runs before an update's Stop is allowed (ADR-0161);
   * `LONG_FEATURE_MS` by default. The app passes what its notice uses.
   */
  longFeatureMs?: number;
  /** The clock for feature start times and that rule; `Date.now` by default (tests inject one). */
  now?: () => number;
  client?: Omit<KernelClientOptions, 'onRestart'>;
  onKernelStatus?(status: KernelStatus, detail?: string): void;
  /**
   * Says the worker was replaced to free memory (P4-12 H4). The app puts it in
   * the notification history, quietly.
   */
  onRecycle?(): void;
  /**
   * The fonts sketch text needs (P4-03, ADR-0058 §4): which font IDs the
   * document uses and where their bytes are. Each one the kernel doesn't have
   * yet is sent before the recompute that needs it. Without this the kernel
   * warns about a font it hasn't got and draws no ink for it.
   */
  fonts?: FontSource;
  /**
   * The files an `import` needs (P4-06, ADR-0066 §0): where the design's own
   * attachments' bytes are. Each one the kernel doesn't have yet is sent
   * before the first recompute or preview that names it, with its media type;
   * the evaluator reads it with `ctx.file`.
   */
  files?: FileSource;
}

/**
 * Heap top over which the kernel worker is thrown away and replaced between
 * recomputes (P4-12 H4). The heap of a long session grows about 11 MB per 100
 * recomputes of a revolve document (ADR-0050 §6; 2026-10-06: 12 MB per 100 in
 * 400, 10.7 in 1200, all of it in `mesh`), and a worker that reaches the
 * browser's limit dies; ending the worker frees it all at once. 1 GiB is about
 * 8,500 such recomputes and well under the browser ceiling; a lower limit was
 * rejected because the cold recompute B9 pays is 8 s (heap-bound probe), so
 * recycling heavy documents more often would pause them for no safety gain.
 */
export const HEAP_RECYCLE_BYTES = 1024 * 1024 * 1024;

/**
 * The features that crashed the kernel whose crashes don't count against its
 * restart budget (3 a minute), per open document: past them the budget
 * applies again, so a design whose every feature traps the kernel still
 * stops (ADR-0024's amendment of 2026-11-10).
 */
export const MAX_CRASHED_FEATURES = 8;

/**
 * After this long in one feature, the notice says "This feature is taking a long
 * time." (ADR-0155's amendment of 2026-11-19) and, during an update after an
 * edit, offers Stop beside Cancel (ADR-0161). Nothing happens by itself.
 * Counted from the feature's start (`ModelProgress.since`), so a new feature
 * starts over. Margin: the repository's slowest single feature is B9's thread,
 * 6.6 s cold in Node on the Ubuntu machine (about 11 s in its browser) and up to
 * 21.5 s on GitHub's runners when an e2e waits for it (`docs/agent/e2e-notes.md`,
 * the kernel-cancel spec): 30 s is 1.4× that worst case and 4.5× the local one.
 */
export const LONG_FEATURE_MS = 30_000;

/** Where the bytes of the fonts a design uses come from (ADR-0058 §4). */
export interface FontSource {
  used(doc: ExtrudoDocument): Iterable<string>;
  /** A font's bytes, or undefined for an ID no source knows. */
  bytes(id: string): Promise<ArrayBuffer | undefined>;
}

/** A preview that waits to be sent (`Recomputer.preview`). */
interface WaitingPreview {
  timer: ReturnType<typeof setTimeout> | undefined;
  start(): void;
  resolve(preview: Preview | undefined): void;
}

/**
 * Where the bytes of a design's own files come from (ADR-0066 §0), and what
 * they are: the media type is the document's attachment record, except for a
 * file the user has just picked for a dialog that is still previewing it and
 * the record isn't in the document yet.
 */
export interface FileSource {
  /** An attachment's bytes, or undefined when the design has no record of it or the file isn't stored. */
  bytes(id: AttachmentId): Promise<ArrayBuffer | undefined>;
  /** What the file is (`model/step`, `model/stl`…); the document's record by default. */
  mediaType?(id: AttachmentId, doc: ExtrudoDocument): string | undefined;
  /**
   * What the file is called, for a message about it (which mesh file is not
   * closed). The document's record by default, which is wrong for a file a
   * dialog previews before the design names it (ADR-0061 §2), so the app says
   * what the file it just picked is called.
   */
  fileName?(id: AttachmentId, doc: ExtrudoDocument): string | undefined;
}

/** A kernel call the user is waiting on (P6-17, ADR-0105 §1). */
export interface Wait {
  /** Unique while it runs, oldest first in `waits`. */
  id: number;
  /** In plain words, for the notice ("Reading the pick…"). */
  label: string;
  /** When the call was made (`Date.now()`). */
  since: number;
  /** A caller whose own panel shows the wait keeps the notice away (ADR-0105 §1). */
  quiet: boolean;
}

/** What a caller may say about its wait (P6-17, ADR-0105 §1). */
export interface WaitOptions {
  /** Overrides the method's default label. */
  label?: string;
  /** Counts the wait but keeps the notice and the busy cursor away. */
  quiet?: boolean;
}

/** The live waits, as an external store (P6-17, ADR-0105 §1). */
export interface KernelWaits {
  /** The waits, oldest first; the same array identity until one changes. */
  get(): readonly Wait[];
  subscribe(listener: () => void): () => void;
}

/**
 * Stop while a design opens (ADR-0155), as the notice and the chip menu read it:
 * an external store like `waits`, the same object until something changes.
 */
export interface StopState {
  /** Features skipped for now, in the order they were stopped. */
  stopped: readonly FeatureId[];
  /**
   * The running (or next) recompute belongs to opening the design: none has
   * finished since it opened, or Try again or Stop started it and the document
   * hasn't changed since. Only then is Stop offered.
   */
  opening: boolean;
  /**
   * A feature is running in a call still with the kernel and no Stop is under
   * way: Stop has something to stop. The notice offers it while opening, or once
   * the feature has run `LONG_FEATURE_MS` in an update (ADR-0161); `stop()`
   * checks the same.
   */
  stoppable: boolean;
  /** A Stop is under way (the worker is being replaced). */
  stopping: boolean;
  /**
   * Cancel was pressed during an update and waits for the running feature to
   * end (ADR-0161): the document is back at the shown model's step, but the
   * kernel takes the new request only between features. The notice says
   * "Cancelling…" and offers Stop alone, which only ends the wait.
   */
  cancelling: boolean;
  /**
   * When the running feature started (`now()`'s clock, as `ModelProgress.since`),
   * while one runs. Also for a call that is no longer the current one: after an
   * edit the worker finishes the old feature first, and the notice keeps counting
   * it for the long rule (ADR-0161).
   */
  since?: number;
  /**
   * The running feature belongs to a call that is no longer the current one (an
   * edit was sent meanwhile). A Stop then records nothing (ADR-0161).
   */
  superseded: boolean;
}

export interface KernelStops {
  get(): StopState;
  subscribe(listener: () => void): () => void;
}

/**
 * Whether two JSON values are equal, whatever the order of their keys: a dialog
 * rebuilds a feature's inputs as new objects (ADR-0155's own-dialog rule).
 */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => sameValue(v, b[i]));
  }
  const ka = Object.keys(a).filter((k) => (a as Record<string, unknown>)[k] !== undefined);
  const kb = Object.keys(b).filter((k) => (b as Record<string, unknown>)[k] !== undefined);
  return (
    ka.length === kb.length &&
    ka.every((k) => sameValue((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
  );
}

/** What a stop is computed from: the feature, the features before it, the parameters, the settings. */
interface StopInputs {
  feature: Feature;
  before: readonly Feature[];
  parameters: ExtrudoDocument['parameters'];
  settings: ExtrudoDocument['settings'];
}

/** Whether `doc` holds these very objects for the feature at `at` (no hashing). */
function sameInputs(inputs: StopInputs, doc: ExtrudoDocument, at: number): boolean {
  return (
    doc.features[at] === inputs.feature &&
    at === inputs.before.length &&
    inputs.before.every((f, i) => doc.features[i] === f) &&
    doc.parameters === inputs.parameters &&
    doc.settings === inputs.settings
  );
}

/** The most stops kept per feature, by value; the oldest goes first. */
export const MAX_STOPS_PER_FEATURE = 8;

/**
 * A stopped feature (ADR-0155). Stops hold by value (its amendment of
 * 2026-11-23): each of `keys` hashes the feature, the features before it, the
 * parameters and the settings at one Stop, up to `MAX_STOPS_PER_FEATURE` of
 * them, so an undo or a Cancel back to any of those values brings the stop
 * back. The `StopInputs` fields are the last matching objects (`matched` is
 * their key), a fast path that skips the hash while nothing changed; `miss`
 * the last objects that matched none, so a run of previews over the same
 * values hashes once.
 */
interface StoppedFeature extends StopInputs {
  keys: string[];
  matched: string;
  miss?: StopInputs;
}

/** The value key of a stop (see `StoppedFeature`). */
function stopKey(
  feature: Feature,
  before: readonly Feature[],
  parameters: ExtrudoDocument['parameters'],
  settings: ExtrudoDocument['settings'],
): string {
  return hashString(canonicalJson({ feature, before, parameters, settings }));
}

export interface Preview {
  features: Record<FeatureId, FeatureStatus>;
  /** The bodies after the draft. Unchanged ones are the model store's own meshes (same objects). */
  bodies: Record<BodyId, BodyMesh>;
  /** The draft's preview tools (ADR-0027); empty when it has none. */
  tools: PreviewToolMesh[];
  /** With `base`: the bodies before the draft (editing a feature shows the model rolled back to it). */
  base?: Record<BodyId, BodyMesh>;
  /** The draft's plane, axis or point when it is a construction feature that computed (P3-05). */
  construction?: ConstructionReport;
  /** The draft's frame when it is a canvas that computed (P4-06, ADR-0066 §5). */
  canvas?: CanvasReport;
  /**
   * The draft's own layout when it is a pattern (P4-12): its instances and
   * series, for the dialog's in-view toggles and count handles. Absent for
   * anything else, or while the draft fails.
   */
  pattern?: PatternReport;
  /**
   * How the draft put its profiles on the face when it is an emboss that
   * computed (P4-12, ADR-0060's amendment): moved, wrapped or projected.
   */
  emboss?: EmbossReport;
  /** The bodies the draft's tool touches when it is an extrude or revolve that computed (ADR-0095). */
  operation?: OperationReport;
  /** The draft's designations when it is a thread that computed (P4-12: "NPT 1/2"). */
  thread?: ThreadReport;
  /**
   * Where the draft's profile sits against the path's start when it is a
   * sweep that computed (P4-12, ADR-0067 §H5's follow-up): the dialog's
   * placement line.
   */
  sweep?: SweepReport;
  /** The draft's report when it is a Mesh to Solid that computed (ADR-0097 §4): the dialog's Result line. */
  meshToSolid?: MeshToSolidReport;
  /** The draft's report when it is a Simplify for Print that computed (ADR-0141 §4): the dialog's count and list. */
  simplify?: SimplifyReport;
}

export class Recomputer {
  readonly client: KernelClient;
  readonly #document: DocumentStore;
  readonly #model: ModelStore<BodyMesh>;
  readonly #fontSource: FontSource | undefined;
  readonly #fileSource: FileSource | undefined;
  readonly #delayMs: number;
  readonly #previewDelayMs: number;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #unsubscribe: (() => void) | undefined;
  #sent: ExtrudoDocument | undefined;
  #sequence = 0;
  /**
   * The undo step the model on screen was computed at (ADR-0111): undefined
   * until a recompute finished, or when that document was inside a transaction.
   */
  #shown: { step: number | undefined } | undefined;
  /** The feature the kernel was computing, to blame for a crash. */
  #current: FeatureId | undefined;
  /** Features that crashed the kernel, as they were then. */
  readonly #crashed = new Map<FeatureId, Feature>();
  /** Features the person stopped while the design opened (ADR-0155); never stored. */
  readonly #stopped = new Map<FeatureId, StoppedFeature>();
  /** The stops that match the document last sent (`#stillStopped`). */
  #active = new Set<FeatureId>();
  /** The send whose call reported `#current`: it is cleared when that call settles. */
  #currentSequence: number | undefined;
  /** See `StopState.opening`: true until a recompute finishes, again after Try again or Stop. */
  #opening = true;
  /** The document of the last finished recompute: a send of another one is an edit. */
  #finishedDoc: ExtrudoDocument | undefined;
  /** The sequence a Stop ended: its rejected call is not a crash. */
  #stoppedSequence: number | undefined;
  #stopping = false;
  /**
   * A Cancel that waits (`StopState.cancelling`): the call running a feature
   * when it was pressed, and the document it went back to.
   */
  #cancel: { sequence: number; doc: ExtrudoDocument } | undefined;
  #stopState: StopState = {
    stopped: [],
    opening: true,
    stoppable: false,
    stopping: false,
    cancelling: false,
    superseded: false,
  };
  readonly #stopListeners = new Set<() => void>();
  /** Meshes held, with the version the kernel gave each. */
  #meshes = new Map<BodyId, { version: string; mesh: BodyMesh }>();
  /** The base meshes of the open dialog's last preview (editing), kept while it is open. */
  #baseMeshes = new Map<BodyId, { version: string; mesh: BodyMesh }>();
  /** The newest draft's preview, waiting until none is running (issue #76). */
  #preview: WaitingPreview | undefined;
  /** A preview is with the kernel; the waiting one goes when it is back. */
  #previewing = false;
  /** Bumped when the dialog closes, so a running preview's answer is dropped. */
  #previewSequence = 0;
  #disposed = false;
  /** Whether this kernel has manifold-3d (P4-06, ADR-0066 §3); a restart forgets it. */
  #meshesEnabled = false;
  /** Whether this kernel has OpenSCAD's compiler (P5-04, ADR-0071 §3); a restart forgets it. */
  #openscadEnabled = false;
  /**
   * Whether this kernel has the script runner (P5-02, ADR-0070 §2), or was
   * asked for it and has none (`false` again after a restart).
   */
  #scriptsAsked = false;
  /**
   * What this kernel has, by resource: a font ID, or `file:<attachment ID>`
   * (ADR-0058 §4, ADR-0066 §0). A restart forgets them all, and `#resend` sends
   * every one again — with mesh bodies, whose module the new kernel has not
   * loaded either (P4-12 H4's recycle takes the same path as a crash).
   */
  readonly #resources = new Set<string>();
  /** A feature dialog's draft is open, so the worker is left alone (P4-12 H4). */
  #drafting = false;
  /** A recycle is running; the heap is asked once per finished recompute. */
  #recycling = false;
  /** The heap has been under the limit since the last recycle, so one is due. */
  #recycleArmed = true;
  readonly #heapRecycleBytes: number;
  readonly #longFeatureMs: number;
  readonly #now: () => number;
  /** When the kernel first reported `#current` (`#now()`). */
  #currentSince = 0;
  readonly #onRecycle: (() => void) | undefined;
  /** The waits the user is on, oldest first (P6-17, ADR-0105 §1). */
  #waitList: Wait[] = [];
  /** What `waits.get()` returns: a new array only when one changed (useSyncExternalStore needs it). */
  #waitSnapshot: readonly Wait[] = [];
  readonly #waitListeners = new Set<() => void>();
  #waitCounter = 0;
  /** The progress last reported and not yet put on the model store (P6-17, ADR-0105 §3). */
  #progress: ModelProgress | undefined;
  /** A frame is scheduled to put the progress on the store. */
  #progressScheduled = false;

  /** The kernel calls the user is waiting on, as the notice's external store (ADR-0105 §1). */
  readonly waits: KernelWaits = {
    get: () => this.#waitSnapshot,
    subscribe: (listener) => {
      this.#waitListeners.add(listener);
      return () => {
        this.#waitListeners.delete(listener);
      };
    },
  };

  /** Stop while a design opens (ADR-0155), as an external store for the notice and the chip menu. */
  readonly stops: KernelStops = {
    get: () => this.#stopState,
    subscribe: (listener) => {
      this.#stopListeners.add(listener);
      return () => {
        this.#stopListeners.delete(listener);
      };
    },
  };

  constructor(options: RecomputerOptions) {
    this.#document = options.document;
    this.#model = options.model;
    this.#fontSource = options.fonts;
    this.#fileSource = options.files;
    this.#delayMs = options.delayMs ?? 30;
    this.#previewDelayMs = options.previewDelayMs ?? 0;
    this.#heapRecycleBytes = options.heapRecycleBytes ?? HEAP_RECYCLE_BYTES;
    this.#longFeatureMs = options.longFeatureMs ?? LONG_FEATURE_MS;
    this.#now = options.now ?? Date.now;
    this.#onRecycle = options.onRecycle;
    this.client = new KernelClient(options.spawn, {
      ...options.client,
      onStatus: (status, detail) => {
        options.client?.onStatus?.(status, detail);
        options.onKernelStatus?.(status, detail);
        if (status === 'failed' && !this.#disposed) {
          this.#model.getState().failed(`The kernel couldn't start: ${detail ?? 'unknown error'}`);
        }
      },
      onRestart: () => this.#resend(),
      // A crash in a feature of the document not known to crash is free (it
      // is skipped from now on), up to MAX_CRASHED_FEATURES of them; any other
      // one counts (a script's generated feature, say, which no list skips).
      counts: () => {
        const id = this.#current;
        return !(
          id !== undefined &&
          !this.#crashed.has(id) &&
          this.#crashed.size < MAX_CRASHED_FEATURES &&
          (this.#sent?.features.some((f) => f.id === id) ?? false)
        );
      },
    });
  }

  /** Starts the kernel, computes the document and follows its changes. */
  start(): void {
    this.#unsubscribe ??= this.#document.subscribe((state, previous) => {
      if (state.doc !== previous.doc) this.#schedule();
    });
    this.#schedule();
  }

  /**
   * Whether Cancel on the "Updating the model…" notice can return the document to
   * the state the model on screen was computed from (ADR-0111): a recompute
   * finished before, no transaction is open, and that step is reachable by undo or
   * redo at the top level.
   */
  canRevertToShown(): boolean {
    const state = this.#document.getState();
    if (!this.#shown || state.transactionDepth > 0) return false;
    return state.canRevertTo(this.#shown.step);
  }

  /**
   * Does it: one undo/redo run, one document change. Returns whether it changed
   * anything. When a feature is running, the new request waits for it to end:
   * the stop store says `cancelling` until it does (ADR-0161).
   */
  revertToShown(): boolean {
    if (!this.canRevertToShown() || !this.#shown) return false;
    if (!this.#document.getState().revertTo(this.#shown.step)) return false;
    if (this.#current !== undefined && this.#currentSequence !== undefined) {
      this.#cancel = { sequence: this.#currentSequence, doc: this.#document.getState().doc };
      this.#notifyStops();
    }
    return true;
  }

  /**
   * Whether Cancel would only undo (ADR-0161): the shown model's step is behind
   * the document in the undo stack, so going back to it undoes steps and redoes
   * none. Ctrl+Z runs Cancel only then; after an undo whose update runs long,
   * the shown step is on the redo stack and Ctrl+Z stays a plain undo.
   */
  revertToShownUndoes(): boolean {
    if (!this.canRevertToShown() || !this.#shown) return false;
    const { step } = this.#shown;
    return step === undefined || this.#document.getState().hasStep(step);
  }

  /**
   * Whether a Cancel waits for the running feature (`StopState.cancelling`):
   * the call that ran it when Cancel was pressed is still with the kernel, and
   * the document is still the one Cancel went back to.
   */
  #cancelling(): boolean {
    return (
      this.#cancel !== undefined &&
      !this.#disposed &&
      this.#currentSequence === this.#cancel.sequence &&
      this.#document.getState().doc === this.#cancel.doc
    );
  }

  /**
   * Stops the feature the kernel is computing while the design opens (ADR-0155):
   * the worker is replaced (`KernelClient.restart`, the memory recycle's path),
   * and the design is computed again without that feature, which fails with
   * `STOPPED_MESSAGE` until it is tried again or forgotten. The document is not
   * touched.
   *
   * The running feature is the one the kernel last reported, for as long as the
   * call that reported it is with the kernel: a newer send (an edit, a roll-back)
   * doesn't end it, the worker finishes the old feature first. The stop is
   * recorded against the document as it is now: an edited feature in its new
   * version; a feature the document no longer reaches (rolled past, suppressed,
   * deleted) is not recorded at all, but the worker is still replaced, which
   * ends the old call.
   *
   * During an update after an edit (ADR-0161) the same Stop is allowed once the
   * running feature has run `longFeatureMs`; the update's notice stays (it
   * doesn't turn into "Preparing your design…").
   *
   * While a Cancel waits (`StopState.cancelling`, ADR-0161) Stop only ends the
   * wait: the worker is replaced and nothing is recorded, since the running
   * feature belongs to the document Cancel left. No long time is needed.
   *
   * Resolves with the stopped feature; undefined when nothing was recorded, or
   * nothing could be stopped: neither opening nor long, no feature running (resources still
   * going out, the kernel past its features or restarting), a Stop already
   * under way, or the feature finished before the worker could be ended (the
   * kernel's last messages are let in first).
   */
  async stop(): Promise<FeatureId | undefined> {
    if (!this.#canStop()) return undefined;
    const id = this.#current as FeatureId;
    // Opening, or an update whose feature has taken long (ADR-0161): an update's
    // stop keeps the update's notice (not "Preparing…") for the rebuild.
    const opening = this.#opening;
    // A Cancel waiting for the feature: Stop ends the wait and records nothing.
    const cancelling = this.#cancelling();
    this.#stopping = true;
    this.#notifyStops();
    try {
      // The race (ADR-0155): what the worker already said lands first. If the
      // feature finished meanwhile (another one started, the walk ended, the
      // call came back), there is nothing to stop. A send that started
      // meanwhile doesn't matter: the worker is still on the old feature.
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (this.#disposed || this.#current !== id) return undefined;
      if (cancelling ? !this.#cancelling() : !this.#mayStop()) return undefined;
      // In an update, a call that is no longer the current one ran the feature with
      // values the document no longer has (ADR-0161): nothing to record, the edit builds.
      const superseded = !opening && this.#currentSequence !== this.#sequence;
      const doc = this.#document.getState().doc;
      const at = doc.features.findIndex((f) => f.id === id);
      const feature = doc.features[at];
      const reached =
        !cancelling &&
        !superseded &&
        feature !== undefined &&
        !feature.suppressed &&
        at < doc.timelineMarker;
      if (reached) {
        this.#record(id, {
          feature,
          before: doc.features.slice(0, at),
          parameters: doc.parameters,
          settings: doc.settings,
        });
        this.#active.add(id);
      }
      // The send now under way gets the restart's rejection: not a crash.
      this.#stoppedSequence = this.#sequence;
      if (opening && !cancelling) this.#opening = true;
      this.#cancel = undefined;
      this.#notifyStops();
      try {
        await this.client.restart();
      } catch {
        // A kernel that can't start again says so through the kernel status.
      }
      return reached && this.#active.has(id) ? id : undefined;
    } finally {
      this.#stopping = false;
      this.#notifyStops();
    }
  }

  /**
   * Whether `stop` would stop something now: a feature reported by a call still
   * with the kernel (`#current` is cleared when that call settles), while
   * opening, once it has taken long, or while a Cancel waits for it.
   */
  #canStop(): boolean {
    return this.#running() && (this.#mayStop() || this.#cancelling());
  }

  /** A feature is running in a call still with the kernel, and no Stop is under way. */
  #running(): boolean {
    return !this.#disposed && !this.#stopping && this.#current !== undefined;
  }

  /**
   * Whether a Stop is allowed for the running feature: while the design opens
   * (ADR-0155), or once it has run `#longFeatureMs` in an update (ADR-0161).
   */
  #mayStop(): boolean {
    return this.#opening || this.#now() - this.#currentSince >= this.#longFeatureMs;
  }

  /** Records a stop at these values; a feature keeps up to `MAX_STOPS_PER_FEATURE`. */
  #record(id: FeatureId, inputs: StopInputs): void {
    const key = stopKey(inputs.feature, inputs.before, inputs.parameters, inputs.settings);
    const keys = (this.#stopped.get(id)?.keys ?? []).filter((k) => k !== key);
    keys.push(key);
    this.#stopped.set(id, {
      ...inputs,
      keys: keys.slice(-MAX_STOPS_PER_FEATURE),
      matched: key,
    });
  }

  /** Whether a feature is stopped for now (ADR-0155): its chip menu offers Try again. */
  isStopped(id: FeatureId): boolean {
    return this.#active.has(id);
  }

  /**
   * Try again (ADR-0155): forgets the stop and computes the design again, with
   * no limit; the notice shows as while the design opened, with Stop. Returns
   * whether the feature was stopped.
   */
  retry(id: FeatureId): boolean {
    // Only a stop that applies now; Try again forgets it for good: the stop at
    // these values (the feature's stops at other values stay).
    const stop = this.#stopped.get(id);
    if (!this.#active.has(id) || !stop || this.#disposed) return false;
    stop.keys = stop.keys.filter((k) => k !== stop.matched);
    if (stop.keys.length === 0) this.#stopped.delete(id);
    this.#active.delete(id);
    this.#opening = true;
    this.#notifyStops();
    // The document hasn't changed, so the send has to be asked for.
    this.#sent = undefined;
    this.#schedule();
    return true;
  }

  #notifyStops(): void {
    const next: StopState = {
      stopped: [...this.#active],
      opening: this.#opening,
      stoppable: this.#running(),
      stopping: this.#stopping,
      cancelling: this.#cancelling(),
      ...(this.#current !== undefined && { since: this.#currentSince }),
      superseded: this.#current !== undefined && this.#currentSequence !== this.#sequence,
    };
    const prev = this.#stopState;
    if (
      prev.opening === next.opening &&
      prev.cancelling === next.cancelling &&
      prev.since === next.since &&
      prev.superseded === next.superseded &&
      prev.stoppable === next.stoppable &&
      prev.stopping === next.stopping &&
      prev.stopped.length === next.stopped.length &&
      prev.stopped.every((id, i) => id === next.stopped[i])
    ) {
      return;
    }
    this.#stopState = next;
    for (const listener of this.#stopListeners) listener();
  }

  /**
   * The stops that apply to `doc` (ADR-0155, by value since its amendment of
   * 2026-11-23): the feature is reached by the marker and it, the features
   * before it, the parameters and the settings have the values they had when
   * it was stopped. A stop that doesn't match is left out, not forgotten, so an
   * undo or a Cancel back to those values brings it back; only Try again and
   * closing the design forget a stop for good.
   */
  #stillStopped(doc: ExtrudoDocument): FeatureId[] {
    const active: FeatureId[] = [];
    for (const [id, stop] of this.#stopped) {
      const at = doc.features.findIndex((f) => f.id === id);
      const feature = doc.features[at];
      if (!feature || at >= doc.timelineMarker) continue;
      // The same objects as the last match (nothing changed), or as the last miss.
      // (Try again may have forgotten the last match's key.)
      if (!sameInputs(stop, doc, at) || !stop.keys.includes(stop.matched)) {
        if (stop.miss && sameInputs(stop.miss, doc, at)) continue;
        const inputs: StopInputs = {
          feature,
          before: doc.features.slice(0, at),
          parameters: doc.parameters,
          settings: doc.settings,
        };
        const key = stopKey(feature, inputs.before, inputs.parameters, inputs.settings);
        if (!stop.keys.includes(key)) {
          stop.miss = inputs;
          continue;
        }
        // Values stopped before, in new objects (an undo, a Cancel): the fast path's now.
        Object.assign(stop, inputs, { matched: key, miss: undefined });
      }
      active.push(id);
    }
    this.#active = new Set(active);
    return active;
  }

  /** Stops following the document and shuts the kernel down. */
  dispose(): void {
    this.#disposed = true;
    // A stop lives as long as the open design (ADR-0155).
    this.#stopped.clear();
    this.#active.clear();
    this.#cancel = undefined;
    this.#unsubscribe?.();
    clearTimeout(this.#timer);
    this.#endPreview();
    if (this.#waitList.length > 0) {
      this.#waitList = [];
      this.#notifyWaits();
    }
    this.client.dispose();
  }

  /**
   * Runs one kernel call as a named wait (P6-17, ADR-0105 §1): it is listed
   * while `work` runs and dropped when the promise settles either way. A
   * caller that knows better passes `{ label }`; one whose own panel shows the
   * wait passes `{ quiet: true }`.
   */
  async #wait<T>(
    label: string,
    options: WaitOptions | undefined,
    work: () => Promise<T>,
  ): Promise<T> {
    const wait: Wait = {
      id: ++this.#waitCounter,
      label: options?.label ?? label,
      since: Date.now(),
      quiet: options?.quiet ?? false,
    };
    this.#waitList.push(wait);
    this.#notifyWaits();
    try {
      return await work();
    } finally {
      const at = this.#waitList.indexOf(wait);
      if (at >= 0) this.#waitList.splice(at, 1);
      this.#notifyWaits();
    }
  }

  #notifyWaits(): void {
    this.#waitSnapshot = [...this.#waitList];
    for (const listener of this.#waitListeners) listener();
  }

  /**
   * Reports how far a recompute is at most once per animation frame
   * (P6-17, ADR-0105 §3). The last value always lands: a report while one is
   * scheduled replaces the pending one, and the frame puts the newest.
   */
  #reportProgress(progress: ModelProgress): void {
    this.#progress = progress;
    if (this.#progressScheduled) return;
    this.#progressScheduled = true;
    const flush = () => {
      this.#progressScheduled = false;
      const value = this.#progress;
      this.#progress = undefined;
      if (value) this.#model.getState().setProgress(value);
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(flush);
    else setTimeout(flush, 16);
  }

  /**
   * Previews a feature dialog's draft at `index` in the timeline. One
   * preview runs at a time: a draft asked for meanwhile waits for it, and a
   * newer draft takes the place of a waiting one, which resolves `undefined`
   * (a handle drag shows every answer the kernel can give, not only the one
   * after the pointer stops; issue #76). A running preview still resolves
   * with its own answer. Resolves `undefined` too after `endPreview`, or when
   * the preview fails.
   */
  preview(
    draft: Feature,
    index: number,
    options: { base?: boolean } = {},
  ): Promise<Preview | undefined> {
    this.#supersedePreview();
    // A dialog is open from its first draft until it closes: the worker is not
    // thrown away under it (P4-12 H4).
    this.#drafting = true;
    const sequence = this.#previewSequence;
    return new Promise((resolve) => {
      const waiting: WaitingPreview = {
        timer: undefined,
        resolve,
        start: () => {
          this.#preview = undefined;
          this.#previewing = true;
          this.#runPreview(draft, index, options, sequence)
            .then(resolve, () => resolve(undefined))
            .finally(() => {
              this.#previewing = false;
              const next = this.#preview;
              if (next) {
                clearTimeout(next.timer);
                next.start();
              }
            });
        },
      };
      this.#preview = waiting;
      if (!this.#previewing) waiting.timer = setTimeout(waiting.start, this.#previewDelayMs);
    });
  }

  async #runPreview(
    draft: Feature,
    index: number,
    options: { base?: boolean },
    sequence: number,
  ): Promise<Preview | undefined> {
    const ended = () => sequence !== this.#previewSequence || this.#disposed;
    const doc = this.#document.getState().doc;
    const have = { ...this.#have(), ...this.#baseHave() };
    // A preview's draft isn't in the document yet, so its file goes now.
    await this.#sendResources(doc, [draft]);
    if (ended()) return undefined;
    // A stopped feature stays skipped in a dialog's preview too (ADR-0155). In
    // its own dialog it stays skipped until a value changes: opening Edit
    // Feature to lower a count must not start the slow computation by itself.
    const stopped = this.#stillStopped(doc).filter((id) => {
      if (id !== draft.id) return true;
      const stop = this.#stopped.get(id);
      return stop !== undefined && sameValue(stop.feature.inputs, draft.inputs);
    });
    this.#notifyStops();
    const result = await this.client.call((api) =>
      api.preview({
        doc,
        draft,
        index,
        have,
        ...(stopped.length > 0 && { stopped }),
        ...(options.base && { base: true }),
      }),
    );
    if (ended() || result.status !== 'done') return undefined;
    const bodies: Record<BodyId, BodyMesh> = {};
    for (const body of result.bodies) {
      const mesh = body.mesh ?? this.#held(body) ?? this.#heldBase(body);
      if (mesh) bodies[body.id] = mesh;
    }
    let base: Record<BodyId, BodyMesh> | undefined;
    if (result.base) {
      base = {};
      const held = new Map<BodyId, { version: string; mesh: BodyMesh }>();
      for (const body of result.base) {
        const mesh = body.mesh ?? this.#held(body) ?? this.#heldBase(body);
        if (!mesh) continue;
        base[body.id] = mesh;
        held.set(body.id, { version: body.version, mesh });
      }
      this.#baseMeshes = held;
    }
    const own = result.reports[draft.id];
    return {
      features: result.features,
      bodies,
      tools: result.tools ?? [],
      ...(base && { base }),
      ...(isConstructionReport(own) && { construction: own }),
      ...(isCanvasReport(own) && { canvas: own }),
      ...(isPatternReport(own) && { pattern: own }),
      ...(isEmbossReport(own) && { emboss: own }),
      ...(isOperationReport(own) && { operation: own }),
      ...(isThreadReport(own) && { thread: own }),
      ...(isSweepReport(own) && { sweep: own }),
      ...(isMeshToSolidReport(own) && { meshToSolid: withoutKind(own) }),
      ...(isSimplifyReport(own) && { simplify: simplifyOf(own) }),
    };
  }

  /**
   * The persistent reference of a face, edge or vertex of a body the model
   * store shows (by its mesh index, or by its persistent name: a sheet view's
   * curve carries that), or with `base` of the last preview's
   * base, with its fingerprint (ADR-0005): what a feature dialog's
   * selection field stores. Undefined if the kernel no longer has it or
   * can't be reached.
   */
  async reference(
    body: BodyId,
    kind: SubShapeKind,
    index: number | string,
    base = false,
    options?: WaitOptions,
  ): Promise<GeomRef | undefined> {
    try {
      return await this.#wait('Reading the pick…', options, () =>
        this.client.call((api) => api.reference(body, kind, index, base)),
      );
    } catch {
      return undefined;
    }
  }

  /**
   * The edges (mesh indices, the edge itself included) of the tangent
   * chain around an edge of a body the model store shows (P3-01): what a
   * fillet rounds together. Undefined if the kernel can't say.
   */
  async tangentChain(
    body: BodyId,
    index: number,
    base = false,
    kind: SmoothKind = 'edge',
    options?: WaitOptions,
  ): Promise<number[] | undefined> {
    try {
      return await this.#wait('Following the tangent chain…', options, () =>
        this.client.call((api) => api.tangentChain(body, index, base, kind)),
      );
    } catch {
      return undefined;
    }
  }
  /**
   * Mesh to Solid's region preview (ADR-0097 §5) of a mesh body the model
   * store shows, or with `base` of the last preview's base (editing the
   * feature that replaced it): a surface per triangle (in `BodyMesh.indices`
   * / 3 order) and a kind per surface. Undefined on any error: a solid body,
   * a bad tolerance, a body that is gone, a kernel that can't be reached.
   */
  async meshRegions(
    body: BodyId,
    tolerance: number,
    base = false,
    options?: WaitOptions,
  ): Promise<MeshRegions | undefined> {
    try {
      return await this.#wait('Reading the mesh…', options, () =>
        this.client.call((api) => api.meshRegions(body, tolerance, base)),
      );
    } catch {
      return undefined;
    }
  }

  /**
   * The faces the Offset Face dialog picks for clicks on `faces` of a body the
   * model store shows, and the rounds next to them that keep their radius
   * (ADR-0051's second amendment). Undefined if the kernel can't say.
   */
  async smoothFaces(
    body: BodyId,
    faces: readonly number[],
    base = false,
    keepRounds = false,
    options?: WaitOptions,
  ): Promise<SmoothFaces | undefined> {
    try {
      return await this.#wait('Reading the mesh…', options, () =>
        this.client.call((api) => api.smoothFaces(body, faces, base, keepRounds)),
      );
    } catch {
      return undefined;
    }
  }
  /**
   * The faces the Remove Faces dialog and Delete take for clicks on `faces`
   * of a body the model store shows: a hole whole, a round's smooth run,
   * else the face (ADR-0099 §5). Undefined if the kernel can't say.
   */
  async removeFacesPick(
    body: BodyId,
    faces: readonly number[],
    base = false,
    options?: WaitOptions,
  ): Promise<number[] | undefined> {
    try {
      return await this.#wait('Reading the mesh…', options, () =>
        this.client.call((api) => api.removeFacesPick(body, faces, base)),
      );
    } catch {
      return undefined;
    }
  }

  /**
   * Bodies the model store shows, tessellated for STL and 3MF (P2-12):
   * welded meshes at `tessellation`. Rejects if the kernel can't do it.
   */
  exportMeshes(
    bodies: readonly BodyId[],
    tessellation: MeshOptions,
    onProgress?: ExportProgress,
    options?: WaitOptions,
  ): Promise<BodyExportMesh[]> {
    return this.#wait('Meshing for export…', options, () =>
      this.client.call((api) => api.exportMeshes(bodies, tessellation, onProgress)),
    );
  }

  /** Bodies the model store shows as one STEP AP242 file, each a product with its name. */
  exportStep(bodies: readonly StepBody[], options?: WaitOptions): Promise<string> {
    return this.#wait('Exporting STEP…', options, () =>
      this.client.call((api) => api.exportStep(bodies)),
    );
  }

  /** Bodies the model store shows as an OpenSCAD file (P6-09, ADR-0088). */
  exportScad(request: ScadExportOptions, options?: WaitOptions): Promise<string> {
    return this.#wait('Exporting OpenSCAD…', options, () =>
      this.client.call((api) => api.exportScad(request)),
    );
  }

  /**
   * Measures what the model store shows (P2-13): bodies, faces, edges and
   * vertices by mesh index. Rejects if the kernel can't do it.
   */
  inspect(targets: readonly InspectTarget[], options?: WaitOptions): Promise<Inspection> {
    return this.#wait('Measuring…', options, () => this.client.call((api) => api.inspect(targets)));
  }

  /**
   * Measures what the model store shows by persistent name (ADR-0171's slice 2
   * amendment): bodies, and faces, edges and vertices of them by name. Rejects
   * with the kernel's message when a body or a name isn't there.
   */
  inspectNamed(targets: readonly NamedTarget[], options?: WaitOptions): Promise<Inspection> {
    return this.#wait('Measuring…', options, () =>
      this.client.call((api) => api.inspectNamed(targets)),
    );
  }

  /**
   * A body's faces (and with `edges` its edges) of what the model store
   * shows, each by persistent name with its measure (ADR-0171's slice 2
   * amendment); the counts only past the kernel's limit.
   */
  topology(
    body: BodyId,
    request?: { edges?: boolean },
    options?: WaitOptions,
  ): Promise<BodyTopology> {
    return this.#wait('Measuring…', options, () =>
      this.client.call((api) => api.topology(body, request)),
    );
  }

  /** The overlapping pairs among `bodies` (#89), on the last finished recompute. */
  interference(bodies: readonly BodyId[], options?: WaitOptions): Promise<Interference[]> {
    return this.#wait('Checking for interference…', options, () =>
      this.client.call((api) => api.interference(bodies)),
    );
  }

  /**
   * A joint's frames resolved against what the model store shows (P6-05,
   * ADR-0081 §4): the Joint dialog's readout. Undefined if the kernel can't say.
   */
  async resolveJoint(joint: Joint, options?: WaitOptions): Promise<JointReport | undefined> {
    try {
      return await this.#wait('Reading the joint…', options, () =>
        this.client.call((api) => api.resolveJoint(joint)),
      );
    } catch {
      return undefined;
    }
  }

  /**
   * Where an annotation is against what the model store shows (P6-23,
   * ADR-0126 §4): the agent tools' check of a reference before storing it.
   * Undefined if the kernel can't say.
   */
  async resolveAnnotation(
    annotation: Annotation,
    options?: WaitOptions,
  ): Promise<AnnotationReport | undefined> {
    try {
      return await this.#wait('Reading the annotation…', options, () =>
        this.client.call((api) => api.resolveAnnotation(annotation)),
      );
    } catch {
      return undefined;
    }
  }

  /**
   * The clearance check along a joint's motion on what the model store shows
   * (P6-05 J3, ADR-0081 §4). The next recompute, a newer check or
   * `cancelCheck` stops it (rejects with `isCheckCancelled`).
   */
  checkJoint(
    request: JointCheckRequest,
    onProgress?: CheckProgress,
    options?: WaitOptions,
  ): Promise<JointCheck> {
    return this.#wait('Checking the clearance…', options, () =>
      this.client.call((api) => api.checkJoint(request, onProgress)),
    );
  }

  /** Stops a running clearance check. */
  cancelCheck(): void {
    this.client.call((api) => api.cancelCheck()).catch(() => {});
  }

  /**
   * Sheet views of what the model store shows (P6-24 S2), one at a time;
   * `onView` hears each and may stop the run, as may `cancelSheetViews`
   * (rejects with `isSheetViewsCancelled`).
   */
  sheetViews(
    requests: readonly SheetViewRequest[],
    onView?: SheetViewProgress,
    options?: WaitOptions,
  ): Promise<SheetViewResult[]> {
    return this.#wait('Computing the sheet views…', options, () =>
      this.client.call((api) => api.sheetViews(requests, onView)),
    );
  }

  /**
   * The version of each body the model store holds now (the last finished
   * recompute's, `BodyResult.version`), which a sheet view result's
   * `versions` are compared with to tell stale lines (P6-24 S2).
   */
  bodyVersions(): Record<BodyId, string> {
    return this.#have();
  }

  /** Stops running sheet views before their next view. */
  cancelSheetViews(): void {
    this.client.call((api) => api.cancelSheetViews()).catch(() => {});
  }

  /**
   * A sheet's dimension anchors against what the model store shows (P6-24
   * S3): per dimension, per anchor, its state and 3D geometry. Undefined if
   * the kernel can't say (keep the last result then).
   */
  async resolveSheet(sheet: Sheet, options?: WaitOptions): Promise<SheetAnchors | undefined> {
    try {
      return await this.#wait("Reading the sheet's dimensions…", options, () =>
        this.client.call((api) => api.resolveSheet(sheet)),
      );
    } catch {
      return undefined;
    }
  }

  /**
   * What a sheet's parts lists need of the model (P6-24 S5): per list, its
   * view's bodies and their measures. Undefined if the kernel can't say
   * (keep the last result then).
   */
  async sheetParts(sheet: Sheet, options?: WaitOptions): Promise<SheetParts | undefined> {
    try {
      return await this.#wait("Reading the sheet's parts lists…", options, () =>
        this.client.call((api) => api.sheetParts(sheet)),
      );
    } catch {
      return undefined;
    }
  }

  /** The dialog closed: drops a pending preview. */
  endPreview(): void {
    this.#endPreview();
    this.client.call((api) => api.endPreview()).catch(() => {});
  }

  #endPreview(): void {
    this.#supersedePreview();
    this.#previewSequence++;
    this.#drafting = false;
    this.#baseMeshes = new Map();
  }

  #supersedePreview(): void {
    if (!this.#preview) return;
    clearTimeout(this.#preview.timer);
    this.#preview.resolve(undefined);
    this.#preview = undefined;
  }

  #schedule(): void {
    if (this.#timer !== undefined || this.#disposed) return;
    this.#timer = setTimeout(() => {
      this.#timer = undefined;
      void this.#send();
    }, this.#delayMs);
    // Until the send says `computing`, the status still describes the last result.
    this.#model.getState().setPending(true);
  }

  /** After a kernel restart: the new kernel has an empty cache and needs the document again. */
  #resend(): void {
    this.#sent = undefined;
    // The new kernel has neither fonts nor files (ADR-0058 §4, ADR-0066 §0),
    // nor the mesh kernel a mesh body needs (ADR-0066 §3).
    this.#resources.clear();
    this.#meshesEnabled = false;
    this.#scriptsAsked = false;
    this.#openscadEnabled = false;
    this.#schedule();
  }

  /**
   * Sends what the kernel doesn't have yet and what these features need: the
   * document's fonts (the sketch evaluator shapes text with them) and the
   * files its `import` features name, plus a preview's own draft. A font ID
   * never changes under its ID and a file's bytes are content-addressed
   * (ADR-0061 §1), so once per kernel is enough. A font no source knows is
   * left out (the sketch warns about it); a file the design has no record of,
   * or whose bytes aren't stored, is left out too, and the feature says the
   * file is missing.
   */
  async #sendResources(doc: ExtrudoDocument, extra: readonly Feature[] = []): Promise<void> {
    const fonts = this.#fontSource;
    if (fonts) {
      for (const id of fonts.used(doc)) {
        if (this.#resources.has(id) || this.#disposed) continue;
        const data = await fonts.bytes(id);
        if (this.#disposed) return;
        if (!data) continue;
        await this.client.call((api) => api.addFont(id, data));
        this.#resources.add(id);
      }
    }
    // A script needs the runner in the worker (ADR-0070 §2): only now, once per
    // kernel, so a design without one never loads QuickJS. A kernel started
    // without a runner refuses, and the script's own status says so.
    if (!this.#scriptsAsked && !this.#disposed) {
      // A plugin feature runs in the same sandbox (ADR-0077 §4).
      if ([...doc.features, ...extra].some((f) => makesFeatures(f.type))) {
        this.#scriptsAsked = true;
        try {
          await this.client.call((api) => api.enableScripts());
        } catch (error) {
          if (isKernelCrash(error)) throw error;
        }
      }
    }
    const files = this.#fileSource;
    if (!files) return;
    const ids = importFiles(doc, extra);
    for (const id of ids) {
      const key = `file:${id}`;
      if (this.#resources.has(key) || this.#disposed) continue;
      const mediaType = files.mediaType?.(id, doc) ?? doc.attachments?.[id]?.mediaType;
      if (!mediaType) continue;
      const data = await files.bytes(id);
      if (this.#disposed) return;
      if (!data) continue;
      const fileName = files.fileName?.(id, doc) ?? doc.attachments?.[id]?.fileName;
      await this.client.call((api) => api.addFile(id, data, mediaType, fileName));
      this.#resources.add(key);
    }
    const types = ids.map((id) => files.mediaType?.(id, doc) ?? doc.attachments?.[id]?.mediaType);
    // A `.scad` file needs OpenSCAD's compiler in the worker, and manifold-3d
    // with it (P5-04, ADR-0071 §3): once per kernel, and only for a design
    // (or a dialog's draft) that imports one.
    if (!this.#openscadEnabled && !this.#disposed && types.some(isScadMediaType)) {
      await this.client.call((api) => api.enableOpenscad());
      this.#openscadEnabled = true;
      this.#meshesEnabled = true;
    }
    // A mesh file needs manifold-3d in the worker (ADR-0066 §3). Only now, and
    // once per kernel: a design without a mesh import never loads it.
    if (!this.#meshesEnabled && !this.#disposed && types.some(isMeshMediaType)) {
      await this.client.call((api) => api.enableMeshes());
      this.#meshesEnabled = true;
    }
  }

  /**
   * The customizer variables of a `.scad` file of the design, or of the one
   * the Import dialog just picked (P5-04 slice 2, ADR-0071 §5): the file goes
   * to the kernel first, like a preview's, and OpenSCAD with it.
   */
  async scadParameters(id: AttachmentId, options?: WaitOptions): Promise<ScadParametersResult> {
    try {
      return await this.#wait("Reading the file's variables…", options, async () => {
        const doc = this.#document.getState().doc;
        const probe = {
          id: 'scad-parameters',
          type: IMPORT_TYPE,
          name: 'Import',
          suppressed: false,
          inputs: { file: { kind: 'file', id } },
        } as unknown as Feature;
        await this.#sendResources(doc, [probe]);
        return await this.client.call((api) => api.scadParameters(id));
      });
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  /**
   * Runs an installed plugin's command in the worker (P6-03 slice 2, ADR-0077
   * §5) on the document up to the timeline marker. The plugin's file goes to
   * the worker first, once per kernel under `plugin:<id>@<version>` like any
   * resource, so a restarted or recycled worker (`#resend` forgets them all)
   * gets it again with the next command. A crash or a refusal is a failed
   * result, worded, never a throw.
   */
  async runPluginCommand(
    request: {
      plugin: { id: string; name: string; version: string };
      /** The installed file's bytes, asked only when this kernel doesn't have them yet. */
      bytes(): Promise<Uint8Array>;
      commandId: string;
      selection: readonly GeomRef[];
    },
    options?: WaitOptions,
  ): Promise<PluginCommandResult> {
    const { id, name, version } = request.plugin;
    const fileId = pluginCommandFileId(id, version);
    const key = `file:${fileId}`;
    try {
      return await this.#wait('Running the plugin…', options, async () => {
        if (!this.#resources.has(key)) {
          const bytes = await request.bytes();
          const data = new Uint8Array(bytes.byteLength);
          data.set(bytes);
          await this.client.call((api) =>
            api.addFile(
              fileId as AttachmentId,
              data.buffer,
              PLUGIN_MEDIA_TYPE,
              `${id}.extrudo-plugin`,
            ),
          );
          this.#resources.add(key);
        }
        const full = this.#document.getState().doc;
        const marker = full.timelineMarker;
        // Annotations may name sketches past the marker (ADR-0126) and sheets bodies past
        // it (ADR-0143); a command can't read either.
        const { annotations: _notes, annotationCounter: _counter, sheets: _sheets, ...rest } = full;
        const doc: ExtrudoDocument = {
          ...rest,
          features: full.features.slice(0, marker),
          timelineMarker: marker,
          // A group may name features past the marker; a command can't group anyway.
          groups: [],
        };
        return await this.client.call((api) =>
          api.runPluginCommand({
            fileId,
            commandId: request.commandId,
            doc,
            selection: request.selection,
          }),
        );
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { ok: false, error: { message: `${name} ${version}: ${message}` }, log: [] };
    }
  }

  async #send(): Promise<void> {
    const doc = this.#document.getState().doc;
    if (doc === this.#sent || this.#disposed) {
      this.#model.getState().setPending(false);
      return;
    }
    const state = this.#document.getState();
    const step = state.transactionDepth === 0 ? { step: state.lastStepId() } : undefined;
    this.#sent = doc;
    const sequence = ++this.#sequence;
    this.#model.getState().computing();
    this.#progress = undefined;
    const crashed = this.#stillCrashed(doc);
    const stopped = this.#stillStopped(doc);
    // A send of another document than the last result's is an edit: Stop is
    // only for opening (ADR-0155), so Cancel (ADR-0111) and Stop never meet.
    if (this.#finishedDoc !== undefined && doc !== this.#finishedDoc) this.#opening = false;
    this.#notifyStops();
    // Progress (P6-17, ADR-0105 §3): the active features are the steps; the
    // kernel reports each as it starts, and the reported feature's position
    // among them is how far it is. A script's generated feature isn't in the
    // list and keeps the last `done`.
    const steps = activeFeatures(doc);
    const stepOf = new Map(steps.map((f, i) => [f.id, i]));
    let done = 0;
    // When the reported feature started (ADR-0105's amendment of 2026-11-19): a
    // feature reported again (prepared, then evaluated) keeps its first time.
    let reported: FeatureId | undefined;
    let since = 0;
    let result: RecomputeResult;
    try {
      await this.#sendResources(doc);
      if (sequence !== this.#sequence || this.#disposed) return;
      result = await this.client.call((api) =>
        api.recompute({ doc, have: this.#have(), crashed, stopped }, (id) => {
          if (sequence !== this.#sequence) return;
          this.#current = id;
          this.#currentSequence = id === undefined ? undefined : sequence;
          if (id !== undefined && id !== reported) {
            reported = id;
            since = this.#now();
          }
          if (id !== undefined) this.#currentSince = since;
          this.#notifyStops();
          // Past the last feature (joints, annotations, meshes): nothing runs; the
          // notice says "Building the model…" (ADR-0155's amendment of 2026-11-19).
          if (id === undefined) {
            if (reported !== undefined) {
              this.#reportProgress({
                done,
                total: steps.length,
                feature: reported,
                since,
                building: true,
              });
            }
            return;
          }
          const at = stepOf.get(id);
          if (at !== undefined) done = at;
          this.#reportProgress({ done, total: steps.length, feature: id, since });
        }),
      );
    } catch (error) {
      if (sequence !== this.#sequence || this.#disposed) return;
      this.#progress = undefined;
      // A Stop ended this call by replacing the worker (ADR-0155): not a crash,
      // nothing to blame; the restart's resend computes without the feature.
      if (isKernelCrash(error) && this.#stoppedSequence === sequence) return;
      if (isKernelCrash(error)) {
        const culprit = this.#current && doc.features.find((f) => f.id === this.#current);
        if (culprit) this.#crashed.set(culprit.id, culprit);
        // KernelClient restarts the kernel and #resend follows, unless it gave up.
        if (this.client.status !== 'failed') return;
      }
      this.#model.getState().failed(error instanceof Error ? error.message : String(error));
      return;
    } finally {
      // The call that reported the running feature came back: it isn't running.
      if (this.#currentSequence === sequence) {
        this.#current = undefined;
        this.#currentSequence = undefined;
      }
      // A Cancel waiting for this call has landed (ADR-0161).
      if (this.#cancel?.sequence === sequence) this.#cancel = undefined;
      this.#notifyStops();
    }
    if (sequence !== this.#sequence || result.status !== 'done' || this.#disposed) return;
    this.#progress = undefined;

    const meshes = new Map<BodyId, { version: string; mesh: BodyMesh }>();
    let missing = false;
    for (const body of result.bodies) {
      const mesh = body.mesh ? this.#kept(body.id, body.mesh) : this.#held(body);
      if (mesh) meshes.set(body.id, { version: body.version, mesh });
      else missing = true;
    }
    this.#meshes = meshes;
    if (missing) {
      // The kernel thought we had a mesh we don't: ask again for everything.
      this.#resend();
      return;
    }
    // Unchanged records keep their identity, so views that read them don't redraw.
    const previous = this.#model.getState();
    // Construction features report their plane, axis or point; canvases their
    // frame; STEP imports their bodies' colours; sketches theirs (P3-05,
    // P4-06, P4-12).
    const features: Record<FeatureId, FeatureStatus> = { ...result.features };
    const sketches: Record<string, unknown> = {};
    const construction: Record<string, unknown> = {};
    const canvases: Record<string, unknown> = {};
    const imports: Record<string, unknown> = {};
    for (const [id, report] of Object.entries(result.reports)) {
      if (isConstructionReport(report)) construction[id] = report;
      else if (isCanvasReport(report)) canvases[id] = report;
      else if (isImportReport(report)) imports[id] = report;
      else if (isThreadReport(report)) continue;
      // Mesh to Solid's report goes with the feature status, not the model store.
      else if (isMeshToSolidReport(report)) {
        const status = features[id as FeatureId];
        if (status) features[id as FeatureId] = { ...status, meshToSolid: withoutKind(report) };
      } else if (isSimplifyReport(report)) {
        // So is Simplify for Print's (ADR-0141 §4).
        const status = features[id as FeatureId];
        if (status) features[id as FeatureId] = { ...status, simplify: simplifyOf(report) };
      } else sketches[id] = report;
    }
    const bodies = Object.fromEntries([...meshes].map(([id, { mesh }]) => [id, mesh]));
    this.#shown = step;
    // A finished result ends opening (ADR-0155): later sends are edits unless
    // Try again or Stop asks for one.
    this.#finishedDoc = doc;
    this.#opening = false;
    this.#notifyStops();
    this.#model.getState().computed({
      features: sameStatuses(previous.features, features) ? previous.features : features,
      bodies: sameRecord(previous.bodies, bodies) ? previous.bodies : bodies,
      sketches: sameReports(previous.sketches, sketches)
        ? previous.sketches
        : (sketches as Record<FeatureId, SketchReport>),
      construction: sameReports(previous.construction, construction)
        ? previous.construction
        : (construction as Record<FeatureId, ConstructionReport>),
      canvases: sameReports(previous.canvases, canvases)
        ? previous.canvases
        : (canvases as Record<FeatureId, CanvasReport>),
      imports: sameReports(previous.imports, imports)
        ? previous.imports
        : (imports as Record<FeatureId, ImportReport>),
      origins: result.origins,
      ...(result.joints && {
        joints: sameReports(previous.joints, result.joints) ? previous.joints : result.joints,
      }),
      ...(result.annotations && {
        annotations: sameReports(previous.annotations, result.annotations)
          ? previous.annotations
          : result.annotations,
      }),
      stats: {
        ms: result.stats.ms,
        evaluated: result.stats.evaluated.length,
        reused: result.stats.reused,
      },
      doc,
    });
    // Between recomputes, never under a dialog: a worker whose heap has grown
    // too large is thrown away and the new one recomputes cold, while the model
    // store keeps showing this result until it arrives (P4-12 H4).
    void this.#recycleIfBig();
  }

  /**
   * Replaces the kernel worker when its heap top has passed the limit (P4-12
   * H4). The result the model store has is untouched: `restart` goes through
   * the client's restart path, so the fonts are sent again and the document
   * recomputed cold by the next send.
   */
  async #recycleIfBig(): Promise<void> {
    if (this.#disposed || this.#recycling || this.#drafting || this.#heapRecycleBytes <= 0) return;
    let top: number;
    try {
      ({ top } = await this.client.call((api) => api.heap()));
    } catch {
      // A kernel that can't answer is the crash path's business, not this one.
      return;
    }
    // Under the limit: a later growth past it is worth a fresh worker.
    if (top <= this.#heapRecycleBytes) {
      this.#recycleArmed = true;
      return;
    }
    // Over it, but not since it was under: a fresh worker whose own heap
    // already passes the limit (the limit is below what the WASM starts with)
    // must not put the restart loop going.
    if (!this.#recycleArmed || this.#disposed || this.#drafting) return;
    this.#recycleArmed = false;
    this.#recycling = true;
    try {
      await this.client.restart();
      this.#onRecycle?.();
    } catch {
      // Restarting failed; the status bar says so through the kernel status.
    } finally {
      this.#recycling = false;
    }
  }

  /** Crashed features that haven't changed since; forgets the others. */
  #stillCrashed(doc: ExtrudoDocument): FeatureId[] {
    const current = new Map(doc.features.map((f) => [f.id, f]));
    for (const [id, feature] of this.#crashed) {
      if (current.get(id) !== feature) this.#crashed.delete(id);
    }
    return [...this.#crashed.keys()];
  }

  #have(): Record<BodyId, string> {
    return Object.fromEntries([...this.#meshes].map(([id, { version }]) => [id, version]));
  }

  /** The held base meshes a preview may leave out (where the model has another version). */
  #baseHave(): Record<BodyId, string> {
    const have: Record<BodyId, string> = {};
    for (const [id, { version }] of this.#baseMeshes) {
      if (this.#meshes.get(id)?.version !== version) have[id] = version;
    }
    return have;
  }

  #heldBase(body: BodyResult): BodyMesh | undefined {
    const held = this.#baseMeshes.get(body.id);
    return held?.version === body.version ? held.mesh : undefined;
  }

  /**
   * A mesh the kernel sent for the model, or the mesh this already holds for the body when the two
   * are the same in every field (`sameMesh`; ADR-0024's amendment of 2026-11-24). The kernel
   * sends a body again whenever its version changes, and a version changes with the cache key of
   * the feature that made it, which takes in every body-writing feature before it: an edit of the
   * first of many plates sends every later plate again, each the same as before. Handing out the
   * held object keeps everything the page keeps by mesh (the view's bodies, bounds, pick index).
   * Previews don't: bodies a draft leaves alone already come back by version (`#held`), and
   * while an existing feature is edited the view shows only the bodies before it.
   */
  #kept(id: BodyId, mesh: BodyMesh): BodyMesh {
    const held = this.#meshes.get(id)?.mesh;
    return held && sameMesh(held, mesh) ? held : mesh;
  }

  #held(body: BodyResult): BodyMesh | undefined {
    const held = this.#meshes.get(body.id);
    return held?.version === body.version ? held.mesh : undefined;
  }
}

/** The attachments the document's `import` features name, and a preview draft's own. */
function importFiles(doc: ExtrudoDocument, extra: readonly Feature[]): AttachmentId[] {
  const out = new Set<AttachmentId>();
  for (const feature of [...doc.features, ...extra]) {
    const id = importFileOf(feature);
    if (id) out.add(id);
    // A plugin feature's plugin file, which the kernel runs (ADR-0077 §4).
    const plugin = pluginFileOf(feature);
    if (plugin) out.add(plugin);
  }
  // Generated imports are not stored features: scripts and plugin features may
  // read any model attachment.
  if ([...doc.features, ...extra].some((feature) => makesFeatures(feature.type))) {
    for (const [id, attachment] of Object.entries(doc.attachments ?? {})) {
      if (MODEL_MEDIA_TYPES.includes(attachment.mediaType as (typeof MODEL_MEDIA_TYPES)[number])) {
        out.add(id as AttachmentId);
      }
    }
  }
  return [...out];
}

function sameRecord<T>(a: Readonly<Record<string, T>>, b: Readonly<Record<string, T>>): boolean {
  const keys = Object.keys(a);
  const other = Object.keys(b);
  return (
    keys.length === other.length && keys.every((key, i) => other[i] === key && a[key] === b[key])
  );
}

/** Whether the kernel's reports (plain JSON) say what the model store already has. */
function sameReports(a: Readonly<Record<string, unknown>>, b: Readonly<Record<string, unknown>>) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function sameStatuses(
  a: Readonly<Record<string, FeatureStatus>>,
  b: Readonly<Record<string, FeatureStatus>>,
): boolean {
  const keys = Object.keys(a);
  const other = Object.keys(b);
  return (
    keys.length === other.length &&
    keys.every((key, i) => {
      const [x, y] = [a[key], b[key]];
      return (
        other[i] === key &&
        x?.status === y?.status &&
        x?.message === y?.message &&
        JSON.stringify(x?.refs) === JSON.stringify(y?.refs) &&
        JSON.stringify(x?.edges) === JSON.stringify(y?.edges) &&
        JSON.stringify(x?.meshToSolid) === JSON.stringify(y?.meshToSolid) &&
        JSON.stringify(x?.simplify) === JSON.stringify(y?.simplify)
      );
    })
  );
}

/** Simplify for Print's feature report as the status and the preview carry it: without its `kind`. */
function simplifyOf({ kind: _, ...report }: SimplifyFeatureReport): SimplifyReport {
  return report;
}

/** Mesh to Solid's feature report as the status and the preview carry it: without its `kind`. */
function withoutKind({ kind: _, ...report }: MeshToSolidFeatureReport): MeshToSolidReport {
  return report;
}
