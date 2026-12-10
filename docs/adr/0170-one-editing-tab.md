# ADR-0170: One editing tab per design

- **Status:** Accepted, 2026-12-10
- **Builds on:** ADR-0065 (linked folders, and its amendments of 2026-12-09), P0-08 (autosave
  and rescue copies), P3-13 (the store's Web Lock).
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
   `BroadcastChannel`, `extrudo-editing`) are hints only: only the lock decides who edits, so a
   lost or late message can delay or refuse a change of tab, never make two editing tabs. Every
   request carries an id (`req`), and every answer names the request it answers: an answer to an
   earlier request never ends a later one.
2. **Held by the tab, not by a page.** The tab's hold (`Holding`) is shared by its pages: a design
   left and opened again in the same tab, or mounted twice by StrictMode, reuses it while the tab
   still holds it (no read-only flash, no wait), and `settledForOpen` keeps its role there. The
   tab lets the lock go only when no page of it edits the design **and** what the pages that
   stopped editing left running has ended (`tails`: `allStored(id)`, the closing autosavers' last
   saves and any version a page was still storing, of that design only, and `linkedEnded(id)`),
   with no bound. So the tail of a tab that stopped editing (its last save, its linked write, also
   one past `LINKED_CLOSE_WAIT_MS`) never runs beside the next editing tab, and another design's
   hung save in the same tab holds nothing up.
3. **Opening.** `ProjectPage` claims first (`seat.claim()`), before it waits for or reads
   anything. The lock free (or held by this tab): the page edits. Held by another tab, the page
   holds `extrudo-editing-ask:<id>` and asks (`ask`, `takeOver: false`), waiting in the lock's
   queue: an **editing** tab answers "editing", and the page opens read-only at once; a tab that
   holds the lock **without editing** (rule 7) lets it go at once, and the page edits, with no
   click and no notice. With no answer within `OPEN_ANSWER_MS` (1.5 s) the page opens read-only,
   saying "Open in another tab."; once the lock comes to it, it says "The other tab was closed."
   Answered "handing over" (that tab lets go), the page waits for the lock up to
   `HAND_OVER_WAIT_MS` (10 s), as a take-over does (rule 8), and opens read-only if it does not
   come.
   Nobody answers when the holder is frozen or gone mid-message, and when it holds the lock for
   something other than editing: the stores of a page it left (`tails`; when they end inside
   the bound the page edits after all), its own take-over on its way, or the start-up recovery
   (rule 4). So the editing tab that reloads, or goes to the home screen and back, comes back as
   the editing tab, also while read-only tabs wait. **Every ask is answered as the page's role
   is when it comes, and again after every change of role** (`honour`): an ask that lands while
   a waiting tab is being granted the lock is answered once the grant is decided, and a tab
   still loading answers once it knows it edits. The editor is keyed by a generation, so every
   change of role closes the old editor the way leaving the page does.
4. **What a page reads to edit.** Before a page that is to edit the design reads it (first
   open, "Edit here", a take-over), it waits for its own tab's closed pages (`settledForOpen`)
   and then puts the design's rescue copy, if there is one, into storage (`recoverRescue`).
   **A rescue copy goes into storage only from a tab that holds the design's editing lock, and
   always before that tab reads the design to edit it** (`readToEdit`,
   `apps/web/src/project/readToEdit.ts`). An editing tab that closes inside the autosave delay
   leaves a copy newer than what is stored; the next editing tab stores it first, so its first
   save, which clears the copy, never drops the last edit. That store is part of the design's
   tail (`storingOutside`, which `allStored(id)` waits for): the lock is not let go while it
   runs, and a page that went away before it starts stores and reads nothing. **A copy that
   can't be stored does not lock the design out** (a full storage is the likeliest reason a copy
   exists): the design opens for editing with the copy's state as unsaved changes, its autosave
   stores it at once or reports the error as for any failed save, and the copy stays until a
   save succeeds. The start-up recovery
   (`recoverRescued`) recovers a design's copy only while no tab holds that design's lock
   (`EditingTabs.ifFree`), so it never puts an older copy over a newer save of a tab that edits
   it; a copy it leaves goes in when the design is next opened for editing. Without Web Locks
   both are as before.
5. **A read-only page changes nothing, enforced in two places.** (a) The document store is made
   with `readOnly` (`createDocumentStore` in core): `dispatch`, `amend`, `amendInto`, undo, redo,
   `revertTo`, the transactions and `replaceDocument` change nothing and throw nothing, so the
   app's own changes after a load (`followBodyNames`, `openGroupAtMarker`), which run in
   subscriptions, are dropped too. (b) The platform the page hands the shell
   (`readOnlyPlatform`, `apps/web/src/project/readOnly.ts`): its project store refuses every write
   of this design (save, version, rename, link, attachment, trash; `ReadOnlyError`) and skips in
   silence what the app writes by itself (thumbnail, model cache, attachment tidying); it keeps no
   rescue copy and has no linked folder or external file, so no linked project, no open check and
   no "changed on disk". There is no autosaver (`readOnlyAutosaver` says "saved" and refuses to
   store) and no first thumbnail. Every path to a change of the design passes one of the two. The
   agent's tools exist only in the desktop app, which always edits (rule 12): they need nothing
   of their own.
6. **What the read-only tab shows.** The save state gives way to a "Read-only" pill (a lock, the
   warning tone), focusable, its hint shown on focus and given as its description. A notice at
   the top centre of the part of the 3D view the browser leaves open (`EditingNotice`, not a
   toast, not dismissible, wrapping inside the view, clear of the ViewCube): **"Open in another
   tab."** "This tab is read-only." with **Edit here instead**. It is a polite live region
   (`role="status"`) that is there before its text, so the text is read out as it appears and as
   it changes; focus on its button follows to the button that replaces it, and to the design's
   name once the tab edits. Every command that would change the design is unavailable with the
   reason `READ_ONLY_TEXT` (`readOnlyCommands`, an allow-list `runsReadOnly`: new commands are
   unavailable by default), so keys, search, the marking menu and the native menu say it; ribbon
   tiles and plugin features likewise (`Toolbar.readOnly`); undo, redo and the rename are
   disabled; the timeline's chips are inert and dimmed; the browser's rows still expand and
   select, but their menus, renaming, edit buttons, dragging and the eyes of features, bodies and
   notes are off, and a row's Delete, Backspace, F2 or Enter says the reason (`onRefuse`);
   feature actions refuse (`FeatureDialogActions.readOnly`). Looking around, selecting, named
   views (restore), measuring, section views, the print aids, exports (model files, sketches,
   the `.extrudo` file, a script) and opening or making another design work.
7. **The editing tab goes away** (closed, another page of the app, crashed): one read-only tab is
   granted the lock and keeps it, read-only, with **"The other tab was closed."** "This tab is
   still read-only." and **Edit here** (primary). Only the click makes it the editing tab: it
   loads the design as stored then (rule 4). Several read-only tabs: exactly one is granted; the
   others keep notice A. **A tab holding the lock without editing never stands in the way:**
   asked by a tab that opens the design (rule 3) or by "Edit here instead" (rule 8), also by an
   ask heard while the lock was being granted to it, it lets the lock go at once (nothing of an
   editing page runs on it) and waits read-only again, notice A.
8. **Take-over** ("Edit here instead"). The asking tab holds `extrudo-editing-ask:<id>` and asks
   (`takeOver: true`); a waiting tab granted the lock meanwhile lets it go and queues again, so the
   asker gets it, not a tab that waited longer. **The editing tab never freezes the document**
   (`storeThenHandOver`, `apps/web/src/project/handOver.ts`): it checks that saving works
   (autosave not in error, a flush that succeeds, versions on their way landed), and only then,
   while the asker still waits, answers "handing over" and turns read-only, which closes its
   editor the way leaving the page does: its autosaver's last save and its linked file's last
   write store what came after the check, and a rescue copy covers a last save that fails, which
   the asker puts in first (rule 4). So everything the editing tab had up to the moment it turned
   read-only is in the design the asker loads. **An open feature dialog ends unapplied** (its
   values live in the dialog, not the design), **an open sketch stays as drawn so far** (sketch
   edits are in the design as they happen), and any other command in progress ends as on leaving
   the page. A take-over that is refused, too late, or cut short by a throw leaves the editing tab
   exactly as if nobody had asked: no edit dropped, no transaction touched, nothing frozen. The
   lock goes once that close has ended (rule 2), and is not reused by the tab that handed over.
   **A request lives from its ask to its end, and nothing of it outlives that end.** It ends
   when the lock comes (the asker edits), on "can't save", with no answer in
   `TAKE_OVER_ANSWER_MS` (3 s), or, once answered "handing over", with no lock within
   `HAND_OVER_WAIT_MS` (10 s: what the other tab still stores, its linked write included, may
   take long). Refusals are toasts in the asking tab, which stays read-only: "The other tab
   can't save its changes right now, so it keeps editing. This tab stays read-only." (sent only
   when a save failed or autosave is in error), "The other tab didn't answer. This tab stays
   read-only." (a frozen background tab, a lost message, a throw), and "The other tab is still
   saving its changes. This tab stays read-only." The button is busy from the click to the end:
   at most `TAKE_OVER_ANSWER_MS` plus `HAND_OVER_WAIT_MS`. An answer to a request that has ended
   counts for nothing, with one exception: a "handing over" that comes after its take-over ended
   with no answer, within `HAND_OVER_WAIT_MS` of that end, means the editing tab did hand over,
   so the asker waits for the lock again for what is left of that bound, busy, holding the ask
   lock if it is free (a waiting tab ahead of it in the queue then lets the lock go to it).
9. **A change of role that fails.** If the wait or the read fails on "Edit here" or after a
   take-over, the tab goes back to "The other tab was closed." with the reason as a toast and
   the button usable, still holding the lock. A page whose first load fails ("Couldn't open this
   design") holds no lock.
10. **The back/forward cache.** Measured in Chrome: a page in the back/forward cache keeps the
    Web Locks it holds, and a tab that was already waiting for one never gets it while the page
    sits there (only a request made after the page went in evicts it). Going in, Chrome fires
    `pagehide` (with `persisted`) first and `visibilitychange` (hidden) after it. A cached page
    runs nothing while it is cached, but when it is restored, what it had on its way (a save, a
    linked write frozen half-way) goes on before anything else can stop it. So on `pagehide`
    with `persisted`, a page that holds or waits for an editing lock (`watchLeaving`,
    `apps/web/src/project/leaving.ts`) first puts every editing page's rescue copy
    (`beforeLeaving`). **Only when every copy was put** does it stop writing and let go; if any
    could not be put (storage full), it does neither, nor reload later: it keeps writing and
    keeps its locks, as before the cache existed, so its last edits can still land (they would
    otherwise be in no copy and no store). With every copy put, `pageWrites()` turns false, then
    every editing lock goes and the page stops waiting (`EditingTabs.leave`), tails or not; a
    queued request for the ask lock is withdrawn, and a lock granted after that is let go at
    once. **What stops** is every write that checks `pageWrites()` after that moment: a call of
    the project store's files or index (`createBrowserProjectStore({ writes })`) that starts
    then; an OPFS file write, checked before it creates its folder and file handles (so it
    creates no file) and again before `close` (aborted there); the linked folder's file write,
    likewise checked before it creates the file, before it opens it and before `close`; the
    rescue store; and the autosaver's flush on leaving, which does not start. **What does not
    stop:** a write already inside `close()`, and, with the IndexedDB backend, a `put` already
    issued (listed below). What the page had not stored is in the rescue copy, which the next tab
    to edit the design puts in first (rule 4), unless that tab's process does not see it yet
    (listed below). **A page that let go never goes on as if it edited:** whatever brings it
    back, `pageshow` with `persisted` or turning visible without one, reloads it, once, and it
    opens the design afresh (rule 3). (A save frozen while holding the store's entry lock gets
    the page evicted, in Chrome, as soon as another tab asks for that lock; the linked write
    holds no lock, and that is where the stop is needed in practice.) Chrome keeps the project
    page out of the cache today, because the 3D mouse support listens on WebHID (the reason it
    gives is `webhid`); a browser without WebHID caches it (`e2e/two-tabs-bfcache.spec.ts` takes
    WebHID away to test this).
11. **What a read-only tab cannot do** is listed below.
12. **Where it doesn't apply.** No Web Locks (`webLock` falls back to `localLock`), the desktop
    and the in-memory platform have no `Platform.editingTabs`: `ALWAYS_EDITING`, every page edits,
    as before.

## What a read-only tab cannot do

The document never changes, so these, which are document state, are off too: showing or hiding a
feature, body or note (the eyes), a body's ghost and appearance, the roll-back marker, saving,
renaming or deleting a named view (restoring one only moves the camera and works), an
annotation's done state, activating or isolating a component, moving a body into a component,
posing a joint, opening a drawing, the customizer, Save version and Version history. The origin's
eyes, the analyses' rows, the Origin and Analysis folders' eyes and menus (show or hide all),
section views and the theme are view state and work.

## Rejected

- **Warn only** (a toast "open in another tab", both tabs keep editing). Two autosavers and two
  linked queues stay, and the last save still wins; a warning does not prevent the loss.
- **Block the second tab** (a page "open elsewhere" with no design). Looking, measuring and
  exporting from a second window are useful, and a blocked tab still needs a way in once the first
  goes; read-only gives both.
- **Automatic switch in B** (the read-only tab edits as soon as the editing tab goes). What it
  shows may be older than what is stored, and an edit made in it at once would build on that; the
  click loads the stored design first. With several read-only tabs it would also pick one the
  person may not be looking at. A tab that opens the design is another matter: it reads the
  design to edit it, so it takes the lock from a tab in B (rule 3).
- **A tab in B keeping the lock against everyone.** The editing tab that reloaded (F5, the update
  reload) came back read-only behind a tab nobody was editing in, and its "Edit here instead"
  waited for an answer that tab never gave.
- **Keeping an answered request until the lock came.** A "handing over" that came after the
  lock had already come stayed for the life of the page: the tab later took the lock back
  without a click when the tab it had handed over to went away (an automatic switch), kept the
  lock while others asked, and after a refused take-over its button stayed busy until a reload.
- **Waiting for the lock without a bound once answered.** A linked write hung on a network drive
  kept the asker's button busy as long; and a late answer with a third tab waiting ahead of the
  asker left the button busy for good while that tab got the lock.
- **Leaving the cached page's writes to the browser.** Chrome evicts a cached page whose lock
  another tab asks for, which stops a save under the store's entry lock, but not the linked
  write, which holds none; and letting the locks go before the rescue copy was put left the
  copy to an event handler that ran after it.
- **Failing the open on a rescue copy that can't be stored.** Every tab then said "Couldn't open
  this design" until storage was freed, for the design whose last edit the copy held.
- **Freezing the document while the hand-over stores.** Edits made meanwhile were dropped without
  a word, a refused take-over left transactions half open (a sketch finished while frozen stayed
  open; one started then failed at Finish), and a throw left the tab frozen. Turning read-only
  the way leaving the page does stores the rest, with nothing to undo on a refusal.
- **Live following** (the read-only tab shows the editing tab's changes as they happen). It needs
  the document or its patches sent between tabs and applied to a store whose history must stay
  empty, plus the model recomputed on every change; out of scope. A reload shows what is stored.
- **`steal`** for a take-over: it would let the asker in while the editing tab's save or linked
  write still runs, the very race this removes.
- **Messages as the truth** (a tab announces itself, others go read-only). Messages can be lost
  (a frozen tab, a crash), and two tabs opening at once would both edit.
- **A page-level lock.** Leaving and reopening in the same tab would wait for the old page's tail
  or flash read-only.
- **Keeping the page out of the back/forward cache** (an `unload` handler, `no-store`). Browsers
  are dropping `unload`, and `no-store` pages may be cached too; letting the locks go on the way
  in and reloading on the way back works either way.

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
- A tab that holds the lock but is frozen by the browser (a long-hidden background tab) answers
  nothing: a tab opening the design waits `OPEN_ANSWER_MS` and opens read-only, and its "Edit
  here instead" says "didn't answer" until the frozen tab wakes.
- A "handing over" answer that is lost (not late: lost), or a hand-over whose stores outlast
  `HAND_OVER_WAIT_MS`, leaves the asker read-only; when the lock comes to a waiting tab, that tab
  says "The other tab was closed." though the other tab turned read-only. One click ("Edit
  here") makes it the editing tab.
- The first thumbnail of a new design (`useFirstThumbnail`) and the model cache are written
  outside the tail, so a write of them by the page that handed over may land after the lock
  went. Both are harmless: the thumbnail is a picture the next save replaces, and the model cache
  lists the body IDs shown as placeholders until the first recompute replaces them. (A page
  going into the back/forward cache stops these too, rule 10.)
- A rescue copy written by a tab as it closes, or by a page on its way into the back/forward
  cache in the same handler that lets the lock go (rule 10), is in localStorage, which another
  tab's process may not see yet at the instant the lock goes; that tab then reads the stored
  design without it, and its first save clears the copy, so that last edit is lost.
- **What the back/forward cache stop does not reach** (rule 10): a file write already inside
  `close()` at `pagehide` lands, browser-side, after the lock went; and with the IndexedDB
  backend (no OPFS), a `put` already issued commits, since the fence checks only when a call
  starts.
- **The cache rule was measured in Chrome only**, where the project page is not cached at all
  (rule 10). Firefox and Safari were not measured. In a browser that caches it, Back after
  leaving a design reloads the app instead of restoring the page at once, also when no other
  tab is open.
- **A save frozen in the cache while it holds the store's entry lock:** Chrome evicts the page
  when another tab asks for that lock; other browsers were not measured, and there another
  tab's save or "Edit here" would wait for it (not new: before this ADR a frozen save blocked
  another tab's save the same way, through the same entry lock).
- **After a cache stop the linked file can be older than the stored design** (a linked write
  stopped half-way, or not started) until the next editing tab saves it.
