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
  type Parameter,
  type ParameterId,
} from '@extrudo/core';
import * as storage from '@extrudo/storage';
import {
  type LinkedFile,
  memoryProjectStore,
  readArchive,
  sha256Hex,
  writeArchive,
} from '@extrudo/storage';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ToastOptions } from '../design-system';
import type { FolderFile, LinkedFolders, Platform } from '../platform';
import { openExternalFile } from './actions';
import { createAutosaver } from './autosave';
import { createLinkedProject } from './linkedFolder';
import { createLinkSync, type LinkContext, type LinkOutcome, type LinkTimer } from './linkedSync';
import { restoreDocument } from './versions';

// The hash goes through a spy, so a test can hold one open (race (c)).
vi.mock('@extrudo/storage', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@extrudo/storage')>();
  return { ...actual, sha256HexAsync: vi.fn(actual.sha256HexAsync) };
});
const hashSpy = vi.mocked(storage.sha256HexAsync);

/** What a test set up and must take down (an autosave's store subscription). */
const cleanups: (() => void)[] = [];

afterEach(() => {
  hashSpy.mockReset();
  hashSpy.mockImplementation((bytes) => Promise.resolve(sha256Hex(bytes)));
  for (const cleanup of cleanups.splice(0)) cleanup();
});

/** A promise and the function that settles it. */
function held<T = void>() {
  let release!: (value: T) => void;
  const promise = new Promise<T>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

/** Lets every pending promise and the hash's thread pool settle. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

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
    expect(t.sync.pending()).toBe(true);
    t.fire();
    await vi.waitFor(() => expect(t.written).toEqual([1, 3]));
    await settle();
    expect(t.timers()).toBe(0);
    expect(t.sync.pending()).toBe(false);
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
      list: async (): Promise<FolderFile[]> =>
        [...files.entries()].map(([name, f]) => ({
          name,
          modified: f.modified,
          size: f.bytes.length,
        })),
      read: async (name) => {
        await pause(holds.read);
        const entry = files.get(name);
        if (!entry) throw new Error(`${name} isn't there.`);
        return entry;
      },
      write: async (name, bytes) => {
        await pause(holds.write);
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
    waiting,
    releaseAll: () => {
      for (const release of waiting.splice(0)) release();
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
 * A linked project as the app makes it (`useLinkedFolder`): a real autosave,
 * whose every finished save starts a write-back, and the real restore, which
 * keeps the design as a version first. Autosave's own timer is too slow to
 * fire in a test: it saves when something flushes it (`edit`, the restore's
 * version, the load, a close).
 */
async function projectSetup() {
  const folder = heldFolder();
  const projects = memoryProjectStore();
  const store = createDocumentStore(createDocument({ name: 'Bracket' }));
  const id = store.getState().doc.id;
  await projects.save(store.getState().doc);
  const autosave = createAutosaver({ store, projects, delay: 3_600_000 });
  const timers = fakeTimer();
  const notifications: { tone: string; text: string; options?: ToastOptions }[] = [];
  const saves: Promise<void>[] = [];
  let clock = 100_000;
  const project = createLinkedProject({
    folders: folder.folders,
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
    autosave.dispose();
  });
  await project.linkNow();
  const change = (name: string) =>
    store.getState().dispatch(addParameter({ parameter: mark(name) }));
  const file = () => {
    const entry = folder.files.get('Bracket.extrudo');
    if (!entry) throw new Error('No file.');
    return entry;
  };
  return {
    folder,
    projects,
    store,
    project,
    notifications,
    saves,
    timers,
    file,
    passThrottle: () => {
      clock += 20_000;
    },
    /** A change the user made, not saved yet. */
    change,
    /** A change autosave saved: it starts a write-back. */
    edit: async (name: string) => {
      change(name);
      await autosave.flush();
    },
    /** The marks of the design in the file. */
    onDisk: () => marks(readArchive(file().bytes).doc),
    /** The marks of the design stored in the browser. */
    stored: async () => marks(await projects.load(id)),
    /** The project closes, as the app closes it: it stops listening to autosave first. */
    close: () => {
      unsubscribe();
      return project.close();
    },
  };
}

/** A project whose file someone else changed, with the conflict toast it got. */
async function conflicted() {
  const t = await projectSetup();
  t.folder.files.set('Bracket.extrudo', {
    bytes: writeArchive({
      ...createDocument({ name: 'Bracket' }),
      parameters: [mark('fromDisk')],
    }),
    modified: 99_999,
  });
  t.passThrottle();
  await t.edit('mine');
  await Promise.all(t.saves);
  const toast = t.notifications.at(-1);
  expect(toast?.text).toBe('Bracket.extrudo changed on disk.');
  const [load, overwrite] = toast?.options?.actions ?? [];
  if (!load || !overwrite) throw new Error('No buttons.');
  return { ...t, load, overwrite, told: t.notifications.length };
}

/** Waits for the load to say it is done, and for every write-back it started. */
async function loaded(t: Awaited<ReturnType<typeof conflicted>>) {
  await vi.waitFor(() => expect(t.notifications.some((n) => n.tone === 'success')).toBe(true));
  await settle();
  await Promise.all(t.saves);
  await settle();
  // Said once: no second "changed on disk" during or after the load.
  expect(t.notifications.slice(t.told).map((n) => n.text)).toEqual([
    'Loaded Bracket.extrudo from the linked folder.',
  ]);
}

describe('(b) Save As… during a running write-back', () => {
  it('keeps the new link once the old write finishes', async () => {
    const t = await projectSetup();
    t.passThrottle();
    t.folder.holds.write = true;
    await t.edit('edited');
    await vi.waitFor(() => expect(t.folder.waiting).toHaveLength(1));
    const saveAs: LinkedFile = { file: '/elsewhere/Copy.extrudo', modified: 7, external: true };
    const adopting = t.project.adopt(saveAs);
    t.folder.holds.write = false;
    t.folder.releaseAll();
    await Promise.all([...t.saves, adopting]);
    await settle();
    expect(t.project.link()).toEqual(saveAs);
    expect((await t.projects.get(t.store.getState().doc.id))?.linked).toEqual(saveAs);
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
    const adopting = t.project.adopt(saveAs);
    // Save As… waits for its turn behind the write; then the click.
    await settle();
    t.overwrite.run();
    t.folder.holds.read = false;
    t.folder.releaseAll();
    await Promise.all([...t.saves, adopting]);
    await settle();
    expect(t.project.link()).toEqual(saveAs);
    expect((await t.projects.get(t.store.getState().doc.id))?.linked).toEqual(saveAs);
    // The old file is as the other program left it.
    expect(t.file().modified).toBe(99_999);
    expect(t.onDisk()).toEqual(['fromDisk']);
  });
});

describe('(d) Load from disk: no older design written over the loaded file', () => {
  it('a save that lands during the load: its write-back writes the loaded design', async () => {
    const t = await conflicted();
    t.folder.holds.read = true;
    t.load.run();
    await vi.waitFor(() => expect(t.folder.waiting).toHaveLength(1));
    t.passThrottle();
    await t.edit('during');
    t.folder.holds.read = false;
    t.folder.releaseAll();
    await loaded(t);
    // The owed write-back ran once the link was on the file, with the loaded design.
    expect(t.onDisk()).toEqual(['fromDisk']);
    expect(t.file().modified).not.toBe(99_999);
    expect(await t.stored()).toEqual(['fromDisk']);
    expect(t.project.link()?.modified).toBe(t.file().modified);
  });

  it("the restore's own save of the design as it was: its write-back writes the loaded design", async () => {
    const t = await conflicted();
    // Unsaved at the click: the restore's version flushes autosave, which
    // stores this design and starts a write-back.
    t.change('unsaved');
    t.passThrottle();
    t.load.run();
    await loaded(t);
    expect(t.onDisk()).toEqual(['fromDisk']);
    expect(t.file().modified).not.toBe(99_999);
    expect(await t.stored()).toEqual(['fromDisk']);
  });

  it('a close during the load, with a save owed: the close writes the loaded design', async () => {
    const t = await conflicted();
    t.folder.holds.read = true;
    t.load.run();
    await vi.waitFor(() => expect(t.folder.waiting).toHaveLength(1));
    await t.edit('during');
    const closing = t.close();
    t.folder.holds.read = false;
    t.folder.releaseAll();
    expect(await closing).toMatchObject({ kind: 'written' });
    await loaded(t);
    expect(t.onDisk()).toEqual(['fromDisk']);
    expect(t.project.link()?.modified).toBe(t.file().modified);
  });

  it('a close during the load, with nothing owed: the file stays as loaded', async () => {
    const t = await conflicted();
    t.folder.holds.read = true;
    t.load.run();
    await vi.waitFor(() => expect(t.folder.waiting).toHaveLength(1));
    const closing = t.close();
    t.folder.holds.read = false;
    t.folder.releaseAll();
    expect(await closing).toEqual({ kind: 'skipped' });
    await loaded(t);
    expect(t.file().modified).toBe(99_999);
    expect(t.onDisk()).toEqual(['fromDisk']);
  });

  it('a close right after the load: the owed write writes the loaded design', async () => {
    const t = await conflicted();
    t.change('unsaved');
    t.load.run();
    await loaded(t);
    // The restore's save of the old design is owed, through the throttle.
    expect(t.timers.count()).toBe(1);
    expect(await t.close()).toMatchObject({ kind: 'written' });
    expect(t.onDisk()).toEqual(['fromDisk']);
    expect(t.timers.count()).toBe(0);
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
    expect(t.sync.pending()).toBe(false);
  });

  it('a failed close write resolves with the error and leaves the link', async () => {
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
    await t.sync.saved();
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
    await t.sync.saved();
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

  it('2. a save before the running write built its archive owes no second write', async () => {
    const t = syncSetup();
    t.auto();
    // The write is held at its look at the file; the save comes then.
    const look = held();
    t.beforeOnDisk = () => look.promise;
    const first = t.sync.saved();
    await vi.waitFor(() => expect(t.onDiskCalls()).toBe(1));
    t.edit(2);
    await t.sync.saved();
    t.beforeOnDisk = undefined;
    look.release();
    await first;
    await settle();
    expect(t.written).toEqual([2]);
    expect(t.timers()).toBe(0);
    expect(t.sync.pending()).toBe(false);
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

  it('4. work that throws leaves nothing stuck', async () => {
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
