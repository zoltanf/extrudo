import { createDocument, type DocumentId } from '@extrudo/core';
import { memoryProjectStore } from '@extrudo/storage';
import { describe, expect, it } from 'vitest';
import { createEditingTabs } from '../project/editingTab';
import { fakeChannelHub, fakeLockManager } from '../project/editingTabTesting';
import { memoryRescue, recoverRescue, recoverRescued, webRescue } from './rescue';

function fakeStorage(fail = false): Storage {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      if (fail) throw new Error('QuotaExceededError');
      values.set(key, value);
    },
    removeItem: (key) => void values.delete(key),
    clear: () => values.clear(),
    key: (i) => [...values.keys()][i] ?? null,
    get length() {
      return values.size;
    },
  };
}

describe('webRescue', () => {
  it('keeps one copy per document, lists and clears them', () => {
    const storage = fakeStorage();
    storage.setItem('extrudo.theme', '"dark"');
    const rescue = webRescue(storage);
    const doc = createDocument({ name: 'Plate' });
    expect(rescue.put(doc)).toBe(true);
    expect(rescue.put({ ...doc, name: 'Plate 2' })).toBe(true);
    expect(rescue.list()).toEqual([{ id: doc.id, raw: { ...doc, name: 'Plate 2' } }]);
    rescue.clear(doc.id);
    expect(rescue.list()).toEqual([]);
    expect(storage.getItem('extrudo.theme')).toBe('"dark"');
  });

  it('puts and clears nothing once the page stopped writing (ADR-0170)', () => {
    const storage = fakeStorage();
    let writes = true;
    const rescue = webRescue(storage, () => writes);
    const doc = createDocument({ name: 'Plate' });
    expect(rescue.put(doc)).toBe(true);
    writes = false;
    expect(rescue.put({ ...doc, name: 'Later' })).toBe(false);
    rescue.clear(doc.id);
    expect(rescue.list().map((copy) => (copy.raw as { name: string }).name)).toEqual(['Plate']);
  });

  it('reports a copy it could not keep', () => {
    expect(webRescue(fakeStorage(true)).put(createDocument({ name: 'Plate' }))).toBe(false);
    expect(webRescue(undefined).put(createDocument({ name: 'Plate' }))).toBe(false);
  });
});

describe('recoverRescued', () => {
  it('saves a copy over its stored project and drops it', async () => {
    const projects = memoryProjectStore();
    const rescue = memoryRescue();
    const doc = createDocument({ name: 'Plate' });
    await projects.save(doc);
    // The edit the page couldn't save before it went away.
    rescue.put({ ...doc, name: 'Plate v2' });

    expect(await recoverRescued(projects, rescue)).toEqual([doc.id]);
    expect((await projects.load(doc.id)).name).toBe('Plate v2');
    expect(rescue.copies.size).toBe(0);
  });

  it('drops a copy that is not a document, and keeps one that fails to save', async () => {
    const projects = memoryProjectStore();
    const rescue = memoryRescue();
    rescue.copies.set('junk', '{"hello":1}');
    const doc = createDocument({ name: 'Plate' });
    rescue.put(doc);
    const failing = { ...projects, save: () => Promise.reject(new Error('quota')) };

    expect(await recoverRescued(failing, rescue)).toEqual([]);
    expect([...rescue.copies.keys()]).toEqual([doc.id as DocumentId]);
    expect(await recoverRescued(projects, rescue)).toEqual([doc.id]);
    expect(rescue.copies.size).toBe(0);
  });

  it('leaves the copy of a design another tab holds, and recovers the others (ADR-0170)', async () => {
    const projects = memoryProjectStore();
    const rescue = memoryRescue();
    const held = createDocument({ name: 'Held' });
    const free = createDocument({ name: 'Free' });
    await projects.save({ ...held, name: 'Held, saved later' });
    await projects.save(free);
    rescue.put(held);
    rescue.put({ ...free, name: 'Free v2' });
    // Another tab edits `held`: its newer save must not get the older copy.
    const manager = fakeLockManager();
    const hub = fakeChannelHub();
    const tab = () =>
      createEditingTabs({ locks: manager.tab(), channel: hub.channel(), tails: async () => {} });
    expect(await tab().seat(held.id).claim()).toBe(true);

    expect(await recoverRescued(projects, rescue, tab().ifFree)).toEqual([free.id]);
    expect((await projects.load(held.id)).name).toBe('Held, saved later');
    expect((await projects.load(free.id)).name).toBe('Free v2');
    expect([...rescue.copies.keys()]).toEqual([held.id as DocumentId]);
  });
});

describe('recoverRescue', () => {
  it("saves one design's copy and drops it, and throws keeping it when the save fails", async () => {
    const projects = memoryProjectStore();
    const rescue = memoryRescue();
    const doc = createDocument({ name: 'Plate' });
    const other = createDocument({ name: 'Other' });
    await projects.save(doc);
    rescue.put({ ...doc, name: 'Plate v2' });
    rescue.put(other);
    const failing = { ...projects, save: () => Promise.reject(new Error('quota')) };
    await expect(recoverRescue(failing, rescue, doc.id)).rejects.toThrow('quota');
    expect(rescue.copies.size).toBe(2);
    expect(await recoverRescue(projects, rescue, doc.id)).toBe(true);
    expect((await projects.load(doc.id)).name).toBe('Plate v2');
    expect([...rescue.copies.keys()]).toEqual([other.id as DocumentId]);
    expect(await recoverRescue(projects, rescue, doc.id)).toBe(false);
  });
});
