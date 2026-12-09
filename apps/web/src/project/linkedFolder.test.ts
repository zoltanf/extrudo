import {
  type AttachmentId,
  addAttachment,
  applyCommand,
  createDocument,
  createDocumentStore,
  renameDocument,
} from '@extrudo/core';
import {
  MAX_ATTACHMENT_BYTES,
  memoryProjectStore,
  readArchive,
  sha256Hex,
  writeArchive,
} from '@extrudo/storage';
import { describe, expect, it, vi } from 'vitest';
import type { ToastOptions } from '../design-system';
import type { ExternalFiles, FolderFile, LinkedFolders } from '../platform';
import { createLinkedProject, type LinkedProject } from './linkedFolder';

/** An autosave with nothing left to save. */
const savedState = () => ({ status: 'saved' as const, error: undefined, savedAt: undefined });

/** A folder of files in a Map, with the clock the File System Access API gives. */
function fakeFolder(name = 'Designs') {
  const files = new Map<string, { bytes: Uint8Array; modified: number }>();
  let permission: 'granted' | 'prompt' = 'granted';
  const folders: LinkedFolders = {
    link: async () => undefined,
    current: async () => ({
      name,
      permission: async () => permission,
      request: async () => {
        permission = 'granted';
        return true;
      },
      list: async (): Promise<FolderFile[]> =>
        [...files.entries()]
          .map(([file, f]) => ({ name: file, modified: f.modified, size: f.bytes.length }))
          .sort((a, b) => b.modified - a.modified),
      read: async (file) => {
        const entry = files.get(file);
        if (!entry) throw new Error(`${file} isn't in ${name} any more.`);
        return entry;
      },
      write: async (file, bytes) => {
        // A real file system moves its own clock on by at least a tick.
        const modified = (files.get(file)?.modified ?? 0) + 1_000;
        files.set(file, { bytes, modified });
        return { modified };
      },
    }),
    unlink: async () => {},
  };
  return {
    folders,
    files,
    /** Someone else wrote the file, as a synced folder would. */
    change: (file: string, doc = createDocument({ name: 'From disk' })) => {
      files.set(file, { bytes: writeArchive(doc), modified: 9_999 });
    },
    setPermission: (state: 'granted' | 'prompt') => {
      permission = state;
    },
  };
}

/** A saved project in a folder, as the app opens one. */
async function setup(folder = fakeFolder()) {
  const projects = memoryProjectStore();
  const store = createDocumentStore(createDocument({ name: 'Bracket' }));
  await projects.save(store.getState().doc);
  const notifications: { tone: string; text: string; options?: ToastOptions }[] = [];
  const restored: { doc: unknown; label: string }[] = [];
  let clock = 1_000;
  const project: LinkedProject = createLinkedProject({
    folders: folder.folders,
    projects,
    store,
    autosave: {
      flush: async () => {},
      getState: savedState,
      store: async () => void (await projects.save(store.getState().doc)),
      lastStored: () => undefined,
      storesSettled: async () => {},
    },
    notify: (tone, text, options) => notifications.push({ tone, text, options }),
    restore: async (doc, label) => {
      restored.push({ doc, label });
    },
    // The writes are throttled (ADR-0065 §3), so the tests move the clock.
    now: () => clock,
  });
  return {
    folder,
    projects,
    store,
    project,
    notifications,
    restored,
    /** Seconds past the throttle, so the next save writes at once. */
    passThrottle: () => {
      clock += 20_000;
    },
    /** The file's archive, as the document inside it. */
    documentIn: async (file: string) =>
      readArchive(folder.files.get(file)?.bytes ?? new Uint8Array()).doc,
  };
}

describe('a linked project (P4-09, ADR-0065 §3)', () => {
  it('writes the file after a save, and records the link in the index', async () => {
    const t = await setup();
    await t.project.linkNow();
    expect(t.folder.files.has('Bracket.extrudo')).toBe(true);
    expect((await t.projects.get(t.store.getState().doc.id))?.linked).toEqual({
      file: 'Bracket.extrudo',
      modified: 1_000,
      sha256: sha256Hex(t.folder.files.get('Bracket.extrudo')?.bytes ?? new Uint8Array()),
    });
    expect(t.notifications).toEqual([
      { tone: 'success', text: 'Saved Bracket.extrudo to the linked folder.', options: undefined },
    ]);
  });

  it('refuses a name that is already in the folder', async () => {
    const t = await setup();
    await t.project.linkNow();
    t.folder.change('Bracket.extrudo');
    const second = await setup(t.folder);
    // The same project name, a folder that already has the file.
    await second.project.linkNow();
    expect(second.notifications).toEqual([
      { tone: 'error', text: 'A file named Bracket.extrudo is already there.', options: undefined },
    ]);
    // Nothing was written: the file on disk is the other one.
    expect((await t.documentIn('Bracket.extrudo')).name).toBe('From disk');
  });

  it('writes the newest design after an edit', async () => {
    const t = await setup();
    await t.project.linkNow();
    t.store.getState().dispatch(renameDocument({ name: 'Wall hook' }));
    // The project index keeps the link under the name the file has.
    await t.projects.save(t.store.getState().doc);
    t.passThrottle();
    await t.project.afterSave();
    expect((await t.documentIn('Bracket.extrudo')).name).toBe('Wall hook');
  });

  it('says the file changed on disk, and offers both ways out', async () => {
    const t = await setup();
    await t.project.linkNow();
    t.store.getState().dispatch(renameDocument({ name: 'Mine' }));
    await t.projects.save(t.store.getState().doc);
    t.folder.change('Bracket.extrudo');
    t.passThrottle();
    await t.project.afterSave();

    const toast = t.notifications.at(-1);
    expect(toast?.tone).toBe('error');
    expect(toast?.text).toBe('Bracket.extrudo changed on disk.');
    const actions = toast?.options?.actions ?? [];
    expect(actions.map((a) => a.label)).toEqual(['Load from disk', 'Overwrite']);
    // Nothing was written: the other document is still the file's.
    expect((await t.documentIn('Bracket.extrudo')).name).toBe('From disk');
    for (const action of actions) expect(action.available?.()).toBe(true);

    // Overwrite takes the file as it is now and writes over it.
    actions[1]?.run();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect((await t.documentIn('Bracket.extrudo')).name).toBe('Mine');
    // Both buttons are spent.
    for (const action of actions) expect(action.available?.()).toBe(false);
  });

  it('Load from disk brings the file in as one undo step', async () => {
    const t = await setup();
    await t.project.linkNow();
    t.store.getState().dispatch(renameDocument({ name: 'Mine' }));
    await t.projects.save(t.store.getState().doc);
    t.folder.change('Bracket.extrudo');
    t.passThrottle();
    await t.project.afterSave();
    const action = t.notifications.at(-1)?.options?.actions?.[0];
    expect(action?.label).toBe('Load from disk');
    const told = t.notifications.length;
    action?.run();
    // Loading hashes the file first (in Node, off the event loop): wait for it.
    await vi.waitFor(() => expect(t.notifications.at(-1)?.tone).toBe('success'));
    // Loading adds its success message and nothing else. (This harness's
    // restore starts no save, so the write-back after it isn't covered here.)
    expect(t.notifications.slice(told).map((n) => n.text)).toEqual([
      'Loaded Bracket.extrudo from the linked folder.',
    ]);
    expect(t.restored).toHaveLength(1);
    expect(t.restored[0]?.label).toBe('Bracket.extrudo');
    // The file's own document, under this project's ID.
    expect(t.restored[0]?.doc).toMatchObject({
      id: t.store.getState().doc.id,
      name: 'From disk',
    });
    expect(t.notifications.at(-1)).toMatchObject({
      tone: 'success',
      text: 'Loaded Bracket.extrudo from the linked folder.',
    });
  });

  it('says a change once, however many saves find it, and a new change again (#155)', async () => {
    const t = await setup();
    await t.project.linkNow();
    t.folder.change('Bracket.extrudo');
    const conflicts = () => t.notifications.filter((n) => n.text.endsWith('changed on disk.'));
    for (let save = 0; save < 3; save++) {
      t.passThrottle();
      await t.project.afterSave();
    }
    expect(conflicts()).toHaveLength(1);
    // Its buttons still answer it (from the history, once the toast is gone).
    expect(conflicts()[0]?.options?.actions?.[1]?.available?.()).toBe(true);
    // Someone changes the file again: that is news.
    t.folder.files.set('Bracket.extrudo', {
      bytes: writeArchive(createDocument({ name: 'Later' })),
      modified: 12_345,
    });
    t.passThrottle();
    await t.project.afterSave();
    expect(conflicts()).toHaveLength(2);
  });

  it('after Load from disk the next save writes the file, with no second conflict', async () => {
    const t = await setup();
    await t.project.linkNow();
    t.folder.change('Bracket.extrudo');
    t.passThrottle();
    await t.project.afterSave();
    t.notifications.at(-1)?.options?.actions?.[0]?.run();
    await vi.waitFor(() => expect(t.restored).toHaveLength(1));
    t.store.getState().dispatch(renameDocument({ name: 'Edited after loading' }));
    await t.projects.save(t.store.getState().doc);
    t.passThrottle();
    await t.project.afterSave();
    expect(t.notifications.filter((n) => n.text.endsWith('changed on disk.'))).toHaveLength(1);
    expect((await t.documentIn('Bracket.extrudo')).name).toBe('Edited after loading');
  });

  it('a project that opens says a file changed on disk before the first edit (#155)', async () => {
    const t = await setup();
    await t.project.linkNow();
    await t.project.opened();
    expect(t.notifications).toHaveLength(1);
    t.folder.change('Bracket.extrudo');
    await t.project.opened();
    expect(t.notifications.at(-1)?.text).toBe('Bracket.extrudo changed on disk.');
    expect(t.notifications.at(-1)?.options?.actions?.map((a) => a.label)).toEqual([
      'Load from disk',
      'Overwrite',
    ]);
    // Nothing was written by looking.
    expect((await t.documentIn('Bracket.extrudo')).name).toBe('From disk');
  });

  it('a project that opens without permission says nothing yet', async () => {
    const t = await setup();
    await t.project.linkNow();
    t.folder.setPermission('prompt');
    await t.project.opened();
    expect(t.notifications).toHaveLength(1);
  });

  it('Load from disk refuses a file over 100 MB of attachments, writing none (#128)', async () => {
    const t = await setup();
    await t.project.linkNow();
    // Four files at the one-file limit make exactly 100 MB; one more byte tips it.
    const files = [
      ...[0, 1, 2, 3].map((seed) => new Uint8Array(MAX_ATTACHMENT_BYTES).fill(seed)),
      new Uint8Array([4]),
    ];
    let heavy = createDocument({ name: 'Heavy' });
    for (const [i, bytes] of files.entries()) {
      heavy = applyCommand(
        heavy,
        addAttachment({
          id: `f${i}` as AttachmentId,
          attachment: {
            name: `Font ${i}`,
            fileName: `font-${i}.ttf`,
            mediaType: 'font/ttf',
            sha256: sha256Hex(bytes),
            size: bytes.length,
          },
        }),
      ).doc;
    }
    t.folder.files.set('Bracket.extrudo', {
      bytes: writeArchive(heavy, undefined, [], new Map(files.map((b) => [sha256Hex(b), b]))),
      modified: 9_999,
    });
    t.passThrottle();
    await t.project.afterSave();
    t.notifications.at(-1)?.options?.actions?.[0]?.run();
    await vi.waitFor(
      () => expect(t.notifications.at(-1)?.text).toContain('they may be at most 100 MB'),
      30_000,
    );
    expect(t.notifications.at(-1)?.tone).toBe('error');
    expect(t.restored).toHaveLength(0);
    const id = t.store.getState().doc.id;
    for (const bytes of files) {
      expect(await t.projects.readAttachment(id, sha256Hex(bytes))).toBeUndefined();
    }
  }, 60_000);

  it('says a folder it may not write to, and keeps the browser copy', async () => {
    const t = await setup();
    await t.project.linkNow();
    t.folder.setPermission('prompt');
    t.passThrottle();
    await t.project.afterSave();
    expect(t.notifications.at(-1)).toMatchObject({
      tone: 'error',
      text: 'Extrudo may not write to Designs yet. Reconnect it on the home screen.',
    });
  });

  it('says a write-back that keeps failing once, until a write gets through', async () => {
    const t = await setup();
    await t.project.linkNow();
    t.folder.setPermission('prompt');
    const errors = () => t.notifications.filter((n) => n.tone === 'error').length;
    for (let save = 0; save < 3; save++) {
      t.passThrottle();
      await t.project.afterSave();
    }
    expect(errors()).toBe(1);
    // A write that works clears it, so the next failure is said again.
    t.folder.setPermission('granted');
    t.passThrottle();
    await t.project.afterSave();
    t.folder.setPermission('prompt');
    t.passThrottle();
    await t.project.afterSave();
    expect(errors()).toBe(2);
  });
});

describe('an external-linked project (P6-01 slice 2, finding 3)', () => {
  const path = '/models/Bracket.extrudo';

  async function externalSetup({ linked = true } = {}) {
    const projects = memoryProjectStore();
    const store = createDocumentStore(createDocument({ name: 'Bracket' }));
    await projects.save(store.getState().doc);
    const disk = new Map<string, { bytes: Uint8Array; modified: number }>();
    disk.set(path, { bytes: writeArchive(createDocument({ name: 'Bracket' })), modified: 500 });
    if (linked) {
      await projects.link(store.getState().doc.id, { file: path, modified: 500, external: true });
    }
    const externalFiles: ExternalFiles = {
      stat: async (file) =>
        disk.has(file) ? { modified: disk.get(file)?.modified as number } : undefined,
      write: async (file, bytes) => {
        const modified = (disk.get(file)?.modified ?? 0) + 1_000;
        disk.set(file, { bytes, modified });
        return { modified };
      },
      read: async (file) => disk.get(file) as { bytes: Uint8Array; modified: number },
    };
    const notifications: { tone: string; text: string; options?: ToastOptions }[] = [];
    const restored: { doc: unknown; label: string }[] = [];
    let clock = 1_000;
    const project: LinkedProject = createLinkedProject({
      folders: fakeFolder().folders,
      externalFiles,
      projects,
      store,
      autosave: {
        flush: async () => {},
        getState: savedState,
        store: async () => void (await projects.save(store.getState().doc)),
        lastStored: () => undefined,
        storesSettled: async () => {},
      },
      notify: (tone, text, options) => notifications.push({ tone, text, options }),
      restore: async (doc, label) => {
        restored.push({ doc, label });
      },
      now: () => clock,
    });
    return {
      disk,
      projects,
      store,
      project,
      notifications,
      restored,
      passThrottle: () => {
        clock += 20_000;
      },
    };
  }

  it('writes back through the external path, not the linked folder', async () => {
    const t = await externalSetup();
    t.store.getState().dispatch(renameDocument({ name: 'Wall hook' }));
    await t.projects.save(t.store.getState().doc);
    t.passThrottle();
    await t.project.afterSave();
    expect(t.notifications).toEqual([]);
    expect(readArchive(t.disk.get(path)?.bytes ?? new Uint8Array()).doc.name).toBe('Wall hook');
    expect((await t.projects.get(t.store.getState().doc.id))?.linked).toEqual({
      file: path,
      modified: 1_500,
      sha256: sha256Hex(t.disk.get(path)?.bytes ?? new Uint8Array()),
      external: true,
    });
  });

  it('a Save As made while the design is open is written back without reopening it (#155)', async () => {
    const t = await externalSetup({ linked: false });
    await t.project.opened();
    const saved = t.disk.get(path);
    if (!saved) throw new Error('not on disk');
    // The test's autosave stored nothing in this page.
    await t.project.adopt(
      {
        file: path,
        modified: saved.modified,
        sha256: sha256Hex(saved.bytes),
        external: true,
      },
      undefined,
    );
    t.store.getState().dispatch(renameDocument({ name: 'Wall hook' }));
    await t.projects.save(t.store.getState().doc);
    t.passThrottle();
    await t.project.afterSave();
    expect(t.notifications).toEqual([]);
    expect(readArchive(t.disk.get(path)?.bytes ?? new Uint8Array()).doc.name).toBe('Wall hook');
    expect((await t.projects.get(t.store.getState().doc.id))?.linked?.file).toBe(path);
  });

  it('a time a sync client moved over our own bytes is no conflict (#155)', async () => {
    const t = await externalSetup();
    t.store.getState().dispatch(renameDocument({ name: 'First' }));
    await t.projects.save(t.store.getState().doc);
    t.passThrottle();
    await t.project.afterSave();
    // A sync client (Google Drive's G: drive, most likely) sets its own time.
    const written = t.disk.get(path);
    if (!written) throw new Error('not written');
    t.disk.set(path, { bytes: written.bytes, modified: written.modified + 0.731 });
    t.store.getState().dispatch(renameDocument({ name: 'Second' }));
    await t.projects.save(t.store.getState().doc);
    t.passThrottle();
    await t.project.afterSave();
    expect(t.notifications).toEqual([]);
    expect(readArchive(t.disk.get(path)?.bytes ?? new Uint8Array()).doc.name).toBe('Second');
  });

  it('sees a changed file as a conflict and loads it back from disk', async () => {
    const t = await externalSetup();
    t.store.getState().dispatch(renameDocument({ name: 'Mine' }));
    await t.projects.save(t.store.getState().doc);
    t.disk.set(path, {
      bytes: writeArchive(createDocument({ name: 'From disk' })),
      modified: 9_999,
    });
    t.passThrottle();
    await t.project.afterSave();
    const toast = t.notifications.at(-1);
    expect(toast?.text).toBe(`${path} changed on disk.`);
    const actions = toast?.options?.actions ?? [];
    expect(actions.map((a) => a.label)).toEqual(['Load from disk', 'Overwrite']);
    actions[0]?.run();
    // Loading hashes the file first (in Node, off the event loop): wait for the restore.
    await vi.waitFor(() => expect(t.restored).toHaveLength(1));
    expect(t.restored[0]?.doc).toMatchObject({ name: 'From disk' });
  });
});
