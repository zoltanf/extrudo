/**
 * What a project page reads: the stored design, and, for a page that is to
 * edit it, first what makes the stored design the newest (ADR-0170 rule 4).
 */
import type { ExtrudoDocument } from '@extrudo/core';
import type { ProjectId } from '@extrudo/storage';
import { type Platform, readRescue, recoverRescue } from '../platform';
import { loadProject } from './actions';
import { storingOutside } from './autosave';
import { settledForOpen } from './linkedClosing';

export interface Read {
  doc: ExtrudoDocument;
  hasThumbnail: boolean;
  /**
   * `doc` is the design's rescue copy, which could not be stored: the page
   * opens it as unsaved changes, and its autosave stores it (or says why not).
   */
  unsaved?: boolean;
}

/** The stored design and whether it has a thumbnail: what a page opens. */
export async function readProject(platform: Platform, id: ProjectId): Promise<Read> {
  const [doc, summary] = await Promise.all([loadProject(platform, id), platform.projects.get(id)]);
  return { doc, hasThumbnail: !!summary?.hasThumbnail };
}

/**
 * The stored design, for a page that is to edit it and holds its editing lock;
 * undefined once `goesOn()` says the page went away (it reads and stores
 * nothing more then). First what its closed pages still save and write to the
 * linked file; then a rescue copy left behind goes into storage (only a tab
 * holding the lock does that, and before it reads), so what it reads is the
 * newest. That store is part of the design's tail (`storingOutside`): the lock
 * is not let go while it runs, even if the page goes meanwhile. A copy that
 * can't be stored (a full storage, the likeliest reason there is one) does
 * not keep the design from opening: it opens with the copy's state as unsaved
 * changes, and the copy stays until a save succeeds.
 */
export async function readToEdit(
  platform: Platform,
  id: ProjectId,
  goesOn: () => boolean,
): Promise<Read | undefined> {
  // A project that was just closed may still be saving, and writing its
  // linked file (ADR-0065, amendment of 2026-12-09: opened again). A page
  // that went away meanwhile overtakes nothing.
  await settledForOpen(id, goesOn);
  if (!goesOn()) return undefined;
  let unsaved: ExtrudoDocument | undefined;
  if (platform.editingTabs) {
    const recovering = recoverRescue(platform.projects, platform.rescue, id);
    storingOutside(id, recovering);
    try {
      await recovering;
    } catch (error) {
      unsaved = readRescue(platform.rescue, id);
      if (!unsaved) throw error;
    }
  }
  if (!goesOn()) return undefined;
  const read = await readProject(platform, id);
  return unsaved ? { ...read, doc: unsaved, unsaved: true } : read;
}
