import { createDocument } from '@extrudo/core';
import { memoryProjectStore } from '@extrudo/storage';
import { describe, expect, it } from 'vitest';
import {
  READ_ONLY_TEXT,
  ReadOnlyError,
  readOnlyAutosaver,
  readOnlyPlatform,
  readOnlyProjects,
} from './readOnly';

describe('a read-only page (ADR-0170)', () => {
  it('writes nothing of its design, by any of the store’s writes, and reads as before', async () => {
    const projects = memoryProjectStore();
    const doc = createDocument({ name: 'Bracket' });
    await projects.save(doc);
    const other = createDocument({ name: 'Other' });
    const before = await projects.get(doc.id);
    const view = readOnlyProjects(projects, doc.id);

    const refused = [
      view.save({ ...doc, name: 'Changed' }),
      view.saveVersion(doc, 'v'),
      view.rename(doc.id, 'Renamed'),
      view.link(doc.id, { file: 'a.extrudo', modified: 1 }),
      view.writeAttachment(doc.id, 'ab', new Uint8Array([1])),
      view.deleteVersions(doc.id, [1]),
      view.trash(doc.id),
      view.restore(doc.id),
      view.purge(doc.id),
    ];
    for (const write of refused) await expect(write).rejects.toThrow(ReadOnlyError);
    // What the app writes by itself is left out in silence.
    await view.setThumbnail(doc.id, new Blob(['png']));
    await view.writeModelCache(doc.id, { version: 1, bodies: [] });
    await view.collectAttachments(doc.id);

    expect(await projects.get(doc.id)).toEqual(before);
    expect((await projects.load(doc.id)).name).toBe('Bracket');
    expect(await projects.versions(doc.id)).toEqual([]);
    expect(await projects.readModelCache(doc.id)).toBeUndefined();
    expect(await projects.thumbnail(doc.id)).toBeNull();
    expect(await projects.readAttachment(doc.id, 'ab')).toBeUndefined();
    expect((await view.load(doc.id)).name).toBe('Bracket');
    // Another design (a new one, an import) is written as ever.
    await view.save(other);
    expect((await projects.load(other.id)).name).toBe('Other');
  });

  it('runs on a platform with no rescue copies and no linked folder', async () => {
    const projects = memoryProjectStore();
    const doc = createDocument({ name: 'Bracket' });
    const puts: unknown[] = [];
    const platform = readOnlyPlatform(
      {
        projects,
        rescue: { put: (d: unknown) => puts.push(d) > 0, clear: () => {}, list: () => [] },
        folders: {} as never,
        externalFiles: {} as never,
      } as never,
      doc.id,
    );
    platform.rescue.put(doc);
    expect(puts).toEqual([]);
    expect(platform.folders).toBeUndefined();
    expect(platform.externalFiles).toBeUndefined();
  });

  it('has an autosaver that says "saved" and refuses to store', async () => {
    const autosave = readOnlyAutosaver();
    expect(autosave.getState().status).toBe('saved');
    await autosave.flush();
    await expect(autosave.store()).rejects.toThrow(READ_ONLY_TEXT);
    await expect(autosave.storeWith(async () => 1)).rejects.toThrow(READ_ONLY_TEXT);
  });
});
