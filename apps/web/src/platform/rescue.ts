/**
 * Rescue copies of unsaved documents (a platform interface, architecture
 * §8). Autosave writes to IndexedDB and OPFS, which are asynchronous, and a
 * page that reloads or closes stops that write half-way: the last edit was
 * lost. So when the page is hidden with unsaved changes, the document also
 * goes into a store that writes synchronously (localStorage on the web; the
 * desktop build can write a file). A save that catches up clears the copy;
 * at startup, `recoverRescued` saves the copies left behind as their
 * projects before anything opens.
 */
import { type ExtrudoDocument, loadDocument } from '@extrudo/core';
import type { ProjectId, ProjectStore } from '@extrudo/storage';
import { pageWrites } from '../project/leaving';

export interface RescueStore {
  /** Keeps a copy of the document before returning. False if it couldn't (quota). */
  put(doc: ExtrudoDocument): boolean;
  clear(id: ProjectId): void;
  /** Every copy left behind, as stored (not yet migrated or validated). */
  list(): { id: ProjectId; raw: unknown }[];
}

const PREFIX = 'extrudo.rescue.';

/**
 * Rescue copies in localStorage. Storage errors are reported by `put` or
 * ignored. Once `writes()` says false (the page let go on its way into the
 * back/forward cache, ADR-0170) it puts and clears nothing.
 */
export function webRescue(
  storage: Storage | undefined = globalThis.localStorage,
  writes: () => boolean = pageWrites,
): RescueStore {
  return {
    put(doc) {
      if (!writes()) return false;
      try {
        storage?.setItem(PREFIX + doc.id, JSON.stringify(doc));
        return !!storage;
      } catch {
        return false;
      }
    },
    clear(id) {
      if (!writes()) return;
      try {
        storage?.removeItem(PREFIX + id);
      } catch {
        // Nothing to clear if storage can't be read.
      }
    },
    list() {
      const out: { id: ProjectId; raw: unknown }[] = [];
      try {
        if (!storage) return out;
        for (let i = 0; i < storage.length; i++) {
          const key = storage.key(i);
          if (!key?.startsWith(PREFIX)) continue;
          let raw: unknown;
          try {
            raw = JSON.parse(storage.getItem(key) ?? 'null');
          } catch {
            raw = null;
          }
          out.push({ id: key.slice(PREFIX.length) as ProjectId, raw });
        }
      } catch {
        // Unreadable storage holds nothing to recover.
      }
      return out;
    },
  };
}

/** Rescue copies in memory, for tests. */
export function memoryRescue(): RescueStore & { copies: Map<string, string> } {
  const copies = new Map<string, string>();
  return {
    copies,
    put(doc) {
      copies.set(doc.id, JSON.stringify(doc));
      return true;
    },
    clear: (id) => void copies.delete(id),
    list: () => [...copies].map(([id, json]) => ({ id: id as ProjectId, raw: JSON.parse(json) })),
  };
}

/**
 * Saves every rescue copy as its project, then drops it. The copy is newer
 * than the stored project: it was taken from the open document when the
 * page went away, after any save that page could have finished. A copy that
 * isn't a readable document is dropped; one that fails to save is kept for
 * the next start. Resolves to the IDs it recovered.
 *
 * `under` runs each save while holding that design's editing lock, if no tab
 * holds it (ADR-0170): false when another tab does, and then the copy is left
 * to the tab that edits the design next, which recovers it before it reads
 * the design (`recoverRescue`), so an older copy never lands on a newer save.
 */
export async function recoverRescued(
  projects: ProjectStore,
  rescue: RescueStore,
  under: (id: ProjectId, work: () => Promise<void>) => Promise<boolean> = async (_id, work) => {
    await work();
    return true;
  },
): Promise<ProjectId[]> {
  const recovered: ProjectId[] = [];
  for (const { id } of rescue.list()) {
    try {
      await under(id, async () => {
        if (await recoverRescue(projects, rescue, id)) recovered.push(id);
      });
    } catch {
      // Kept: the next start tries again.
    }
  }
  return recovered;
}

/**
 * Saves `id`'s rescue copy as its project and drops it (true); nothing when
 * there is none, and an unreadable copy is dropped (false). Throws when the
 * save fails (the copy is kept). A page that is to edit the design calls it while holding its
 * editing lock, before it reads the design (ADR-0170).
 */
export async function recoverRescue(
  projects: ProjectStore,
  rescue: RescueStore,
  id: ProjectId,
): Promise<boolean> {
  if (!rescue.list().some((entry) => entry.id === id)) return false;
  const doc = readRescue(rescue, id);
  if (!doc) {
    rescue.clear(id);
    return false;
  }
  await projects.save(doc);
  rescue.clear(id);
  return true;
}

/** `id`'s rescue copy as a document, or undefined: none, or not a readable document. */
export function readRescue(rescue: RescueStore, id: ProjectId): ExtrudoDocument | undefined {
  const copy = rescue.list().find((entry) => entry.id === id);
  if (!copy) return undefined;
  try {
    return loadDocument(copy.raw).doc;
  } catch {
    return undefined;
  }
}
