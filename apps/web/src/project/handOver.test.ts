import { createDocument, createDocumentStore, renameDocument } from '@extrudo/core';
import { memoryProjectStore } from '@extrudo/storage';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { allStored, closeAutosaver, createAutosaver } from './autosave';
import type { HandOver } from './editingTab';
import { storeThenHandOver } from './handOver';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

/** An editing page's store and autosaver, whose saves wait for `release` while `held`. */
async function page() {
  const projects = memoryProjectStore();
  const doc = createDocument({ name: 'Bracket' });
  await projects.save(doc);
  let held = false;
  let release = () => {};
  const save = projects.save.bind(projects);
  projects.save = async (d) => {
    if (held) await new Promise<void>((r) => (release = r));
    return save(d);
  };
  const store = createDocumentStore(doc);
  const autosave = createAutosaver({ store, projects, delay: 100 });
  const handedOver = vi.fn();
  const accept = vi.fn();
  const rename = (name: string) => store.getState().dispatch(renameDocument({ name }));
  return {
    projects,
    store,
    autosave,
    handedOver,
    accept,
    rename,
    hold: () => {
      held = true;
    },
    release: () => {
      held = false;
      release();
    },
    stored: async () => (await projects.load(doc.id)).name,
    handler: storeThenHandOver({ autosave, store, onHandOver: handedOver }),
  };
}

describe('the hand-over (ADR-0170)', () => {
  it('hands over an edit made while it checked saving: the read-only page shows it, the close stores it', async () => {
    const p = await page();
    p.rename('Before');
    p.hold();
    let result: HandOver | undefined;
    void p.handler({ inTime: () => true, accept: p.accept }).then((r) => {
      result = r;
    });
    await vi.advanceTimersByTimeAsync(0);
    // The flush is under way; the person goes on editing meanwhile.
    p.rename('During');
    expect(p.store.getState().doc.name).toBe('During');
    p.release();
    await vi.advanceTimersByTimeAsync(0);
    expect(result).toBe('handed');
    expect(p.accept).toHaveBeenCalledTimes(1);
    // The read-only page reads the document from the closing store: the edit made meanwhile shows.
    expect(p.handedOver).toHaveBeenCalledWith(p.store);
    expect(p.store.getState().doc.name).toBe('During');
    // Turning read-only closes the editor: its autosaver's last save stores the rest.
    closeAutosaver(p.autosave);
    await allStored(p.store.getState().doc.id);
    expect(await p.stored()).toBe('During');
  });

  it('refused (too late), it leaves the page as if nobody had asked: the edit made meanwhile stays and saves', async () => {
    const p = await page();
    p.rename('Before');
    p.hold();
    let result: HandOver | undefined;
    void p.handler({ inTime: () => false, accept: p.accept }).then((r) => {
      result = r;
    });
    await vi.advanceTimersByTimeAsync(0);
    p.rename('During');
    p.release();
    await vi.advanceTimersByTimeAsync(0);
    expect(result).toBe('kept');
    expect(p.accept).not.toHaveBeenCalled();
    expect(p.handedOver).not.toHaveBeenCalled();
    expect(p.store.getState().doc.name).toBe('During');
    p.rename('After');
    await vi.advanceTimersByTimeAsync(200);
    expect(await p.stored()).toBe('After');
  });

  it('leaves a sketch open across a refused take-over as it was: it goes on and finishes as one step', async () => {
    const p = await page();
    const s = () => p.store.getState();
    s().beginTransaction('Sketch');
    p.rename('Line 1');
    // Saving fails: "can't save".
    p.projects.save = () => Promise.reject(new Error('No space left.'));
    const asked = p.handler({ inTime: () => true, accept: p.accept });
    p.rename('Line 2');
    expect(await asked).toBe('cannot-save');
    expect(s().doc.name).toBe('Line 2');
    expect(s().transactionDepth).toBe(1);
    p.rename('Line 3');
    s().commitTransaction();
    expect(s().transactionDepth).toBe(0);
    expect(s().doc.name).toBe('Line 3');
    s().undo();
    expect(s().doc.name).toBe('Bracket');
  });

  it('leaves the page editing, nothing frozen or touched, when the hand-over throws', async () => {
    const p = await page();
    const s = () => p.store.getState();
    s().beginTransaction('Sketch');
    const broken = Object.assign({}, p.autosave, {
      flush: () => Promise.reject(new Error('broken')),
    });
    const handler = storeThenHandOver({
      autosave: broken,
      store: p.store,
      onHandOver: p.handedOver,
    });
    await expect(handler({ inTime: () => true, accept: p.accept })).rejects.toThrow('broken');
    expect(p.accept).not.toHaveBeenCalled();
    expect(s().transactionDepth).toBe(1);
    p.rename('Still editing');
    s().commitTransaction();
    expect(s().doc.name).toBe('Still editing');
  });
});
