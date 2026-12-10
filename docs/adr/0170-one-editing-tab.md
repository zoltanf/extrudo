# ADR-0170: One editing tab per design

- **Status:** Accepted, 2026-12-10
- **Builds on:** ADR-0065 (linked folders, and its amendments of 2026-12-09), P0-08 (autosave),
  P3-13 (the store's Web Lock), ADR-0087 (the agent tools).
- **No schema or file-format change.** Nothing about the editing tab is stored.

## Context

A design open in two tabs of one browser (or in a tab and the installed web app's window) had two
autosavers and two linked-file queues. The last save won, the linked file included, and nothing
said so. ADR-0065's amendments of 2026-12-09 listed it first under "Not covered": two tabs with one
design each had their own queue, not coordinated, and a design opened in another tab did not wait
for this tab's close. The desktop app has one window and was not affected.

## Decision

One tab at a time is the **editing tab** of a design; any other tab shows it **read-only**.

1. **The truth is a Web Lock.** `apps/web/src/project/editingTab.ts`: one exclusive lock per
   design, `extrudo-editing:<id>`, requested through `navigator.locks` like the store's own lock
   (`webLock`). Every tab of the origin sees it, and the browser lets go of it when a tab closes,
   navigates away or crashes. It is never stolen (`steal` is not used). Messages between tabs (a
   `BroadcastChannel`, `extrudo-editing`) are hints only: a take-over asks through one, but only
   the lock decides who edits, so a lost message can delay or refuse a take-over, never make two
   editing tabs.
2. **Held by the tab, not by a page.** The tab's hold (`Holding`) is shared by its pages: a design
   left and opened again in the same tab, or mounted twice by StrictMode, reuses it (no read-only
   flash, no wait), and `settledForOpen` keeps its role there. The tab lets the lock go only when
   no page of it edits the design **and** what the pages that stopped editing left running has
   ended (`tails`: `allStored()`, the closing autosavers' last saves and any version a page
   was still storing, and `linkedEnded(id)`), with no bound. So the tail of a tab that stopped editing (its last save, its
   linked write, also one past `LINKED_CLOSE_WAIT_MS`) never runs beside the next editing tab.
3. **The page's role.** `ProjectPage` claims first (`seat.claim()`: `ifAvailable`), before it
   waits for or reads anything. Editing: as before. Read-only: it loads the stored design and
   waits in the lock's queue. The editor is keyed by a generation, so every change of role closes
   the old editor the way leaving the page closes it.
4. **A read-only page changes nothing, enforced in two places.** (a) The document store is made
   with `readOnly` (`createDocumentStore` in core): `dispatch`, `amend`, `amendInto`, undo, redo,
   `revertTo`, the transactions and `replaceDocument` change nothing and throw nothing, so the
   app's own changes after a load (`followBodyNames`, `openGroupAtMarker`), which run in
   subscriptions, are dropped too. (b) The platform the page hands the shell
   (`readOnlyPlatform`, `apps/web/src/project/readOnly.ts`): its project store refuses every write
   of this design (save, version, rename, link, attachment, trash; `ReadOnlyError`) and skips in
   silence what the app writes by itself (thumbnail, model cache, attachment tidying); it keeps no
   rescue copy and has no linked folder or external file, so no linked project, no open check and
   no "changed on disk". There is no autosaver (`readOnlyAutosaver` says "saved" and refuses to
   store) and no first thumbnail. The agent's change tools and `save` are refused in `runTool`
   with the reason (`AgentHost.readOnly`).
5. **What the read-only tab shows.** The save state gives way to a "Read-only" pill (a lock, the
   warning tone; the hint says why). A notice at the top centre of the part of the 3D view the
   browser leaves open (`EditingNotice`, `role="status"`, not a toast, not dismissible, wrapping
   inside the view): **"Open in another tab."** "This tab is read-only." with **Edit here
   instead**. Every command that would change the design is unavailable with the reason
   `READ_ONLY_TEXT` (`readOnlyCommands`, an allow-list `runsReadOnly`: new commands are
   unavailable by default), so keys, search, the marking menu and the native menu say it;
   ribbon tiles likewise (`Toolbar.readOnly`); undo, redo and the rename are disabled; the
   timeline's chips are inert and dimmed; the browser's rows still expand and select, but their
   menus, renaming, edit buttons and the eyes of features, bodies and notes are disabled;
   feature actions refuse (`FeatureDialogActions.readOnly`). Looking around, selecting, named
   views (restore), measuring, section views, the print aids, exports (model files, sketches,
   the `.extrudo` file, a script) and opening or making another design work.
6. **The editing tab goes away** (closed, another page of the app, crashed): one read-only tab is
   granted the lock and keeps it, read-only, with **"The other tab was closed."** "This tab is
   still read-only." and **Edit here** (primary). Only the click makes it the editing tab: it
   loads the design as stored then. Several read-only tabs: exactly one is granted; the others
   keep notice A.
7. **Take-over** ("Edit here instead"). The asking tab holds `extrudo-editing-ask:<id>` while it
   asks, and posts `take-over`. The editing tab answers `working` and hands over only if it can
   store its changes: with autosave in error it refuses (`cannot-save`). Otherwise its document
   freezes (`readOnly` of its store turns true), autosave stores it and any version on its way;
   if that fails it unfreezes and refuses. Then the page is replaced by a read-only one showing
   that same frozen document, so the editor closes as leaving the page does: its rescue logic,
   its autosaver's close, its linked file's last write. **An open feature dialog ends unapplied**
   (its values live in the dialog, not the design); **an open sketch is stored as drawn so far**
   (sketch edits are in the design as they happen) and the next editing tab opens it as a
   finished step. The lock goes once that close has ended (rule 2), and is not reused by the tab
   that handed over. A read-only tab granted the lock while the ask lock is held lets it go and
   queues again, so the asker gets it, not a tab that waited longer. The asker then loads the
   stored design and edits. Refusals are toasts in the asking tab, which stays read-only:
   "The other tab can't save its changes right now, so it keeps editing. This tab stays
   read-only." and, when no answer came in `TAKE_OVER_ANSWER_MS` (3 s; a frozen background tab):
   "The other tab didn't answer, so it keeps editing. This tab stays read-only." Once answered,
   the asker waits for the lock without a bound (the close's linked write has none).
8. **Where it doesn't apply.** No Web Locks (`webLock` falls back to `localLock`), the desktop
   and the in-memory platform have no `Platform.editingTabs`: `ALWAYS_EDITING`, every page edits,
   as before.

## What a read-only tab cannot do

The document never changes, so these, which are document state, are off too: showing or hiding a
feature, body or note (the eyes), a body's ghost and appearance, the roll-back marker, saving,
renaming or deleting a named view (restoring one only moves the camera and works), an
annotation's done state, activating or isolating a component, posing a joint, opening a drawing,
the customizer, Save version and Version history. The origin's eyes, the analyses' rows, section
views and the theme are view state and work.

## Rejected

- **Warn only** (a toast "open in another tab", both tabs keep editing). Two autosavers and two
  linked queues stay, and the last save still wins; a warning does not prevent the loss.
- **Block the second tab** (a page "open elsewhere" with no design). Looking, measuring and
  exporting from a second window are useful, and a blocked tab still needs a way in once the first
  goes; read-only gives both.
- **Automatic switch in B** (the read-only tab edits as soon as the editing tab goes). What it
  shows may be older than what is stored, and an edit made in it at once would build on that; the
  click loads the stored design first. With several read-only tabs it would also pick one the
  person may not be looking at.
- **Live following** (the read-only tab shows the editing tab's changes as they happen). It needs
  the document or its patches sent between tabs and applied to a store whose history must stay
  empty, plus the model recomputed on every change; out of scope. A reload shows what is stored.
- **`steal`** for a take-over: it would let the asker in while the editing tab's save or linked
  write still runs, the very race this removes.
- **Messages as the truth** (a tab announces itself, others go read-only). Messages can be lost
  (a frozen tab, a crash), and two tabs opening at once would both edit.
- **A page-level lock.** Leaving and reopening in the same tab would wait for the old page's tail
  or flash read-only.

## Not covered

- **Without the Web Locks API** (old Safari, some embedded views) every tab edits, as before: the
  last save wins and two linked queues run (ADR-0065's 2026-12-09 lists).
- The read-only tab does not follow the editing tab's changes. Reloading it (or "Edit here" once
  the editing tab is gone) shows what is stored then.
- The `.extrudo` export of a read-only tab is read from storage: it holds the design as stored,
  which may be newer than what the tab shows.
- The home screen's actions on a design open in an editing tab elsewhere are unchanged (each
  stores through the store's entry lock, which orders them with that tab's saves, not their
  meaning): **Rename** stores the design with the new name, and the editing tab, which still shows
  the old one, writes its own name back with its next save; **Move to Trash** marks it trashed
  while the tab still edits, and that tab's saves keep landing on the trashed design (a restore
  brings it back with them); **Restore** clears the mark while the tab may still be saving;
  **Duplicate** copies what is stored now; **Delete forever** removes it, and the editing tab's
  next save makes it again (a save is how a design is made).
- A tab in B holds the lock while it waits for "Edit here": a design opened in a new tab then is
  read-only behind it, with "Open in another tab." (the take-over hands over at once: the waiting
  tab has nothing to store).
- A take-over answered with `working` whose hand-over then takes long (a linked write hung on a
  network drive) keeps the asker waiting, its button busy, until that write ends or the editing
  tab closes.
