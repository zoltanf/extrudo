/**
 * What an editing page does when another tab asks it to hand over ("Edit
 * here instead", ADR-0170). It never freezes the document: it checks that
 * saving works (autosave not in error, a flush that succeeds, versions on
 * their way landed), and only then, while the asking tab still waits, says
 * yes and turns read-only (`onHandOver`), which closes its editor the way
 * leaving the page does: its autosaver's last save and its linked file's last
 * write store what came after the flush, and a rescue copy covers a last save
 * that fails, which the asking tab recovers before it reads the design. A
 * take-over refused, too late, or cut short by a throw leaves the page exactly
 * as it was: nothing frozen, no edit dropped, no transaction touched.
 */
import type { DocumentStore } from '@extrudo/core';
import type { Autosaver } from './autosave';
import type { TakeOverHandler } from './editingTab';

export function storeThenHandOver({
  autosave,
  store,
  onHandOver,
}: {
  autosave: Autosaver;
  store: DocumentStore;
  /** Turns the page read-only, showing the document of `from` as its close stores it. */
  onHandOver(from: DocumentStore): void;
}): TakeOverHandler {
  return async (request) => {
    if (autosave.getState().status === 'error') return 'cannot-save';
    await autosave.flush();
    await autosave.storesSettled();
    if (autosave.getState().status === 'error') return 'cannot-save';
    // Took so long the asking tab gave up: edits go on here.
    if (!request.inTime()) return 'kept';
    request.accept();
    onHandOver(store);
    return 'handed';
  };
}
