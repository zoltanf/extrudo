# ADR-0065: Timeline groups and linked folders

- **Status:** Implemented, 2026-10-04 (both slices, see Results)
- **Task:** P4-09 (FR-TL-06 "Group features"; FR-PRJ-06 "Optionally link a real
  folder on disk (File System Access API, Chromium only)").
- **Builds on:** ADR-0003 (commands, undo), ADR-0009 (storage, platform,
  autosave, home screen), ADR-0021 (timeline and browser menus), ADR-0033
  (timeline v2: `moveFeature`, the marker), ADR-0036 (versions), ADR-0041
  (toasts and their actions), ADR-0050 (lenient loading), ADR-0061
  (attachments in `.extrudo` files).

## Context

Long timelines need folding: CAD tools group neighbouring features into one chip
that opens and closes. Separately, people who keep their designs in a synced
folder (git, Dropbox, a NAS) want Extrudo to read and write `.extrudo` files
there, not only in the browser's private storage. Chromium's File System Access
API gives a directory handle that can be stored in IndexedDB and re-permitted
after a reload with a user gesture; Firefox and Safari don't have it.

## Decision

### 1. Groups are ranges of the timeline, stored in the document

```ts
doc.groups?: Array<{
  id: GroupId;
  name: string;          // 1..100 chars
  first: FeatureId;      // the group runs from first to last, inclusive,
  last: FeatureId;       // in timeline order
  collapsed: boolean;
}>
```

- A group is a **contiguous range** given by its ends, so it stays contiguous
  whatever moves: a feature moved between `first` and `last` joins the group;
  moving or deleting an end moves that end to the next feature inside; a group
  left with no features is dropped. One pure function `normalizeGroups(doc)` in
  core applies these rules, and every command that reorders or removes features
  (`moveFeature`, `removeFeature`, Remove-feature deletion, `restoreVersion`)
  ends with it. Groups don't nest and don't overlap (document-level check, path to
  the group).
- Commands (`packages/core/src/groups.ts`, one undo step each):
  `groupFeatures({ id, name, features })` (refused unless the features are
  neighbours in the timeline and none is already grouped: "Group features that
  sit next to each other." / "… is already in a group."), `ungroup({ id })`,
  `renameGroup({ id, name })`, `setGroupCollapsed({ id, collapsed })` (stored and
  undoable like a feature's visibility), and `groupSuppressed({ id, suppressed })`
  / `groupVisibility` as one undo step over the members through the existing
  per-feature commands' logic.
- Default name "Group<n>", never reused, like bodies.
- Nothing else reads groups: the engine, naming and recompute ignore them.

### 2. The timeline

- Chips: Shift-click selects a range of chips (if the timeline has no multi-select
  yet, add it: click selects one, Shift-click extends, Esc clears; selection is
  session state). The chip menu (and the marking menu's list) gets **Group** for
  a selected range, and a group's own menu has Rename (F2), Ungroup, Suppress /
  Unsuppress, Show / Hide, Expand / Collapse.
- A **collapsed** group draws as one chip (a folder glyph, its name, the member
  count, the worst member status: error > warning > ok); double-click or its arrow
  expands it. An **expanded** group draws its member chips on a tinted band with
  the name as a small label and a collapse arrow.
- The marker can't stop inside a collapsed group: dragging or stepping it moves
  past the whole group; rolling back into a group (Roll Back to Here on a member,
  or undoing to that state) expands it. Chip drag moves single features as now
  (the group adapts by §1); dragging a collapsed group's chip moves all its members
  together (one `moveFeature` per member in one transaction, refused as a whole if
  any single move is).
- Hover and selection highlight every member's geometry for a group chip.

### 3. Linked folders (Chromium only)

- Platform (`apps/web/src/platform/`): an optional `folders?: LinkedFolders`
  interface, present only where `window.showDirectoryPicker` exists:
  `link(): Promise<FolderLink | undefined>` (the picker), `current():
  Promise<FolderLink | undefined>` (the stored handle, from IndexedDB),
  `unlink()`, and on a `FolderLink`: `name`, `permission(): Promise<'granted' |
  'prompt' | 'denied'>`, `request(): Promise<boolean>` (needs a click),
  `list(): Promise<{ name: string; modified: number; size: number }[]>` (the
  `.extrudo` files at the top level), `read(name): Promise<{ bytes; modified }>`,
  `write(name, bytes): Promise<{ modified }>`. One folder at a time.
- Home screen: a "Linked folder" section under the projects: "Link a folder…"
  (when none), else the folder's name, its `.extrudo` files as cards (name, date),
  "Reconnect" while permission is `prompt`, and "Unlink". Opening a file imports it
  as a project (through `ProjectStore.importFile`, attachments included) **linked
  to that file**: the project index entry records `linked: { file: name, modified
  }` (storage index, not the document: the link is about this browser, not the
  design).
- Writing back: after each successful autosave of a linked project, the archive
  (`writeArchive`, with versions and attachments as an export makes it) is written
  to the file, at most once every 10 s (trailing), and when the project closes.
  Before writing, the file's `modified` is compared with the recorded one: if the
  file changed on disk, nothing is written and a toast says "<name> changed on
  disk." with "Load from disk" (replaces the project's document with the file's,
  one undo step through `restoreVersion`'s path, keeping the current state as a
  version first) and "Overwrite". `available()` on both says whether they still
  apply (ADR-0041).
- A project that isn't linked gets the command "Save to Linked Folder" (File menu,
  Ctrl+K; present only with a linked folder): writes `<project name>.extrudo`
  (refused if the name exists: "A file named … is already there.") and links it.
- Errors (permission lost, file removed) are toasts, never data loss: the browser
  copy is always the primary one.

## Slices

1. Groups: core (schema, `normalizeGroups`, commands, file format), timeline UI,
   menus, marker rules, e2e (`e2e/timeline-groups.spec.ts`).
2. Linked folders: platform interface and web implementation, home section,
   write-back with the conflict toast, "Save to Linked Folder", e2e
   (`e2e/linked-folder.spec.ts`) with `showDirectoryPicker` stubbed by an init
   script that returns an OPFS directory (`navigator.storage.getDirectory()` then
   `getDirectoryHandle('linked', { create: true })`; OPFS handles lack
   `queryPermission`/`requestPermission`, so the stub adds both, answering
   `granted` or a value the test sets).

## Results

### 1. Groups (slice 1, done 2026-10-04)

- **Core.** `GroupId` in `ids.ts`; `GroupSchema` and the optional `doc.groups`
  in `schema.ts`, with the document check on the path of the group (an end that
  is not a feature, `last` before `first`, an overlap; group IDs unique).
  `packages/core/src/groups.ts` holds `normalizeGroups` (pure: it answers "what
  would the groups be" as well as repairing a draft),
  `normalizeGroupsInPlace` for the commands, `groupOf`, `groupMembers`,
  `nextGroupName`, and the six commands of §1, one undo step each.
  `moveFeature`, `moveFeatures`, `removeFeature` and `restoreVersion` end with
  it; `removeFeature` also calls `dropFeatureFromGroups` first, because the rule
  for a deleted end is only exact while the command still knows the index.
- **Tests.** `packages/core/src/groups.test.ts` (17 cases: the schema, every
  command with undo and every refusal, `normalizeGroups`' cases, and a seeded
  property test that runs 40 × 25 random `moveFeature`s over two groups and
  checks the document stays valid and every group contiguous). `docs/file-format.md`
  §4.6, and its document test checks the new keys are all described.
- **The timeline.** `apps/web/src/shell/timelineGroups.ts` is the pure half
  (what the list draws, the gaps the marker may take, the feature index a drop
  lands at, which features a hover lights up) and
  `apps/web/src/shell/groupActions.ts` the commands the menus run. The rules
  that needed a decision:
  - **Counting in features, not chips.** Every drawn chip carries the feature
    indices it stands for (`data-feature-from`/`-to`), and both the marker's gap
    and a drop count those. A folded group is one chip of several features, so
    stepping, dragging and dropping pass it whole without special cases.
  - **The marker opens the group it lands in, as an amend.** The invariant
    "the marker never rests inside a folded group" holds for every route into
    that state — a menu, the keyboard, an undo, a loaded file — because it is
    applied where the document changes (`openGroupAtMarker`, amended into the
    step that moved the marker, so undo takes the opening with it) rather than
    at each call site.
  - **One command for a group's move.** §2 said "one `moveFeature` per member in
    one transaction"; core's `moveFeatures` (P3-17) already does exactly that and
    refuses as a whole, so a group's drag is that one command.
  - **Hover and the single hover slot.** The session holds one hover item, so a
    group chip hovers its first member and the view expands a hovered feature to
    its whole group (`hoveredFeatureIds`): the group's geometry lights up as the
    ADR asks, and hovering one member lights the rest of its group as well.
    Selection is drawn on the chips (a picked group marks its members).
  - **A new group is open, not folded.** Folding is stored (`collapsed`), and
    grouping leaves the band visible so the user sees what it took in.
- **E2E.** `e2e/timeline-groups.spec.ts`: group a picked run, fold and unfold,
  rename (F2) and reload, the marker stepping over a folded group, folding a
  group the marker is inside, suppress/hide/ungroup from the group's menu, a
  group chip dragged with its members, and the marking menu's entry.
- **Name reuse.** `nextGroupName` numbers above every group the document still
  has, so a name is never handed out twice while a group carries it; bodies can
  promise more (ADR-0030) only because `doc.bodies` keeps entries for bodies
  that are gone, and a group `normalizeGroups` drops leaves nothing behind.

### 2. Linked folders (slice 2, done 2026-10-04)

The browser's copy stays primary and the folder mirrors it, as §3's last
bullet requires: permission can lapse at any reload, and nothing the folder
holds is ever the only copy.

- **Platform.** `apps/web/src/platform/folders.ts` has `LinkedFolders`
  (`link()`, `current()`, `unlink()`) and on a `FolderLink` the `name`,
  `permission()`, `request()`, `list()`, `read()` and `write()` of §3.
  `Platform.folders` is optional and `webPlatform()` fills it only where
  `window.showDirectoryPicker` exists (Chromium), so the app behaves exactly as
  it did in Firefox and Safari. The handle lives in its own IndexedDB store
  (`packages/storage/src/handles.ts`, database version 2) because a
  `FileSystemHandle` is structured-cloneable — that is what makes the folder
  still linked after a reload, which a name could not be.
- **The link is in the index, not the document.** `ProjectSummary.linked` is
  `{ file, modified }` (optional, so no migration: the records that don't have
  it are still valid), with `ProjectStore.link(id, file)` to set or clear it
  and `save()` carrying it over, since autosave rewrites the entry every few
  seconds. Nothing in the document, in an `.extrudo` file or in the file
  format changes: the link is about this browser, not the design.
- **One archive builder.** `ProjectStore.archiveBytes(id)` is what both the
  download (`exportFile`) and a linked file are written from — the same bytes
  by construction, versions and attachments included. There is no second
  `.extrudo` writer.
- **The decisions are pure.** `apps/web/src/project/linkedSync.ts` is
  `createLinkSync(context)`: given the link, what the file's `lastModified` is
  and how to write bytes, it answers write / conflict / skip / error, with the
  10 s trailing throttle behind an injectable timer so a test fires the
  trailing write itself. `apps/web/src/project/linkedFolder.ts` is the other
  half: the folder, the project index, the archive and the toasts.
  `report(outcome)` is part of the context because **a write the caller didn't
  await must still be able to speak**: the trailing write runs ten seconds after
  the last save, and a conflict it finds is exactly as important as one found
  at once. (The first e2e run failed for want of this.)
- **The conflict toast has two buttons.** `ToastOptions.actions` (with
  `action` kept as the first of them, so everything that knows one button still
  works) is what the ADR's "Load from disk" and "Overwrite" needed; both carry
  `available()`, so both go disabled once one of them has run. "Load from disk"
  goes through ADR-0036's restore path with the file's document in hand
  (`restoreDocument`, which `restoreVersion` now shares): what you had is kept
  as a version first, the file's attachments are stored before the document
  that names them (ADR-0061 §2), and the shell's guard (a sketch or a dialog
  ends first, since the step must not join a transaction) is registered in
  `project/restoreGuard.ts` because the button is clicked from the
  notification store, outside the shell's tree.
- **Where the throttle is measured.** From the last save, not the last write:
  a burst of edits postpones the write rather than queueing a dozen of them,
  and the project closing writes whatever is left.
- **Home.** The "Linked folder" section sits under the designs: "Link a
  folder…", then the folder's name, a refresh, "Unlink" and the `.extrudo`
  files as cards with their dates. The cards are a component of its own with
  the state passed in (`home/LinkedFolder.tsx`), so each state — none, needs
  permission, ready, unreadable — is checked as static markup. Opening a file
  imports it as a project and links it to that file. **Unlinking clears the
  link of every project that had one**, so nothing is left pointing at a folder
  the app has forgotten.
- **A design not linked yet** gets "Save to Linked Folder" (File menu, Ctrl+K;
  `keys` is empty, so no keymap entry): it writes `<project name>.extrudo`,
  refuses a name that is already there ("A file named … is already there."),
  links the project and says it worked, like an export does.
- **A file removed or a permission lost is a toast**, never an error thrown
  into autosave and never data loss.
- **Tests.** `platform/folders.test.ts` (the handle store, the listing, a write
  read back, a file that is gone, `granted`/`prompt`/`denied`, an OPFS handle
  with no permission methods), `project/linkedSync.test.ts` (the write, the
  throttle with the newest state, a conflict, a file that is gone, permission
  lost, a closing write, and a reported trailing write),
  `project/linkedFolder.test.ts` (linking, refusing a name, the conflict and
  both its answers, loading from disk, a folder it may not write to),
  `home/LinkedFolder.test.tsx`, the command in `shell/commands.test.ts`, the
  index entry and `archiveBytes` in `packages/storage/src/project-store.test.ts`,
  and `e2e/linked-folder.spec.ts` with `showDirectoryPicker` stubbed over an
  OPFS directory (as the Slices item says): link, save to the folder, the
  throttled write after an edit, opening a file from the folder as a linked
  project, the conflict toast and Overwrite, Reconnect after a permission
  prompt, and unlinking. The stub needed two more shims than the Slices item
  lists, both found in the Playwright image CI runs in: **an OPFS handle
  cannot be deserialised out of IndexedDB in that Chromium build** (the `put`
  succeeds and the `get` crashes the renderer), so the stub keeps the folder's
  name in the handle store and answers the app's read with a live handle
  rebuilt from it — the app's own code is untouched, it still puts what the
  picker gave it and gets a directory handle back; and a file being written
  through `createWritable` is briefly not there, so the spec's polls treat
  that as "not yet" rather than "gone".
- **The upgrade of that database version, and the tabs that hold it up.** A tab
  holding a version-1 connection holds up a new tab's upgrade for ever, and
  IndexedDB says nothing while it waits, so the app's first screen simply never
  appeared. `openDatabase` takes two callbacks now: the open request's
  `blocked` fires `onBlocked` (the request keeps waiting and succeeds when the
  other tabs let go), and every connection it opens gets `onversionchange` →
  `onVersionChange()` and then closes. The app words both: "Close Extrudo's
  other tabs to finish updating." (taken back as soon as the open goes
  through) and, in the tab that lets go, "Extrudo was updated in another tab.
  Reload this tab to keep working." with a Reload button that saves first and
  refuses when a save fails. That tab's storage is closed, so `webPlatform`
  hands the app a store that turns **only** the browser's closed-connection
  `InvalidStateError` into that same message, leaving every other error (a
  damaged archive, a missing project, a full disk) as it was. The toast needs a
  page before the app is mounted, which is why the notification store is now
  one per page (`appNotifications`) and `main.tsx` draws the toast stack while
  the platform opens. `fake-indexeddb` covers both callbacks in
  `packages/storage/src/idb.test.ts`, and `e2e/storage.spec.ts` has two pages
  of one context: the second stands in for a newer build, upgrades the database,
  and the first tab asks for a reload and then fails to save.
- **Two bugs the e2e caught**, both worth remembering: `handle.values()`
  yields the entries alone, so a listing that destructured `[name, entry]` out
  of it worked on an empty folder and broke on any folder with a file in it
  (`entries()` is the one that pairs), and a trailing write's outcome was
  dropped on the floor, which is where a conflict found ten seconds after a
  save went to die.
- **Deviations from §3, and what they cost.** None of the behaviour; three
  additions it didn't ask for: a "Saved `<file>` to the linked folder." toast
  after the command (an export says it worked, so this does), a "Refresh the
  linked folder" button (the API has no change events, so the list is read
  again on demand), and the unreadable-folder state. The
  "Linked folder" section is drawn in Chromium for everybody, which changed the
  two home-screen screenshot baselines (`e2e/storage.spec.ts-snapshots/`): they
  were regenerated in the Playwright Ubuntu image, which renders like CI, so
  they still fail with the system Chrome on the Ubuntu machine (as the other
  shots made on the Arch workstation do).
  A closing write is asynchronous, so a reload that ends the page may lose the
  last few seconds: the browser copy has them.
- **Not here.** The Electron implementation of the same interface, several
  folders, sub-folders, and watching the folder for changes (the API has no
  change events in stable Chromium; the check before each write and the home
  screen's list are what §3 settled for).

## Rejected

- **Groups as a list of member IDs:** moves could split a group; ranges stay
  contiguous by construction.
- **Groups as a feature type:** the engine and every feature list would have to
  skip them.
- **Nested groups:** no request for them; the schema leaves room (`parent`).
- **The linked folder as the primary store:** permission can lapse at any reload
  and other browsers lack the API; the browser copy stays primary and the folder
  mirrors it.
- **Watching the folder for changes:** the API has no change events in stable
  Chromium; the check before each write and the home screen's list on open are
  enough.

## Deferred

- Several linked folders, sub-folders, a desktop (Electron) implementation of the
  same interface (Phase 6), nested groups, groups in the browser panel.

## Amendment, 2026-11-03: a moved time is not a change (issue #155)

The conflict rule compared the file's time and nothing else. A desktop design
linked to a file on Google Drive's G: drive (Windows) showed "changed on disk"
toasts all the time, nobody else having touched the file, one more at every
save. Not reproduced here; the likely cause is that the sync client sets the
file's time again after it uploads it, so the next write found "a change", and
the time recorded in the link never caught up.

- **The link keeps the bytes' hash** (`LinkedFile.sha256`, the SHA-256 of what
  was last written or read: `linkedSync`'s writes, Load from disk, Open… and
  Save As…). When the time moved, the file is read and hashed; the same hash
  means only the time moved, and the write goes ahead. Different bytes, or a
  link made before the hash was kept, are a conflict as before. The read
  happens only when the time moved.
- **One toast per change.** Every save until the conflict is answered finds the
  same change; it is said once (its buttons stay usable from the history), and
  a toast comes again only when the file's time moves again.
- **Load from disk records the file it read** in the link (time and hash), so
  the next save writes it instead of finding the same change again.
- **A project checks when it opens** (`LinkSync.check`, `LinkedProject.opened`):
  a file changed elsewhere (another computer, through the synced folder) gets
  its conflict toast before the first edit, not after it. Only a conflict is
  said there; an error (a folder to reconnect) waits for the first write, as
  before.
- **Rejected:** a tolerance on the time (how far a sync client moves it is its
  own business, and a real change can land inside any tolerance), and keeping
  the last written bytes in memory (gone after a restart, which is when a
  synced file has most likely moved).

## Amendment, 2026-11-04: Save As… links the open project (issue #155)

Testing the amendment above on Windows with Google Drive found a second fault.
Save As… recorded its file as the link in the project index only. The open
project had read its link when it opened, so it went on writing the old file
(or none), and the next write recorded the old file in the index again: the
new file was never written back, without a word. Closing the design did the
same.

- **`LinkedProject.adopt(link)`** sets the open project's link, clears what was
  said about the old file, and records the link in the index. Save As… calls it
  (through `useLinkedFolder`'s `adopt`) wherever there is a linked project, and
  `ProjectStore.link` only where there is none.
- Adopting a link also hides "Save to Linked Folder", as linking does.

## Amendment, 2026-12-09: one owner of the linked file

A read of the write-back found five races. Each is shown by a test in
`apps/web/src/project/linkedRaces.test.ts` that fails on the code before this
amendment:

- (a) a save or a close that came while a write ran joined it and was not
  written, so the file could miss the last edits until the next save or open;
- (b) a Save As… during a running write had the old write's link land after
  it, so the project went back to writing the old file;
- (c) two "Save to Linked Folder" runs at once could record their links in
  the other order than their writes, so a later save said "changed on disk";
- (d) a write-back during "Load from disk" (the restore's own save among them)
  ran against the old link and said "changed on disk" a second time;
- (e) a second open of an external file while the first was still importing
  imported a copy.

**Decision.**

- **One queue per open design.** `createLinkSync` queues its writes, its
  check, `link(file)` and the new `exclusive(fn)`. Each starts when the one
  before it has finished, its link included. The link changes run through
  `exclusive`: Save As…'s (`adopt`; the new file was written elsewhere, only
  the link changes here), "Load from disk" and Overwrite's. `fn` never waits
  for a write of the same sync, which would wait for itself.
- **Owed.** The file is owed a write when a save came after the last write
  built its archive, when a throttled write still waits, or when the last
  write attempt ended in an error (the write, the look at the file, the
  folder's permission). A write clears the first just before it builds its
  archive (a save that came before that is in the bytes) and cancels the
  second (it would write the same state again); the attempt's outcome sets
  the third. A failed attempt is not tried again by itself: the next save or
  the close tries it. A conflict is not owed: the next open's check says it.
  Save As… (`adopt`) clears a failed attempt: the new file was just written
  elsewhere.
- **A save during a turn is owed one trailing write.** However many saves
  come while something runs, there is one more write after it, through the
  throttle like any save.
- **The throttle counts from the last write attempt**, whatever its outcome:
  written, refused for a change on disk, or failed. No write follows a
  conflict or an error at once; the first save after ten quiet seconds writes
  at once.
- **A close writes if and only if something is owed**, or if autosave's
  status was not "saved" when the close began: the app stops listening to
  autosave before it closes the project, so a save autosave makes then
  reports nothing. That status is also "error" when autosave's last save
  failed; the close then writes the last stored design. The write comes after
  whatever runs, whatever the throttle says, and the close resolves with its
  outcome (an error included, the link then unchanged). With nothing owed it
  resolves, skipped, when what runs has ended. A waiting throttled write is
  cancelled when the sync's `flush` starts, which is after the close has
  awaited the link's read from the index and autosave's flush. A timer that
  fires before then queues a write: if that write's turn hasn't started, the
  close joins it; if it has, the close queues a turn of its own, which writes
  if something is still owed (or autosave's status said unsaved) and else
  resolves skipped. After `flush`, saves do nothing and no timer is armed.
- **After a close, a conflict toast's buttons do nothing** (`available` is
  false, and a click that comes anyway is ignored).
- **A file written clears the conflict.** A `written` outcome means the file
  holds this design, so a conflict toast still up (one a write found while
  Overwrite waited for its turn) loses its buttons.
- **Load from disk stores the loaded design before it moves the link.** The
  restore keeps the design as it was as a version first, unless the newest
  version already holds it; keeping it flushes autosave, which stores the old
  design, and autosave would store the loaded one only after its delay.
  Inside the exclusive stretch, after the restore, the load stores the design
  through `Autosaver.store`: the autosaver's own one-at-a-time save path, so no
  save of it lands after this one, used whether or not the autosaver saw the
  change (it is disposed of when the page closed during the load) and
  whatever its status. `store` forces no thumbnail: that waits for idle time
  and `thumbnailReady`, which in the app (`modelSettled`) is false while a
  recompute runs and while one is pending (after a change the recomputer
  waits a moment before it says `computing`, and its status still describes
  the old bodies), so the thumbnail shows the loaded design once the model has
  computed it. Then the link is recorded, the index before memory (here and
  in Overwrite; a write's `saveLink` and `adopt` set memory first). If that
  record fails, the message is "Loaded <file>, but couldn't record it as the
  linked file: …", and the link stays, so the next write finds the change
  again. Every
  write after the stretch (one owed by a save during it, a close's) builds
  its archive from the loaded design, and finds the link on the file as read,
  so it says nothing about a change. (Since the next amendment such a write
  comes only once autosave has stored another design after the load, or when
  the restored design is not the file's.) Autosave's save never waits for the
  sync, and the write-back a finished save starts is not awaited
  (`useLinkedFolder`), so the stretch cannot wait for itself.
- **A load whose design closed during the read stops**: the design is not
  restored or stored, and the link stays, so the next open's check finds the
  change again. Only the file's attachments, written before the check, stay
  in storage, named by nothing.
- **A load whose store fails says so.** The design is on screen but not
  stored: the message is "Loaded <file>, but couldn't store it in this
  browser: …", and the link stays, so the next write finds the change again
  rather than writing the old stored design over the file.
- **Overwrite checks again in its turn.** The click spends the conflict; the
  link change runs in `exclusive` only if the project is still open and still
  linked as it was at the click (a Save As… queued before it wins). The index
  is written before memory; if that fails, Overwrite says so and the link
  stays as it was. Then one write, joined to any write already queued, so it
  writes once.
- **Every write-back checks the file first**, trailing writes included,
  against the link as it is when the write starts.
- **No new toast.** A second "Save to Linked Folder" for the file already
  linked is skipped, without a message.
- **Opens join.** `openExternalFile` joins an open of the same path that is
  still on its way.

**Not covered.**

- (The queue is per open design in one tab; two tabs with the same design
  open: covered by ADR-0170, one editing tab per design, where only one tab
  has a queue at a time. Without the Web Locks API they are still not
  coordinated.)
- (A design opened again while its close write or a load still ran: covered
  by the amendment "the index entry, and a design opened again".)
- A step that never settles (a write hung on a network drive) now holds up
  every other linked-file action of that design (saves, Save As…'s link, Load
  from disk, Overwrite, close); before this amendment it held up only the
  write-backs and the close. No timeout is added here.
- "Save to Linked Folder"'s first write (`link(file)`) checks nothing in its
  turn: its check that the name is free runs before the queue (as before).
- (`ProjectStore.save` and `writeThumbnail` putting an old link back in the
  index: covered by the amendment "the index entry, and a design opened
  again".)
- (Every Load from disk was followed by one write of the loaded design to
  the file: covered by the next amendment.)
- A close right after a change, before the model has computed it, still
  forces the thumbnail (`closeAutosaver` flushes autosave), so it can show
  the design as it was drawn last (as before).

**Rejected.** A per-write version counter checked when the link is recorded.
It would still let two writes reach the file in either order; one queue makes
the file and the link agree by construction.

## Amendment, 2026-12-09: Load from disk takes the file's design and leaves the file as read

Every Load from disk was followed by one write of the loaded design to the
file. Saves during the load's exclusive turn are owed one trailing write: the
load's own store of the loaded design (`Autosaver.store`) always, the
restore's save of the design as it was when it had unsaved changes at the
click (keeping it as a version flushes autosave), and a save autosave made on
its own during the read. That write went through the throttle (at once when
the throttle was up, else when it was, or at the close) and wrote the loaded
design with this browser's versions. The file's bytes, version list and time
changed although the user changed nothing, and another computer sharing the
file through a synced folder said "changed on disk" at its next save or open;
its Load from disk then wrote the file again, and so on. And the restore kept
this design's name (`restoreVersion` keeps the ID, name and dates), so that
write put the local name into the file: a rename never travelled through Load
from disk. The tests in `apps/web/src/project/linkedRaces.test.ts` (section
"Load from disk leaves the file as read", and the rewritten tests of section
(d)) and in `versions.test.ts` fail on the code before this amendment, except
those titled "keeps what main does".

**Decision.**

- **Load from disk takes the file's name too.** It means "take the file's
  version", so `restoreDocument` (only Load from disk uses it) dispatches
  `restoreVersion` with `name: true`: the name comes back in the same undo
  step as the rest, trimmed as a rename stores it; a name with nothing in it
  is not taken (the design keeps its own, and `sameDesign` then finds a
  difference). The version kept first ("Before restoring <file>") is the
  design as it was, its name included. A version restored from the versions
  panel keeps the name, as before. Nothing else hangs on a linked design's
  name: the file it writes is the link's (`link.file`, fixed when the link
  was made), Save to Linked Folder derives a file name only for a design not
  linked yet, an external file is found by its path, and the home screen
  shows the name from the index. The names Export Project and the model
  exports suggest come from the design's name, as after any rename.
- **A restore keeps a version unless the newest one is the whole design.**
  The check that skips the "Before restoring" version used to compare six
  fields (settings, parameters, features, marker, bodies, views), so work
  that was only in drawing sheets, annotations, components, joints,
  configurations, groups, render settings or attachments survived only in
  the undo history. It now compares with `sameDesign` (moved to
  `versions.ts`): everything the restore replaces, the name only for Load
  from disk. This holds for the versions panel too. "Save version" never
  skipped anything and is unchanged.
- **After a Load from disk the file is what the user chose**, and the link
  (the file as read: its time and hash) says so. `LinkedProject` keeps the
  document the restore put in and the link the load recorded (`loaded`), set
  only once the link record succeeded and only when that document is the
  file's (`sameDesign`): equal to the archive's document in everything a
  document carries apart from its ID and `meta`, compared with keys sorted
  and an absent key the same as an undefined one. It is not when the restore
  changed something: it never lowers the annotation counter, it normalizes
  groups, and it takes no blank name. Then the load's own save stays owed, as before this
  amendment, and the file gets the restored design. It settles because the
  counter only goes up and a normalized design stays normalized: a load
  whose counter is not higher than the file's writes nothing, so two
  computers stop after at most one write each.
  `LinkContext.holds()` is true while the link is still that link and
  `Autosaver.lastStored()` (the document the autosaver's last successful save
  stored) is still that document. A document is replaced on every change, so
  a change is another document once autosave stores it.
- **What may differ between the browser and the file after a quiet load:**
  - the document's ID (each browser's project has its own; the restore keeps
    it), `meta` (`created`, `modified` and `appVersion`, which storage sets
    when it saves: the dates and the app that saved last), and the archive's
    versions and thumbnail (this browser has its own). None of these is the
    design. Writing them is exactly what made two computers on one file
    write in turn; with different app versions, comparing `appVersion` would
    make every load write.
  - an older file's format version: the file stays in its old format, the
    browser holds the migrated design (`sameDesign` compares the migrated
    document, so this is no difference).
  - keys and items the lenient read leaves out of a file from a newer
    Extrudo (ADR-0050): they are design, they stay in the file and are
    missing in the browser, and nothing is owed for them; the next write
    (after an edit) writes the file without them, as before this
    amendment (said after the load since the amendment "what reading the
    file left out").
- **While `holds()`, nothing is owed.** A save arms nothing and drops a
  throttled write still waiting (`quiet`); a write (a throttled one, a
  close's, one owed by a save during the load or by a failed attempt before
  it) writes nothing and is no attempt, so the throttle still counts from the
  last real one. Whatever was owed before the restore (a save of the design
  as it was, a waiting throttled write, a failed write) is not written: that
  design was rejected. This comes before "a close writes if and only if
  something is owed, or autosave's status was not saved". Overwrite changes
  the link first, so its write is not held back.
- **The stored design is compared, not the one on screen.** A change after
  the restore that is not stored yet changes nothing until autosave stores
  it; then its write-back goes through the throttle like any save's, and the
  close (which flushes autosave first) writes it. Comparing with the design
  on screen wrote the stored loaded design once more when a save during the
  load was owed and the edit was not stored yet: a write with no edit in it,
  which also put the edit's own write back by the throttle.
- **A load that fails** at any step (the read, the restore, the store, the
  link record) sets nothing: what was owed stays owed as the amendment above
  defines it for that step, and the messages are unchanged.
- The open check's "Load from disk" runs the same code.
- An undo of the load is a change like any other: autosave stores the design
  as it was, its name included, and it is written.

**Rejected.** Clearing what the sync owes (its `dirty`, its waiting write,
`failed`) when the load ends. An edit made in the stretch after the restore
and saved before the load ends would not be written until the next edit; and
it relies on the load's own save reaching the sync before the load ends
(through `afterSave`, which the app does not await).

**Not covered.**

- The app changes the document by itself after a restore, and each such
  change is stored and written, so the other computer sees a change again:
  `followBodyNames` (`shell/bodies.ts`) names live bodies without stored
  metadata after a recompute, and `openGroupAtMarker` (`AppShell`) opens a
  folded group the marker rests in. For a file this app wrote, the first
  fires only when the file was written before the recompute of its last
  change named the new bodies (a later write then follows anyway) or when
  this computer's recompute makes bodies the other's did not (another app
  version), and the second fires only for a file written elsewhere (the
  writing app opens such a group on every change).
- (`ProjectStore.saveVersion` stores the design through its own `save`, not
  the autosaver, so after a failed autosave and a successful "Save version"
  storage can hold a newer design than `lastStored()` says; a close whose
  flush also failed then skipped a write: covered by the amendment "what
  reading the file left out", "Save version" stores through
  `Autosaver.storeWith`.)
- A close during a load whose restored design is not the file's: the load's
  own save no longer reaches the sync (the app stopped listening), so, as
  before this amendment, nothing may be written, and the file keeps the
  design without the restore's change until the next edit.
- (Save As… while a write to the old file is owed wrote the new file once
  more: covered by the amendment "Save As… with a write owed".)

## Amendment, 2026-12-09: the index entry, and a design opened again

Two items the amendment "one owner" left not covered.

**The index entry.** `ProjectStore.save` (after writing the document),
`writeThumbnail` (in idle time after every save, so just when that save's
write-back records its link), `link`, `trash` and `restore` each read the
design's index entry and put it back whole. Nothing ordered them, so one that
overlapped another put back what it had read: a save or a thumbnail put the old
link back over a link just recorded (memory right, the index wrong: a close
before the next write, and the next open said "changed on disk" for a file
nobody else touched); a link change or a thumbnail put back the name and dates
a save had just stored; a save put `hasThumbnail` back to false, or took the
design out of the trash; a link change or a thumbnail after a delete's read
brought the deleted entry back; and two saves could leave the entry with the
first one's name and time and the document with the second's. The tests in
`packages/storage/src/index-entry.test.ts` fail on the code before this
amendment, for the in-memory, the browser's and the desktop's index, except
those titled "keeps what main does".

- **One design's entry is updated one change at a time.** `createProjectStore`
  runs every read-and-put of an entry under a lock of its own,
  `extrudo:entry:<id>`, through the store's `lock`: a save (the document and
  the entry), a rename (the read of the document and the save), a thumbnail
  (refusing a design that is gone before it writes anything), `link`, `trash`,
  `restore` and `purge`. Each starts from the entry as the one before left it.
  A lock and not a write of only its own fields: neither IndexedDB nor the
  desktop's index file offers a partial update, and a save's document write
  must stay ordered with its entry. Per store: the browser's lock is the Web
  Locks API (across every tab of this origin, so two tabs' updates of one entry
  are ordered too, though not their links' meaning: see "Not covered"); the
  desktop's and the in-memory store's is `localLock` (one desktop process owns
  the directory). An update that throws releases the lock and leaves the entry
  as it was (IndexedDB's put and the index file's rename are atomic), except
  a delete whose folder removal throws: its entry is already gone (the index
  first, as before). The next update runs. Each design has its own lock: designs don't wait for each other.
  The entry lock is taken inside the versions lock (a version saves through
  `save`), never around it. Reads (`get`, `list`) take no lock.
- **A delete is one of them.** `purge` reads, deletes the entry and removes
  the folder under the entry's lock: an update that came first ends before,
  and a thumbnail, a link change or the trash that comes after finds no entry
  and fails. A save that comes after makes the design again (a save is also how
  a design is made, as before).
- Duplicate and import make a new entry through `save` and `writeThumbnail`,
  which take the lock; they update no existing entry. Two imports of one file
  at once can both find no entry with that ID (as before).
- A save that overlaps nothing stores what it stored before. The lock costs a
  promise per update in the desktop and memory stores and a Web Locks request
  in the browser. One measurement on one development machine: about 1 µs more
  per save of the in-memory store, and a Web Locks request in Chrome about a
  tenth of the time of one 20 KB OPFS write, which every save makes as well.
- **A rename reads the document and saves it in one hold of the lock**, so a
  save that comes meanwhile lands after it, rather than under a rename of the
  design as it was before that save.

**A design opened again.** The page waited for `allSaved()` (closing
autosavers) only. A linked design's close writes its file after whatever of it
still runs, and the page does not wait for that. A design opened again before
the close write recorded its link read the old link, and its next save said
"changed on disk" for its own file. A design opened again while a Load from
disk still ran could read the old design and then the link the load recorded
on the loaded file; its next save wrote the old design over that file, with no
message. The tests in `apps/web/src/project/linkedRaces.test.ts` (sections "a
design opened again while its linked close work runs" and "opening again")
fail on the code before this amendment, except those titled "keeps what main
does".

- **A design opens only once its closed pages' linked work has ended.**
  `LinkedProject.close` registers its own promise (`closingLinked`,
  `linkedClosing.ts`): the close write after whatever runs (a write, a load,
  Overwrite, Save to Linked Folder, Save As…'s link). `ProjectPage` awaits
  `settledForOpen(id)` (`allSaved`, then `linkedSettled(id)`) before it reads
  the design or the index. The linked project reads the link (`ready`, which
  the open check, every write, Save to Linked Folder and Save As…'s link wait
  for) only once all of that work registered when it was made has ended, with
  no bound (see below). The close's promise also waits for a "Save to Linked Folder" still on
  its way to its turn. A design known not to be linked, with nothing of its
  sync running and no Save to Linked Folder on its way, registers nothing.
  Another design, the home screen (`allSaved` only) and a design that is not
  linked don't wait.
- **At most `LINKED_CLOSE_WAIT_MS` (10 s).** A step that never settles (a
  write hung on a network drive) must not keep the design shut. 10 s is the
  throttle, the longest the app already lets a write wait, and well beyond a
  normal write. Meanwhile the page shows what it shows while it loads (no
  message); in the normal case the wait is as long as the close write (and a
  load still running) takes, and none when no close work runs. After 10 s the
  design opens, and the work still running is **overtaken**: no open waits for
  it again, and a Load from disk still running stores nothing and records no
  link after its restore or its store (its closed page's own design was
  restored, nothing else). So the page that opened never holds an older
  design with the link on a loaded file: it reads the design at the open, a
  load stores the design before it records the link, a load overtaken after
  its store records nothing, and the page reads the link only once the load
  has ended. Only a page that goes on to read overtakes: `settledForOpen`
  takes the page's "still there" (`ProjectPage`'s `!cancelled`), and a wait
  given up before the cap leaves the work as if nobody had waited.
- **The new page reads the link, and starts its linked-file work, only once
  the overtaken work has ended, with no bound.** The linked project takes one
  snapshot of the design's registered close work when it is made
  (`linkedEnded`): its link read (`ready`) and the first turn of its sync
  (`LinkContext.after`: a write, throttled or the close's, the open check,
  Save to Linked Folder, Save As…'s link, Load from disk, Overwrite) wait for
  it. A close write or a Save to Linked Folder that lands after the open
  records its link as usual, and the new page then reads that link: its open
  check finds no change and its next save writes with no message; a real
  change by someone else meanwhile still gets "changed on disk" from the open
  check, and nothing is written. Without the wait, the page read the old link:
  a late close write gave a false "changed on disk" (or, with the page's
  first save not throttled, the late write put the older design over the
  newer one with no message), and a late Save to Linked Folder left the page
  thinking it was not linked, so nothing it saved reached the file.
  Because of that wait the close reads autosave's status ("unsaved") when it
  is called, not after the link read; "Save to Linked Folder" is offered only
  once the link has been read (`LinkedProject.known`), and one that finds the
  design linked by then does nothing.
- **Close work registered while overtaken work of the design still runs is
  overtaken from the start**: the page it closes waited for that work before
  any linked-file work of its own, so it cannot end sooner, and the next open
  does not wait 10 s for it again. Its link read and queue still wait for it
  through the snapshot. No load is in that position: a load starts from a
  conflict that an open check or a write found, and that page ran none before
  the overtaken work ended.
- **Desktop.** One window; a file opened from the system (`openExternalFile`)
  that is linked to a design navigates to that design's page, the same path:
  the same wait. A file that is not linked yet is imported as a new design,
  with nothing to wait for.

**Rejected.** A check at the new page's first write that the link in the index
is the one it read: the old design would already be on screen, and the write
would only refuse. Opening with no bound: a hung network drive would keep the
design shut until a reload (only its linked-file work waits with no bound).

**Not covered.**

- (Two tabs with one design open, and a design opened in another tab while
  this tab's close still runs: covered by ADR-0170. One tab edits; the lock
  passes to another only once this tab's close, its linked write included,
  has ended. Without the Web Locks API each tab still has its own queue.)
- A linked-file step that never settles still holds up every other
  linked-file action of its page (amendment "one owner"), and now of every
  page of that design opened after it: a reopen opens after 10 s (later ones
  at once), but its link read, writes, open check and link changes wait until
  the step ends (nothing is written meanwhile; the edits are stored in the
  browser). Each page opened and closed during the hang keeps its registry
  entry, and its linked project with the design it held, until the step
  ends.
- A storage call that never settles while it holds a design's entry lock
  (a hung IndexedDB transaction or file write) holds up every later save,
  rename, trash, restore, link change, thumbnail and delete of that design, in
  every tab of the origin (Web Locks); before, it held up only itself.
- A Load from disk overtaken during its store: the store can land after the
  new page read the design. The new page then shows the design from before
  the load while storage holds the loaded one, until the new page's next save
  stores what it shows (if it saves nothing, the next open shows the loaded
  design, with the old link, and its check says "changed on disk"). The design
  from before the load is kept as a "Before restoring" version (unless the
  newest version already held it), and the file is as it was: the load only
  read it, and the new page's writes wait for the load and then find the
  change.
- (StrictMode closing the linked project a page keeps in development builds:
  not so, the app's page was never affected; see the amendment "Save As… with
  a write owed".)

## Amendment, 2026-12-09: Save As… with a write owed

Desktop Save As… flushes autosave, exports the stored design, writes it to the
path the user picked and links the design to it (`adopt`). What was owed to
the old file (a save since the last write, a throttled write waiting) stayed
owed after the link moved, so the sync wrote the same design to the new file
a second time: the content was right, but the file the user had just made
changed its date and a sync client uploaded it twice. The save dialog is modal
to its window, but a design can still be stored between the export and the
link change: the app's own change after a recompute (`followBodyNames`,
`openGroupAtMarker`), an edit through the desktop's agent bridge, or an edit
right after the dialog closed while main writes the file, the bytes are
hashed, or `adopt` waits for its turn. Such a save reached the new file when
the old file's write was throttled or owed during a running turn, and missed
it when its write-back had gone to the old file at once or met "changed on
disk" there: the new file lacked it until the next edit.

Tests: section "Save As… with a write owed" in
`apps/web/src/project/linkedRaces.test.ts`, which runs the real
`saveProjectAs`. With the code before this amendment (`saveProjectAs` ported
to it), five fail: a throttled write waiting; a save owed during a running
write to the old file; a design stored while main writes the new file, its
write-back gone to the old file at once; the same with "changed on disk" at
the old file; a link record that fails. The tests titled "keeps what main
does" pass on it too: a failed write to the old file (it was already
forgotten), a design stored while `adopt` waits for its turn (the owed save
went to the new link), an edit after Save As… (throttle and close), a design
not linked, no linked project, a path with an empty name, a cancelled dialog.

**Decision.**

- **The new file holds the design Save As… exported.** Save As… runs in
  `saveProjectAs` (`actions.ts`; `ProjectPage` only says the outcome, also
  for an empty file name, as before), which takes `Autosaver.lastStored()`
  after the flush and before the export, and hands it to `adopt(link,
  exported)` (required, `undefined` when autosave has stored nothing in this
  page). In `adopt`'s exclusive turn, when the stored design is still that
  document, the linked project keeps it with the new link (`holding`, the
  slot Load from disk fills), and `holds()` answers for it as for a load:
  nothing is owed (a save owed to the old file, a throttled write waiting, a
  failed write; a throttled write that fires writes nothing), until autosave
  stores another design. The debt ends by identity, so it comes back with the
  next design stored, whatever the throttle and the close then do, as for any
  save.
- **A design stored since the export is owed to the new file.** When the
  stored design in `adopt`'s turn is not the exported one, it counts as a
  save during that turn: one write after it, through the throttle, to the new
  file, also when that design's own write-back went to the old file or found
  a change on disk there. Comparing with whatever is stored when `adopt` runs
  would leave it out of the new file.
- **`adopt` records the link in the index first**, then changes memory (the
  link, what was said about the old file, a failed write forgotten, `holding`
  or the owed save), as Load from disk and Overwrite do. If the record fails,
  nothing in memory changes, what was owed is still owed to the old file,
  and the error reaches Save As…, which says it (no "Saved"). Before, memory
  moved first; with `holding` that would have dropped the owed write that
  used to repair the index.
- With `exported` undefined there is nothing to owe (apart from a failed
  `link(file)`, which `adopt` forgets as before). A save that lands during
  the export (its delay passed just then) makes the comparison owe one write
  the new file may already have: never one too few.
- Unchanged: a write to the old file running when `adopt` comes ends first,
  and its link lands before the new one; a design with no linked project
  records the link in the index only (`ProjectStore.link`); a design that was
  not linked is linked by `adopt` as before; Load from disk's `holds`.

**Rejected.** Clearing what the sync owes (`dirty`, the waiting write,
`failed`) in `adopt`: a design stored after the export would not reach the
new file (the same reason the Load from disk amendment rejected it).

**Development builds (a correction).** The previous amendment said that in
development builds React's StrictMode runs `useLinkedFolder`'s cleanup on the
memoized linked project, so the page keeps a closed project. The app's page
was never affected: `ProjectEditor` makes its autosaver in an effect and keeps
it in state (`useAutosave`, since P0-08), so the hook's first mount, the one
StrictMode doubles, has no autosaver and no linked project; the project is
made on the next render, an update, which StrictMode does not double. The hook
closes its project in its cleanup, for good, and relies on that (a comment
there says so). `apps/web/src/project/useLinkedFolder.test.tsx` mounts the
hook as the page composes it, once and the StrictMode way, and guards it: the
project is open, saves reach the file, the open check runs once, the real
unmount writes the close write once and leaves nothing in the closing
registry. Given an autosaver at its first mount, the StrictMode cases fail.

**Not covered.**

- The app's own changes after a recompute (`followBodyNames`,
  `openGroupAtMarker`) store the design, so a Save As… right after an edit,
  before the model has computed it, can be followed by one write of the new
  file when the recompute names new bodies (as after a load). A thumbnail
  stores no design and writes nothing: Save As…'s flush takes a pending one
  before the export, and a later one is kept in the browser and reaches the
  file with the next write.

## Amendment, 2026-12-09: what reading the file left out

Load from disk reads the file with the lenient archive read (`readArchive`).
A file saved by a newer Extrudo (another computer, through a synced folder)
can carry keys and sheet items this version does not know, which the read
leaves out (`dropped`), and a newer format version; an `attachments/` entry
whose bytes don't match its name is left out too. Load from disk said only
"Loaded <file> from the linked folder." What the other paths said:

- opening a stored project (`loadProject`): core's `loadNotice(…, 'drops')`,
  "This design was saved by a newer Extrudo (file format N; this version
  reads M). K settings this version doesn't know were left out. Saving here
  loses them; reload to update Extrudo first if you need them.";
- Import…, opening a file from the linked folder on the home screen, and the
  desktop's open of a file (`importFile`): `loadNotice(…, 'copy')`, ending
  "The file itself is unchanged.", and `attachmentNotices` ("1 file in this
  Extrudo file is damaged …", "1 font is missing from the file …"), shown by
  the opened page as info toasts that stay 20 s;
- the open check and the write-back look only at the file's time and hash,
  never its content: a write writes this version's archive (this format
  version, without the keys) over whatever the file holds.

So after a Load from disk of such a file, the first write after an edit
wrote the design without those keys over the file, and nobody was told.
`apps/web/src/project/linkedRaces.test.ts`, section "Load from disk says what
reading the file left out", shows it; its tests titled "1." fail on the code
before this amendment, the others keep what it does.

**Decision.**

- **Load from disk says what the read left out**, as info toasts with the
  lifetime an open's notices have (`NOTICE_LIFETIME_MS`, now in
  `actions.ts`): `loadNotice(archive, 'drops')`, the damaged files
  (`damagedNotice`), and the fonts missing (`missingFontsNotice`). `'drops'`,
  not `'copy'`: the next write-back writes the design over the file, as a save
  writes over a stored project. A file of a newer format with nothing left out
  says "Everything in it is known here. Saving here writes it in this
  version's format.", as opening it does. **The fonts are counted for the
  load, not the archive**: `attachmentNotices` counts the fonts the archive's
  document and its versions name that the archive lacks, but the load takes
  only the document, into a project whose storage may hold the font by hash
  already; so Load from disk counts the fonts the loaded document names that
  neither the archive nor the project's storage holds.
- **Said wherever the load says "Loaded …"**: after "Loaded …", and also
  after "Loaded …, but couldn't store it in this browser" and "Loaded …, but
  couldn't record it as the linked file" (the design is on screen; the
  conflict that follows offers Overwrite, which would write it over the
  file). A page closed during the restore included: the load still says
  "Loaded …" (toasts are app-wide), and nothing says what was left out later
  (the stored design lacks the keys, the link matches the file, a reopen
  says nothing). Not when the read or the restore failed ("Couldn't load
  …"), nor for a load overtaken by a reopen (it says nothing). A file with
  nothing left out says only what it said before.
- **An open that links the design to the file it read says the same.**
  Opening a file from the linked folder (home screen, `openLinkedFile`, moved
  out of `LinkedFolderSection` into `actions.ts`) and the desktop's open of a
  file (`openExternalFile`, unless gzipped) link the new design to that very
  file, so its next write-back goes over it: they said "The file itself is
  unchanged.", true only until the first write after an edit. They now ask
  `importFile` for the `'drops'` wording (`ImportOptions.saving`, through the
  desktop's bridge as an optional second argument, which main takes only as
  `'drops'`, anything else as `'copy'`). Import… and the desktop's open of an
  `.extrudo.gz` make a copy linked to nothing and keep `'copy'`, word for
  word. What those paths store, link and write is unchanged.
- **Nothing new keeps the keys.** Load from disk and the linked opens let the
  next write drop them, and now say so. The quiet load stays: `sameDesign`
  compares the restored design with the document as read, which lacks the
  keys, so the file counts as holding the stored design and nothing is
  written until autosave stores another design (an edit, or the app's own
  change). The file keeps the keys until then.
- **Rejected: such a file not counting as holding the stored design** (the
  stored design does lack the keys the file has). If it did not count, the
  load's own save would be owed, and the design without the keys
  would be written over the file right after the load, with no edit, before
  the user could read the notice and update Extrudo. Guarded by the test "3.
  keeps what main does: a file whose read left keys out takes no write the
  user didn't make".
- **For a file whose read left keys or sheet items out, the load's own save
  is not owed even when the restored design is not the file's** (`holding` is
  set when `sameDesign` or the read's `dropped` is not empty): the restore
  keeps a higher annotation counter, normalizes groups and takes no blank
  name, and a write for that would take the keys from the file at once, for
  differences nothing of the user's made. They reach the file with the next
  stored design. A file with nothing left out is unchanged: `sameDesign`
  decides, and a restored design that differs is written once.
- **"Save version" stores through the autosaver's knowledge
  (`Autosaver.storeWith`).** It flushes autosave and then stores the design
  through `ProjectStore.saveVersion`'s own save, which `lastStored()` did not
  know. When the flush succeeds that changes nothing (the version stores the
  document autosave just stored); when autosave is in error, the version
  stores the newer design, and after a quiet load `holds()` still compared
  the loaded document with `lastStored()`, so a close whose save also failed
  wrote nothing and the file missed a design the browser held. Now
  `saveVersion` calls `autosave.storeWith(doc => projects.saveVersion(doc,
  …))`: after a save of the autosaver on its way, with the design as it is
  then, and once that store resolves `lastStored()` is that document, unless
  a save of the autosaver succeeded meanwhile: its later document then stays
  recorded. Which of the two writes landed last is then not known, so
  storage may hold the version's older document; that side is safe, since
  the later document is none a file is held to, so the file is owed a write
  of what storage holds (at worst one write too many). A save of the
  autosaver that failed meanwhile (storage full, its timer or Retry) stored
  nothing and changes nothing. The status is left as it is: an autosave in
  error stays in error and is tried again. **A linked project's close waits
  for a version store still running** (`Autosaver.storesSettled`, after its
  flush and before the close write decides), so a version saved as the page
  closes is recorded before the close looks; only there: `flush`,
  `closeAutosaver` and `allSaved` never wait for it (a reopen waits for
  `allSaved`, and a version store held open deadlocked the reopen tests when
  it was part of autosave's queue). `holds()` answers by identity alone: a version saved with a newer
  design makes the file owed that design (the close writes it); an autosave
  error alone owes nothing. A version with nothing changed records the same
  document, so a quiet load stays quiet; the "before restoring" version is
  such a store, and Load from disk's own `Autosaver.store()` follows it.

**Rejected.** Making `holding` false for a file whose read left keys out: the
load's own save would then be owed, so the design without the keys would be
written over the file right after the load, with no edit, before the user
could read the notice and update Extrudo. `holds()` false while autosave is
in error (tried first): storage full is the usual error, and after a quiet
load of a newer file an edit autosave could not store made the close write
the stored loaded design over the file, keys gone and format lowered,
though nothing of the user's was stored. Storing the version as one of the
autosaver's own saves (its queue): `flush`, a close and the home screen's
`allSaved` would then wait for a version save, and a reopen waits for those;
a version save held open deadlocked the reopen tests.

**Notes.**

- Closing a design right after a change, while the model still computes,
  forces the pending thumbnail (`Autosaver.flush`): the viewport then still
  shows the bodies from before the change (a recompute replaces them whole),
  so the stored picture is that one, or none is taken when the 3D view has
  already gone, leaving the one stored before; the next open takes none of
  its own (only a design with no thumbnail gets one), so the picture stays one
  change behind until the next stored change takes one, and the close write
  carries it into the linked file. Not fixed: repairing it needs to know a
  stored picture is behind (a marker kept with it) or a new picture on every
  open.

**Not covered.**

- The first write after an edit still leaves out of the file what this
  version does not know (after Load from disk or a linked open); the notice
  says so, nothing prevents it. Two options stay open:
  - no write-back to a file from a newer version until the user confirms it
    (the link would remember that the file was newer when read);
  - keeping keys this version does not know through a round trip, so the
    next write puts them back (a change to how documents are read and
    written).
- A file of a newer format with nothing left out whose restored design
  differs from the file's (a higher annotation counter, normalized groups, a
  blank name) still gets the load's own write, as any such file does: the
  file is rewritten in this version's format before the notice saying so is
  read. Nothing in it is lost.
- (`ProjectStore.saveVersion` storing outside the autosaver, from the
  amendment "Load from disk takes the file's design": covered above,
  `Autosaver.storeWith`.)
