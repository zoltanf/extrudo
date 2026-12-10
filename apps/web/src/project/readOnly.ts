/**
 * A design shown read-only because another tab edits it (ADR-0170). Two
 * places hold the rule "a read-only tab changes nothing", whatever path a
 * change takes (a tool, a key, undo, a dialog, a macro, the app's own changes
 * after a load): the document store, made with `readOnly` so the document
 * never changes (`createDocumentStore`), and the platform the page hands the
 * shell, whose project store writes nothing of this design and whose rescue
 * copies and linked folder are not there (`readOnlyPlatform`). The greyed
 * controls only say so; these two enforce it.
 */
import type { ExtrudoDocument } from '@extrudo/core';
import type { ProjectId, ProjectStore } from '@extrudo/storage';
import { createStore } from 'zustand/vanilla';
import type { Platform, RescueStore } from '../platform';
import type { Autosaver, AutosaveState } from './autosave';

/** What a refused change says (a key, an agent's change tool, a tile's hint). */
export const READ_ONLY_TEXT =
  'This tab is read-only: the design is open for editing in another tab.';

export class ReadOnlyError extends Error {
  override readonly name = 'ReadOnlyError';
  constructor() {
    super(READ_ONLY_TEXT);
  }
}

/** Writes of this design that fail loudly: something asked for them on purpose. */
const REFUSED = new Set<keyof ProjectStore>([
  'writeAttachment',
  'deleteVersions',
  'link',
  'rename',
  'trash',
  'restore',
  'purge',
]);
/**
 * Writes the app makes by itself (a thumbnail, the model cache, tidying
 * attachments): left out in silence. A model cache written here could read as
 * newer than the editing tab's.
 */
const SKIPPED = new Set<keyof ProjectStore>([
  'setThumbnail',
  'writeModelCache',
  'collectAttachments',
]);

/** The project store as a read-only page of `id` sees it: nothing of `id` is written. */
export function readOnlyProjects(projects: ProjectStore, id: ProjectId): ProjectStore {
  return new Proxy(projects, {
    get(target, key, receiver) {
      const value = Reflect.get(target, key, receiver);
      if (typeof value !== 'function') return value;
      const method = key as keyof ProjectStore;
      return (...args: unknown[]) => {
        const first = args[0];
        const ofThis =
          method === 'save' || method === 'saveVersion'
            ? (first as ExtrudoDocument | undefined)?.id === id
            : first === id;
        if (ofThis && (REFUSED.has(method) || method === 'save' || method === 'saveVersion')) {
          return Promise.reject(new ReadOnlyError());
        }
        if (ofThis && SKIPPED.has(method)) return Promise.resolve();
        return (value as (...a: unknown[]) => unknown).apply(target, args);
      };
    },
  });
}

const noRescue: RescueStore = {
  put: () => true,
  clear: () => {},
  list: () => [],
};

/**
 * The platform a read-only page of `id` runs on: its project store writes
 * nothing of `id`, it keeps no rescue copy, and it has no linked folder or
 * external file (no linked project: no open check, no "changed on disk").
 */
export function readOnlyPlatform(platform: Platform, id: ProjectId): Platform {
  const { folders: _folders, externalFiles: _external, ...rest } = platform;
  return { ...rest, projects: readOnlyProjects(platform.projects, id), rescue: noRescue };
}

/**
 * The shell's autosaver on a read-only page: always "saved", it saves nothing,
 * and asking it to store the design (Save version) fails with `ReadOnlyError`.
 * Not one of the live autosavers: `saveEverything` and `allSaved` never see it.
 */
export function readOnlyAutosaver(): Autosaver {
  const state = createStore<AutosaveState>()(() => ({
    status: 'saved',
    error: undefined,
    savedAt: undefined,
  }));
  return Object.assign(state, {
    flush: async () => {},
    store: async () => {
      throw new ReadOnlyError();
    },
    lastStored: () => undefined,
    storeWith: async <T>(): Promise<T> => {
      throw new ReadOnlyError();
    },
    storesSettled: async () => {},
    retry: async () => {},
    dispose: () => {},
  });
}
