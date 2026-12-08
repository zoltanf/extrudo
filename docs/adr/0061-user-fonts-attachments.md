# ADR-0061: User fonts as attachments

- **Status:** Accepted, 2026-10-03; implemented (on branch `p4-03b-user-fonts`,
  in the two slices below)
- **Task:** P4-03b (FR-SK-13, "font picker: bundled open fonts **plus user
  fonts**"; ADR-0058 Deferred). First use of the `.extrudo` file's
  `attachments/` folder that `docs/02-architecture.md` §6.2 reserved.

## Context

Sketch text (ADR-0058) uses six bundled fonts, referred to by versioned IDs
(`inter-regular@1`) whose files never change. A design with someone's own font
must carry that font, or it changes shape on another computer. The font can't
live in the document JSON (megabytes of base64 in every undo step and
autosave), so it is a file next to the document, referred to from it.

## Decision

### 1. Attachments in the document: metadata only

```ts
DocumentSchema += {
  /** Files that travel with the design (ADR-0061); the bytes live beside the document. */
  attachments: z.record(AttachmentIdSchema, z.strictObject({
    name: z.string().min(1).max(200),        // what the user sees, e.g. "Comic Neue Bold"
    fileName: z.string().min(1).max(255),    // the original file name
    mediaType: z.enum(['font/ttf', 'font/otf', 'font/woff']),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    size: z.int().positive(),
  })).optional(),
}
```

- `AttachmentId` is a branded ID like the others (`newId()` in the caller).
- **Bytes are content-addressed** by SHA-256: the same font added twice, or kept
  in several versions, is stored once.
- `FontIdSchema` (core) accepts `attachment:<AttachmentId>` besides the bundled
  `name@n` IDs. The schema check: a text whose font is `attachment:<id>` needs
  that ID in `doc.attachments`.
- Commands: `addAttachment({ id, attachment })` and `removeAttachment({ id })`
  (refused while a text uses it: "Fonts in use can't be removed: <names of
  the sketches>"). One undo step each. Undoing an add leaves the bytes in
  storage (harmless, collected later: §2).
- WOFF2 is not accepted: opentype.js can't read it. TTF, OTF (CFF) and WOFF are.
- `formatVersion` stays 1 (optional key; an older app drops it with the newer
  file notice and shows such texts as missing fonts).

### 2. Storage

- **Project store:** `projects/<id>/attachments/<sha256>` in OPFS (or the
  IndexedDB `files` store), written **before** the document that refers to it
  is saved. `ProjectStore.writeAttachment(projectId, sha256, bytes)`,
  `readAttachment(projectId, sha256)`, and on `delete(projectId)` the folder
  goes too. Versions reuse the same files (no copies).
- **Garbage collection:** when a project is saved, attachment files that
  neither the document nor any saved version refers to are deleted (cheap: a
  directory listing and a set). Not at every autosave: at most once per
  session per project, or on explicit save (Ctrl+S); pick the simplest
  correct place and say which.
- **`.extrudo` archive:** `attachments/<sha256>` entries (stored, no zip
  compression: fonts are already compressed). `writeArchive` takes the bytes
  of every attachment the document or a version refers to; `readArchive`
  returns them; import writes them into the new project before its document.
  An archive whose document names an attachment that the zip lacks loads with
  a notice ("1 font is missing from the file; its texts show without
  letters") instead of failing.
- **Limits:** one font at most 10 MB, all attachments of a design at most 50
  MB; refused with a clear message.

### 3. Fonts in the app and the worker

- `apps/web/src/sketch/fonts.ts` `fontBytes(id)` handles `attachment:<id>`:
  reads `readAttachment(projectId, sha256)` through the platform's project
  store (it needs the open project; pass a resolver from `ProjectPage`).
  Everything else (UI `loadFont`, the Recomputer sending `addFont`, profile
  caches by `fontsStore.version`) works unchanged, because the ID is just a
  string to them.
- **Adding a font:** the Font select (Text panel and selection panel) gets a
  last entry "Add font…" that opens the platform file picker (`.ttf, .otf,
  .woff`). The app reads the bytes, checks size, **parses them with `loadFont`
  first** (a bad file is refused with the parser's message, nothing stored),
  takes the name from the font's family and subfamily names, writes the bytes,
  dispatches `addAttachment`, and selects it. The select lists the design's
  fonts under a separator after the bundled ones.
- A hint under the select when a design font is chosen: "Saved inside this
  design. Only add fonts whose licence allows embedding." (Plain words, no
  legal advice beyond that.)
- Fonts are per design, not per browser: a font added in one design isn't in
  another until added there.

## Slices

1. **Core and storage:** schema, IDs, `FontIdSchema`, commands, project store
   read/write/delete/GC, archive write/read/import with the missing-file
   notice, limits; tests; file format (§4 `attachments`, §6.2-style container
   description of `attachments/`, §7's `font` field).
2. **App, e2e and docs:** `fontBytes` for attachments, "Add font…" in both
   panels, the hint, `e2e/user-fonts.spec.ts` (add a font from a file, a text
   in it, extrude, export `.extrudo`, import it as a new design: the text still
   has its letters; a bad file is refused), CLAUDE.md, CHANGELOG, roadmap,
   this ADR's results.

## Results

Implemented on branch `p4-03b-user-fonts` in the two slices above, all pushed.

### Code map (one line per file group, per slice)

1. **Core and storage** — `packages/core/src/attachments.ts` (`addAttachment`,
   `removeAttachment`, `usedAttachments`, `attachmentHashes`),
   `packages/core/src/ids.ts` (`AttachmentId`), `packages/core/src/schema.ts`
   (`AttachmentSchema`, `doc.attachments`, the strict check),
   `packages/core/src/sketch/schema.ts` (`attachment:<id>` in `FontIdSchema`,
   `attachmentFontId`),
   `packages/storage/src/sha256.ts`, `types.ts` (`writeAttachment`,
   `readAttachment`, `collectAttachments`, the two limits),
   `project-store.ts` (write/read/GC, the archive's bytes, `duplicate`),
   `archive.ts` (`ATTACHMENT_FOLDER`, `readAttachments`, `attachmentNotices`),
   `docs/file-format.md` §2, §4.5 and §7, and their tests.
2. **App, e2e and docs** — `apps/web/src/sketch/fonts.ts`
   (`AttachmentFonts`, `setAttachmentFonts`, `useFontAttachments`,
   `fontBytes`, `textModule`), `apps/web/src/project/ProjectPage.tsx`
   (`useFontAttachments` before the recomputer),
   `apps/web/src/sketch/addFont.ts` (`addFontFile`, `FontPicker`, `FONT_ACCEPT`,
   `FONT_HINT`), `packages/sketch/src/text/index.ts` (`fontName`, a readable
   parse error), `apps/web/src/sketch/panels.tsx` (`FontSelect` in the Text
   panel and in `TextFields`), `apps/web/src/shell/AppShell.tsx` (`fontPicker`),
   `sketch/textDraft.ts` and `tools/text.ts` (the anchor belongs to the draft),
   `e2e/user-fonts.spec.ts`, the unit tests
   (`apps/web/src/sketch/{addFont,fonts}.test.ts`,
   `sketch/tools/text.test.ts`, `packages/sketch/src/text/text.test.ts`) and the
   docs (this section, `docs/02-architecture.md` §6.1, the roadmap tick,
   CHANGELOG and CLAUDE.md).

### Decisions taken while implementing

- **SHA-256 in pure TypeScript** (`packages/storage/src/sha256.ts`) rather than
  `crypto.subtle.digest`: `readArchive` is synchronous (it reads an unzipped
  buffer), and Web Crypto is only there in a *secure* context, which a
  browser CAD may well be served from (`http://192.168.10.5`, say). A test
  checks every result against `crypto.subtle.digest`, so the two must agree.
  Hashing a few megabytes is a moment's work; a 10 MB file is refused anyway.
- **The document check is strict**: a text shaped with `attachment:<id>` that
  the document doesn't carry is refused by `DocumentSchema` ("… is the font of
  attachment "x", which this design doesn't carry"), not a warning at load. A
  design that names a file it doesn't have is broken in a way the user can't
  fix by editing the text, and the same rule catches a hand-edited file.
- **Garbage collection runs where a version changes**: `collectAttachments` is
  called from `saveVersion` and `deleteVersions`, under the version lock, not on
  autosave. An undone add therefore leaves its bytes until the next version save,
  which is the cheapest place that is not on a timer: a directory listing and a
  set of hashes (ADR-0050's lesson about per-autosave work).
- **`duplicate` copies the bytes** (through `saveCopy`, as `importFile` does):
  a copy is a separate project with its own folder, so it needs its own
  attachment files; the *hashes* are shared between a project's document and its
  versions, which is where the "one copy" promise matters.
- **Limits are checked in the store, once** (`writeAttachment`): one file at
  most 10 MB, a design at most 50 MB, and bytes that must hash to the name they
  are stored under. The app shows whatever the store says rather than repeating
  the numbers, so importing an `.extrudo` file, duplicating a project and adding
  a font are all covered by the same message.
- **"Add font…" parses before it stores**: the file's bytes go through
  `fontName` (opentype.js) before a hash, a file or a document entry exists, so
  a file that isn't a readable font leaves nothing behind — and the shaper has
  proved it can shape with what the design will keep. The font's name comes from
  its own family and subfamily names ("Comic Neue Bold"), with a subfamily that
  adds nothing left out; a file with no family name falls back to the file name.
  WOFF2 is refused from its name, before the parser is asked.
- **The same file twice is the same attachment**: the hash finds the record the
  design already has, so the second "Add font…" only selects it.
- **The anchor click belongs to the draft** (`TextDraft.placedAt`): the host
  starts a tool afresh on *any* document change, and adding a font is one, which
  would have thrown away the click that placed a text being typed. Other tools
  lose their points on undo by design; a font added to the design changes
  nothing about the sketch, so the Text tool takes its anchor from the draft
  store instead of the tool instance.
- **The hint is one sentence**, under the select, only while the design's own
  font is chosen: "Saved inside this design. Only add fonts whose licence allows
  embedding." — no legal advice beyond that.

### Still open after this task

- Other attachment kinds (P4-06's canvas images and imported meshes reuse §1
  and §2 with their own media types; the media-type-specific wording of
  `attachmentNotices` and the "WOFF2" refusal then need their own cases), a
  design-wide "Fonts" list with remove, and system fonts as a source for
  "Add font…".

## Rejected

- **Fonts as base64 in the document:** every undo step, autosave and version
  would carry megabytes.
- **Per-browser font library** shared by all designs: designs wouldn't be
  self-contained; a file sent to someone else would lose its fonts.
- **System fonts** (Local Font Access API): Chromium-only, needs a permission
  prompt, and the design still has to carry the bytes; maybe later as a
  source for "Add font…".
- **WOFF2:** needs a Brotli decoder in the page for little gain; convert first.

## Deferred

- Other attachment kinds (canvas images and imported STEP/mesh files of P4-06
  reuse §1 and §2 with new media types); a design-wide "Fonts" list in the
  browser with remove; system fonts as a source.

## Amendment, 2026-12-08: the platform's SHA-256 where a caller is asynchronous

**What changed.** `sha256.ts` gains `sha256HexAsync(bytes)`: Web Crypto's
`crypto.subtle.digest('SHA-256', …)` when `globalThis.crypto?.subtle` exists,
the TypeScript `sha256Hex` otherwise. The asynchronous callers use it:

- `ProjectStore.writeAttachment`'s content check;
- the page callers that hash a file before storing it: `addFontFile`, the model
  import's file pick, the canvas picture pick, `storePluginAttachment`;
- the hashes of whole `.extrudo` files: the linked file's write-back and
  conflict check (`linkedSync.ts`), "Load from disk" (`linkedFolder.ts`), the
  desktop's Save as (`ProjectPage.tsx`) and opening a file (`actions.ts`
  `openExternalFile`);
- the plugin store's install and damaged-file check (`plugins.ts`).

Hashes, file names, documents and archives are unchanged: the two functions
give the same hex.

**This overturns the original reason for the asynchronous writers.** The
decision above called hashing "a moment's work". At ADR-0066's limits (25 MB a
file, 100 MB a design) it is not: the TypeScript hash runs at about 75 MB/s and
holds its thread the whole time. Web Crypto's digest is about four and a half
times faster: in Chrome, 100 MB takes about 0.30 s instead of 1.35 s. In Chrome
it still runs on the page's thread (the call returns only when the digest is
done), so it shortens the pause rather than removing it. In Node, the desktop's
main process, it copies the bytes on the thread (about 56 ms per 100 MB) and
hashes off it.

**Where the original reason still holds.** `readArchive` is synchronous, so it
keeps `sha256Hex`, and so does every synchronous caller (the import readers in
their workers and in the CLI). Web Crypto is still missing on a non-secure
origin, so `sha256Hex` stays as the fallback.

**Rules.**

- **Fallback, never a skipped check:** no `crypto.subtle`, or a `digest` that
  throws or rejects, runs `sha256Hex`. Bytes that don't hash to their name are
  refused with the same message, before anything is written.
- **The bytes hashed are the bytes written:** `writeAttachment` copies the
  caller's bytes with `new Uint8Array(bytes)` when it is called, before its
  first `await`, and hashes, counts against the design's total and writes that
  copy. The plugin store's install does the same when its queued task starts
  (installs run one at a time), before that task's first `await`, not at the
  call. `slice()` would share a Node `Buffer`'s memory.
- **Where state is read relative to the hash:**
  - "Add font…" reads the document after the hash and looks for the same file
    again after storing the bytes. Two adds of one file end with one record.
  - The model import and the canvas picture read the document after the hash,
    but don't look again after the write.
  - `storePluginAttachment` dedupes against the document its caller passes in,
    which was read before the hash.
  - In both of those, a lost race gives a second record naming the same hash,
    so the bytes are still stored once. An overlap needs two picks or plugin
    additions of the same file at the same moment.
  - "Load from disk" hashes before it restores the document, so the link is set
    right after the restore with no `await` in between, before autosave's
    write-back of the restored design.
- **Tests:** `sha256.test.ts` checks the native path against `sha256Hex` and
  that its answer is the one used. `attachment-hash.test.ts` checks the
  refusals under every Web Crypto mode, the copy, the total, and that stored
  files and archives are byte-identical with and without Web Crypto.

**Measured** (the built app in the installed Chrome, on one machine; the
page's long tasks summed from the action until it finished; two runs each,
before and after at comparable load):

| case | before | after |
|---|---|---|
| add a 10 MB font | 303 / 379 ms | 84 / 74 ms |
| add a 25 MB font | 847 / 804 ms | 321 / 198 ms |
| open an `.extrudo` file with 100 MB of attachments | 2922 / 3040 ms | 1995 / 1895 ms |
| first save to a linked folder, 100 MB of attachments | 1701 / 1696 ms | 581 / 615 ms |
| a linked autosave write-back, same design | 1720 / 1640 ms | 584 / 592 ms |
| the hash alone, 100 MB on the page (Save as and opening a file on the desktop) | 1345 / 1348 ms | 301 / 302 ms |

What is left when opening an `.extrudo` file is mostly `readArchive` (unzip
and its synchronous hash: its longest task stays about 1.45 s). The desktop's
Save as and opening a file were not run in the desktop app: the last row is the
hash they call, run on its own in Chrome.
