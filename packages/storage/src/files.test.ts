import { describe, expect, it } from 'vitest';
import { fencedFiles, memoryFiles, opfsFiles, WritesStoppedError } from './files';
import { fencedIndex, memoryIndex } from './idb';
import type { ProjectId } from './types';

describe('memoryFiles', () => {
  it('lists the files under a folder, and nothing else', async () => {
    const files = memoryFiles();
    await files.write('projects/a/document.json', new Uint8Array([1]));
    await files.write('projects/a/attachments/aa', new Uint8Array([2]));
    await files.write('projects/a/attachments/bb', new Uint8Array([3]));
    await files.write('projects/ab/document.json', new Uint8Array([4]));
    expect(await files.list('projects/a')).toEqual([
      'projects/a/attachments/aa',
      'projects/a/attachments/bb',
      'projects/a/document.json',
    ]);
    expect(await files.list('projects/a/attachments')).toEqual([
      'projects/a/attachments/aa',
      'projects/a/attachments/bb',
    ]);
    // A folder that isn't there, and one that is a file.
    expect(await files.list('projects/zz')).toEqual([]);
    expect(await files.list('projects/a/document.json')).toEqual([]);
  });

  it('hands out copies, so a caller cannot change what is stored', async () => {
    const files = memoryFiles();
    await files.write('a', new Uint8Array([1, 2]));
    const read = await files.read('a');
    read?.set([9, 9]);
    expect(await files.read('a')).toEqual(new Uint8Array([1, 2]));
  });
});

describe('a page that stops writing (ADR-0170)', () => {
  it('writes, removes and puts nothing once stopped, and still reads', async () => {
    let writes = true;
    const files = fencedFiles(memoryFiles(), () => writes);
    const index = fencedIndex(memoryIndex(), () => writes);
    const summary = {
      id: 'p1' as ProjectId,
      name: 'A',
      created: '2026-12-10T00:00:00.000Z',
      modified: '2026-12-10T00:00:00.000Z',
      hasThumbnail: false,
    };
    await files.write('a', new Uint8Array([1]));
    await index.put(summary);
    writes = false;
    await expect(files.write('a', new Uint8Array([2]))).rejects.toBeInstanceOf(WritesStoppedError);
    await expect(files.remove('a')).rejects.toBeInstanceOf(WritesStoppedError);
    await expect(index.put({ ...summary, name: 'B' })).rejects.toBeInstanceOf(WritesStoppedError);
    await expect(index.delete(summary.id)).rejects.toBeInstanceOf(WritesStoppedError);
    expect(await files.read('a')).toEqual(new Uint8Array([1]));
    expect((await index.get(summary.id))?.name).toBe('A');
  });

  it('never lands an OPFS write that was half-way when the page stopped', async () => {
    let writes = true;
    const calls: string[] = [];
    const writable = {
      write: async () => {
        calls.push('write');
        // The page goes into the back/forward cache while this write runs.
        writes = false;
      },
      close: async () => void calls.push('close'),
      abort: async () => void calls.push('abort'),
    };
    const handle = { createWritable: async () => writable };
    const root = {
      getDirectoryHandle: async () => root,
      getFileHandle: async () => handle,
    } as unknown as FileSystemDirectoryHandle;
    const files = opfsFiles(root, () => writes);
    await expect(
      files.write('projects/p1/document.json', new Uint8Array([1])),
    ).rejects.toBeInstanceOf(WritesStoppedError);
    expect(calls).toEqual(['write', 'abort']);
  });
});
