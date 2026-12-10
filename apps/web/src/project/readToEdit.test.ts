import { createDocument, type DocumentId } from '@extrudo/core';
import { memoryProjectStore } from '@extrudo/storage';
import { describe, expect, it } from 'vitest';
import { memoryRescue, type Platform } from '../platform';
import { allStored } from './autosave';
import { ALWAYS_EDITING } from './editingTab';
import { readToEdit } from './readToEdit';

/** A platform with editing tabs, a project store whose saves `save` can hold or fail, and a rescue copy. */
async function setUp(save?: (go: () => Promise<unknown>) => Promise<unknown>) {
  const projects = memoryProjectStore();
  const doc = createDocument({ name: 'Stored' });
  await projects.save(doc);
  const rescue = memoryRescue();
  rescue.put({ ...doc, name: 'Last edit' });
  const real = projects.save.bind(projects);
  if (save) projects.save = (d) => save(() => real(d)) as ReturnType<typeof real>;
  const platform = { projects, rescue, editingTabs: ALWAYS_EDITING } as unknown as Platform;
  return { platform, projects, rescue, id: doc.id as DocumentId };
}

function gate() {
  let open = () => {};
  const done = new Promise<void>((r) => {
    open = r;
  });
  return { done, open };
}

describe('readToEdit (ADR-0170 rule 4)', () => {
  it('puts the rescue copy in first, then reads it', async () => {
    const { platform, rescue, id } = await setUp();
    const read = await readToEdit(platform, id, () => true);
    expect(read?.doc.name).toBe('Last edit');
    expect(read?.unsaved).toBeUndefined();
    expect(rescue.list()).toEqual([]);
  });

  it("makes the copy's store part of the design's tail, even when the page goes meanwhile", async () => {
    const hold = gate();
    const { platform, projects, id } = await setUp(async (go) => {
      await hold.done;
      return go();
    });
    let live = true;
    const reading = readToEdit(platform, id, () => live);
    await new Promise((r) => setTimeout(r, 0));
    // The page goes while the copy is being stored: it reads nothing, and the lock waits.
    live = false;
    let stored = false;
    void allStored(id).then(() => {
      stored = true;
    });
    await new Promise((r) => setTimeout(r, 5));
    expect(stored).toBe(false);
    hold.open();
    expect(await reading).toBeUndefined();
    await new Promise((r) => setTimeout(r, 0));
    expect(stored).toBe(true);
    expect((await projects.load(id)).name).toBe('Last edit');
  });

  it('stores nothing for a page that went away before', async () => {
    const { platform, projects, rescue, id } = await setUp();
    expect(await readToEdit(platform, id, () => false)).toBeUndefined();
    expect((await projects.load(id)).name).toBe('Stored');
    expect(rescue.list()).toHaveLength(1);
  });

  it('opens a copy that cannot be stored as unsaved changes, and keeps the copy', async () => {
    const { platform, rescue, id } = await setUp(async () => {
      throw new DOMException('No space left.', 'QuotaExceededError');
    });
    const read = await readToEdit(platform, id, () => true);
    expect(read?.doc.name).toBe('Last edit');
    expect(read?.unsaved).toBe(true);
    expect(rescue.list()).toHaveLength(1);
  });
});
