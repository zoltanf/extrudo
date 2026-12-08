/**
 * Linked files when two things happen at once (ADR-0065 §3, amendment of
 * 2026-12-09): a write-back that arrives while one runs, Save As… or Load from
 * disk during a write, two saves to the folder at once, two opens of one file.
 * Each test holds a write, a hash or a read open until it lets it go, so the
 * order is the one it names.
 */

import { createDocument, createDocumentStore, renameDocument } from '@extrudo/core';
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
import { createLinkedProject } from './linkedFolder';
import { createLinkSync, type LinkContext, type LinkOutcome, type LinkTimer } from './linkedSync';

// The hash goes through a spy, so a test can hold one open (race (c)).
vi.mock('@extrudo/storage', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@extrudo/storage')>();
  return { ...actual, sha256HexAsync: vi.fn(actual.sha256HexAsync) };
});
const hashSpy = vi.mocked(storage.sha256HexAsync);

afterEach(() => {
  hashSpy.mockReset();
  hashSpy.mockImplementation((bytes) => Promise.resolve(sha256Hex(bytes)));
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
function syncSetup() {
  const { timer, fire, count } = fakeTimer();
  let clock = 100_000;
  let state = 1;
  let disk: { bytes: Uint8Array; modified: number } = { bytes: new Uint8Array([0]), modified: 500 };
  let link: LinkedFile | undefined = {
    file: 'Bracket.extrudo',
    modified: 500,
    sha256: sha256Hex(disk.bytes),
  };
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
    // An edit, then the project closes while the first write is on its way.
    t.edit(2);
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

describe('(c) two saves to the linked folder at once', () => {
  it('records the link of the bytes written last, whatever order the hashes finish in', async () => {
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
    await Promise.all([one, two]);
    await settle();
    expect(t.link).toEqual({
      file: 'Bracket.extrudo',
      modified: t.disk.modified,
      sha256: sha256Hex(t.disk.bytes),
    });
    // So nothing looks changed on disk later.
    expect(await t.sync.check()).toEqual({ kind: 'skipped' });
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

async function projectSetup() {
  const folder = heldFolder();
  const projects = memoryProjectStore();
  const store = createDocumentStore(createDocument({ name: 'Bracket' }));
  await projects.save(store.getState().doc);
  const notifications: { tone: string; text: string; options?: ToastOptions }[] = [];
  const saves: Promise<void>[] = [];
  let clock = 100_000;
  const project = createLinkedProject({
    folders: folder.folders,
    projects,
    store,
    autosave: { flush: async () => {} },
    notify: (tone, text, options) => notifications.push({ tone, text, options }),
    restore: async (doc) => {
      // The app's restore keeps the current state as a version first, which
      // flushes autosave, whose "saved" starts a write-back (`restoreInto`).
      saves.push(project.afterSave());
      await projects.save(doc);
    },
    now: () => clock,
  });
  await project.linkNow();
  return {
    folder,
    projects,
    store,
    project,
    notifications,
    saves,
    passThrottle: () => {
      clock += 20_000;
    },
    /** An edit the browser saved, as autosave would before `afterSave`. */
    edit: async (name: string) => {
      store.getState().dispatch(renameDocument({ name }));
      await projects.save(store.getState().doc);
    },
  };
}

describe('(b) Save As… during a running write-back', () => {
  it('keeps the new link once the old write finishes', async () => {
    const t = await projectSetup();
    await t.edit('Edited');
    t.passThrottle();
    t.folder.holds.write = true;
    const writing = t.project.afterSave();
    await vi.waitFor(() => expect(t.folder.waiting).toHaveLength(1));
    const saveAs: LinkedFile = { file: '/elsewhere/Copy.extrudo', modified: 7, external: true };
    const adopting = t.project.adopt(saveAs);
    t.folder.holds.write = false;
    t.folder.releaseAll();
    await Promise.all([writing, adopting]);
    await settle();
    expect(t.project.link()).toEqual(saveAs);
    expect((await t.projects.get(t.store.getState().doc.id))?.linked).toEqual(saveAs);
  });
});

describe('(d) Load from disk while a write-back comes', () => {
  it('says the change once: no second "changed on disk" during or after the load', async () => {
    const t = await projectSetup();
    t.folder.files.set('Bracket.extrudo', {
      bytes: writeArchive(createDocument({ name: 'From disk' })),
      modified: 99_999,
    });
    await t.edit('Mine');
    t.passThrottle();
    await t.project.afterSave();
    const toast = t.notifications.at(-1);
    expect(toast?.text).toBe('Bracket.extrudo changed on disk.');
    const told = t.notifications.length;
    // The click; the read waits, and an autosave's write-back comes meanwhile.
    t.folder.holds.read = true;
    toast?.options?.actions?.[0]?.run();
    await vi.waitFor(() => expect(t.folder.waiting).toHaveLength(1));
    t.passThrottle();
    const during = t.project.afterSave();
    t.folder.holds.read = false;
    t.folder.releaseAll();
    await during;
    await vi.waitFor(() => expect(t.notifications.some((n) => n.tone === 'success')).toBe(true));
    await Promise.all(t.saves);
    await settle();
    expect(t.notifications.slice(told).map((n) => n.text)).toEqual([
      'Loaded Bracket.extrudo from the linked folder.',
    ]);
    // The file holds the loaded design, written back once the link was on it.
    const file = t.folder.files.get('Bracket.extrudo');
    expect(readArchive(file?.bytes ?? new Uint8Array()).doc.name).toBe('From disk');
    expect(t.project.link()?.modified).toBe(file?.modified);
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

describe('hard conditions (amendment of 2026-12-09)', () => {
  it('1. a trailing write checks the file first, and writes nothing over a change', async () => {
    const t = syncSetup();
    const first = t.sync.saved();
    await vi.waitFor(() => expect(t.pending).toHaveLength(1));
    t.edit(2);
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
    await t.sync.flush();
    expect(t.written).toEqual([1, 2]);
    expect(t.timers()).toBe(0);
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

  it('4. a failed write leaves the link, and the next save writes', async () => {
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

  it('4. after a conflict, every later save looks at the file again', async () => {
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
