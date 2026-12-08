/**
 * `writeAttachment`'s content check with the platform's digest (ADR-0061,
 * amendment of 2026-12-08): the same refusals where Web Crypto is missing or
 * refuses, the bytes hashed are the bytes written, and every stored file and
 * archive is byte for byte what the TypeScript hash alone gives.
 */

import { readFileSync } from 'node:fs';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  type AttachmentId,
  addAttachment,
  applyCommand,
  createDocument,
  type DocumentId,
  type ExtrudoDocument,
} from '@extrudo/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { memoryFiles } from './files';
import { memoryIndex } from './idb';
import { createNodeProjectStore } from './node';
import { createProjectStore, localLock } from './project-store';
import { sha256Hex, sha256HexAsync } from './sha256';
import type { ProjectStore } from './types';

// Plain arrays (a Buffer's `slice` would share its memory).
const FONT = new Uint8Array(
  readFileSync(new URL('../../fonts/fonts/fredoka-semibold.ttf', import.meta.url)),
);
const STL = new Uint8Array(
  readFileSync(new URL('../../../fixtures/imports/mesh-to-solid/drill-block.stl', import.meta.url)),
);

/** The ways Web Crypto can be: there, missing, or refusing every call. */
const CRYPTO_MODES = {
  native: () => {},
  'no crypto.subtle': () =>
    vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) }),
  'no crypto': () => vi.stubGlobal('crypto', undefined),
  'digest rejects': () =>
    vi.stubGlobal('crypto', {
      subtle: { digest: () => Promise.reject(new TypeError('a view over shared memory')) },
    }),
  'digest throws': () =>
    vi.stubGlobal('crypto', {
      subtle: {
        digest: () => {
          throw new TypeError('refused');
        },
      },
    }),
} as const;

const dirs: string[] = [];

/** The same bytes (Vitest's deep equality walks a large array element by element). */
const same = (a: Uint8Array | undefined, b: Uint8Array | undefined) =>
  !!a &&
  !!b &&
  Buffer.from(a.buffer, a.byteOffset, a.length).equals(
    Buffer.from(b.buffer, b.byteOffset, b.length),
  );

/** Two stores' files: the same paths, each with the same bytes. */
function sameFiles(
  a: Record<string, Uint8Array | undefined>,
  b: Record<string, Uint8Array | undefined>,
) {
  expect(Object.keys(a).sort()).toEqual(Object.keys(b).sort());
  for (const path of Object.keys(a)) expect(same(a[path], b[path]), path).toBe(true);
}

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

function memoryStore() {
  const files = memoryFiles();
  const store = createProjectStore({
    index: memoryIndex(),
    files,
    lock: localLock(),
    now: () => '2026-12-08T12:00:00.000Z',
  });
  return { store, files };
}

const font = (bytes: Uint8Array, sha256: string) => ({
  name: 'Fredoka SemiBold',
  fileName: 'fredoka-semibold.ttf',
  mediaType: 'font/ttf' as const,
  sha256,
  size: bytes.length,
});

describe.each(Object.keys(CRYPTO_MODES) as (keyof typeof CRYPTO_MODES)[])(
  'writeAttachment with %s',
  (mode) => {
    it('stores bytes that hash to their name and refuses ones that don’t, as before', async () => {
      const { store, files } = memoryStore();
      const doc = createDocument({ name: 'Plate' });
      CRYPTO_MODES[mode]();
      await store.save(doc);
      const name = sha256Hex(FONT);
      const other = STL;
      const otherName = sha256Hex(other);

      await expect(store.writeAttachment(doc.id, name, other)).rejects.toThrow(
        new Error(`These bytes are not the file ${name}: they hash to ${otherName}.`),
      );
      // Refused before anything was written.
      expect(files.paths()).toEqual([`projects/${doc.id}/document.json`]);

      const digest = mode === 'native' ? vi.spyOn(crypto.subtle, 'digest') : undefined;
      await store.writeAttachment(doc.id, name, FONT);
      expect(same(await store.readAttachment(doc.id, name), FONT)).toBe(true);
      // Native means native: the store's check went through Web Crypto.
      if (digest) expect(digest).toHaveBeenCalledOnce();
    });

    it('works in the Node store too (the desktop’s main process)', async () => {
      const dir = await mkdtemp(join(tmpdir(), 'extrudo-hash-'));
      dirs.push(dir);
      const store = createNodeProjectStore(dir);
      const doc = createDocument({ name: 'Plate' });
      CRYPTO_MODES[mode]();
      await store.save(doc);
      await expect(store.writeAttachment(doc.id, sha256Hex(FONT), STL)).rejects.toThrow(
        `These bytes are not the file ${sha256Hex(FONT)}: they hash to ${sha256Hex(STL)}.`,
      );
      await store.writeAttachment(doc.id, sha256Hex(STL), STL);
      expect(same(await store.readAttachment(doc.id, sha256Hex(STL)), STL)).toBe(true);
    });
  },
);

describe('the bytes hashed are the bytes written', () => {
  it('keeps the file right when the caller changes its buffer during the write', async () => {
    const { store } = memoryStore();
    const doc = createDocument({ name: 'Plate' });
    await store.save(doc);
    const bytes = FONT.slice();
    const name = sha256Hex(bytes);
    const writing = store.writeAttachment(doc.id, name, bytes);
    // The caller's own business, while the store awaits its digest.
    bytes.fill(0);
    await writing;
    expect(sha256Hex((await store.readAttachment(doc.id, name)) as Uint8Array)).toBe(name);
  });

  it('keeps the file right when the caller transfers its buffer during the write', async () => {
    const { store } = memoryStore();
    const doc = createDocument({ name: 'Plate' });
    await store.save(doc);
    const bytes = STL.slice();
    const name = sha256Hex(bytes);
    const writing = store.writeAttachment(doc.id, name, bytes);
    // Handed to a worker, say: the caller's view is now empty.
    structuredClone(bytes.buffer, { transfer: [bytes.buffer] });
    expect(bytes.length).toBe(0);
    await writing;
    expect(same(await store.readAttachment(doc.id, name), STL)).toBe(true);
  });

  it('ends with one correct file after two writes of the same attachment at once', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'extrudo-hash-'));
    dirs.push(dir);
    const stores: ProjectStore[] = [memoryStore().store, createNodeProjectStore(dir)];
    for (const store of stores) {
      const doc = createDocument({ name: 'Plate' });
      await store.save(doc);
      const name = sha256Hex(FONT);
      await Promise.all([
        store.writeAttachment(doc.id, name, FONT.slice()),
        store.writeAttachment(doc.id, name, FONT.slice()),
      ]);
      expect(same(await store.readAttachment(doc.id, name), FONT)).toBe(true);
    }
    expect(
      await readdir(join(dir, 'projects', (await stores[1]?.list())?.[0]?.id ?? '', 'attachments')),
    ).toEqual([sha256Hex(FONT)]);
  });
});

describe('the same files and archives as the TypeScript hash alone', () => {
  /** A design with a font added the way "Add font…" does, and a model file; everything stored and exported. */
  const base: ExtrudoDocument = {
    ...createDocument({ name: 'Name tag' }),
    id: '00000000-0000-4000-8000-0000000000aa' as DocumentId,
  };

  async function build(mode: keyof typeof CRYPTO_MODES) {
    CRYPTO_MODES[mode]();
    try {
      const { store, files } = memoryStore();
      let doc = base;
      await store.save(doc);
      const fontHash = await sha256HexAsync(FONT);
      await store.writeAttachment(doc.id, fontHash, FONT);
      doc = applyCommand(
        doc,
        addAttachment({ id: 'font-1' as AttachmentId, attachment: font(FONT, fontHash) }),
      ).doc;
      const stlHash = await sha256HexAsync(STL);
      await store.writeAttachment(doc.id, stlHash, STL);
      doc = applyCommand(
        doc,
        addAttachment({
          id: 'model-1' as AttachmentId,
          attachment: {
            name: 'Drill block',
            fileName: 'drill-block.stl',
            mediaType: 'model/stl',
            sha256: stlHash,
            size: STL.length,
          },
        }),
      ).doc;
      await store.save(doc);
      const archive = new Uint8Array(await (await store.exportFile(doc.id)).arrayBuffer());
      // Opened again in a fresh store: the import path writes every attachment once more.
      const fresh = memoryStore();
      await fresh.store.importFile(new Blob([archive]));
      const reopened = new Uint8Array(await (await fresh.store.exportFile(doc.id)).arrayBuffer());
      const stored = async (f: typeof files) =>
        Object.fromEntries(await Promise.all(f.paths().map(async (p) => [p, await f.read(p)])));
      return {
        files: await stored(files),
        reopenedFiles: await stored(fresh.files),
        archive,
        reopened,
        hashes: [fontHash, stlHash],
      };
    } finally {
      vi.unstubAllGlobals();
    }
  }

  it('writes byte-identical files and archives with and without Web Crypto', async () => {
    const native = await build('native');
    const fallback = await build('no crypto.subtle');
    expect(native.hashes).toEqual([sha256Hex(FONT), sha256Hex(STL)]);
    expect(fallback.hashes).toEqual(native.hashes);
    expect(Object.keys(native.files)).toContain(
      `projects/00000000-0000-4000-8000-0000000000aa/attachments/${sha256Hex(FONT)}`,
    );
    sameFiles(native.files, fallback.files);
    sameFiles(native.reopenedFiles, fallback.reopenedFiles);
    expect(same(native.archive, fallback.archive)).toBe(true);
    expect(same(native.reopened, native.archive)).toBe(true);
    expect(same(fallback.reopened, fallback.archive)).toBe(true);
  });
});
