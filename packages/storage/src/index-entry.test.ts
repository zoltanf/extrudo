/**
 * One design's index entry when updates overlap (ADR-0065, amendment of
 * 2026-12-09: the index entry): a save, a thumbnail, a link change, the
 * trash and a delete each read the entry and put it back. Each test holds one update just after it
 * read the entry, lets another one run, then lets the first go, and looks at
 * what the entry holds. Every store the app uses: the in-memory index, the
 * browser's IndexedDB index and the desktop's index file.
 */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createDocument,
  type DocumentId,
  type ExtrudoDocument,
  type ParameterId,
} from '@extrudo/core';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { webLock } from './browser';
import { type FileStore, memoryFiles } from './files';
import { idbFiles, idbIndex, memoryIndex, openDatabase, type ProjectIndex } from './idb';
import { nodeFiles } from './node/fs-files';
import { nodeIndex } from './node/fs-index';
import { createProjectStore } from './project-store';
import type { LinkedFile, ProjectStore, ProjectSummary } from './types';

beforeAll(() => {
  Object.assign(globalThis, { IDBKeyRange });
});

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

/** A promise and the function that settles it. */
function held() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

/** Lets every pending promise settle (file system calls included). */
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

/**
 * The index under the store, with a hold: `holdNextRead(skip)` makes a later
 * `get` (the next one, or `skip` later) read the entry, then wait until the
 * test lets it go. Puts and deletes can be made to fail.
 */
function heldIndex(base: ProjectIndex) {
  let hold: ReturnType<typeof held> | undefined;
  /** Reads to let through before the held one. */
  let skipping = 0;
  let reached: (() => void) | undefined;
  const fails = {
    put: 0,
    delete: 0,
    /** Puts of an entry this says yes to fail. */
    putWhen: (_summary: ProjectSummary) => false,
  };
  let puts = 0;
  const index: ProjectIndex = {
    all: () => base.all(),
    get: async (id) => {
      const entry = await base.get(id);
      if (hold && skipping > 0) {
        skipping--;
        return entry;
      }
      const gate = hold;
      hold = undefined;
      if (gate) {
        reached?.();
        await gate.promise;
      }
      return entry;
    },
    put: async (summary) => {
      puts++;
      if (fails.put > 0 || fails.putWhen(summary)) {
        if (fails.put > 0) fails.put--;
        throw new Error('The project index is locked.');
      }
      return base.put(summary);
    },
    delete: async (id) => {
      if (fails.delete > 0) {
        fails.delete--;
        throw new Error('The project index is locked.');
      }
      return base.delete(id);
    },
  };
  return {
    index,
    fails,
    puts: () => puts,
    /** Holds the next read of an entry (after `skip` others); `read` resolves once it is made. */
    holdNextRead(skip = 0) {
      const gate = held();
      hold = gate;
      skipping = skip;
      const read = new Promise<void>((resolve) => {
        reached = resolve;
      });
      return { read, release: gate.release };
    },
  };
}

/** The files under the store, with a hold on the next read of a document (`holdNextDocumentRead`). */
function heldFiles(base: FileStore) {
  let hold: ReturnType<typeof held> | undefined;
  let reached: (() => void) | undefined;
  const files: FileStore = {
    ...base,
    read: async (path) => {
      const bytes = await base.read(path);
      const gate = path.endsWith('/document.json') ? hold : undefined;
      if (gate) {
        hold = undefined;
        reached?.();
        await gate.promise;
      }
      return bytes;
    },
  };
  return {
    files,
    holdNextDocumentRead() {
      const gate = held();
      hold = gate;
      const read = new Promise<void>((resolve) => {
        reached = resolve;
      });
      return { read, release: gate.release };
    },
  };
}

type Kind = 'memory' | 'browser' | 'desktop';

async function makeStore(kind: Kind) {
  let clock = Date.parse('2026-12-09T10:00:00.000Z');
  const now = () => {
    clock += 1000;
    return new Date(clock).toISOString();
  };
  let index: ProjectIndex;
  let files: FileStore;
  let lock: ReturnType<typeof webLock> | undefined;
  if (kind === 'memory') {
    index = memoryIndex();
    files = memoryFiles();
  } else if (kind === 'browser') {
    const db = await openDatabase(new IDBFactory());
    index = idbIndex(db);
    files = idbFiles(db);
    // The browser store's lock (Web Locks where there are any).
    lock = webLock();
  } else {
    const dir = await mkdtemp(join(tmpdir(), 'extrudo-entry-'));
    dirs.push(dir);
    index = nodeIndex(join(dir, 'index.json'));
    files = nodeFiles(dir);
  }
  const h = heldIndex(index);
  const f = heldFiles(files);
  const store = createProjectStore({ index: h.index, files: f.files, now, ...(lock && { lock }) });
  const doc = createDocument({ name: 'Bracket', now: '2026-12-01T00:00:00.000Z' });
  await store.save(doc);
  return { store, h, f, doc, id: doc.id };
}

const L0: LinkedFile = { file: 'Bracket.extrudo', modified: 1_000, sha256: 'a'.repeat(64) };
const L1: LinkedFile = { file: 'Bracket.extrudo', modified: 2_000, sha256: 'b'.repeat(64) };
const png = () => new Blob([new Uint8Array([137, 80, 78, 71])]);
const renamed = (doc: ExtrudoDocument, name: string): ExtrudoDocument => ({ ...doc, name });

/** One update of the entry, by the store's own methods. */
type Update = (s: ProjectStore, doc: ExtrudoDocument) => Promise<unknown>;

const updates: Record<string, Update> = {
  save: (s, doc) => s.save(renamed(doc, 'Saved')),
  rename: (s, doc) => s.rename(doc.id, 'Renamed'),
  writeThumbnail: (s, doc) => s.setThumbnail(doc.id, png()),
  link: (s, doc) => s.link(doc.id, L1),
  trash: (s, doc) => s.trash(doc.id),
  restore: (s, doc) => s.restore(doc.id),
};

/**
 * The reads of the entry an update makes before the one it puts back: a
 * rename loads the document (which looks the entry up) and then saves.
 */
const readsBefore: Record<string, number> = { rename: 1 };

/** What each update leaves in the entry, checked once both are done. */
const expectations: Record<string, (entry: Record<string, unknown>) => void> = {
  save: (e) => expect(e.name).toBe('Saved'),
  rename: (e) => expect(e.name).toBe('Renamed'),
  writeThumbnail: (e) => expect(e.hasThumbnail).toBe(true),
  link: (e) => expect(e.linked).toEqual(L1),
  trash: (e) => expect(e.trashed).toBeDefined(),
  restore: (e) => expect(e.trashed).toBeUndefined(),
};

/** A design linked to L0, in the trash when a `restore` is among the updates. */
async function setUp(kind: Kind, names: string[]) {
  const t = await makeStore(kind);
  await t.store.link(t.id, L0);
  if (names.includes('restore')) await t.store.trash(t.id);
  return t;
}

/** `first` holds just after it read the entry, `second` runs, then `first` goes on. */
async function overlap(kind: Kind, first: string, second: string) {
  const t = await setUp(kind, [first, second]);
  const hold = t.h.holdNextRead(readsBefore[first]);
  const a = (updates[first] as Update)(t.store, t.doc);
  await hold.read;
  const b = (updates[second] as Update)(t.store, t.doc);
  await settle();
  hold.release();
  await Promise.all([a, b]);
  return { t, entry: (await t.store.get(t.id)) as unknown as Record<string, unknown> };
}

const pairs: [string, string][] = [
  ['save', 'link'],
  ['link', 'save'],
  ['writeThumbnail', 'link'],
  ['link', 'writeThumbnail'],
  ['save', 'writeThumbnail'],
  ['writeThumbnail', 'save'],
  ['save', 'trash'],
  ['trash', 'save'],
  ['trash', 'link'],
  ['link', 'trash'],
  ['rename', 'link'],
  ['link', 'rename'],
  ['rename', 'writeThumbnail'],
  ['writeThumbnail', 'rename'],
  ['rename', 'trash'],
  ['trash', 'rename'],
  ['restore', 'save'],
  ['save', 'restore'],
  ['restore', 'link'],
  ['link', 'restore'],
  ['restore', 'writeThumbnail'],
  ['writeThumbnail', 'restore'],
];

describe.each(['memory', 'browser', 'desktop'] as const)(
  '%s store: one design’s index entry',
  (kind) => {
    describe('1. two updates that overlap both stay in the entry', () => {
      it.each(pairs)(
        '%s held after its read, %s meanwhile: both are in the entry',
        async (first, second) => {
          const { entry } = await overlap(kind, first, second);
          expectations[first]?.(entry);
          expectations[second]?.(entry);
        },
      );

      it.each([
        ['save', 'writeThumbnail', 'link'],
        ['save', 'link', 'writeThumbnail'],
        ['writeThumbnail', 'save', 'link'],
        ['writeThumbnail', 'link', 'save'],
        ['link', 'save', 'writeThumbnail'],
        ['link', 'writeThumbnail', 'save'],
      ])(
        '%s held after its read, %s and %s meanwhile: all three are in the entry',
        async (first, second, third) => {
          const t = await makeStore(kind);
          await t.store.link(t.id, L0);
          const hold = t.h.holdNextRead();
          const a = (updates[first] as Update)(t.store, t.doc);
          await hold.read;
          const b = (updates[second] as Update)(t.store, t.doc);
          const c = (updates[third] as Update)(t.store, t.doc);
          await settle();
          hold.release();
          await Promise.all([a, b, c]);
          const entry = (await t.store.get(t.id)) as unknown as Record<string, unknown>;
          for (const name of [first, second, third]) expectations[name]?.(entry);
        },
      );

      it("a save that comes while a rename reads the document lands after the rename: the save's design and name stay, in the document and the entry", async () => {
        const t = await makeStore(kind);
        const hold = t.f.holdNextDocumentRead();
        const renaming = t.store.rename(t.id, 'Renamed');
        await hold.read;
        const later: ExtrudoDocument = {
          ...t.doc,
          name: 'Saved',
          parameters: [
            { id: 'p1' as ParameterId, name: 'wall', expression: '2 mm', unit: 'length' },
          ],
        };
        const saving = t.store.save(later);
        await settle();
        hold.release();
        await Promise.all([renaming, saving]);
        const stored = await t.store.load(t.id);
        expect(stored.parameters.map((p) => p.name)).toEqual(['wall']);
        expect(stored.name).toBe('Saved');
        expect((await t.store.get(t.id))?.name).toBe('Saved');
      });

      it('two saves, the first held after its read: the entry and the document both end with the second', async () => {
        const t = await makeStore(kind);
        await t.store.link(t.id, L0);
        const hold = t.h.holdNextRead();
        const one = t.store.save(renamed(t.doc, 'First'));
        await hold.read;
        const two = t.store.save(renamed(t.doc, 'Second'));
        await settle();
        hold.release();
        const [, last] = await Promise.all([one, two]);
        expect(await t.store.get(t.id)).toEqual(last);
        expect(last.name).toBe('Second');
        expect(last.linked).toEqual(L0);
        expect((await t.store.load(t.id)).name).toBe('Second');
        expect((await t.store.load(t.id)).meta.modified).toBe(last.modified);
      });
    });

    describe('2. an update that throws', () => {
      it('keeps what main does: leaves the entry as it was, and the next update runs', async () => {
        const t = await makeStore(kind);
        await t.store.link(t.id, L0);
        const before = await t.store.get(t.id);
        t.h.fails.put = 1;
        await expect(t.store.link(t.id, L1)).rejects.toThrow('locked');
        expect(await t.store.get(t.id)).toEqual(before);
        await t.store.setThumbnail(t.id, png());
        expect(await t.store.get(t.id)).toEqual({ ...before, hasThumbnail: true });
      });

      it('queued behind a held update, fails, and the one queued after it still runs', async () => {
        const t = await makeStore(kind);
        await t.store.link(t.id, L0);
        const hold = t.h.holdNextRead();
        const saving = t.store.save(renamed(t.doc, 'Saved'));
        await hold.read;
        const linking = t.store.link(t.id, L1);
        const thumbnail = t.store.setThumbnail(t.id, png());
        // The link's put fails, after the save it waited for.
        t.h.fails.putWhen = (summary) => summary.linked?.modified === L1.modified;
        await settle();
        hold.release();
        await saving;
        await expect(linking).rejects.toThrow('locked');
        await thumbnail;
        const entry = await t.store.get(t.id);
        expect(entry).toMatchObject({ name: 'Saved', hasThumbnail: true, linked: L0 });
      });

      it('keeps what main does: a link or a thumbnail of a project that is gone fails, writes nothing and blocks nothing', async () => {
        const t = await makeStore(kind);
        await expect(t.store.link('nope' as DocumentId, L1)).rejects.toThrow();
        await expect(t.store.setThumbnail('nope' as DocumentId, png())).rejects.toThrow();
        expect(await t.store.thumbnail('nope' as DocumentId)).toBeNull();
        expect(await t.store.link(t.id, L1)).toMatchObject({ linked: L1 });
      });
    });

    describe('3. updates of different designs', () => {
      it("keeps what main does: they don't wait for each other: one held after its read, another design saves, links and takes a thumbnail", async () => {
        const t = await makeStore(kind);
        const other = createDocument({ name: 'Other', now: '2026-12-01T00:00:00.000Z' });
        await t.store.save(other);
        const hold = t.h.holdNextRead();
        const held1 = t.store.save(renamed(t.doc, 'Saved'));
        await hold.read;
        const others = (async () => {
          await t.store.save(renamed(other, 'Other saved'));
          await t.store.link(other.id, L1);
          await t.store.setThumbnail(other.id, png());
          return 'done';
        })();
        // While the first design's save holds its read: waiting for it would
        // never end, and the test would time out.
        expect(await others).toBe('done');
        expect(await t.store.get(other.id)).toMatchObject({
          name: 'Other saved',
          linked: L1,
          hasThumbnail: true,
        });
        hold.release();
        await held1;
      });
    });

    describe('4. updates that overlap nothing', () => {
      it('keeps what main does: save, link, thumbnail, trash, restore, rename and unlink one after another leave the entry main leaves', async () => {
        const t = await makeStore(kind);
        await t.store.save(renamed(t.doc, 'Saved'));
        await t.store.link(t.id, L0);
        await t.store.setThumbnail(t.id, png());
        await t.store.trash(t.id);
        expect((await t.store.get(t.id))?.trashed).toBe('2026-12-09T10:00:03.000Z');
        await t.store.restore(t.id);
        await t.store.rename(t.id, '  Renamed ');
        await t.store.link(t.id, undefined);
        expect(await t.store.get(t.id)).toEqual({
          id: t.id,
          name: 'Renamed',
          created: '2026-12-01T00:00:00.000Z',
          modified: '2026-12-09T10:00:04.000Z',
          hasThumbnail: true,
        });
        expect((await t.store.load(t.id)).name).toBe('Renamed');
      });
    });

    describe('5. a delete that overlaps an update', () => {
      it.each(['save', 'rename', 'writeThumbnail', 'link', 'trash', 'restore'])(
        '%s held after its read, the delete meanwhile: the entry stays gone',
        async (first) => {
          const t = await setUp(kind, [first]);
          const hold = t.h.holdNextRead(readsBefore[first]);
          const a = (updates[first] as Update)(t.store, t.doc);
          await hold.read;
          const purging = t.store.purge(t.id);
          await settle();
          hold.release();
          await Promise.all([a, purging]);
          expect(await t.store.get(t.id)).toBeUndefined();
          expect(await t.store.list()).toEqual([]);
          expect(await t.store.thumbnail(t.id)).toBeNull();
        },
      );

      it.each(['writeThumbnail', 'link', 'trash'])(
        'keeps what main does: the delete held after its read, %s meanwhile: the entry stays gone',
        async (second) => {
          const t = await makeStore(kind);
          const hold = t.h.holdNextRead();
          const purging = t.store.purge(t.id);
          await hold.read;
          const b = (updates[second] as Update)(t.store, t.doc).catch(() => 'refused');
          await settle();
          hold.release();
          await Promise.all([purging, b]);
          expect(await t.store.get(t.id)).toBeUndefined();
          expect(await t.store.thumbnail(t.id)).toBeNull();
        },
      );
    });
  },
);
