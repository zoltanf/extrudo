// @vitest-environment jsdom
/**
 * `useLinkedFolder` mounted the way React mounts it (ADR-0065, amendment of
 * 2026-12-09: development builds): once, and twice the StrictMode way (development
 * builds run an effect's cleanup and the effect again on a first mount). The
 * project the mounted page uses must be open either way: its saves reach the
 * file, its open check runs once, and only the real unmount closes it.
 */
import { addParameter, createDocument, createDocumentStore, type ParameterId } from '@extrudo/core';
import {
  type LinkedFile,
  memoryProjectStore,
  readArchive,
  sha256Hex,
  writeArchive,
} from '@extrudo/storage';
import { act, cleanup, render, renderHook } from '@testing-library/react';
import { type ReactNode, StrictMode, useEffect, useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import type { ToastOptions } from '../design-system';
import type { ExternalFiles, FolderFile, LinkedFolders, Platform } from '../platform';
import { type Autosaver, closeAutosaver, createAutosaver } from './autosave';
import { linkedClosing } from './linkedClosing';
import { type LinkedFolderHandle, useLinkedFolder } from './useLinkedFolder';

afterEach(cleanup);

const FILE = 'Bracket.extrudo';

/** Lets pending promises and short timers run, inside `act`. */
const settle = (ms = 30) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

/**
 * A design in the browser, a folder with its file, and the platform the hook
 * takes. Counts every look at the folder (`list`: the open check and every
 * write look at it) and every write.
 */
async function setup({ linked = true }: { linked?: boolean } = {}) {
  const files = new Map<string, { bytes: Uint8Array; modified: number }>();
  const counts = { list: 0, writes: 0 };
  const folders: LinkedFolders = {
    link: async () => undefined,
    current: async () => ({
      name: 'Designs',
      permission: async () => 'granted',
      request: async () => true,
      list: async (): Promise<FolderFile[]> => {
        counts.list++;
        return [...files].map(([name, f]) => ({
          name,
          modified: f.modified,
          size: f.bytes.length,
        }));
      },
      read: async (name) => {
        const entry = files.get(name);
        if (!entry) throw new Error(`${name} isn't there.`);
        return entry;
      },
      write: async (name, bytes) => {
        counts.writes++;
        const modified = (files.get(name)?.modified ?? 0) + 1_000;
        files.set(name, { bytes, modified });
        return { modified };
      },
    }),
    unlink: async () => {},
  };
  const external = new Map<string, { bytes: Uint8Array; modified: number }>();
  const externalFiles: ExternalFiles = {
    write: async (path, bytes) => {
      const modified = (external.get(path)?.modified ?? 0) + 1_000;
      external.set(path, { bytes, modified });
      return { modified };
    },
    stat: async (path) => {
      const entry = external.get(path);
      return entry && { modified: entry.modified };
    },
    read: async (path) => {
      const entry = external.get(path);
      if (!entry) throw new Error(`${path} isn't there.`);
      return entry;
    },
  };
  const projects = memoryProjectStore();
  const store = createDocumentStore(createDocument({ name: 'Bracket' }));
  const id = store.getState().doc.id;
  await projects.save(store.getState().doc);
  if (linked) {
    const bytes = await projects.archiveBytes(id);
    files.set(FILE, { bytes, modified: 500 });
    await projects.link(id, { file: FILE, modified: 500, sha256: sha256Hex(bytes) });
  }
  const platform = { folders, externalFiles, projects } as unknown as Platform;
  const notifications: { tone: string; text: string; options?: ToastOptions }[] = [];
  // One function for the page's life, as the app's `push` is.
  const notify = (tone: string, text: string, options?: ToastOptions) =>
    void notifications.push({ tone, text, options });
  const marks = (bytes: Uint8Array | undefined) =>
    bytes ? readArchive(bytes).doc.parameters.map((p) => p.name) : [];
  return {
    files,
    external,
    counts,
    projects,
    store,
    id,
    platform,
    notifications,
    notify,
    /** The marks of the design in the linked file. */
    onDisk: () => marks(files.get(FILE)?.bytes),
    /** The marks of the design in a Save As… file. */
    at: (path: string) => marks(external.get(path)?.bytes),
    change: (name: string) =>
      store.getState().dispatch(
        addParameter({
          parameter: {
            id: crypto.randomUUID() as ParameterId,
            name,
            expression: '1 mm',
            unit: 'length',
          },
        }),
      ),
  };
}

type Setup = Awaited<ReturnType<typeof setup>>;

/** No StrictMode: what a production build does. */
const Plain = ({ children }: { children: ReactNode }) => <>{children}</>;

/**
 * The hook given an autosaver at its first mount, so the StrictMode double
 * mount reaches the linked project. The throttle is up for the first save:
 * nothing was written in this page yet.
 */
function mountHook(t: Setup, wrapper: typeof StrictMode | typeof Plain) {
  const autosave = createAutosaver({ store: t.store, projects: t.projects });
  const hook = renderHook(
    () =>
      useLinkedFolder({
        id: t.id,
        store: t.store,
        autosave,
        platform: t.platform,
        notify: t.notify,
      }),
    { wrapper },
  );
  return {
    autosave,
    handle: () => hook.result.current,
    /** The page closes, as `ProjectEditor` closes it: autosave's cleanup, then the hook's. */
    unmount: () => {
      closeAutosaver(autosave);
      hook.unmount();
    },
  };
}

/**
 * As `ProjectEditor` composes it: the autosaver is made in an effect and kept
 * in state (`useAutosave`), so the hook first runs without one.
 */
function mountPage(t: Setup, wrapper: typeof StrictMode | typeof Plain) {
  let autosaver: Autosaver | undefined;
  let handle: LinkedFolderHandle = {};
  function Page() {
    const [autosave, setAutosave] = useState<Autosaver>();
    useEffect(() => {
      const made = createAutosaver({ store: t.store, projects: t.projects });
      setAutosave(made);
      return () => closeAutosaver(made);
    }, []);
    autosaver = autosave;
    handle = useLinkedFolder({
      id: t.id,
      store: t.store,
      autosave,
      platform: t.platform,
      notify: t.notify,
    });
    return null;
  }
  const page = render(
    wrapper === StrictMode ? (
      <StrictMode>
        <Page />
      </StrictMode>
    ) : (
      <Page />
    ),
  );
  return {
    autosave: () => {
      if (!autosaver) throw new Error('No autosaver yet.');
      return autosaver;
    },
    handle: () => handle,
    unmount: () => page.unmount(),
  };
}

/** A change autosave stores, and the write-back it starts. */
async function edit(t: Setup, autosave: Autosaver, name: string) {
  await act(async () => {
    t.change(name);
    await autosave.flush();
  });
  await settle();
}

const mounts = [
  ['StrictMode, the autosaver at the first mount', StrictMode, mountHook],
  ['StrictMode, as the page composes it', StrictMode, mountPage],
  ['production (no StrictMode), as the page composes it', Plain, mountPage],
  ['production (no StrictMode), the autosaver at the first mount', Plain, mountHook],
] as const;

describe.each(mounts)(
  'mounted %s (ADR-0065, amendment of 2026-12-09: development builds)',
  (_, wrapper, mount) => {
    const saver = (m: ReturnType<typeof mountHook> | ReturnType<typeof mountPage>) =>
      typeof m.autosave === 'function' ? m.autosave() : m.autosave;

    it('1. one open check, a save reaches the file, and the real unmount writes the close write once', async () => {
      const t = await setup();
      const m = mount(t, wrapper);
      // 2. The double mount leaves no closing work behind it.
      expect(linkedClosing(t.id)).toBe(false);
      await settle();
      expect(linkedClosing(t.id)).toBe(false);
      // The open check looked at the folder once.
      expect(t.counts.list).toBe(1);
      expect(t.counts.writes).toBe(0);
      await edit(t, saver(m), 'saved');
      expect(t.onDisk()).toEqual(['saved']);
      expect(t.counts.writes).toBe(1);
      // An edit not stored yet, then the page closes: the close stores it and writes it.
      act(() => t.change('closing'));
      m.unmount();
      await settle();
      expect(t.onDisk()).toEqual(['saved', 'closing']);
      expect(t.counts.writes).toBe(2);
      expect(linkedClosing(t.id)).toBe(false);
      expect(t.notifications).toEqual([]);
    });

    it('1. with nothing owed, the real unmount writes nothing', async () => {
      const t = await setup();
      const m = mount(t, wrapper);
      await settle();
      await edit(t, saver(m), 'saved');
      m.unmount();
      await settle();
      expect(t.counts.writes).toBe(1);
    });

    it('1. a change on disk at the open: one toast, and its Overwrite button works', async () => {
      const t = await setup();
      t.files.set(FILE, {
        bytes: writeArchive(createDocument({ name: 'Theirs' })),
        modified: 99_999,
      });
      const m = mount(t, wrapper);
      await settle();
      expect(t.notifications.map((n) => n.text)).toEqual([`${FILE} changed on disk.`]);
      const overwrite = t.notifications[0]?.options?.actions?.[1];
      expect(overwrite?.label).toBe('Overwrite');
      expect(overwrite?.available?.()).toBe(true);
      act(() => overwrite?.run());
      await settle();
      expect(readArchive(t.files.get(FILE)?.bytes ?? new Uint8Array()).doc.name).toBe('Bracket');
      expect(t.counts.writes).toBe(1);
      expect(t.notifications).toHaveLength(1);
      m.unmount();
      await settle();
    });

    it('1. Save to Linked Folder links the design, and its next save reaches the file (through the throttle: the close writes it)', async () => {
      const t = await setup({ linked: false });
      const m = mount(t, wrapper);
      await settle();
      const linkNow = m.handle().linkNow;
      expect(linkNow).toBeDefined();
      act(() => linkNow?.());
      await settle();
      expect(t.notifications.map((n) => n.text)).toEqual([`Saved ${FILE} to the linked folder.`]);
      expect(m.handle().linkNow).toBeUndefined();
      // The first write was just now: this save waits for the throttle.
      await edit(t, saver(m), 'after');
      expect(t.counts.writes).toBe(1);
      m.unmount();
      await settle();
      expect(t.onDisk()).toEqual(['after']);
      expect(t.counts.writes).toBe(2);
    });

    it("1. Save As…'s link: the design is written to the new file from the next save on", async () => {
      const t = await setup();
      const m = mount(t, wrapper);
      await settle();
      const path = '/elsewhere/Copy.extrudo';
      const bytes = await t.projects.archiveBytes(t.id);
      await t.platform.externalFiles?.write(path, bytes);
      const link: LinkedFile = {
        file: path,
        modified: t.external.get(path)?.modified ?? 0,
        sha256: sha256Hex(bytes),
        external: true,
      };
      await act(async () => {
        await m.handle().adopt?.(link, saver(m).lastStored());
      });
      expect((await t.projects.get(t.id))?.linked).toEqual(link);
      await edit(t, saver(m), 'after');
      expect(t.at(path)).toEqual(['after']);
      expect(t.counts.writes).toBe(0);
      m.unmount();
      await settle();
    });
  },
);
