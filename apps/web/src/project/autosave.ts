/**
 * Autosave (FR-PRJ-03, P0-08): every document change is saved shortly after
 * edits stop, with a status the app bar shows. Undo and redo are changes
 * too. A save that fails keeps the status at `error` until the next change
 * or `retry()` succeeds; a change made during a save is saved right after.
 *
 * The thumbnail a save leads to stays off the edit's critical path
 * (ADR-0102 §1): it is taken in idle time, waits while the app is busy (a
 * recompute, a pointer button down), is skipped when what it would show is
 * unchanged, and `flush()` takes a pending one at once.
 */
import type { DocumentStore, ExtrudoDocument } from '@extrudo/core';
import type { ProjectId, ProjectStore } from '@extrudo/storage';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { whenIdle } from '../idle';

export type SaveStatus = 'saved' | 'unsaved' | 'saving' | 'error';

export interface AutosaveState {
  status: SaveStatus;
  /** Why the last save failed, in plain words. */
  error: string | undefined;
  /** ISO time of the last successful save. */
  savedAt: string | undefined;
}

export interface Autosaver extends StoreApi<AutosaveState> {
  /** Saves now if anything is unsaved, and waits for it. */
  flush(): Promise<void>;
  /**
   * Stores the design as it is now, through the same one-at-a-time path as
   * every save (after a save on its way), whether or not this autosaver saw
   * the change (it may have been disposed of, or be in error), and throws if
   * that fails. Unlike `flush`, it never forces the thumbnail: that still
   * waits for idle time and `thumbnailReady` (in the app `modelSettled`: no
   * recompute running or pending), so it shows the design once the model has
   * computed it (Load from disk, ADR-0065 amendment of 2026-12-09).
   */
  store(): Promise<void>;
  /**
   * The document this autosaver's last successful save stored, or undefined
   * before its first: a linked file that holds it is owed nothing (Load from
   * disk, ADR-0065 amendment of 2026-12-09).
   */
  lastStored(): ExtrudoDocument | undefined;
  /**
   * Stores the design as it is now through `save` ("Save version", whose
   * store writes the design too), after a save of this autosaver on its way,
   * and once `save` resolves records that document as `lastStored()`, unless
   * a save of this autosaver succeeded meanwhile: then its later document
   * stays recorded. Which of the two landed last is not known, so storage may
   * hold the version's older document then; that side is safe, because the
   * recorded document is newer than any a linked file is held to, so the file
   * is owed a write (of what storage holds), never skipped wrongly. A save of this
   * autosaver that failed meanwhile stored nothing and changes nothing. The
   * status is left as it is: a failed autosave stays in error and is tried
   * again. Not a save of this autosaver: `flush`, `closeAutosaver` and
   * `allSaved` don't wait for it. Throws what `save` throws (ADR-0065,
   * amendment of 2026-12-09: what reading the file left out).
   */
  storeWith<T>(save: (doc: ExtrudoDocument) => Promise<T>): Promise<T>;
  /**
   * Resolves once every `storeWith` running now has settled: a linked
   * project's close waits for it, so a version stored while the page closed
   * is `lastStored()` before the close decides whether the file is owed it.
   */
  storesSettled(): Promise<void>;
  retry(): Promise<void>;
  dispose(): void;
}

export interface AutosaveOptions {
  store: DocumentStore;
  projects: ProjectStore;
  /** Quiet time after the last change before saving, in ms. */
  delay?: number;
  /** A fresh thumbnail after each save, in idle time; failures are ignored. */
  thumbnail?: () => Promise<Blob | null>;
  /**
   * What the thumbnail would show (the document, the camera): when every item
   * is identical (`===`) to the last thumbnail's, none is taken.
   */
  thumbnailKey?: () => readonly unknown[];
  /** False while the app is busy (a recompute, a pointer button down): the thumbnail waits. */
  thumbnailReady?: () => boolean;
}

export const AUTOSAVE_DELAY = 800;

/** Every autosaver that hasn't been disposed of: what `saveEverything` flushes. */
const live = new Set<Autosaver>();
/** The design each autosaver saves: what `allStored(id)` picks by. */
const designs = new WeakMap<Autosaver, () => ProjectId>();

export function createAutosaver(options: AutosaveOptions): Autosaver {
  const { store, projects } = options;
  const delay = options.delay ?? AUTOSAVE_DELAY;
  const state = createStore<AutosaveState>()(() => ({
    status: 'saved',
    error: undefined,
    savedAt: undefined,
  }));

  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void> | undefined;
  let dirty = false;
  let disposed = false;
  let stored: ExtrudoDocument | undefined;
  /** How many of its own saves have succeeded: `storeWith` records only with none meanwhile. */
  let succeeded = 0;
  /** The `storeWith` calls running. */
  const onBehalf = new Set<Promise<unknown>>();

  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void save(), delay);
  };

  const save = (): Promise<void> => {
    clearTimeout(timer);
    timer = undefined;
    if (running) return running;
    if (!dirty) return Promise.resolve();
    running = (async () => {
      dirty = false;
      state.setState({ status: 'saving' });
      try {
        const doc = store.getState().doc;
        const summary = await projects.save(doc);
        stored = doc;
        succeeded++;
        // A closed design takes no thumbnail. Its viewport is unmounted and
        // has cleared its snapshot by then; this is a safety net.
        if (!disposed) thumbnails.request(summary.id);
        state.setState({
          status: dirty ? 'unsaved' : 'saved',
          error: undefined,
          savedAt: summary.modified,
        });
      } catch (error) {
        dirty = true;
        state.setState({ status: 'error', error: messageOf(error) });
      } finally {
        running = undefined;
      }
      // Changes that came in while saving.
      if (dirty && state.getState().status === 'unsaved' && !disposed) schedule();
    })();
    return running;
  };

  const thumbnails = createThumbnailer(options);

  const unsubscribe = store.subscribe((s, prev) => {
    if (s.doc === prev.doc || disposed) return;
    dirty = true;
    if (!running && state.getState().status !== 'error') state.setState({ status: 'unsaved' });
    if (running) return;
    schedule();
  });

  const autosaver: Autosaver = Object.assign(state, {
    async flush() {
      await running;
      await save();
      await thumbnails.flush();
    },
    async store() {
      while (running) await running;
      // No await from here to the save: it is the next one, and holds the
      // design as it is now.
      dirty = true;
      await save();
      const { status, error } = state.getState();
      if (status === 'error') throw new Error(error ?? 'The design could not be saved.');
    },
    lastStored: () => stored,
    async storeWith<T>(fn: (doc: ExtrudoDocument) => Promise<T>): Promise<T> {
      const task = (async () => {
        while (running) await running;
        // No await from here to the call: it stores the design as it is now.
        const doc = store.getState().doc;
        const before = succeeded;
        const result = await fn(doc);
        if (succeeded === before) stored = doc;
        return result;
      })();
      onBehalf.add(task);
      const done = () => void onBehalf.delete(task);
      task.then(done, done);
      return task;
    },
    async storesSettled() {
      await Promise.allSettled([...onBehalf]);
    },
    retry: () => save(),
    dispose() {
      disposed = true;
      clearTimeout(timer);
      thumbnails.cancel();
      unsubscribe();
      live.delete(autosaver);
    },
  });
  live.add(autosaver);
  designs.set(autosaver, () => store.getState().doc.id);
  return autosaver;
}

/**
 * The thumbnail nobody asked for (after a save, a new project's first). None
 * once the 3D view lost its context (`losses`, the page's count): drawing it
 * again risks the second loss that makes the browser block WebGL for the site
 * (#259).
 */
export function automaticThumbnail(
  snapshot: (() => Promise<Blob | null>) | undefined,
  losses: number,
): Promise<Blob | null> {
  if (losses > 0 || !snapshot) return Promise.resolve(null);
  return snapshot();
}

/**
 * Whether the viewport shows the document as it is: a recompute has finished
 * and none is running or about to start. After a change the recomputer waits
 * a moment (`pending`) before it says `computing`, and meanwhile `status`
 * still describes the last result, so a thumbnail taken then would show the
 * bodies from before the change under the new document's key.
 */
export function modelSettled(model: { status: string; pending: boolean }): boolean {
  return !model.pending && model.status !== 'computing' && model.status !== 'idle';
}

/** Whether two thumbnail keys show the same picture: every item identical. */
export function sameThumbnailKey(
  a: readonly unknown[] | undefined,
  b: readonly unknown[],
): boolean {
  return a !== undefined && a.length === b.length && a.every((item, i) => item === b[i]);
}

/**
 * The autosaver's thumbnails: one pending request at a time (a later save
 * replaces it), taken in idle time once `thumbnailReady` allows.
 */
function createThumbnailer({ projects, thumbnail, thumbnailKey, thumbnailReady }: AutosaveOptions) {
  let pending: ProjectId | undefined;
  let cancelIdle: (() => void) | undefined;
  let taking: Promise<void> | undefined;
  let lastKey: readonly unknown[] | undefined;

  const take = (id: ProjectId): Promise<void> => {
    const key = thumbnailKey?.();
    if (key && sameThumbnailKey(lastKey, key)) return Promise.resolve();
    taking = (async () => {
      const png = await thumbnail?.().catch(() => null);
      if (png) {
        await projects.setThumbnail(id, png).catch(() => {});
        lastKey = key;
      }
    })().finally(() => {
      taking = undefined;
      if (pending) schedule();
    });
    return taking;
  };

  const run = () => {
    cancelIdle = undefined;
    if (!pending || taking) return;
    if (thumbnailReady && !thumbnailReady()) return schedule();
    const id = pending;
    pending = undefined;
    void take(id);
  };

  const schedule = () => {
    if (!cancelIdle) cancelIdle = whenIdle(run);
  };

  return {
    request(id: ProjectId) {
      if (!thumbnail) return;
      pending = id;
      if (!taking) schedule();
    },
    /** Takes a pending thumbnail now, busy or not, and waits for any being taken. */
    async flush() {
      await taking;
      if (!pending) return;
      cancelIdle?.();
      cancelIdle = undefined;
      const id = pending;
      pending = undefined;
      await take(id);
    },
    cancel() {
      cancelIdle?.();
      cancelIdle = undefined;
      pending = undefined;
    },
  };
}

function messageOf(error: unknown): string {
  if (error instanceof DOMException && error.name === 'QuotaExceededError') {
    return 'The browser is out of storage space for this site.';
  }
  return error instanceof Error ? error.message : String(error);
}

/** Closing autosavers' last saves, by design. */
const pending = new Map<Promise<void>, ProjectId | undefined>();

/** Versions closed pages were still storing (`storeWith`), by design: what `allStored` waits for too. */
const storing = new Map<Promise<void>, ProjectId | undefined>();

/**
 * Flushes and disposes of an autosaver without waiting, for when its page
 * closes. `allSaved()` waits for these, so the home screen lists fresh data;
 * `allStored()` also for a version the page was still storing.
 */
export function closeAutosaver(autosaver: Autosaver): void {
  const id = designs.get(autosaver)?.();
  const done = autosaver
    .flush()
    .catch(() => {})
    .finally(() => {
      autosaver.dispose();
      pending.delete(done);
    });
  pending.set(done, id);
  const versions = autosaver
    .storesSettled()
    .catch(() => {})
    .finally(() => storing.delete(versions));
  storing.set(versions, id);
}

/**
 * A store of `id` that no autosaver runs (a rescue copy going in before a
 * page reads the design to edit it): `allStored(id)` waits for it too, so the
 * design's editing lock is not let go while it runs (ADR-0170).
 */
export function storingOutside(id: ProjectId, task: Promise<unknown>): void {
  const done = task
    .then(
      () => {},
      () => {},
    )
    .finally(() => storing.delete(done));
  storing.set(done, id);
}

/**
 * Saves every open design now (for a reload the person asked for, ADR-0054) and says whether
 * everything is stored: false while a save failed, so the caller must not reload.
 */
export async function saveEverything(): Promise<boolean> {
  await allSaved();
  await Promise.all([...live].map((autosaver) => autosaver.flush().catch(() => {})));
  return [...live].every((autosaver) => autosaver.getState().status === 'saved');
}

/** Resolves once every closing autosaver has finished its last save. */
export async function allSaved(): Promise<void> {
  await Promise.all([...pending.keys()]);
}

/**
 * Resolves once every closing autosaver of `id` has finished its last save and
 * every version its page was still storing has landed (a version writes the
 * design too), with no bound: the next editing tab of a design (ADR-0170)
 * waits for it, and not for another design's. The home screen and an open in
 * the same tab wait for `allSaved` only.
 */
export async function allStored(id: ProjectId): Promise<void> {
  const of = (tasks: Map<Promise<void>, ProjectId | undefined>) =>
    [...tasks].filter(([, design]) => design === id).map(([task]) => task);
  await Promise.all([...of(pending), ...of(storing)]);
}
