/**
 * Linked files when two things happen at once (ADR-0065 §3, amendment of
 * 2026-12-09): a write-back that arrives while one runs, Save As… or Load from
 * disk during a write, two saves to the folder at once, two opens of one file.
 * Each test holds a write, a hash or a read open until it lets it go, so the
 * order is the one it names.
 */

import {
  addParameter,
  createDocument,
  createDocumentStore,
  type ExtrudoDocument,
  FORMAT_VERSION,
  loadNotice,
  type Parameter,
  type ParameterId,
} from '@extrudo/core';
import * as storage from '@extrudo/storage';
import {
  type LinkedFile,
  memoryProjectStore,
  type ProjectStore,
  readArchive,
  sha256Hex,
  writeArchive,
} from '@extrudo/storage';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ToastOptions } from '../design-system';
import type { ExternalFiles, FolderFile, LinkedFolders, Platform } from '../platform';
import { openExternalFile, saveProjectAs } from './actions';
import {
  AUTOSAVE_DELAY,
  allSaved,
  closeAutosaver,
  createAutosaver,
  modelSettled,
} from './autosave';
import {
  LINKED_CLOSE_WAIT_MS,
  linkedClosing,
  linkedSettled,
  settledForOpen,
} from './linkedClosing';
import { createLinkedProject } from './linkedFolder';
import { createLinkSync, type LinkContext, type LinkOutcome, type LinkTimer } from './linkedSync';
import { restoreDocument, sameDesign, saveVersion } from './versions';

// The hash goes through a spy, so a test can hold one open (race (c)).
vi.mock('@extrudo/storage', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@extrudo/storage')>();
  return { ...actual, sha256HexAsync: vi.fn(actual.sha256HexAsync) };
});
const hashSpy = vi.mocked(storage.sha256HexAsync);

/** What a test set up and must take down (an autosave's store subscription). */
const cleanups: (() => void)[] = [];

/** The hash at once, so nothing waits for Node's thread pool (fake timers can't). */
const quickHash = (bytes: Uint8Array) => Promise.resolve(sha256Hex(bytes));

beforeEach(() => {
  hashSpy.mockImplementation(quickHash);
});

afterEach(() => {
  hashSpy.mockReset();
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.useRealTimers();
});

/** A promise and the function that settles it. */
function held<T = void>() {
  let release!: (value: T) => void;
  const promise = new Promise<T>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

/** Lets every pending promise settle: 20 ms, on fake timers when a test runs on them. */
const settle = () =>
  vi.isFakeTimers()
    ? vi.advanceTimersByTimeAsync(20)
    : new Promise((resolve) => setTimeout(resolve, 20));

/** A timer the test fires itself. */
function fakeTimer() {
  const queued = new Map<number, () => void>();
  let handle = 0;
  const timer: LinkTimer = {
    later(fn) {
      queued.set(++handle, fn);
      return handle;
    },
    cancel: (h) => void queued.delete(h as number),
  };
  return {
    timer,
    count: () => queued.size,
    fire: () => {
      const all = [...queued.values()];
      queued.clear();
      for (const fn of all) fn();
    },
  };
}

/**
 * A linked sync whose writes wait until the test lets each one finish
 * (`release`), or go straight through once `auto` is set.
 */
function syncSetup({ linked = true } = {}) {
  const { timer, fire, count } = fakeTimer();
  let clock = 100_000;
  let state = 1;
  let disk: { bytes: Uint8Array; modified: number } = { bytes: new Uint8Array([0]), modified: 500 };
  let link: LinkedFile | undefined = linked
    ? { file: 'Bracket.extrudo', modified: 500, sha256: sha256Hex(disk.bytes) }
    : undefined;
  const pending: { bytes: Uint8Array; release: () => void }[] = [];
  const written: number[] = [];
  const reported: LinkOutcome[] = [];
  let auto = false;
  /** Runs before each look at the file's time (a test's other program, or a hold). */
  let beforeOnDisk: (() => Promise<void> | void) | undefined;
  let failWrites = 0;
  let onDiskCalls = 0;
  const ctx: LinkContext = {
    link: () => link,
    saveLink: async (next) => {
      link = next;
    },
    onDisk: async () => {
      onDiskCalls++;
      await beforeOnDisk?.();
      return disk.modified;
    },
    read: async () => disk.bytes,
    archive: async () => new Uint8Array([state]),
    write: async (_name, bytes) => {
      if (failWrites > 0) {
        failWrites--;
        throw new Error('The disk is full.');
      }
      if (!auto) {
        const gate = held();
        pending.push({ bytes, release: gate.release });
        await gate.promise;
      }
      disk = { bytes, modified: disk.modified + 1_000 };
      written.push(bytes[0] as number);
      return disk.modified;
    },
    report: (outcome) => void reported.push(outcome),
    now: () => clock,
    timer,
  };
  return {
    sync: createLinkSync(ctx),
    pending,
    written,
    reported,
    fire,
    timers: count,
    edit: (next: number) => {
      state = next;
    },
    advance: (ms: number) => {
      clock += ms;
    },
    auto: () => {
      auto = true;
      for (const p of pending.splice(0)) p.release();
    },
    get disk() {
      return disk;
    },
    set disk(value) {
      disk = value;
    },
    get link() {
      return link;
    },
    set beforeOnDisk(fn: (() => Promise<void> | void) | undefined) {
      beforeOnDisk = fn;
    },
    failNextWrite: () => {
      failWrites = 1;
    },
    onDiskCalls: () => onDiskCalls,
  };
}

describe('(a) a write-back that arrives while one runs', () => {
  it('a close during a running write ends with the newest state on disk', async () => {
    const t = syncSetup();
    const first = t.sync.saved();
    await vi.waitFor(() => expect(t.pending).toHaveLength(1));
    // An edit autosave saved, then the project closes while the first write is
    // on its way.
    t.edit(2);
    await t.sync.saved();
    const closing = t.sync.flush();
    t.auto();
    await first;
    expect(await closing).toMatchObject({ kind: 'written' });
    expect([...t.disk.bytes]).toEqual([2]);
    expect(t.written).toEqual([1, 2]);
  });

  it('saves during a running write give one trailing write, after the throttle', async () => {
    const t = syncSetup();
    const first = t.sync.saved();
    await vi.waitFor(() => expect(t.pending).toHaveLength(1));
    t.edit(2);
    await t.sync.saved();
    t.edit(3);
    await t.sync.saved();
    t.auto();
    await first;
    await settle();
    // Nothing more yet: the throttle counts from the write that just ended.
    expect(t.written).toEqual([1]);
    expect(t.timers()).toBe(1);
    t.fire();
    await vi.waitFor(() => expect(t.written).toEqual([1, 3]));
    await settle();
    expect(t.timers()).toBe(0);
  });
});

describe("(c) two writes, the first one's hash slow", () => {
  it('a second Save to Linked Folder that waited for the first is skipped; the link holds the bytes written', async () => {
    const t = syncSetup();
    t.auto();
    // The first write's hash finishes after everything else.
    const slowHash = held<string>();
    hashSpy.mockImplementationOnce(async (bytes) => {
      await slowHash.promise;
      return sha256Hex(bytes);
    });
    const one = t.sync.link('Bracket.extrudo');
    t.edit(2);
    const two = t.sync.link('Bracket.extrudo');
    await settle();
    slowHash.release('');
    expect(await two).toEqual({ kind: 'skipped' });
    await one;
    await settle();
    expect(t.link).toEqual({
      file: 'Bracket.extrudo',
      modified: t.disk.modified,
      sha256: sha256Hex(t.disk.bytes),
    });
    // So nothing looks changed on disk later.
    expect(await t.sync.check()).toEqual({ kind: 'skipped' });
  });

  it('Save to Linked Folder, then a save and a close: both write, and the link is on the last bytes', async () => {
    const t = syncSetup({ linked: false });
    t.auto();
    const slowHash = held<string>();
    hashSpy.mockImplementationOnce(async (bytes) => {
      await slowHash.promise;
      return sha256Hex(bytes);
    });
    const linking = t.sync.link('Bracket.extrudo');
    await vi.waitFor(() => expect(t.written).toEqual([1]));
    // The first write is on disk, its link not recorded yet: an edit, its
    // save, and the project closes.
    t.edit(2);
    await t.sync.saved();
    const closing = t.sync.flush();
    await settle();
    expect(t.written).toEqual([1]);
    slowHash.release('');
    expect(await linking).toMatchObject({ kind: 'written' });
    expect(await closing).toMatchObject({ kind: 'written' });
    expect(t.written).toEqual([1, 2]);
    expect(t.link).toEqual({
      file: 'Bracket.extrudo',
      modified: t.disk.modified,
      sha256: sha256Hex(new Uint8Array([2])),
    });
  });
});

/** A folder whose writes and reads the test can hold. */
function heldFolder() {
  const files = new Map<string, { bytes: Uint8Array; modified: number }>();
  const holds = { write: false, read: false };
  const fails = { write: 0, list: 0, read: 0 };
  const waiting: (() => void)[] = [];
  const pause = async (on: boolean) => {
    if (!on) return;
    const gate = held();
    waiting.push(gate.release);
    await gate.promise;
  };
  const folders: LinkedFolders = {
    link: async () => undefined,
    current: async () => ({
      name: 'Designs',
      permission: async () => 'granted',
      request: async () => true,
      list: async (): Promise<FolderFile[]> => {
        if (fails.list > 0) {
          fails.list--;
          throw new Error('The folder is out of reach.');
        }
        return [...files.entries()].map(([name, f]) => ({
          name,
          modified: f.modified,
          size: f.bytes.length,
        }));
      },
      read: async (name) => {
        await pause(holds.read);
        if (fails.read > 0) {
          fails.read--;
          throw new Error('The file could not be read.');
        }
        const entry = files.get(name);
        if (!entry) throw new Error(`${name} isn't there.`);
        return entry;
      },
      write: async (name, bytes) => {
        await pause(holds.write);
        if (fails.write > 0) {
          fails.write--;
          throw new Error('The disk is full.');
        }
        const modified = (files.get(name)?.modified ?? 0) + 1_000;
        files.set(name, { bytes, modified });
        return { modified };
      },
    }),
    unlink: async () => {},
  };
  return {
    folders,
    files,
    holds,
    fails,
    waiting,
    releaseAll: () => {
      for (const release of waiting.splice(0)) release();
    },
  };
}

/**
 * Paths outside the linked folder (desktop Save As…, `ExternalFiles`): every
 * write is counted per path, and the next one can be held.
 */
function externalDisk() {
  const disk = new Map<string, { bytes: Uint8Array; modified: number }>();
  const writes: string[] = [];
  let hold: ReturnType<typeof held> | undefined;
  const files: ExternalFiles = {
    write: async (path, bytes) => {
      writes.push(path);
      const gate = hold;
      hold = undefined;
      await gate?.promise;
      const modified = (disk.get(path)?.modified ?? 0) + 1_000;
      disk.set(path, { bytes, modified });
      return { modified };
    },
    stat: async (path) => {
      const entry = disk.get(path);
      return entry && { modified: entry.modified };
    },
    read: async (path) => {
      const entry = disk.get(path);
      if (!entry) throw new Error(`${path} isn't there.`);
      return entry;
    },
  };
  return {
    files,
    disk,
    /** The paths written, in order. */
    writes,
    /** Writes to `path` so far. */
    count: (path: string) => writes.filter((w) => w === path).length,
    /** The next write waits until the answer is called. */
    holdNext: () => {
      hold = held();
      return hold.release;
    },
  };
}

/** A parameter: the mark a design carries in these tests (a restore keeps the design's name). */
const mark = (name: string): Parameter => ({
  id: crypto.randomUUID() as ParameterId,
  name,
  expression: '2 mm',
  unit: 'length',
});
const marks = (doc: ExtrudoDocument) => doc.parameters.map((p) => p.name);

/**
 * A linked project as the app makes it (`useAutosave`, `useLinkedFolder`): a
 * real autosave at its real delay, whose every finished save starts a
 * write-back; the real restore, which keeps the design as a version first; a
 * model driven as the app's recomputer drives it (a change sets `pending`, 30 ms
 * later it says `computing`, `compute` finishes it), with the app's
 * `thumbnailReady` and a thumbnail of what the viewport shows, keyed by the
 * document; idle time as a browser gives it (5 ms). On fake timers: `settle`
 * and `wait` move them. The store's
 * saves can be slowed, its version saves held, and its saves and link records
 * made to fail.
 */
async function projectSetup({
  local = {},
  linked = true,
}: {
  local?: Partial<ExtrudoDocument>;
  linked?: boolean;
} = {}) {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const folder = heldFolder();
  const memory = memoryProjectStore();
  const holds = { saveVersion: false, link: false };
  const fails = { save: 0, link: 0, saveVersion: 0 };
  /** Saves of a design this says yes to take a second each. */
  let slow: (doc: ExtrudoDocument) => boolean = () => false;
  const slowSaves: ExtrudoDocument[] = [];
  const versionWaits: (() => void)[] = [];
  const linkWaits: (() => void)[] = [];
  const projects: ProjectStore = {
    ...memory,
    save: async (doc) => {
      if (slow(doc)) {
        slowSaves.push(doc);
        await new Promise((resolve) => setTimeout(resolve, 1_000));
      }
      if (fails.save > 0) {
        fails.save--;
        throw new Error('The browser is out of storage space for this site.');
      }
      return memory.save(doc);
    },
    saveVersion: async (doc, description) => {
      if (holds.saveVersion) {
        const gate = held();
        versionWaits.push(gate.release);
        await gate.promise;
      }
      if (fails.saveVersion > 0) {
        fails.saveVersion--;
        throw new Error('The version could not be kept.');
      }
      return memory.saveVersion(doc, description);
    },
    link: async (id, file) => {
      if (holds.link) {
        const gate = held();
        linkWaits.push(gate.release);
        await gate.promise;
      }
      if (fails.link > 0) {
        fails.link--;
        throw new Error('The project index is locked.');
      }
      return memory.link(id, file);
    },
  };
  const store = createDocumentStore({ ...createDocument({ name: 'Bracket' }), ...local });
  const id = store.getState().doc.id;
  await memory.save(store.getState().doc);
  /** What the viewport shows: the design as the model last computed it. */
  let shown = marks(store.getState().doc);
  const model = { status: 'ready', pending: false };
  let gather: ReturnType<typeof setTimeout> | undefined;
  const unwatch = store.subscribe((s, previous) => {
    if (s.doc === previous.doc) return;
    model.pending = true;
    clearTimeout(gather);
    gather = setTimeout(() => {
      model.pending = false;
      model.status = 'computing';
    }, 30);
  });
  const idle = globalThis as { requestIdleCallback?: unknown; cancelIdleCallback?: unknown };
  idle.requestIdleCallback = (run: () => void) => setTimeout(run, 5);
  idle.cancelIdleCallback = (handle: ReturnType<typeof setTimeout>) => clearTimeout(handle);
  const thumbnails: string[][] = [];
  const autosave = createAutosaver({
    store,
    projects,
    thumbnail: async () => {
      thumbnails.push(shown);
      return new Blob(['png']);
    },
    thumbnailKey: () => [store.getState().doc],
    thumbnailReady: () => modelSettled(model),
  });
  const timers = fakeTimer();
  const notifications: { tone: string; text: string; options?: ToastOptions }[] = [];
  const saves: Promise<void>[] = [];
  let clock = 100_000;
  const external = externalDisk();
  const project = createLinkedProject({
    folders: folder.folders,
    externalFiles: external.files,
    projects,
    store,
    autosave,
    notify: (tone, text, options) => notifications.push({ tone, text, options }),
    restore: async (doc, label) => {
      await restoreDocument({ store, autosave, projects }, doc, label);
    },
    now: () => clock,
    timer: timers.timer,
  });
  const unsubscribe = autosave.subscribe((state, previous) => {
    if (state.status === 'saved' && previous.status !== 'saved') saves.push(project.afterSave());
  });
  cleanups.push(() => {
    unsubscribe();
    unwatch();
    autosave.dispose();
    delete idle.requestIdleCallback;
    delete idle.cancelIdleCallback;
  });
  if (linked) await project.linkNow();
  const change = (name: string) =>
    store.getState().dispatch(addParameter({ parameter: mark(name) }));
  const file = () => {
    const entry = folder.files.get('Bracket.extrudo');
    if (!entry) throw new Error('No file.');
    return entry;
  };
  return {
    id,
    folder,
    external,
    projects,
    store,
    autosave,
    project,
    notifications,
    saves,
    timers,
    thumbnails,
    holds,
    fails,
    slowSaves,
    file,
    /** Saves of a design `when` says yes to take a second each. */
    slowSave: (when: (doc: ExtrudoDocument) => boolean) => {
      slow = when;
    },
    releaseVersions: () => {
      for (const release of versionWaits.splice(0)) release();
    },
    versionWaits,
    linkWaits,
    releaseLinks: () => {
      for (const release of linkWaits.splice(0)) release();
    },
    passThrottle: () => {
      clock += 20_000;
    },
    /** Time passes: autosave's delay, idle time. */
    wait: (ms: number) => vi.advanceTimersByTimeAsync(ms),
    /** The model computes the design as it is now, and the viewport shows it. */
    compute: () => {
      clearTimeout(gather);
      shown = marks(store.getState().doc);
      model.status = 'ready';
      model.pending = false;
    },
    /** A change the user made, not saved yet. */
    change,
    /** A change autosave saved: it starts a write-back. */
    edit: async (name: string) => {
      change(name);
      await autosave.flush();
    },
    /** What the open design holds. */
    design: () => marks(store.getState().doc),
    /** The marks of the design in the file. */
    onDisk: () => marks(readArchive(file().bytes).doc),
    /** The marks of the design stored in the browser. */
    stored: async () => marks(await memory.load(id)),
    /** Every message since `from`. */
    texts: (from: number) => notifications.slice(from).map((n) => n.text),
    /**
     * The page closes, as the app closes it: autosave's cleanup first (flushed,
     * then disposed of, not awaited: `closeAutosaver`), then the linked
     * project's (it stops listening to autosave, then closes).
     */
    close: () => {
      closeAutosaver(autosave);
      unsubscribe();
      return project.close();
    },
    /**
     * The design opens again in a new page, as the app opens it: what
     * `ProjectPage` waits for before it reads the stored design, then the
     * linked project `useLinkedFolder` makes (it reads the link from the
     * index), then its open check (`checked`, not awaited: it waits for the
     * closed pages' linked work, as every linked-file turn of the page does).
     * `afterRead` runs between the read of the design and the linked project,
     * where the app renders; `goesOn` is the page's "still there".
     */
    reopen: async (options: { afterRead?: () => Promise<void>; goesOn?: () => boolean } = {}) => {
      await settledForOpen(id, options.goesOn);
      const doc = await projects.load(id);
      await options.afterRead?.();
      const store2 = createDocumentStore(doc);
      const autosave2 = createAutosaver({
        store: store2,
        projects,
        thumbnail: async () => new Blob(['png']),
        thumbnailReady: () => true,
      });
      const notifications2: { tone: string; text: string; options?: ToastOptions }[] = [];
      const saves2: Promise<void>[] = [];
      const project2 = createLinkedProject({
        folders: folder.folders,
        projects,
        store: store2,
        autosave: autosave2,
        notify: (tone, text, options) => notifications2.push({ tone, text, options }),
        restore: async (doc, label) => {
          await restoreDocument({ store: store2, autosave: autosave2, projects }, doc, label);
        },
        now: () => clock,
        timer: fakeTimer().timer,
      });
      const unsubscribe2 = autosave2.subscribe((state, previous) => {
        if (state.status === 'saved' && previous.status !== 'saved') {
          saves2.push(project2.afterSave());
        }
      });
      cleanups.push(() => {
        unsubscribe2();
        autosave2.dispose();
      });
      const checked = project2.opened();
      return {
        project: project2,
        checked,
        notifications: notifications2,
        texts: () => notifications2.map((n) => n.text),
        design: () => marks(store2.getState().doc),
        /** A change autosave saved, the throttle up: its write-back is done when this resolves. */
        edit: async (name: string) => {
          clock += 20_000;
          store2.getState().dispatch(addParameter({ parameter: mark(name) }));
          await autosave2.flush();
          await settle();
          await Promise.all(saves2);
          await settle();
        },
        /** A change the user made, not saved yet. */
        change: (name: string) => {
          store2.getState().dispatch(addParameter({ parameter: mark(name) }));
        },
        /** A change autosave saved, the throttle up; its write-back may still wait. */
        save: async (name: string) => {
          clock += 20_000;
          store2.getState().dispatch(addParameter({ parameter: mark(name) }));
          await autosave2.flush();
          await settle();
        },
        /** Every write-back this page started, done. */
        writesDone: () => Promise.all(saves2),
        /** The page closes, as the app closes it (see `close` above). */
        close: () => {
          closeAutosaver(autosave2);
          unsubscribe2();
          return project2.close();
        },
      };
    },
  };
}

/** The design another program put in the file: named "Theirs", with the mark `fromDisk`. */
const theirs = (extra: Partial<ExtrudoDocument> = {}) =>
  writeArchive({
    ...createDocument({ name: 'Theirs' }),
    parameters: [mark('fromDisk')],
    ...extra,
  });

/**
 * A project whose file someone else changed, with the conflict toast it got.
 * The file's design is named "Theirs" (the project and its file are "Bracket").
 */
async function conflicted(options: Parameters<typeof projectSetup>[0] = {}) {
  const t = await projectSetup(options);
  t.folder.files.set('Bracket.extrudo', { bytes: theirs(), modified: 99_999 });
  t.passThrottle();
  await t.edit('mine');
  t.compute();
  await Promise.all(t.saves);
  const toast = t.notifications.at(-1);
  expect(toast?.text).toBe('Bracket.extrudo changed on disk.');
  const [load, overwrite] = toast?.options?.actions ?? [];
  if (!load || !overwrite) throw new Error('No buttons.');
  return { ...t, link0: t.project.link(), load, overwrite, told: t.notifications.length };
}

/** Lets every write-back started so far finish. */
async function writesDone(t: Awaited<ReturnType<typeof projectSetup>>) {
  await settle();
  await Promise.all(t.saves);
  await settle();
}

/** Waits for the load to say it is done, and for every write-back it started. */
async function loaded(t: Awaited<ReturnType<typeof projectSetup>> & { told: number }) {
  await vi.waitFor(() =>
    expect(t.texts(t.told)).toContain('Loaded Bracket.extrudo from the linked folder.'),
  );
  await writesDone(t);
  // Said once: no second "changed on disk" during or after the load.
  expect(t.texts(t.told)).toEqual(['Loaded Bracket.extrudo from the linked folder.']);
}

describe('(b) Save As… during a running write-back', () => {
  it('keeps the new link once the old write finishes', async () => {
    const t = await projectSetup();
    t.passThrottle();
    t.folder.holds.write = true;
    await t.edit('edited');
    await vi.waitFor(() => expect(t.folder.waiting).toHaveLength(1));
    const saveAs: LinkedFile = { file: '/elsewhere/Copy.extrudo', modified: 7, external: true };
    const adopting = t.project.adopt(saveAs, t.autosave.lastStored());
    t.folder.holds.write = false;
    t.folder.releaseAll();
    await Promise.all([...t.saves, adopting]);
    await settle();
    expect(t.project.link()).toEqual(saveAs);
    expect((await t.projects.get(t.id))?.linked).toEqual(saveAs);
  });

  it('guards the queue: Overwrite on an older conflict toast, clicked while Save As… waits its turn, leaves the new link', async () => {
    const t = await conflicted();
    // A write-back is on its way: it reads the file to see whether only the
    // time moved, and the read waits.
    t.folder.holds.read = true;
    t.passThrottle();
    await t.edit('more');
    await vi.waitFor(() => expect(t.folder.waiting).toHaveLength(1));
    const saveAs: LinkedFile = { file: '/elsewhere/Copy.extrudo', modified: 7, external: true };
    const adopting = t.project.adopt(saveAs, t.autosave.lastStored());
    // Save As… waits for its turn behind the write; then the click.
    await settle();
    t.overwrite.run();
    t.folder.holds.read = false;
    t.folder.releaseAll();
    await Promise.all([...t.saves, adopting]);
    await settle();
    expect(t.project.link()).toEqual(saveAs);
    expect((await t.projects.get(t.id))?.linked).toEqual(saveAs);
    // The old file is as the other program left it.
    expect(t.file().modified).toBe(99_999);
    expect(t.onDisk()).toEqual(['fromDisk']);
  });
});

describe('Save As… after a failed write', () => {
  it('the close owes the new file nothing', async () => {
    const t = await projectSetup();
    t.passThrottle();
    t.folder.fails.write = 1;
    await t.edit('edited');
    await writesDone(t);
    expect(t.texts(0)).toContain('The disk is full.');
    const saveAs: LinkedFile = { file: '/elsewhere/Copy.extrudo', modified: 7, external: true };
    await t.project.adopt(saveAs, t.autosave.lastStored());
    expect(await t.close()).toEqual({ kind: 'skipped' });
  });
});

describe('Overwrite', () => {
  it('a write that lands clears the conflict: a toast a write found while Overwrite waited has no live buttons', async () => {
    const t = await conflicted();
    // A write-back is on its way, reading the file; Overwrite's turn waits.
    t.folder.holds.read = true;
    t.passThrottle();
    await t.edit('more');
    await vi.waitFor(() => expect(t.folder.waiting).toHaveLength(1));
    t.overwrite.run();
    t.folder.holds.read = false;
    t.folder.releaseAll();
    await writesDone(t);
    // The write-back found the change (a toast of its own); Overwrite wrote.
    expect(t.texts(t.told)).toEqual(['Bracket.extrudo changed on disk.']);
    expect(t.onDisk()).toEqual(['mine', 'more']);
    const [load, overwrite] = t.notifications.at(-1)?.options?.actions ?? [];
    expect(load?.available?.()).toBe(false);
    expect(overwrite?.available?.()).toBe(false);
    const link = t.project.link();
    load?.run();
    overwrite?.run();
    await writesDone(t);
    expect(t.project.link()).toEqual(link);
    expect(t.design()).toEqual(['mine', 'more']);
    expect(await t.projects.versions(t.id)).toEqual([]);
  });

  it('guards the queue: Overwrite clicked before a close, its turn after it, takes nothing over', async () => {
    const t = await conflicted();
    t.folder.holds.read = true;
    t.passThrottle();
    await t.edit('more');
    await vi.waitFor(() => expect(t.folder.waiting).toHaveLength(1));
    t.overwrite.run();
    const closing = t.close();
    t.folder.holds.read = false;
    t.folder.releaseAll();
    expect(await closing).toEqual({ kind: 'skipped' });
    await writesDone(t);
    expect(t.project.link()).toEqual(t.link0);
    expect(t.file().modified).toBe(99_999);
  });

  it('a link record that fails says so, and the link stays as the index has it', async () => {
    const t = await conflicted();
    t.fails.link = 1;
    t.overwrite.run();
    await writesDone(t);
    expect(t.texts(t.told)).toEqual([
      "Couldn't overwrite Bracket.extrudo: The project index is locked.",
    ]);
    expect(t.project.link()).toEqual(t.link0);
    expect((await t.projects.get(t.id))?.linked).toEqual(t.link0);
    expect(t.file().modified).toBe(99_999);
  });
});

describe('(d) Load from disk: no older design written over the loaded file', () => {
  it("a save that lands during the load (autosave's own timer) is not owed after it: nothing is written, the file stays as read", async () => {
    const t = await conflicted();
    t.folder.holds.read = true;
    t.load.run();
    await vi.waitFor(() => expect(t.folder.waiting).toHaveLength(1));
    t.passThrottle();
    t.change('during');
    await t.wait(AUTOSAVE_DELAY);
    expect(await t.stored()).toEqual(['mine', 'during']);
    t.folder.holds.read = false;
    t.folder.releaseAll();
    await loaded(t);
    // That save held the design the load rejected: nothing is owed to the
    // file, which stays as the load read it, and the link says so.
    expect(t.onDisk()).toEqual(['fromDisk']);
    expect(t.file().modified).toBe(99_999);
    expect(await t.stored()).toEqual(['fromDisk']);
    expect(t.project.link()?.modified).toBe(99_999);
    expect(t.timers.count()).toBe(0);
    expect(await t.close()).toEqual({ kind: 'skipped' });
    expect(t.file().modified).toBe(99_999);
  });

  it("the restore's own save of the design as it was is not owed after the load: nothing is written, the file stays as read", async () => {
    const t = await conflicted();
    // Unsaved at the click: the restore's version flushes autosave, which
    // stores this design and starts a write-back.
    t.change('unsaved');
    t.passThrottle();
    t.load.run();
    await loaded(t);
    expect(t.onDisk()).toEqual(['fromDisk']);
    expect(t.file().modified).toBe(99_999);
    expect(await t.stored()).toEqual(['fromDisk']);
    // The version keeps the design as it was.
    expect((await t.projects.versions(t.id)).map((v) => v.description)).toEqual([
      'Before restoring Bracket.extrudo',
    ]);
    expect(t.timers.count()).toBe(0);
    expect(await t.close()).toEqual({ kind: 'skipped' });
    expect(t.file().modified).toBe(99_999);
  });

  it('a throttled write waiting from before the load is dropped by it: nothing fires and nothing is written', async () => {
    const t = await conflicted();
    // An edit autosave saved inside the throttle: its write waits.
    await t.edit('waiting');
    await writesDone(t);
    expect(t.timers.count()).toBe(1);
    t.load.run();
    await loaded(t);
    expect(t.timers.count()).toBe(0);
    t.passThrottle();
    t.timers.fire();
    await writesDone(t);
    expect(t.file().modified).toBe(99_999);
    expect(t.onDisk()).toEqual(['fromDisk']);
    expect(await t.close()).toEqual({ kind: 'skipped' });
    expect(t.file().modified).toBe(99_999);
  });

  it('a throttled write that fires during the read writes nothing, then or after the load', async () => {
    const t = await conflicted();
    await t.edit('waiting');
    await writesDone(t);
    t.folder.holds.read = true;
    t.load.run();
    await vi.waitFor(() => expect(t.folder.waiting).toHaveLength(1));
    t.passThrottle();
    t.timers.fire();
    t.folder.holds.read = false;
    t.folder.releaseAll();
    await loaded(t);
    expect(t.file().modified).toBe(99_999);
    expect(t.timers.count()).toBe(0);
    expect(await t.close()).toEqual({ kind: 'skipped' });
    expect(t.file().modified).toBe(99_999);
  });

  it('a close during the read: nothing is loaded, stored or linked', async () => {
    const t = await conflicted();
    t.folder.holds.read = true;
    t.load.run();
    await vi.waitFor(() => expect(t.folder.waiting).toHaveLength(1));
    const closing = t.close();
    t.folder.holds.read = false;
    t.folder.releaseAll();
    expect(await closing).toEqual({ kind: 'skipped' });
    await writesDone(t);
    expect(t.design()).toEqual(['mine']);
    expect(await t.stored()).toEqual(['mine']);
    expect(t.project.link()).toEqual(t.link0);
    expect(t.file().modified).toBe(99_999);
    expect(t.texts(t.told)).toEqual([]);
  });

  it('a close during the restore, with a save owed from before it: the loaded design is stored, and the close writes nothing', async () => {
    const t = await conflicted();
    t.holds.saveVersion = true;
    t.passThrottle();
    t.change('unsaved');
    t.load.run();
    await vi.waitFor(() => expect(t.versionWaits).toHaveLength(1));
    // Autosave is flushed and disposed of: it never sees the restored design.
    const closing = t.close();
    await settle();
    t.holds.saveVersion = false;
    t.releaseVersions();
    expect(await closing).toEqual({ kind: 'skipped' });
    await loaded(t);
    expect(t.onDisk()).toEqual(['fromDisk']);
    expect(t.file().modified).toBe(99_999);
    expect(await t.stored()).toEqual(['fromDisk']);
  });

  it('a close during the restore, with nothing owed: the file stays as loaded, and the browser holds the loaded design', async () => {
    const t = await conflicted();
    const before = t.thumbnails.length;
    t.holds.saveVersion = true;
    t.load.run();
    await vi.waitFor(() => expect(t.versionWaits).toHaveLength(1));
    const closing = t.close();
    await settle();
    t.holds.saveVersion = false;
    t.releaseVersions();
    expect(await closing).toEqual({ kind: 'skipped' });
    await loaded(t);
    expect(t.file().modified).toBe(99_999);
    expect(t.onDisk()).toEqual(['fromDisk']);
    expect(await t.stored()).toEqual(['fromDisk']);
    expect(t.project.link()?.modified).toBe(99_999);
    // The closed design takes no thumbnail (a safety net: the app's viewport
    // has cleared its snapshot by then).
    t.compute();
    await t.wait(5_000);
    expect(t.thumbnails.slice(before)).toEqual([]);
  });

  it('a close right after the load, the design unsaved at the click, writes nothing', async () => {
    const t = await conflicted();
    t.change('unsaved');
    t.load.run();
    await loaded(t);
    expect(t.timers.count()).toBe(0);
    expect(await t.close()).toEqual({ kind: 'skipped' });
    expect(t.onDisk()).toEqual(['fromDisk']);
    expect(t.file().modified).toBe(99_999);
    expect(t.timers.count()).toBe(0);
  });

  it('keeps what main does: the thumbnail waits for the recompute: a save in its pending window takes none; the loaded design is taken once computed', async () => {
    const t = await conflicted();
    const before = t.thumbnails.length;
    t.load.run();
    // The load's save comes right after the restore, while the model is
    // still pending, and idle time comes before the recompute starts.
    await loaded(t);
    await t.wait(5_000);
    expect(t.thumbnails.slice(before)).toEqual([]);
    t.compute();
    await t.wait(5_000);
    expect(t.thumbnails.slice(before)).toEqual([['fromDisk']]);
    // Another save of the same design takes none: same key.
    await t.autosave.store();
    await t.wait(5_000);
    expect(t.thumbnails.slice(before)).toEqual([['fromDisk']]);
  });

  it("keeps what main does: one writer, an edit while the load's slow save of the loaded design runs is saved after it", async () => {
    const t = await conflicted();
    t.slowSave((doc) => marks(doc).join() === 'fromDisk');
    t.load.run();
    await vi.waitFor(() => expect(t.slowSaves).toHaveLength(1));
    // 100 ms into the second that save takes: sooner than autosave's delay
    // before it ends, so a save of autosave's own would land first.
    await t.wait(100);
    t.change('later');
    await t.wait(5_000);
    await loaded(t);
    expect(await t.stored()).toEqual(['fromDisk', 'later']);
    expect(t.autosave.getState().status).toBe('saved');
  });

  it("guards one writer: an edit just after the load's slow save is stored last (a second save of the loaded design would land after it)", async () => {
    const t = await conflicted();
    t.slowSave((doc) => marks(doc).join() === 'fromDisk');
    t.load.run();
    await vi.waitFor(() => expect(t.slowSaves).toHaveLength(1));
    await t.wait(1_100);
    t.change('later');
    await t.wait(5_000);
    await loaded(t);
    expect(await t.stored()).toEqual(['fromDisk', 'later']);
    expect(t.autosave.getState().status).toBe('saved');
  });

  it('a link record that fails after the store says what is true, and the link stays', async () => {
    const t = await conflicted();
    t.fails.link = 1;
    t.load.run();
    await vi.waitFor(() => expect(t.notifications.length).toBeGreaterThan(t.told));
    await writesDone(t);
    expect(t.texts(t.told)).toEqual([
      "Loaded Bracket.extrudo, but couldn't record it as the linked file: The project index is locked.",
    ]);
    expect(await t.stored()).toEqual(['fromDisk']);
    expect(t.project.link()).toEqual(t.link0);
    expect((await t.projects.get(t.id))?.linked).toEqual(t.link0);
  });

  it('a store that fails after the restore says what is true, and the link stays', async () => {
    const t = await conflicted();
    t.fails.save = 1;
    t.load.run();
    await vi.waitFor(() => expect(t.notifications.length).toBeGreaterThan(t.told));
    await writesDone(t);
    expect(t.texts(t.told)).toEqual([
      "Loaded Bracket.extrudo, but couldn't store it in this browser: The browser is out of storage space for this site.",
    ]);
    expect(t.design()).toEqual(['fromDisk']);
    expect(t.project.link()).toEqual(t.link0);
    expect((await t.projects.get(t.id))?.linked).toEqual(t.link0);
  });
});

/**
 * Another computer's write reaches this one through the synced folder: the
 * file gets those bytes and a new time, the open check finds the change, and
 * Load from disk takes it (the throttle up, so a write it owed goes at once).
 * Answers the file as it was read.
 */
async function syncedIn(
  t: Awaited<ReturnType<typeof projectSetup>>,
  bytes: Uint8Array,
  modified: number,
) {
  t.folder.files.set('Bracket.extrudo', { bytes, modified });
  const read = t.file();
  await t.project.opened();
  const toast = t.notifications.at(-1);
  expect(toast?.text).toBe('Bracket.extrudo changed on disk.');
  const told = t.notifications.length;
  t.passThrottle();
  toast?.options?.actions?.[0]?.run();
  await loaded({ ...t, told });
  return read;
}

describe('Load from disk leaves the file as read (ADR-0065, amendment of 2026-12-09: Load from disk)', () => {
  it('1. no edit after the load: no write at once, none when the throttle is up, none on close; the file and the link are as read', async () => {
    const t = await conflicted();
    const read = t.file();
    const asRead = { file: 'Bracket.extrudo', modified: 99_999, sha256: sha256Hex(read.bytes) };
    // The throttle is up before the load: an owed write would go at once.
    t.passThrottle();
    t.load.run();
    await loaded(t);
    // The same entry: the folder replaces it on every write.
    expect(t.file()).toBe(read);
    expect(t.project.link()).toEqual(asRead);
    expect((await t.projects.get(t.id))?.linked).toEqual(asRead);
    expect(t.timers.count()).toBe(0);
    t.passThrottle();
    t.timers.fire();
    await writesDone(t);
    expect(t.file()).toBe(read);
    expect(await t.close()).toEqual({ kind: 'skipped' });
    await writesDone(t);
    expect(t.file()).toBe(read);
    expect(t.texts(t.told)).toEqual(['Loaded Bracket.extrudo from the linked folder.']);
  });

  it("1. Load from disk takes the file's name too: nothing is written, the close writes nothing", async () => {
    const t = await conflicted();
    const read = t.file();
    t.load.run();
    await loaded(t);
    expect(t.store.getState().doc.name).toBe('Theirs');
    expect(t.design()).toEqual(['fromDisk']);
    expect((await t.projects.get(t.id))?.name).toBe('Theirs');
    t.passThrottle();
    t.timers.fire();
    await writesDone(t);
    expect(t.file()).toBe(read);
    expect(await t.close()).toEqual({ kind: 'skipped' });
    expect(t.file()).toBe(read);
  });

  it('1. the version kept before the load has the old name, and one undo brings the old name and design back, which is written', async () => {
    const t = await conflicted();
    t.load.run();
    await loaded(t);
    expect(t.store.getState().doc.name).toBe('Theirs');
    const [kept] = await t.projects.versions(t.id);
    expect(kept?.description).toBe('Before restoring Bracket.extrudo');
    const version = await t.projects.loadVersion(t.id, kept?.number ?? 0);
    expect(version.name).toBe('Bracket');
    expect(marks(version)).toEqual(['mine']);
    t.store.getState().undo();
    expect(t.store.getState().doc.name).toBe('Bracket');
    expect(t.design()).toEqual(['mine']);
    expect(await t.close()).toMatchObject({ kind: 'written' });
    const onDisk = readArchive(t.file().bytes).doc;
    expect(onDisk.name).toBe('Bracket');
    expect(marks(onDisk)).toEqual(['mine']);
  });

  it("2. a restored design that isn't the file's (this design's annotation counter was higher): one write, of the restored design, then none", async () => {
    const t = await conflicted({ local: { annotationCounter: 7 } });
    t.passThrottle();
    t.load.run();
    await loaded(t);
    const written = t.file();
    expect(written.modified).not.toBe(99_999);
    const onDisk = readArchive(written.bytes).doc;
    expect(onDisk.annotationCounter).toBe(7);
    expect(onDisk.name).toBe('Theirs');
    expect(marks(onDisk)).toEqual(['fromDisk']);
    expect(sameDesign(onDisk, t.store.getState().doc)).toBe(true);
    t.passThrottle();
    t.timers.fire();
    await writesDone(t);
    expect(t.file()).toBe(written);
    expect(await t.close()).toEqual({ kind: 'skipped' });
    expect(t.file()).toBe(written);
  });

  it("2. keeps what main does: a file whose `groups: []` the restore drops isn't the file's design: one write, then none", async () => {
    const t = await conflicted();
    t.folder.files.set('Bracket.extrudo', { bytes: theirs({ groups: [] }), modified: 99_999 });
    expect(readArchive(t.file().bytes).doc.groups).toEqual([]);
    t.passThrottle();
    t.load.run();
    await loaded(t);
    expect(t.store.getState().doc.groups).toBeUndefined();
    const written = t.file();
    expect(written.modified).not.toBe(99_999);
    expect(readArchive(written.bytes).doc.groups).toBeUndefined();
    t.passThrottle();
    t.timers.fire();
    await writesDone(t);
    expect(await t.close()).toEqual({ kind: 'skipped' });
    expect(t.file()).toBe(written);
  });

  it("2. keeps what main does: a file name with nothing in it isn't taken: the design keeps its name, and that one write puts it in the file", async () => {
    const t = await conflicted();
    t.folder.files.set('Bracket.extrudo', { bytes: theirs({ name: '   ' }), modified: 99_999 });
    t.passThrottle();
    t.load.run();
    await loaded(t);
    expect(t.store.getState().doc.name).toBe('Bracket');
    expect(t.design()).toEqual(['fromDisk']);
    const written = t.file();
    expect(readArchive(written.bytes).doc.name).toBe('Bracket');
    expect(await t.close()).toEqual({ kind: 'skipped' });
    expect(t.file()).toBe(written);
  });

  it('2. two computers settle: A (counter 7) loads and writes; B (counter 3) loads that and writes nothing', async () => {
    const a = await conflicted({ local: { annotationCounter: 7 } });
    a.passThrottle();
    a.load.run();
    await loaded(a);
    const fromA = a.file();
    expect(fromA.modified).not.toBe(99_999);
    const b = await projectSetup({ local: { annotationCounter: 3 } });
    const read = await syncedIn(b, fromA.bytes, 300_000);
    expect(b.store.getState().doc.annotationCounter).toBe(7);
    expect(b.file()).toBe(read);
    expect(await b.close()).toEqual({ kind: 'skipped' });
    expect(b.file()).toBe(read);
  });

  it("2. two computers settle: A (7) writes, B (9) still higher writes once more, A's next load writes nothing", async () => {
    const a = await conflicted({ local: { annotationCounter: 7 } });
    a.passThrottle();
    a.load.run();
    await loaded(a);
    const b = await projectSetup({ local: { annotationCounter: 9 } });
    const readB = await syncedIn(b, a.file().bytes, 300_000);
    const fromB = b.file();
    expect(fromB).not.toBe(readB);
    expect(readArchive(fromB.bytes).doc.annotationCounter).toBe(9);
    expect(await b.close()).toEqual({ kind: 'skipped' });
    const readA = await syncedIn(a, fromB.bytes, 400_000);
    expect(a.store.getState().doc.annotationCounter).toBe(9);
    expect(a.file()).toBe(readA);
    expect(await a.close()).toEqual({ kind: 'skipped' });
    expect(a.file()).toBe(readA);
  });

  it("1. a close during the load's store of the loaded design writes nothing", async () => {
    const t = await conflicted();
    const read = t.file();
    t.slowSave((doc) => marks(doc).join() === 'fromDisk');
    t.load.run();
    await vi.waitFor(() => expect(t.slowSaves).toHaveLength(1));
    // Autosave says "saving", so the close takes the design as unsaved.
    const closing = t.close();
    await t.wait(2_000);
    expect(await closing).toEqual({ kind: 'skipped' });
    await loaded(t);
    expect(t.file()).toBe(read);
    expect(await t.stored()).toEqual(['fromDisk']);
  });

  it("1. a close during the load's link record writes nothing", async () => {
    const t = await conflicted();
    const read = t.file();
    t.change('unsaved');
    t.holds.link = true;
    t.load.run();
    await vi.waitFor(() => expect(t.linkWaits).toHaveLength(1));
    const closing = t.close();
    await settle();
    t.holds.link = false;
    t.releaseLinks();
    expect(await closing).toEqual({ kind: 'skipped' });
    await loaded(t);
    expect(t.file()).toBe(read);
    expect(t.project.link()?.modified).toBe(99_999);
  });

  it('2. a write that failed before the load is not owed after it: the close writes nothing', async () => {
    const t = await conflicted();
    // The folder is out of reach for one look: the next write-back fails.
    t.folder.fails.list = 1;
    t.passThrottle();
    await t.edit('more');
    await writesDone(t);
    expect(t.texts(t.told)).toEqual(['The folder is out of reach.']);
    const read = t.file();
    t.load.run();
    await loaded({ ...t, told: t.notifications.length });
    expect(await t.close()).toEqual({ kind: 'skipped' });
    expect(t.file()).toBe(read);
  });

  it('3. keeps what main does: an edit right after the load is written once the throttle is up, not before, with no message', async () => {
    const t = await conflicted();
    t.load.run();
    await loaded(t);
    await t.edit('after');
    await writesDone(t);
    // The throttle counts from the conflict the last write-back found.
    expect(t.file().modified).toBe(99_999);
    expect(t.timers.count()).toBe(1);
    t.passThrottle();
    t.timers.fire();
    await writesDone(t);
    expect(t.onDisk()).toEqual(['fromDisk', 'after']);
    expect(t.project.link()?.modified).toBe(t.file().modified);
    expect(t.texts(t.told)).toEqual(['Loaded Bracket.extrudo from the linked folder.']);
  });

  it('3. an edit right after the load, the throttle up, is written at once', async () => {
    const t = await conflicted();
    t.passThrottle();
    t.load.run();
    await loaded(t);
    await t.edit('after');
    await writesDone(t);
    expect(t.onDisk()).toEqual(['fromDisk', 'after']);
  });

  it('3. keeps what main does: an edit right after the load, then a close: the close writes it', async () => {
    const t = await conflicted();
    t.load.run();
    await loaded(t);
    t.change('after');
    expect(await t.close()).toMatchObject({ kind: 'written' });
    expect(t.onDisk()).toEqual(['fromDisk', 'after']);
  });

  it("3. keeps what main does: an edit inside the load's stretch after the restore, saved while the link record runs, is written when the load ends", async () => {
    const t = await conflicted();
    t.passThrottle();
    t.holds.link = true;
    t.load.run();
    await vi.waitFor(() => expect(t.linkWaits).toHaveLength(1));
    t.change('during');
    await t.wait(AUTOSAVE_DELAY);
    expect(await t.stored()).toEqual(['fromDisk', 'during']);
    t.holds.link = false;
    t.releaseLinks();
    await loaded(t);
    expect(t.onDisk()).toEqual(['fromDisk', 'during']);
    expect(t.project.link()?.modified).toBe(t.file().modified);
  });

  it("3. an edit inside the load's stretch after the restore, saved only after the load ended, is written", async () => {
    const t = await conflicted();
    t.passThrottle();
    t.holds.link = true;
    t.load.run();
    await vi.waitFor(() => expect(t.linkWaits).toHaveLength(1));
    t.change('during');
    t.holds.link = false;
    t.releaseLinks();
    await loaded(t);
    expect(t.file().modified).toBe(99_999);
    await t.wait(AUTOSAVE_DELAY);
    await writesDone(t);
    expect(t.onDisk()).toEqual(['fromDisk', 'during']);
  });

  it("3. keeps what main does: an edit that arrives while the load's store runs is written", async () => {
    const t = await conflicted();
    t.passThrottle();
    t.slowSave((doc) => marks(doc).join() === 'fromDisk');
    t.load.run();
    await vi.waitFor(() => expect(t.slowSaves).toHaveLength(1));
    await t.wait(100);
    t.change('later');
    await t.wait(5_000);
    await loaded(t);
    expect(await t.stored()).toEqual(['fromDisk', 'later']);
    expect(t.onDisk()).toEqual(['fromDisk', 'later']);
  });

  it.each([
    ['read', "Couldn't load Bracket.extrudo: The file could not be read."],
    ['restore', "Couldn't load Bracket.extrudo: The version could not be kept."],
    [
      'store',
      "Loaded Bracket.extrudo, but couldn't store it in this browser: The browser is out of storage space for this site.",
    ],
    [
      'link record',
      "Loaded Bracket.extrudo, but couldn't record it as the linked file: The project index is locked.",
    ],
  ] as const)(
    '4. keeps what main does: a load that fails at the %s says so, and what was owed stays owed: the close looks at the file again and writes nothing over it',
    async (step, text) => {
      const t = await conflicted();
      // A write owed from before the load: an edit inside the throttle.
      await t.edit('waiting');
      await writesDone(t);
      expect(t.timers.count()).toBe(1);
      if (step === 'read') t.folder.fails.read = 1;
      if (step === 'restore') t.fails.saveVersion = 1;
      if (step === 'store') t.fails.save = 1;
      if (step === 'link record') t.fails.link = 1;
      t.load.run();
      await vi.waitFor(() => expect(t.texts(t.told)).toEqual([text]));
      await writesDone(t);
      expect(t.timers.count()).toBe(1);
      expect(t.project.link()).toEqual(t.link0);
      expect(await t.close()).toMatchObject({ kind: 'conflict', onDisk: 99_999 });
      expect(t.texts(t.told)).toEqual([text, 'Bracket.extrudo changed on disk.']);
      expect(t.file().modified).toBe(99_999);
    },
  );

  it("5. the open check's Load from disk: no write after it, an edit after it written", async () => {
    const t = await projectSetup();
    t.folder.files.set('Bracket.extrudo', { bytes: theirs(), modified: 99_999 });
    const read = t.file();
    await t.project.opened();
    const toast = t.notifications.at(-1);
    expect(toast?.text).toBe('Bracket.extrudo changed on disk.');
    const told = t.notifications.length;
    toast?.options?.actions?.[0]?.run();
    await loaded({ ...t, told });
    expect(t.file()).toBe(read);
    expect(t.timers.count()).toBe(0);
    t.passThrottle();
    t.timers.fire();
    await writesDone(t);
    expect(t.file()).toBe(read);
    await t.edit('after');
    await writesDone(t);
    expect(t.onDisk()).toEqual(['fromDisk', 'after']);
    expect(t.texts(told)).toEqual(['Loaded Bracket.extrudo from the linked folder.']);
  });

  it("5. the open check's Load from disk, then a close: nothing written", async () => {
    const t = await projectSetup();
    t.folder.files.set('Bracket.extrudo', { bytes: theirs(), modified: 99_999 });
    const read = t.file();
    await t.project.opened();
    const told = t.notifications.length;
    t.notifications.at(-1)?.options?.actions?.[0]?.run();
    await loaded({ ...t, told });
    expect(await t.close()).toEqual({ kind: 'skipped' });
    expect(t.file()).toBe(read);
  });
});

describe('(e) a second open of one external file while the first imports', () => {
  const globals = globalThis as { window?: { location: { hash: string } } };
  beforeEach(() => {
    globals.window = { location: { hash: '' } };
  });
  afterEach(() => {
    delete globals.window;
  });

  it('a second open after the first imported but before it linked imports no copy', async () => {
    const projects = memoryProjectStore();
    // The first open's link waits until the test lets it through.
    const linking = held();
    let linkCalls = 0;
    const platform = {
      projects: {
        ...projects,
        link: async (...args: Parameters<typeof projects.link>) => {
          if (++linkCalls === 1) await linking.promise;
          return projects.link(...args);
        },
      },
    } as unknown as Platform;
    const file = {
      path: '/models/A.extrudo',
      name: 'A.extrudo',
      bytes: writeArchive(createDocument({ name: 'From disk' })),
      modified: 123,
    };
    const first = openExternalFile(platform, file);
    await vi.waitFor(() => expect(linkCalls).toBe(1));
    // A second double-click, the first project imported but not linked yet.
    const second = openExternalFile(platform, file);
    await settle();
    linking.release();
    const [a, b] = await Promise.all([first, second]);
    expect(b.id).toBe(a.id);
    expect(await projects.list()).toHaveLength(1);
  });
});

describe('close', () => {
  it('with nothing owed during a running write: resolves when it ends, with no second write', async () => {
    const t = syncSetup();
    const first = t.sync.saved();
    await vi.waitFor(() => expect(t.pending).toHaveLength(1));
    let closed = false;
    const closing = t.sync.flush().then((outcome) => {
      closed = true;
      return outcome;
    });
    await settle();
    expect(closed).toBe(false);
    t.auto();
    await first;
    expect(await closing).toEqual({ kind: 'skipped' });
    expect(t.written).toEqual([1]);
  });

  it('leaves no timer armed, and arms none after, a conflict and an owed save included', async () => {
    const t = syncSetup();
    t.auto();
    t.disk = { bytes: new Uint8Array([9]), modified: 77_777 };
    expect(await t.sync.saved()).toMatchObject({ kind: 'conflict' });
    t.edit(2);
    expect(await t.sync.saved()).toEqual({ kind: 'skipped' });
    expect(t.timers()).toBe(1);
    expect(await t.sync.flush()).toMatchObject({ kind: 'conflict' });
    expect(t.timers()).toBe(0);
    // Saves after the close, the throttle up or not.
    expect(await t.sync.saved()).toEqual({ kind: 'skipped' });
    t.advance(20_000);
    expect(await t.sync.saved()).toEqual({ kind: 'skipped' });
    await settle();
    expect(t.timers()).toBe(0);
    expect(t.written).toEqual([]);
  });

  it('a save during the close write arms nothing after it', async () => {
    const t = syncSetup();
    t.auto();
    await t.sync.saved();
    t.edit(2);
    await t.sync.saved();
    const look = held();
    t.beforeOnDisk = () => look.promise;
    const closing = t.sync.flush();
    await vi.waitFor(() => expect(t.onDiskCalls()).toBe(2));
    t.edit(3);
    expect(await t.sync.saved()).toEqual({ kind: 'skipped' });
    look.release();
    expect(await closing).toMatchObject({ kind: 'written' });
    await settle();
    expect(t.timers()).toBe(0);
  });

  it('keeps what main does: after a failed write, a close writes even with no edit since', async () => {
    const t = syncSetup();
    t.auto();
    t.failNextWrite();
    expect(await t.sync.saved()).toMatchObject({ kind: 'error' });
    expect(await t.sync.flush()).toMatchObject({ kind: 'written' });
    expect(t.written).toEqual([1]);
  });

  it('keeps what main does: a failed write arms no retry by itself', async () => {
    const t = syncSetup();
    t.auto();
    t.failNextWrite();
    expect(await t.sync.saved()).toMatchObject({ kind: 'error' });
    await settle();
    expect(t.timers()).toBe(0);
    expect(t.written).toEqual([]);
  });

  it('after a conflict, with no edit since, writes nothing', async () => {
    const t = syncSetup();
    t.auto();
    t.disk = { bytes: new Uint8Array([9]), modified: 77_777 };
    expect(await t.sync.saved()).toMatchObject({ kind: 'conflict' });
    expect(await t.sync.flush()).toEqual({ kind: 'skipped' });
    expect(t.onDiskCalls()).toBe(1);
    expect(t.written).toEqual([]);
  });

  it('a failed close write resolves with the error and leaves the link, as on main, and leaves no timer armed', async () => {
    const t = syncSetup();
    t.auto();
    await t.sync.saved();
    const before = t.link;
    t.edit(2);
    await t.sync.saved();
    t.failNextWrite();
    expect(await t.sync.flush()).toEqual({
      kind: 'error',
      file: 'Bracket.extrudo',
      message: 'The disk is full.',
    });
    expect(t.link).toEqual(before);
    expect(t.timers()).toBe(0);
  });

  it('keeps what main does: a change autosave stores only during the close is written', async () => {
    const t = await projectSetup();
    t.change('last');
    expect(await t.close()).toMatchObject({ kind: 'written' });
    expect(t.onDisk()).toEqual(['last']);
  });

  it("after a close, a conflict toast's buttons do nothing", async () => {
    const t = await conflicted();
    const link = t.project.link();
    await t.close();
    expect(t.load.available?.()).toBe(false);
    expect(t.overwrite.available?.()).toBe(false);
    t.load.run();
    t.overwrite.run();
    await settle();
    expect(marks(t.store.getState().doc)).toEqual(['mine']);
    expect(t.project.link()).toEqual(link);
    expect(t.file().modified).toBe(99_999);
    expect(t.notifications).toHaveLength(t.told);
  });
});

describe('the throttle counts from the last write attempt', () => {
  it('a conflict is not tried again at once', async () => {
    const t = syncSetup();
    t.auto();
    t.disk = { bytes: new Uint8Array([9]), modified: 77_777 };
    expect(await t.sync.saved()).toMatchObject({ kind: 'conflict' });
    expect(await t.sync.saved()).toEqual({ kind: 'skipped' });
    expect(t.onDiskCalls()).toBe(1);
    expect(t.timers()).toBe(1);
  });

  it('a failure is not tried again at once; the next try comes when the throttle is up', async () => {
    const t = syncSetup();
    t.auto();
    t.failNextWrite();
    expect(await t.sync.saved()).toMatchObject({ kind: 'error' });
    t.edit(2);
    expect(await t.sync.saved()).toEqual({ kind: 'skipped' });
    expect(t.written).toEqual([]);
    t.fire();
    await vi.waitFor(() => expect(t.written).toEqual([2]));
  });

  it('keeps what main does: the first save after a quiet time writes at once', async () => {
    const t = syncSetup();
    t.auto();
    expect(await t.sync.saved()).toMatchObject({ kind: 'written' });
    t.advance(10_000);
    t.edit(2);
    expect(await t.sync.saved()).toMatchObject({ kind: 'written' });
    expect(t.timers()).toBe(0);
  });
});

describe('hard conditions (amendment of 2026-12-09)', () => {
  it('1. a trailing write checks the file first, and writes nothing over a change', async () => {
    const t = syncSetup();
    const first = t.sync.saved();
    await vi.waitFor(() => expect(t.pending).toHaveLength(1));
    t.edit(2);
    // Not awaited: on main a save during a write waited for that write.
    void t.sync.saved();
    const closing = t.sync.flush();
    // Another program writes the file between our first write and the next
    // (the first write looked before this hook was set).
    let looks = 0;
    t.beforeOnDisk = () => {
      if (++looks === 1) t.disk = { bytes: new Uint8Array([9]), modified: 77_777 };
    };
    t.auto();
    await first;
    expect(await closing).toEqual({ kind: 'conflict', file: 'Bracket.extrudo', onDisk: 77_777 });
    expect([...t.disk.bytes]).toEqual([9]);
    expect(t.written).toEqual([1]);
  });

  it('1. a trailing write checks against the link as it is when it starts', async () => {
    const t = syncSetup();
    const first = t.sync.saved();
    await vi.waitFor(() => expect(t.pending).toHaveLength(1));
    t.edit(2);
    // Not awaited: on main a save during a write waited for that write.
    void t.sync.saved();
    // Queued while the first write's link isn't recorded yet: no false conflict.
    const closing = t.sync.flush();
    t.auto();
    await first;
    expect(await closing).toMatchObject({ kind: 'written' });
    expect(t.written).toEqual([1, 2]);
  });

  it('2. a close while the throttle waits writes once, and the waiting write is dropped', async () => {
    const t = syncSetup();
    t.auto();
    await t.sync.saved();
    t.edit(2);
    expect(await t.sync.saved()).toEqual({ kind: 'skipped' });
    expect(t.timers()).toBe(1);
    const closing = t.sync.flush();
    // Cancelled at the close, not when its write starts.
    expect(t.timers()).toBe(0);
    await closing;
    expect(t.written).toEqual([1, 2]);
    t.fire();
    await settle();
    expect(t.written).toEqual([1, 2]);
  });

  it('2. keeps what main does: a save before the running write built its archive owes no second write', async () => {
    const t = syncSetup();
    t.auto();
    // The write is held at its look at the file; the save comes then.
    const look = held();
    t.beforeOnDisk = () => look.promise;
    const first = t.sync.saved();
    await vi.waitFor(() => expect(t.onDiskCalls()).toBe(1));
    t.edit(2);
    // Not awaited: on main a save during a write waited for that write.
    void t.sync.saved();
    t.beforeOnDisk = undefined;
    look.release();
    await first;
    await settle();
    expect(t.written).toEqual([2]);
    expect(t.timers()).toBe(0);
  });

  it('4. keeps what main does: a failed write leaves the link as it was, and a later save writes', async () => {
    const t = syncSetup();
    t.auto();
    const before = t.link;
    t.failNextWrite();
    expect(await t.sync.saved()).toEqual({
      kind: 'error',
      file: 'Bracket.extrudo',
      message: 'The disk is full.',
    });
    expect(t.link).toEqual(before);
    t.edit(2);
    t.advance(10_000);
    expect(await t.sync.saved()).toMatchObject({ kind: 'written' });
    expect([...t.disk.bytes]).toEqual([2]);
  });

  it('4. guards the queue: an exclusive turn that throws leaves nothing stuck', async () => {
    const t = syncSetup();
    t.auto();
    await expect(
      t.sync.exclusive(async () => {
        throw new Error('no');
      }),
    ).rejects.toThrow('no');
    expect(await t.sync.saved()).toMatchObject({ kind: 'written' });
  });

  it('4. keeps what main does: after a conflict, every later save looks at the file again', async () => {
    const t = syncSetup();
    t.auto();
    t.disk = { bytes: new Uint8Array([9]), modified: 77_777 };
    expect(await t.sync.saved()).toMatchObject({ kind: 'conflict' });
    t.advance(20_000);
    expect(await t.sync.saved()).toMatchObject({ kind: 'conflict' });
    expect(t.onDiskCalls()).toBe(2);
    expect(t.written).toEqual([]);
  });
});

describe('a design opened again while its linked close work runs (ADR-0065, amendment of 2026-12-09: opened again)', () => {
  it('1. reopened during the close write: the new page has the link that write recorded, and its next save writes with no message', async () => {
    const t = await projectSetup();
    t.change('closing');
    t.folder.holds.write = true;
    const closing = t.close();
    await vi.waitFor(() => expect(t.folder.waiting).toHaveLength(1));
    let opened = false;
    const opening = t.reopen().finally(() => {
      opened = true;
    });
    await t.wait(1_000);
    // 5. The open waits as long as the close write runs, and no longer.
    expect(opened).toBe(false);
    t.folder.holds.write = false;
    t.folder.releaseAll();
    expect(await closing).toMatchObject({ kind: 'written' });
    const page = await opening;
    await page.checked;
    expect(page.project.link()).toEqual((await t.projects.get(t.id))?.linked);
    expect(page.design()).toEqual(['closing']);
    await page.edit('again');
    expect(page.texts()).toEqual([]);
    expect(t.onDisk()).toEqual(['closing', 'again']);
  });

  it('2. reopened during a load: the new page holds the loaded design and its link, never the old design with the new link', async () => {
    const t = await conflicted();
    t.holds.saveVersion = true;
    t.load.run();
    await vi.waitFor(() => expect(t.versionWaits).toHaveLength(1));
    const closing = t.close();
    const loadDone = async () => {
      t.holds.saveVersion = false;
      t.releaseVersions();
      await vi.waitFor(() =>
        expect(t.texts(t.told)).toContain('Loaded Bracket.extrudo from the linked folder.'),
      );
    };
    // The app renders between the read of the design and the linked project.
    const opening = t.reopen({ afterRead: loadDone });
    await settle();
    await loadDone();
    await closing;
    const page = await opening;
    await page.checked;
    const stored = (await t.projects.get(t.id))?.linked;
    expect(page.design()).toEqual(['fromDisk']);
    expect(page.project.link()).toEqual(stored);
    expect(stored?.modified).toBe(99_999);
    expect(page.texts()).toEqual([]);
    await page.edit('again');
    expect(page.texts()).toEqual([]);
    expect(t.onDisk()).toEqual(['fromDisk', 'again']);
  });

  it('2. keeps what main does: reopened after a load abandoned at the close (during the read): the old design, the old link, and the change reported', async () => {
    const t = await conflicted();
    t.folder.holds.read = true;
    t.load.run();
    await vi.waitFor(() => expect(t.folder.waiting).toHaveLength(1));
    const closing = t.close();
    const opening = t.reopen();
    await settle();
    t.folder.holds.read = false;
    t.folder.releaseAll();
    await closing;
    const page = await opening;
    await page.checked;
    expect(page.design()).toEqual(['mine']);
    expect(page.project.link()).toEqual(t.link0);
    expect(page.texts()).toEqual(['Bracket.extrudo changed on disk.']);
    expect(t.file().modified).toBe(99_999);
  });
});

describe('opening again: a step that never settles, and what does not wait (ADR-0065, amendment of 2026-12-09: opened again)', () => {
  it(`3. a close write that never settles: the design opens after ${LINKED_CLOSE_WAIT_MS / 1000} s; when that write lands, the new page has the link it recorded, finds no change, and its next save writes with no message`, async () => {
    const t = await projectSetup();
    t.change('closing');
    t.folder.holds.write = true;
    void t.close();
    await vi.waitFor(() => expect(t.folder.waiting).toHaveLength(1));
    const before = t.file();
    let opened = false;
    const opening = t.reopen().finally(() => {
      opened = true;
    });
    await t.wait(LINKED_CLOSE_WAIT_MS - 100);
    expect(opened).toBe(false);
    await t.wait(200);
    const page = await opening;
    expect(page.design()).toEqual(['closing']);
    // The link is read once that write has ended.
    expect(page.project.link()).toBeUndefined();
    expect(page.texts()).toEqual([]);
    expect(t.file().modified).toBe(before.modified);
    // The hung write lands at last.
    t.folder.holds.write = false;
    t.folder.releaseAll();
    await settle();
    await page.checked;
    expect(t.onDisk()).toEqual(['closing']);
    expect(page.project.link()).toEqual((await t.projects.get(t.id))?.linked);
    expect(page.project.link()?.modified).toBe(t.file().modified);
    await page.edit('again');
    expect(page.texts()).toEqual([]);
    expect(t.onDisk()).toEqual(['closing', 'again']);
  });

  it(`3. a load that runs past the cap: the design opens after ${LINKED_CLOSE_WAIT_MS / 1000} s with the old design and the old link, the change reported; the load, overtaken, stores and links nothing, and nothing is written`, async () => {
    const t = await conflicted();
    t.holds.saveVersion = true;
    t.load.run();
    await vi.waitFor(() => expect(t.versionWaits).toHaveLength(1));
    void t.close();
    // The load goes on once the open has read the design, before it reads the link.
    const opening = t.reopen({
      afterRead: async () => {
        t.holds.saveVersion = false;
        t.releaseVersions();
        await settle();
      },
    });
    await t.wait(LINKED_CLOSE_WAIT_MS + 100);
    const page = await opening;
    await page.checked;
    expect(page.design()).toEqual(['mine']);
    expect(page.project.link()).toEqual(t.link0);
    expect((await t.projects.get(t.id))?.linked).toEqual(t.link0);
    expect(await t.stored()).toEqual(['mine']);
    expect(page.texts()).toEqual(['Bracket.extrudo changed on disk.']);
    expect(t.texts(t.told)).toEqual([]);
    await page.edit('again');
    expect(t.file().modified).toBe(99_999);
    expect(t.onDisk()).toEqual(['fromDisk']);
  });

  it("4. keeps what main does: another design opens at once while this one's close write runs", async () => {
    const t = await projectSetup();
    t.change('closing');
    t.folder.holds.write = true;
    void t.close();
    await vi.waitFor(() => expect(t.folder.waiting).toHaveLength(1));
    let other = false;
    void settledForOpen(createDocument({ name: 'Other' }).id).then(() => {
      other = true;
    });
    await settle();
    expect(other).toBe(true);
    t.folder.holds.write = false;
    t.folder.releaseAll();
  });

  it("4. keeps what main does: the home screen (`allSaved`) does not wait for a design's close write", async () => {
    const t = await projectSetup();
    t.change('closing');
    t.folder.holds.write = true;
    void t.close();
    await vi.waitFor(() => expect(t.folder.waiting).toHaveLength(1));
    let home = false;
    void allSaved().then(() => {
      home = true;
    });
    await settle();
    expect(home).toBe(true);
    t.folder.holds.write = false;
    t.folder.releaseAll();
  });

  it('4. keeps what main does: a design that is not linked leaves nothing to wait for at its close', async () => {
    const t = await projectSetup({ linked: false });
    await settle();
    expect(t.project.link()).toBeUndefined();
    void t.close();
    expect(linkedClosing(t.id)).toBe(false);
    let opened = false;
    void linkedSettled(t.id).then(() => {
      opened = true;
    });
    await Promise.resolve();
    expect(opened).toBe(true);
  });

  it('the open check waits too: a linked project made while the close write runs reads the link that write recorded, and finds no change', async () => {
    const t = await projectSetup();
    t.change('closing');
    t.folder.holds.write = true;
    const closing = t.close();
    await vi.waitFor(() => expect(t.folder.waiting).toHaveLength(1));
    // Not through the page's wait: the linked project's own read of the link waits.
    const notes: string[] = [];
    const store2 = createDocumentStore(await t.projects.load(t.id));
    const autosave2 = createAutosaver({ store: store2, projects: t.projects });
    cleanups.push(() => autosave2.dispose());
    const project2 = createLinkedProject({
      folders: t.folder.folders,
      projects: t.projects,
      store: store2,
      autosave: autosave2,
      notify: (_tone, text) => notes.push(text),
      restore: async () => {},
      timer: fakeTimer().timer,
    });
    const checking = project2.opened();
    await settle();
    t.folder.holds.write = false;
    t.folder.releaseAll();
    await closing;
    await checking;
    expect(project2.link()).toEqual((await t.projects.get(t.id))?.linked);
    expect(notes).toEqual([]);
  });

  it('1. a design closed while Save to Linked Folder is on its way to its turn: the reopen waits, and has the link it recorded', async () => {
    const t = await projectSetup({ linked: false });
    await settle();
    let saves = 0;
    t.slowSave(() => saves++ === 0);
    t.change('unsaved');
    // Its autosave flush takes a second; the close comes meanwhile.
    const linking = t.project.linkNow();
    await settle();
    const closing = t.close();
    const opening = t.reopen();
    await t.wait(1_500);
    expect(t.slowSaves).toHaveLength(1);
    await Promise.all([linking, closing]);
    const page = await opening;
    await page.checked;
    const stored = (await t.projects.get(t.id))?.linked;
    expect(stored?.file).toBe('Bracket.extrudo');
    expect(page.project.link()).toEqual(stored);
    expect(t.onDisk()).toEqual(['unsaved']);
    await page.edit('again');
    expect(page.texts()).toEqual([]);
    expect(t.onDisk()).toEqual(['unsaved', 'again']);
  });

  it('5. keeps what main does: with no close work running, a design opens without waiting', async () => {
    const t = await projectSetup();
    expect(linkedClosing(t.id)).toBe(false);
    const page = await t.reopen();
    await page.checked;
    expect(page.design()).toEqual([]);
    expect(page.texts()).toEqual([]);
  });
});

describe('after the cap: the new page writes nothing while the overtaken work runs (ADR-0065, amendment of 2026-12-09: opened again)', () => {
  /** A linked design whose close write hangs in the folder's write; the design opened again after the cap. */
  async function hungClose() {
    const t = await projectSetup();
    t.change('closing');
    t.folder.holds.write = true;
    void t.close();
    await vi.waitFor(() => expect(t.folder.waiting).toHaveLength(1));
    // Only that write hangs: later writes go through.
    t.folder.holds.write = false;
    const before = t.file();
    const opening = t.reopen();
    await t.wait(LINKED_CLOSE_WAIT_MS + 100);
    const page = await opening;
    return { ...t, page, before };
  }

  it("the new page's first save waits for the hung close write; when it lands, the new page has its link and writes the save with no message", async () => {
    const t = await hungClose();
    await t.page.save('again');
    await t.wait(1_000);
    // Nothing of the new page reached the folder.
    expect(t.file()).toBe(t.before);
    expect(t.page.texts()).toEqual([]);
    t.folder.releaseAll();
    await settle();
    await t.page.checked;
    await t.page.writesDone();
    await settle();
    expect(t.page.texts()).toEqual([]);
    expect(t.onDisk()).toEqual(['closing', 'again']);
    expect((await t.projects.get(t.id))?.linked).toEqual(t.page.project.link());
  });

  it('a real change by someone else while the close write hung still says "changed on disk", and writes nothing', async () => {
    const t = await hungClose();
    await t.page.save('again');
    // The hung write lands, its link record waits; meanwhile another program writes the file.
    t.holds.link = true;
    t.folder.releaseAll();
    await vi.waitFor(() => expect(t.linkWaits).toHaveLength(1));
    t.folder.files.set('Bracket.extrudo', { bytes: theirs(), modified: 77_777 });
    t.holds.link = false;
    t.releaseLinks();
    await settle();
    await t.page.checked;
    await t.page.writesDone();
    await settle();
    expect(t.page.texts()).toEqual(['Bracket.extrudo changed on disk.']);
    expect(t.file().modified).toBe(77_777);
    expect(t.onDisk()).toEqual(['fromDisk']);
  });

  it('a close write that never lands: the new page writes nothing, however long', async () => {
    const t = await hungClose();
    await t.page.save('again');
    await t.wait(60_000);
    expect(t.file()).toBe(t.before);
    expect(t.page.texts()).toEqual([]);
    t.folder.releaseAll();
  });

  it('the new page closes while its write waits: a third open opens at once, and writes only after both, with their links', async () => {
    const t = await hungClose();
    await t.page.save('again');
    const closing2 = t.page.close();
    await settle();
    let opened = false;
    const opening = t.reopen().finally(() => {
      opened = true;
    });
    // The second page's close work cannot end before the hung write: no wait for it.
    await settle();
    expect(opened).toBe(true);
    const third = await opening;
    expect(third.design()).toEqual(['closing', 'again']);
    await third.save('third');
    await t.wait(1_000);
    expect(t.file()).toBe(t.before);
    // The hung write lands; the second page's close write, after it, hangs in turn.
    t.folder.holds.write = true;
    t.folder.waiting.shift()?.();
    await vi.waitFor(() => expect(t.folder.waiting).toHaveLength(1));
    await settle();
    // The third page waits for the second page's close work too: nothing of it started.
    expect(t.folder.waiting).toHaveLength(1);
    expect(t.onDisk()).toEqual(['closing']);
    t.folder.holds.write = false;
    t.folder.releaseAll();
    await settle();
    expect(await closing2).toMatchObject({ kind: 'written' });
    await third.checked;
    await third.writesDone();
    await settle();
    expect(third.texts()).toEqual([]);
    expect(t.page.texts()).toEqual([]);
    expect(t.onDisk()).toEqual(['closing', 'again', 'third']);
    expect((await t.projects.get(t.id))?.linked).toEqual(third.project.link());
  });

  it('the new page closes while its link read waits, with an unsaved change: its close writes that change once the hung write has ended', async () => {
    const t = await hungClose();
    t.page.change('last');
    const closing2 = t.page.close();
    await t.wait(1_000);
    expect(t.file()).toBe(t.before);
    t.folder.releaseAll();
    expect(await closing2).toMatchObject({ kind: 'written' });
    expect(t.onDisk()).toEqual(['closing', 'last']);
  });

  it('the new page closes with nothing owed: only the hung write reaches the file', async () => {
    const t = await hungClose();
    const closing2 = t.page.close();
    await t.wait(1_000);
    t.folder.releaseAll();
    expect(await closing2).toEqual({ kind: 'skipped' });
    expect(t.onDisk()).toEqual(['closing']);
    expect(t.file().modified).toBe(t.before.modified + 1_000);
  });

  it('a Save to Linked Folder that hangs, its page closed: the page opened after the cap is linked once it lands, writes its next save and its close, and a second Save to Linked Folder does nothing', async () => {
    const t = await projectSetup({ linked: false });
    await settle();
    t.folder.holds.write = true;
    const linking = t.project.linkNow();
    await vi.waitFor(() => expect(t.folder.waiting).toHaveLength(1));
    t.folder.holds.write = false;
    void t.close();
    const opening = t.reopen();
    await t.wait(LINKED_CLOSE_WAIT_MS + 100);
    const page = await opening;
    expect(page.project.link()).toBeUndefined();
    // Clicked while it waits (the app offers it only once the link is known).
    const again = page.project.linkNow();
    let known: unknown = 'waiting';
    void page.project.known().then((link) => {
      known = link;
    });
    await settle();
    expect(known).toBe('waiting');
    t.folder.releaseAll();
    expect(await linking).toMatchObject({ kind: 'written' });
    await settle();
    await page.checked;
    const stored = (await t.projects.get(t.id))?.linked;
    expect(stored?.file).toBe('Bracket.extrudo');
    expect(page.project.link()).toEqual(stored);
    expect(known).toEqual(stored);
    expect(await again).toEqual({ kind: 'skipped' });
    await page.edit('again');
    expect(page.texts()).toEqual([]);
    expect(t.onDisk()).toEqual(['again']);
    page.change('last');
    expect(await page.close()).toMatchObject({ kind: 'written' });
    expect(t.onDisk()).toEqual(['again', 'last']);
  });

  it('keeps what main does: a wait the page gave up before the cap overtakes nothing: the load goes on as if nobody had waited', async () => {
    const t = await conflicted();
    t.holds.saveVersion = true;
    t.load.run();
    await vi.waitFor(() => expect(t.versionWaits).toHaveLength(1));
    void t.close();
    let there = true;
    const waiting = settledForOpen(t.id, () => there);
    await t.wait(1_000);
    // The page went home before the cap.
    there = false;
    await t.wait(LINKED_CLOSE_WAIT_MS);
    await waiting;
    t.holds.saveVersion = false;
    t.releaseVersions();
    await loaded(t);
    expect(await t.stored()).toEqual(['fromDisk']);
    expect((await t.projects.get(t.id))?.linked?.modified).toBe(99_999);
  });
});

/** Where the tests' Save As… puts the new file. */
const COPY = '/elsewhere/Copy.extrudo';

/**
 * Desktop Save As… as the app runs it (`saveProjectAs`): the dialog, modal,
 * hands the bytes to main, which writes them to `COPY` (the external disk).
 * `writing` runs after the dialog closed, while main writes the file: a
 * design stored then (the app's own change after a recompute, an edit through
 * the agent bridge, an edit right after the dialog closed) comes after the
 * export. `project: false` is a page with no linked project (`adopt` absent).
 */
function saveAs(
  t: Awaited<ReturnType<typeof projectSetup>>,
  { writing, project = true }: { writing?: () => Promise<void>; project?: boolean } = {},
) {
  const platform = {
    projects: t.projects,
    files: {
      saveAs: async (blob: Blob) => {
        await writing?.();
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const { modified } = await t.external.files.write(COPY, bytes);
        return { path: COPY, modified };
      },
    },
  } as unknown as Platform;
  return saveProjectAs(platform, t.id, {
    autosave: t.autosave,
    name: () => t.store.getState().doc.name,
    adopt: project ? (link, exported) => t.project.adopt(link, exported) : undefined,
  });
}

/** The marks of the design in the file Save As… made. */
const inCopy = (t: Awaited<ReturnType<typeof projectSetup>>) => {
  const entry = t.external.disk.get(COPY);
  if (!entry) throw new Error('No copy.');
  return marks(readArchive(entry.bytes).doc);
};

describe('Save As… with a write owed (ADR-0065, amendment of 2026-12-09: Save As…)', () => {
  it('a throttled write waiting for the old file: the new file is written once, by Save As…, and the old file not again', async () => {
    const t = await projectSetup();
    t.passThrottle();
    await t.edit('a');
    await writesDone(t);
    await t.edit('b');
    await writesDone(t);
    expect(t.timers.count()).toBe(1);
    const old = t.file();
    expect(await saveAs(t)).toBe('Copy.extrudo');
    expect(inCopy(t)).toEqual(['a', 'b']);
    // The throttled write fires, the throttle is up, the page closes.
    t.timers.fire();
    t.passThrottle();
    await writesDone(t);
    expect(await t.close()).toEqual({ kind: 'skipped' });
    expect(t.external.count(COPY)).toBe(1);
    expect(t.file()).toBe(old);
    expect(t.project.link()?.file).toBe(COPY);
    expect(t.texts(0)).not.toContain('Copy.extrudo changed on disk.');
  });

  it('a save during a running write to the old file (owed), Save As… while it runs: the old write ends first, its link does not land after the new one, and the new file is written once', async () => {
    const t = await projectSetup();
    t.passThrottle();
    t.folder.holds.write = true;
    await t.edit('a');
    await vi.waitFor(() => expect(t.folder.waiting).toHaveLength(1));
    // A save while that write runs: owed one trailing write.
    await t.edit('b');
    const saving = saveAs(t);
    await vi.waitFor(() => expect(t.external.count(COPY)).toBe(1));
    await settle();
    t.folder.holds.write = false;
    t.folder.releaseAll();
    await saving;
    t.timers.fire();
    t.passThrottle();
    t.timers.fire();
    await writesDone(t);
    expect(await t.close()).toEqual({ kind: 'skipped' });
    expect(t.external.count(COPY)).toBe(1);
    expect(inCopy(t)).toEqual(['a', 'b']);
    // The old file got the write that ran (its archive built before 'b'), no more.
    expect(t.onDisk()).toEqual(['a']);
    expect(t.project.link()?.file).toBe(COPY);
    expect((await t.projects.get(t.id))?.linked?.file).toBe(COPY);
  });

  it('keeps what main does: a failed write to the old file: nothing is written after Save As…, the close included', async () => {
    const t = await projectSetup();
    t.passThrottle();
    t.folder.fails.write = 1;
    await t.edit('a');
    await writesDone(t);
    expect(t.texts(0)).toContain('The disk is full.');
    const old = t.file();
    await saveAs(t);
    t.passThrottle();
    t.timers.fire();
    await writesDone(t);
    expect(await t.close()).toEqual({ kind: 'skipped' });
    expect(t.external.count(COPY)).toBe(1);
    expect(t.file()).toBe(old);
  });

  it('a design stored while main writes the new file, written to the old file at once, is owed to the new file and reaches it', async () => {
    const t = await projectSetup();
    t.passThrottle();
    await t.edit('a');
    await writesDone(t);
    t.passThrottle();
    await saveAs(t, {
      writing: async () => {
        // Stored while the file is written: its write-back goes to the old
        // file, still the linked one, at once (the throttle is up).
        await t.edit('during');
        await writesDone(t);
      },
    });
    expect(inCopy(t)).toEqual(['a']);
    expect(t.onDisk()).toEqual(['a', 'during']);
    // Owed, through the throttle (the old file's write was just now).
    expect(t.timers.count()).toBe(1);
    t.timers.fire();
    await writesDone(t);
    expect(t.external.count(COPY)).toBe(2);
    expect(inCopy(t)).toEqual(['a', 'during']);
    expect(await t.close()).toEqual({ kind: 'skipped' });
    expect(t.texts(0)).toEqual(['Saved Bracket.extrudo to the linked folder.']);
  });

  it('a design stored while main writes the new file, whose write-back found a change on disk at the old file, is owed to the new file and reaches it at the close', async () => {
    const t = await projectSetup();
    t.passThrottle();
    await saveAs(t, {
      writing: async () => {
        t.folder.files.set('Bracket.extrudo', { bytes: theirs(), modified: 99_999 });
        await t.edit('during');
        await writesDone(t);
      },
    });
    expect(t.texts(0)).toContain('Bracket.extrudo changed on disk.');
    expect(inCopy(t)).toEqual([]);
    expect((await t.close()).kind).toBe('written');
    expect(t.external.count(COPY)).toBe(2);
    expect(inCopy(t)).toEqual(['during']);
    expect(t.onDisk()).toEqual(['fromDisk']);
  });

  it('keeps what main does: an edit stored while Save As… waits for its turn behind a running write is written to the new file', async () => {
    const t = await projectSetup();
    t.passThrottle();
    t.folder.holds.write = true;
    await t.edit('a');
    await vi.waitFor(() => expect(t.folder.waiting).toHaveLength(1));
    const saving = saveAs(t);
    await vi.waitFor(() => expect(t.external.count(COPY)).toBe(1));
    await settle();
    // Save As… waits for its turn; a design is stored meanwhile.
    await t.edit('meanwhile');
    t.folder.holds.write = false;
    t.folder.releaseAll();
    await saving;
    await writesDone(t);
    t.passThrottle();
    t.timers.fire();
    await writesDone(t);
    expect(t.external.count(COPY)).toBe(2);
    expect(inCopy(t)).toEqual(['a', 'meanwhile']);
    expect(t.onDisk()).toEqual(['a']);
  });

  it('keeps what main does: an edit after Save As… is written to the new file once the throttle is up, not before, and an edit then the close writes it', async () => {
    const t = await projectSetup();
    t.passThrottle();
    await t.edit('a');
    await writesDone(t);
    await saveAs(t);
    // The throttle still counts from the old file's write.
    await t.edit('after');
    await writesDone(t);
    expect(t.external.count(COPY)).toBe(1);
    expect(t.timers.count()).toBe(1);
    t.timers.fire();
    await writesDone(t);
    expect(t.external.count(COPY)).toBe(2);
    expect(inCopy(t)).toEqual(['a', 'after']);
    // An edit, then the close: the close writes it.
    t.change('last');
    expect((await t.close()).kind).toBe('written');
    expect(t.external.count(COPY)).toBe(3);
    expect(inCopy(t)).toEqual(['a', 'after', 'last']);
    expect(t.onDisk()).toEqual(['a']);
  });

  it('keeps what main does: an edit after Save As…, the throttle up, is written at once', async () => {
    const t = await projectSetup();
    t.passThrottle();
    await t.edit('a');
    await writesDone(t);
    await saveAs(t);
    t.passThrottle();
    await t.edit('after');
    await writesDone(t);
    expect(t.external.count(COPY)).toBe(2);
    expect(inCopy(t)).toEqual(['a', 'after']);
  });

  it('a link record that fails changes nothing in memory: the owed write goes to the old file, and the error reaches the caller', async () => {
    const t = await projectSetup();
    t.passThrottle();
    await t.edit('a');
    await writesDone(t);
    // Saved within the throttle: a write to the old file waits, with a design
    // the export holds.
    await t.edit('b');
    await writesDone(t);
    expect(t.timers.count()).toBe(1);
    t.fails.link = 1;
    await expect(saveAs(t)).rejects.toThrow('The project index is locked.');
    expect(t.external.count(COPY)).toBe(1);
    expect(t.project.link()?.file).toBe('Bracket.extrudo');
    expect((await t.projects.get(t.id))?.linked?.file).toBe('Bracket.extrudo');
    // The waiting write still goes to the old file, as before Save As….
    t.timers.fire();
    await writesDone(t);
    expect(t.onDisk()).toEqual(['a', 'b']);
    expect(t.external.count(COPY)).toBe(1);
    expect(await t.close()).toEqual({ kind: 'skipped' });
  });

  it('keeps what main does: Save As… on a design not linked links it, writes the new file once, and the next edit writes it', async () => {
    const t = await projectSetup({ linked: false });
    await t.edit('a');
    await writesDone(t);
    await saveAs(t);
    expect(t.project.link()?.file).toBe(COPY);
    expect((await t.projects.get(t.id))?.linked?.file).toBe(COPY);
    expect(await t.close()).toEqual({ kind: 'skipped' });
    expect(t.external.count(COPY)).toBe(1);
    expect(t.folder.files.size).toBe(0);
  });

  it('keeps what main does: Save As… on a design not linked, then an edit: written to the new file', async () => {
    const t = await projectSetup({ linked: false });
    await saveAs(t);
    t.passThrottle();
    await t.edit('after');
    await writesDone(t);
    expect(t.external.count(COPY)).toBe(2);
    expect(inCopy(t)).toEqual(['after']);
  });

  it('keeps what main does: Save As… where no linked project is open records the link in the index only', async () => {
    const t = await projectSetup({ linked: false });
    await t.edit('a');
    expect(await saveAs(t, { project: false })).toBe('Copy.extrudo');
    expect((await t.projects.get(t.id))?.linked).toMatchObject({ file: COPY, external: true });
    expect(t.project.link()).toBeUndefined();
    expect(t.external.count(COPY)).toBe(1);
    expect(inCopy(t)).toEqual(['a']);
  });

  it('keeps what main does: a path with no name after its last separator answers an empty name, not a cancel', async () => {
    const t = await projectSetup();
    const platform = {
      projects: t.projects,
      files: { saveAs: async () => ({ path: '/elsewhere/', modified: 1_000 }) },
    } as unknown as Platform;
    expect(
      await saveProjectAs(platform, t.id, {
        autosave: t.autosave,
        name: () => 'Bracket',
        adopt: (l, exported) => t.project.adopt(l, exported),
      }),
    ).toBe('');
  });

  it('keeps what main does: a cancelled dialog changes nothing', async () => {
    const t = await projectSetup();
    const link = t.project.link();
    const platform = {
      projects: t.projects,
      files: { saveAs: async () => undefined },
    } as unknown as Platform;
    expect(
      await saveProjectAs(platform, t.id, {
        autosave: t.autosave,
        name: () => 'Bracket',
        adopt: (l, exported) => t.project.adopt(l, exported),
      }),
    ).toBeUndefined();
    expect(t.project.link()).toBe(link);
  });
});

/**
 * The design another computer's newer Extrudo put in the file: "Theirs" with
 * the mark `fromDisk`, a format version past this one's and two keys this
 * version doesn't know (one on the document, one on its parameter).
 */
const newer = () => {
  const raw = JSON.parse(
    JSON.stringify({ ...createDocument({ name: 'Theirs' }), parameters: [mark('fromDisk')] }),
  );
  raw.formatVersion = FORMAT_VERSION + 1;
  raw.layers = [{ name: 'Front' }];
  raw.parameters[0].tolerance = '0.1 mm';
  return writeArchive(raw);
};

/** What the lenient read of `newer()` leaves out, worded as a stored project's load words it. */
const NEWER_NOTICE = `This design was saved by a newer Extrudo (file format ${FORMAT_VERSION + 1}; this version reads ${FORMAT_VERSION}). 2 settings this version doesn't know were left out. Saving here loses them; reload to update Extrudo first if you need them.`;

/** A project whose file another computer changed to `bytes`, with the conflict toast its open check gave. */
async function changedTo(bytes: Uint8Array, options: Parameters<typeof projectSetup>[0] = {}) {
  const t = await projectSetup(options);
  t.folder.files.set('Bracket.extrudo', { bytes, modified: 99_999 });
  await t.project.opened();
  const toast = t.notifications.at(-1);
  expect(toast?.text).toBe('Bracket.extrudo changed on disk.');
  const [load, overwrite] = toast?.options?.actions ?? [];
  if (!load || !overwrite) throw new Error('No buttons.');
  return { ...t, link0: t.project.link(), load, overwrite, told: t.notifications.length };
}

describe('Load from disk says what reading the file left out (ADR-0065, amendment of 2026-12-09: what reading the file left out)', () => {
  it("1. a file from a newer Extrudo with keys this version doesn't know: the load's message, then what was left out, as a stored project's load words it", async () => {
    const t = await changedTo(newer());
    t.load.run();
    await vi.waitFor(() => expect(t.notifications.length).toBe(t.told + 2));
    await writesDone(t);
    expect(t.notifications.slice(t.told)).toEqual([
      {
        tone: 'success',
        text: 'Loaded Bracket.extrudo from the linked folder.',
        options: undefined,
      },
      { tone: 'info', text: NEWER_NOTICE, options: { lifetime: 20_000 } },
    ]);
    // The words core gives every path for a source that a save overwrites.
    expect(NEWER_NOTICE).toBe(loadNotice(readArchive(newer()), 'drops'));
    expect(t.design()).toEqual(['fromDisk']);
  });

  it('1. a damaged file in the archive: said after the load, as opening the file says it', async () => {
    const doc = { ...createDocument({ name: 'Theirs' }), parameters: [mark('fromDisk')] };
    const bytes = writeArchive(
      doc,
      undefined,
      [],
      new Map([['a'.repeat(64), new Uint8Array([1])]]),
    );
    const t = await changedTo(bytes);
    t.load.run();
    await vi.waitFor(() => expect(t.notifications.length).toBe(t.told + 2));
    expect(t.texts(t.told)).toEqual([
      'Loaded Bracket.extrudo from the linked folder.',
      "1 file in this Extrudo file is damaged (its content doesn't match its name) and was left out.",
    ]);
  });

  it('2. keeps what main does: the file keeps what this version left out until an edit, whose write leaves it out, as the notice says', async () => {
    const t = await changedTo(newer());
    const read = t.file();
    t.load.run();
    await vi.waitFor(() =>
      expect(t.texts(t.told)).toContain('Loaded Bracket.extrudo from the linked folder.'),
    );
    await writesDone(t);
    t.passThrottle();
    t.timers.fire();
    await writesDone(t);
    expect(t.file()).toBe(read);
    expect(readArchive(t.file().bytes).dropped).toEqual(['parameters.0.tolerance', 'layers']);
    t.passThrottle();
    await t.edit('mine');
    await writesDone(t);
    const written = readArchive(t.file().bytes);
    expect(marks(written.doc)).toEqual(['fromDisk', 'mine']);
    expect(written.dropped).toEqual([]);
    expect(written.loadedVersion).toBe(FORMAT_VERSION);
  });

  it("3. keeps what main does: a file whose read left keys out takes no write the user didn't make: nothing at once, when the throttle is up, or at the close", async () => {
    const t = await changedTo(newer());
    const read = t.file();
    // The throttle is up before the load: an owed write would go at once.
    t.passThrottle();
    t.load.run();
    await vi.waitFor(() =>
      expect(t.texts(t.told)).toContain('Loaded Bracket.extrudo from the linked folder.'),
    );
    await writesDone(t);
    expect(t.timers.count()).toBe(0);
    t.passThrottle();
    t.timers.fire();
    await writesDone(t);
    expect(t.file()).toBe(read);
    expect(await t.close()).toEqual({ kind: 'skipped' });
    await writesDone(t);
    expect(t.file()).toBe(read);
    expect(t.project.link()).toEqual({
      file: 'Bracket.extrudo',
      modified: 99_999,
      sha256: sha256Hex(read.bytes),
    });
  });

  it('4. keeps what main does: the open check of such a file says only that it changed, and Overwrite writes over it with no word of what it held', async () => {
    const t = await changedTo(newer());
    expect(t.texts(0)).toEqual([
      'Saved Bracket.extrudo to the linked folder.',
      'Bracket.extrudo changed on disk.',
    ]);
    t.passThrottle();
    t.overwrite.run();
    await writesDone(t);
    expect(t.texts(t.told)).toEqual([]);
    expect(t.onDisk()).toEqual([]);
    expect(readArchive(t.file().bytes).dropped).toEqual([]);
  });

  it('5. a read that fails says only that', async () => {
    const t = await changedTo(newer());
    t.folder.fails.read = 1;
    t.load.run();
    await vi.waitFor(() => expect(t.notifications.length).toBeGreaterThan(t.told));
    await writesDone(t);
    expect(t.texts(t.told)).toEqual(["Couldn't load Bracket.extrudo: The file could not be read."]);
  });

  it(`5. a link record overtaken by an open after ${LINKED_CLOSE_WAIT_MS / 1000} s, then failing: says that it couldn't record, nothing of what was left out`, async () => {
    const t = await changedTo(newer());
    t.holds.link = true;
    t.load.run();
    await vi.waitFor(() => expect(t.linkWaits).toHaveLength(1));
    void t.close();
    const opening = t.reopen({
      afterRead: async () => {
        t.fails.link = 1;
        t.holds.link = false;
        t.releaseLinks();
        await settle();
      },
    });
    await t.wait(LINKED_CLOSE_WAIT_MS + 100);
    const page = await opening;
    await page.checked;
    await writesDone(t);
    expect(t.texts(t.told)).toContain(
      "Loaded Bracket.extrudo, but couldn't record it as the linked file: The project index is locked.",
    );
    expect(t.texts(t.told)).not.toContain(NEWER_NOTICE);
  });

  it("5. a store that fails after the restore: the page holds the file's design, so it says that, then what was left out", async () => {
    const t = await changedTo(newer());
    t.fails.save = 1;
    t.load.run();
    await vi.waitFor(() => expect(t.notifications.length).toBe(t.told + 2));
    await writesDone(t);
    expect(t.texts(t.told)).toEqual([
      "Loaded Bracket.extrudo, but couldn't store it in this browser: The browser is out of storage space for this site.",
      NEWER_NOTICE,
    ]);
  });

  it("5. a link record that fails after the store: the page holds the file's design, so it says that, then what was left out", async () => {
    const t = await changedTo(newer());
    t.fails.link = 1;
    t.load.run();
    await vi.waitFor(() => expect(t.notifications.length).toBe(t.told + 2));
    await writesDone(t);
    expect(t.texts(t.told)).toEqual([
      "Loaded Bracket.extrudo, but couldn't record it as the linked file: The project index is locked.",
      NEWER_NOTICE,
    ]);
  });

  it('5. a close during the restore: the load still says "Loaded …", and what was left out after it', async () => {
    const t = await changedTo(newer());
    // The restore keeps the design as a version first: held, the page closes.
    t.change('unsaved');
    t.holds.saveVersion = true;
    t.load.run();
    await vi.waitFor(() => expect(t.versionWaits).toHaveLength(1));
    const closing = t.close();
    t.holds.saveVersion = false;
    t.releaseVersions();
    await closing;
    await writesDone(t);
    expect(t.texts(t.told)).toEqual([
      'Loaded Bracket.extrudo from the linked folder.',
      NEWER_NOTICE,
    ]);
  });

  it(`5. keeps what main does: a load overtaken by an open after ${LINKED_CLOSE_WAIT_MS / 1000} s says nothing, what was left out included`, async () => {
    const t = await changedTo(newer());
    t.change('unsaved');
    t.holds.saveVersion = true;
    t.load.run();
    await vi.waitFor(() => expect(t.versionWaits).toHaveLength(1));
    void t.close();
    const opening = t.reopen({
      afterRead: async () => {
        t.holds.saveVersion = false;
        t.releaseVersions();
        await settle();
      },
    });
    await t.wait(LINKED_CLOSE_WAIT_MS + 100);
    const page = await opening;
    await page.checked;
    await writesDone(t);
    // Only the close write's own finding (the overtaken load linked nothing):
    // no "Loaded …", nothing of what was left out.
    expect(t.texts(t.told)).toEqual(['Bracket.extrudo changed on disk.']);
    expect(page.texts()).toEqual(['Bracket.extrudo changed on disk.']);
  });

  it('5. a load abandoned by a close during the read says nothing', async () => {
    const t = await changedTo(newer());
    t.folder.holds.read = true;
    t.load.run();
    await vi.waitFor(() => expect(t.folder.waiting).toHaveLength(1));
    const closing = t.close();
    t.folder.holds.read = false;
    t.folder.releaseAll();
    expect(await closing).toEqual({ kind: 'skipped' });
    await writesDone(t);
    expect(t.texts(t.told)).toEqual([]);
  });
});

describe('a version saved while autosave is in error (ADR-0065, amendment of 2026-12-09: what reading the file left out)', () => {
  it("after a quiet Load from disk: storage holds the version's design, so the close writes it to the file", async () => {
    const t = await conflicted();
    t.load.run();
    await loaded(t);
    const read = t.file();
    // Every autosave fails from here; "Save version" stores through its own save.
    t.fails.save = 10;
    t.change('kept');
    await t.autosave.flush();
    expect(t.autosave.getState().status).toBe('error');
    await saveVersion({ store: t.store, autosave: t.autosave, projects: t.projects }, 'Kept');
    expect(await t.stored()).toEqual(['fromDisk', 'kept']);
    const outcome = await t.close();
    await writesDone(t);
    expect(outcome.kind).toBe('written');
    expect(t.file()).not.toBe(read);
    expect(t.onDisk()).toEqual(['fromDisk', 'kept']);
  });

  it('keeps what main does: with no load before it, the close writes what storage holds', async () => {
    const t = await projectSetup();
    t.fails.save = 10;
    t.change('kept');
    await t.autosave.flush();
    await saveVersion({ store: t.store, autosave: t.autosave, projects: t.projects }, 'Kept');
    expect((await t.close()).kind).toBe('written');
    expect(t.onDisk()).toEqual(['kept']);
  });
});

describe("Load from disk of a file whose read left keys out, its design not the file's (ADR-0065, amendment of 2026-12-09: what reading the file left out)", () => {
  it("2. this design's annotation counter was higher: nothing is written until an edit, whose write leaves the keys out", async () => {
    const t = await changedTo(newer(), { local: { annotationCounter: 7 } });
    const read = t.file();
    t.passThrottle();
    t.load.run();
    await vi.waitFor(() =>
      expect(t.texts(t.told)).toContain('Loaded Bracket.extrudo from the linked folder.'),
    );
    await writesDone(t);
    // The restore kept this design's higher counter: not the file's design.
    expect(t.store.getState().doc.annotationCounter).toBe(7);
    expect(sameDesign(t.store.getState().doc, readArchive(read.bytes).doc)).toBe(false);
    t.passThrottle();
    t.timers.fire();
    await writesDone(t);
    expect(t.file()).toBe(read);
    t.passThrottle();
    await t.edit('mine');
    await writesDone(t);
    const written = readArchive(t.file().bytes);
    expect(marks(written.doc)).toEqual(['fromDisk', 'mine']);
    expect(written.doc.annotationCounter).toBe(7);
    expect(written.dropped).toEqual([]);
  });

  it('2. the same, then a close with no edit: nothing is written', async () => {
    const t = await changedTo(newer(), { local: { annotationCounter: 7 } });
    const read = t.file();
    t.load.run();
    await vi.waitFor(() =>
      expect(t.texts(t.told)).toContain('Loaded Bracket.extrudo from the linked folder.'),
    );
    await writesDone(t);
    expect(await t.close()).toEqual({ kind: 'skipped' });
    expect(t.file()).toBe(read);
  });
});

describe('Save version and autosave errors after a quiet load (ADR-0065, amendment of 2026-12-09: what reading the file left out)', () => {
  it('3b. keeps what main does: an edit autosave cannot store, then a close whose save still fails: nothing is written, the keys stay in the file', async () => {
    const t = await changedTo(newer());
    const read = t.file();
    t.load.run();
    await vi.waitFor(() =>
      expect(t.texts(t.told)).toContain('Loaded Bracket.extrudo from the linked folder.'),
    );
    await writesDone(t);
    t.fails.save = 10;
    t.change('unstored');
    await t.autosave.flush();
    expect(t.autosave.getState().status).toBe('error');
    expect(await t.close()).toEqual({ kind: 'skipped' });
    await writesDone(t);
    expect(t.file()).toBe(read);
    expect(readArchive(t.file().bytes).dropped).toEqual(['parameters.0.tolerance', 'layers']);
  });

  it("3a. a failed autosave save that starts during the version's store: the version's design is recorded, and the close writes it", async () => {
    const t = await changedTo(newer());
    t.load.run();
    await vi.waitFor(() =>
      expect(t.texts(t.told)).toContain('Loaded Bracket.extrudo from the linked folder.'),
    );
    await writesDone(t);
    t.fails.save = 10;
    t.change('kept');
    await t.autosave.flush();
    expect(t.autosave.getState().status).toBe('error');
    t.holds.saveVersion = true;
    const saving = saveVersion(
      { store: t.store, autosave: t.autosave, projects: t.projects },
      'Kept',
    );
    await vi.waitFor(() => expect(t.versionWaits).toHaveLength(1));
    // Retry while the version is being stored: it starts, and fails.
    await t.autosave.retry();
    expect(t.autosave.getState().status).toBe('error');
    t.holds.saveVersion = false;
    t.releaseVersions();
    await saving;
    expect((await t.close()).kind).toBe('written');
    expect(t.onDisk()).toEqual(['fromDisk', 'kept']);
  });

  it('3a. a close while the version is still being stored waits for it, and writes its design', async () => {
    const t = await changedTo(newer());
    t.load.run();
    await vi.waitFor(() =>
      expect(t.texts(t.told)).toContain('Loaded Bracket.extrudo from the linked folder.'),
    );
    await writesDone(t);
    t.fails.save = 10;
    t.change('kept');
    await t.autosave.flush();
    t.holds.saveVersion = true;
    const saving = saveVersion(
      { store: t.store, autosave: t.autosave, projects: t.projects },
      'Kept',
    );
    await vi.waitFor(() => expect(t.versionWaits).toHaveLength(1));
    const closing = t.close();
    await settle();
    t.holds.saveVersion = false;
    t.releaseVersions();
    await saving;
    expect((await closing).kind).toBe('written');
    expect(t.onDisk()).toEqual(['fromDisk', 'kept']);
  });

  it('3c. keeps what main does: Save version with nothing changed: still held, nothing is written, the close included', async () => {
    const t = await changedTo(newer());
    const read = t.file();
    t.load.run();
    await vi.waitFor(() =>
      expect(t.texts(t.told)).toContain('Loaded Bracket.extrudo from the linked folder.'),
    );
    await writesDone(t);
    await saveVersion({ store: t.store, autosave: t.autosave, projects: t.projects }, 'Kept');
    expect(await t.projects.versions(t.id)).toHaveLength(2);
    t.passThrottle();
    t.timers.fire();
    await writesDone(t);
    expect(await t.close()).toEqual({ kind: 'skipped' });
    expect(t.file()).toBe(read);
  });
});

describe('Load from disk: a font missing (ADR-0065, amendment of 2026-12-09: what reading the file left out)', () => {
  const FONT = new Uint8Array([0, 1, 0, 0, 9]);
  const FONT_SHA = sha256Hex(FONT);
  /** The file's design, naming the font; the archive carries none of its bytes. */
  const naming = (name = 'Theirs') =>
    ({
      ...createDocument({ name }),
      parameters: [mark('fromDisk')],
      attachments: {
        'font-1': {
          name: 'Label',
          fileName: 'Label.ttf',
          mediaType: 'font/ttf',
          sha256: FONT_SHA,
          size: FONT.length,
        },
      },
    }) as ExtrudoDocument;
  const MISSING = '1 font is missing from the file; its texts show without letters.';

  it('a font the loaded design names, held by neither the file nor this project: said after the load', async () => {
    const t = await changedTo(writeArchive(naming()));
    t.load.run();
    await vi.waitFor(() => expect(t.notifications.length).toBe(t.told + 2));
    expect(t.texts(t.told)).toEqual(['Loaded Bracket.extrudo from the linked folder.', MISSING]);
  });

  it('a font the file lacks but this project holds: nothing is said about it', async () => {
    const t = await changedTo(writeArchive(naming()));
    await t.projects.writeAttachment(t.id, FONT_SHA, FONT);
    t.load.run();
    await loaded(t);
  });

  it("a font only one of the file's versions names: the load takes no version, so nothing is said about it", async () => {
    const version = {
      summary: {
        number: 1,
        description: 'Older',
        created: '2026-12-01T00:00:00.000Z',
        name: 'Theirs',
      },
      doc: naming(),
    };
    const doc = { ...createDocument({ name: 'Theirs' }), parameters: [mark('fromDisk')] };
    const t = await changedTo(writeArchive(doc, undefined, [version]));
    t.load.run();
    await loaded(t);
  });
});
