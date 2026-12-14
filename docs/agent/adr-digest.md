# ADR digest: what each decision means for a change

Moved out of `CLAUDE.md` on 2026-10-12. One paragraph per ADR, in the order the work was done, with the rules a change must keep. The ADRs in `docs/adr/` are the full record; search this file (`grep -n "ADR-0047"`) for the one you touch.

**Status (2026-10-07):** Phase 0 is done (P0-01 to P0-09); Phase 1 is
done (P1-01 to P1-15, v0.1 exit met: benchmark B1 passes end to end in
`e2e/benchmark-b1.spec.ts`). Phase 2 has started: P2-01 (recompute
engine), P2-02 (sketch → kernel), P2-03 (3D selection), P2-04
(topological naming), P2-05 (feature dialogs), P2-06 (extrude), P2-07
(revolve), P2-08 (bodies), P2-09 (sketch on face, Project), P2-10
(primitives), P2-11 (timeline v2), P2-12 (STL, 3MF, STEP export),
P2-13 (measure and inspect), P2-14 (version history), P2-15 (WASM
size and startup, offline precache), P2-16 (file-format spec,
`docs/file-format.md`) and P2-17 (benchmarks B2 and B3 as e2e specs and
fixtures) are done. Phase 3: P3-01 (fillet), P3-02 (chamfer), P3-03
(shell), P3-04 (hole), P3-05 (construction geometry), P3-06 (combine,
move/copy, mirror), P3-07 (patterns, mirrored features), P3-08 (press/pull,
offset face, then split body, scale, draft: both halves), P3-09 (section
analysis), P3-10 (3D-print aids), P3-11 (marking menu, context menus),
P3-12 (onboarding), P3-13 (hardening), P3-14 (benchmarks B4 to B7), P3-15
(public release prep, ADR-0054: done except the owner's release steps),
P3-16 (notification history) and P3-17 (polish, both parts) are done: **Phase 3 is
complete** (version 0.3.0). Phase 5 is **complete**: P5-01 (the public document
API, `packages/api`, its generated reference and the site's `/docs/api/` pages,
ADR-0068), P5-02 (the Script feature, the QuickJS sandbox and the app's editor,
ADR-0070), P5-03 (the headless CLI, `packages/cli` and the `extrudo` command,
ADR-0069), P5-04 (OpenSCAD import, `packages/openscad`, both slices, ADR-0071),
P5-05 (macro recording: the emitter and the app's Record, Stop and Macro dialog,
ADR-0073) and P5-06 (the wall-thickness check, ADR-0072). Phase 4: P4-01 (sweep, loft, coil), P4-02
(modeled threads), P4-03 (sketch text, bundled fonts), P4-03b (user fonts
as attachments), P4-04 (emboss, deboss), P4-05 (control-point splines,
conics), P4-07 (customizer, configurations), P4-08 (print tolerance,
slicer hand-off), P4-09 (timeline groups, linked folders) and P4-10 (rib/web,
variable-radius fillet) are done; P4-11
(benchmarks B8–B10) is **done** on 2026-10-04 — B9 (the threaded bottle cap and
thread adapter), B8 (the name tag) and B10 (the cable chain link) — and P4-06
(import: drawings into a sketch, STEP as a base body, mesh bodies with
manifold-3d booleans, canvas images) is **done** on 2026-10-05, all five slices
(ADR-0066). **Phase 4 is therefore complete apart from P4-12's backlog**, of
which the hardening (ADR-0067), Print Info's walls/infill/cost, fillet and
chamfer depth, the pattern skip list and handles, primitives placement and the
**construction backlog (ADR-0040's amendment, 2026-10-06)** and **Project's
backlog** (silhouettes of every surface, vertices and bodies, Intersect, Include:
ADR-0031's amendment, 2026-10-06) are done. Phase 6: P6-01 (the Electron
desktop app, four slices and the Homebrew cask, ADR-0075), P6-02 (the slicer
launch), P6-03 (the plugin API, four slices, ADR-0077) and P6-07 (auto-project,
ADR-0074) and P6-06 (the docs site, tutorials and examples, ADR-0080; done
2026-10-09) and P6-05 (components and as-built joints, ADR-0081; done
2026-10-11) are done; P6-04 (i18n) is deferred (owner, 2026-10-11: English only for now).
ADR-0001 chose
our own trimmed libcascade build with a small C++ facade that owns OCCT memory
(`docs/adr/0001-geometry-kernel.md`); P0-09 built it in `packages/kernel`
(facade, TS `Kernel`, worker, `KernelClient` with crash restart, memory test,
debug page at `#/debug/kernel`). The `delete()` leak behind the facade
(taucad/opencascade.js#40) is fixed in libcascade 3.1.0, and we build with
toolchain 3.1.0 since 2026-10-16 (ADR-0001's addendum of that day): `delete()`
frees for real, so never delete a handle OCCT still references. The facade
stays the only binding (ADR-0037); the only OCCT `delete()` in
`packages/kernel/src` is the facade's own in `Kernel.dispose()`, after
`releaseAll()`. `pnpm wasm` (`scripts/wasm-release.mjs`) unpacks a release only when its tarball has the SHA-256 pinned for its exact tag in `scripts/wasm-pins.json` (`pinFor`, `checkDigest`; no pin or another tag refuses; amendment 2026-11-15), and `ensure` rehashes `dist/` against `dist/.sha256` and refuses a changed file. A change to a build's inputs needs its pin committed: after CI publishes, `pnpm wasm:pin` (never hand-edit a digest; `pin` refuses to re-pin a tag with other bytes). `publish` writes the pin; `dist/.inputs-hash` and `dist/.sha256` are never packed. ADR-0002 chose planegcs from our own WASM build, one solver system per independent sketch component
(`docs/adr/0002-sketch-solver.md`). ADR-0003 (P0-06) set the document model in
`packages/core`: strict zod schema, migrations on raw JSON, deterministic
commands with Immer patches, nested undo transactions, vanilla Zustand stores. **Amendment of 2026-11-23 (ID length):** every ID schema in `ids.ts` (one shared `id`) takes at most `MAX_ID_LENGTH` = 1,000 characters, field or record key, and `FeatureIdSchema` at most `MAX_FEATURE_ID_LENGTH` = 980 (`BODY_ID_ROOM` = 20 left for `<feature>:<n>` body IDs, which `nameBodies` stores); `loadDocument` refuses a longer one with `ID_TOO_LONG_TEXT` (code `invalid`, also for a newer format version), found through nested issues (`longId`: a record key's `invalid_key`, a union's branches). Every feature ID the engine runs is held to 980 when it runs, never at reopen: `checkedGenerated` (kernel) the whole `<owner>.<id>` of a script's or plugin's feature, `insertedFeatures` and `insertDesignPayload` an inserted design's `<insert>.<id>` (a copied body key past 1,000 under the insert is left out). An ID the app derives and stores must fit `MAX_ID_LENGTH`: leave room in what it is made from. In `packages/api` every ID a call takes or the factory makes goes through `checkedId` (`ids.ts`; `Design.#id`, the sheet context's `ids(kind, chosen)`, `#bodyIdOf`): `ApiError` before dispatch, its path the argument (`id`, `body`, `bodies`, `rows`); `add` refuses an inserted design past the limit through `longInsertedId` (path `design`); a new ID site uses them. Keep generated IDs far under it (now under 100); `GeomRef.id` (names) has no such limit.
ADR-0004 (P0-07) set the expression language: Pratt parser in
`packages/core/src/expr/`, length/angle dimensions, plain numbers take the
context unit, parameter graph with cycle paths; `<ExpressionInput>` and the
Parameters dialog live in `apps/web/src/parameters/`. **Amendment of 2026-11-15
(limits):** `parse` refuses a source over `MAX_EXPRESSION_LENGTH` (10,000) before
reading it and a call over `MAX_CALL_ARGUMENTS` (1,000) values; a parameter whose chain
through others is over `MAX_PARAMETER_DEPTH` (10,000 levels, the summed `heightOf`) is an
error, exact and order-independent (`chains`). These and `MAX_DEPTH` are `ExprError`s with
code `limit`. `evaluateParameters` parses everything first, then runs the depth-first walk
on its own stack of nodes (`operands`/`combine`): each node once, results as the recursive
walk's; keep it so (no recursion through parameters, no restart). A cycle lists its path up
to 20 members and 500 characters of names, then counts them. "Did you mean" is banded and
spends at most `SUGGESTION_CELLS` (a unit per name looked at and per cell) for the
document, and again for each `evaluate()` call; `Scope.has` answers "is it a parameter".
Never spread a node's children into a call. The f3d import keeps the value of only the
parameter past a limit, with its own error (`pastLimit`; `keptValues` in `map.ts`, one walk
with `heightOf` and `PARAMETER_DEPTH_MESSAGE`, no evaluation per cut); the FreeCAD import
reads `code === 'limit'` and settles only the parameter past a limit in its round. Since
2026-11-18 `dependents` walks `usersByName`, made once per evaluation on the first question:
users in document order and names no parameter has included, so answers and their order stay
as they were. Since 2026-11-19 `evaluateRange` doesn't ask `dependents`: `reaches` walks up from
each name the range uses through `refs` and stops at the parameter, with one `passed` set per
range (a name passed without reaching it can't reach it later); keep the refusal of the first
name in reference order, message and span as before. No production code calls `dependents` or
`featuresAffectedBy` (public API, kept); the recompute engine keys features by their inputs'
values (ADR-0024), it never asks either. ADR-0007 (P0-04) set the
design system (`apps/web/src/design-system/`: tokens → Tailwind v4, Radix
wrappers, icon pipeline) and the shell (`apps/web/src/shell/`), which opens a
sample document in memory until storage exists. ADR-0008 (P0-05) set the
viewport (`apps/web/src/viewport/`): Z-up world in mm, our own camera
controller (target + quaternion + size, both projections), mouse presets (Spindle the
default, Crank, Glide, Blender, Slicer, Trackpad; Shift swaps orbit and pan in Spindle and Crank; in
the app menu's Mouse controls ▸ since R3-03/R3-04, ADR-0008's amendment) as
tables, shader grid, CSS 3D ViewCube, a viewport store with display settings
as preferences. **Named views (ADR-0008's amendment, 2026-10-10)** save and
restore the camera: core's `saveView`/`updateView`/`removeView` commands over
`doc.views` (a view camera is `projection`/`position`/`target`/`up`, plus
`size` for orthographic only; the conversion is `viewport/namedView.ts`), the
nav bar's Named views menu and the browser's rows restore, update, rename and
delete (one undo step; restoring is view state, never a command); a view may
keep a section (ADR-0045's amendment of 2026-11-06). **Orbit and zoom about the surface
under the pointer (ADR-0008's amendment, 2026-12-13):** `orbit(view, yaw, pitch, pivot?)`
swings the target around the pivot (the pivot keeps its screen place and depth) and
`zoomAt(…, anchor?)` scales the target's offset from the anchor. A zoom's anchor is the body
surface under the pointer (the store's `surfaceAt` hook, `surfacePoint` in `selection/pick.ts`:
BVH ray on the drawn bodies, a section's kept faces and its cap; faces count in wireframe),
taken at every wheel event; over empty space the target plane, never the pivot, and while a
sketch is open always the target plane (`surfaceAt` answers nothing: the sketch's plane is
what is worked on, `gridStep` follows the size, and e2e maps sketch millimetres through
it). An orbit's
pivot is the `pivotAt` hook (`orbitPivot`), taken once at the press: the surface under the
pointer, else the surface on the view's middle line (where the target shows), else that
line's point nearest the centre of the bodies' box; without bodies the target, so a blank or
sketch-only design is unchanged. The ViewCube's drag and the 3D mouse keep the target; never
move the target to the pivot at the press (the view would jump). A new orbit or zoom gesture
takes its pivot the same way. ADR-0009 (P0-08) set storage (`packages/storage`):
`ProjectStore` over an IndexedDB index and OPFS files, `.extrudo` zips through
core's migrations; in the web app, an async `webPlatform()` with projects,
persistent storage and file download/pick, autosave (`project/autosave.ts`;
unsaved edits get a synchronous rescue copy on `pagehide`, recovered at
startup: `platform/rescue.ts`),
routes `#/` (home screen, `home/`) and `#/p/<id>` (`project/ProjectPage.tsx`).
ADR-0010 (P1-01) set the sketch data model in `packages/core/src/sketch/`:
the plane is a `ref` input, `SketchData` holds points, lines, circles and
arcs (each point owned by at most one curve; coincident constraints join
them) plus every constraint and dimension type, as records keyed by ID;
origin plane frames match the ViewCube. Sketch mode (`apps/web/src/sketch/`)
is session state plus one undo transaction; the viewport draws sketches,
makes the origin planes pickable and puts the grid on the sketch plane.
**Amendment 2026-11-06:** the transaction is tagged (`beginTransaction('Edit sketch',
{ reopen: id })`), its committed step keeps the entries (`HistoryEntry.session`; `#join`
keeps them adding up), and the shell's Undo while that step is the latest calls
`reopenSketch` (reopen, enter, look at) instead of reverting it; the agent's undo and the
timeline revert still revert whole steps.
ADR-0011 (P1-03) built the solver adapter in `packages/sketch/src/solver/`:
`SketchSolver.solve(sketch, values)` maps every type to planegcs, treats
fixed geometry as constants, keeps one system per component and solves only
what changed; `beginDrag`/`drag`/`endDrag`; `check()` test-solves a new
constraint. Our planegcs WASM (`packages/sketch/planegcs/`) builds in CI per
input hash like OCCT. A closed gear outline drags at ~1 s per step (risk
register). ADR-0012 (P1-02) set the tool framework: `infer()` in
`@extrudo/sketch/inference` (import that entry in the app, not the main one,
or planegcs's glue lands in the main chunk) with auto-constraints that
`check()` vets before `addToSketch` commits them with solved positions;
tools are plain state machines (`apps/web/src/sketch/tools/`) driven by a
host store; picking uses `viewRay`/`rayPlane` in `viewport/camera.ts`; an
SVG overlay draws preview, guides, snap glyphs and the heads-up box. The
Line tool (`L`) is the reference tool. ADR-0013 (P1-04) added rectangles,
circles, arcs (one tool ID per mode; variants in the Create menu), points,
the Line tool's tangent-arc drag (tools opt into drags with `dragStart`),
shared builders in `sketch/tools/build.ts`, and the construction toggle
(`X`, host state, resets when the sketch closes). ADR-0014 (P1-05) added
polygons and slots (lines, arcs, construction circles/centerlines), and two
entity types: `ellipse` (center, major and minor points; the solver maps it
with a solver-only focus and ordinary constraints) and fit-point `spline`
(points only; `fitSpline` in `core/src/sketch/curves.ts` interpolates the
B-spline). The drawing tools and the overlay are a lazy chunk loaded when a
project opens; `sketch/tools/ids.ts` lists the tool IDs for the shell.
ADR-0015 (P1-06) added the 13 constraint tools (`sketch/tools/constrain.ts`,
tools with `picks: true` that pick entities via `ToolContext.pick`); the host
test-solves a user's constraint (`SketchEdit.verify`) and refuses a redundant,
conflicting or curve-collapsing one; glyphs (`tools/glyphs.ts` placement,
`ConstraintGlyphs.tsx` buttons over the view, `data-view-passthrough` lets
navigation through) select into the session as kind `constraint`, and Delete
runs `removeFromSketch`. ADR-0016 (P1-07) added the Dimension tool
(`sketch/tools/dimension.ts`, a picking tool), labels and the in-place
editor (`tools/DimensionLabels.tsx`, layout in `tools/dimensionLayout.ts`),
measuring and anchors in `core/src/sketch/dimensions.ts`; named driving
dimensions are model parameters (owner type `dimension`,
`evaluation.dimensions` feeds the solver). **Anything that changes a
dimension's value or a parameter goes through `ToolHost.apply`**, which
re-solves the affected sketches in the same undo step. ADR-0017 (P1-08)
added constraint status: our planegcs patch exposes the diagnosis's
dependent parameters (`get_dependent_params`), the solver reports which
entities can still move (`ComponentReport.free`), `sketchStatus` (pure, in
the inference entry) makes each entity free/fixed/conflict, and the host
keeps `status` for the open sketch; the viewport draws three colour layers,
the palette counts DOF, and a new over-constraining dimension waits for
`OverConstrainedDialog` (`overConstrained`, `resolveOverConstrained`).
ADR-0018 (P1-09) added selection: with no tool running the host picks
(hover → session `hover`, click/Shift-click, kind `sketchEntity`), a drag
on geometry moves it or the selection (solver `beginDrag(ids)`/`dragBy`,
steps stored in a nested `Move` transaction; Esc → `cancelMove`), and a
drag nobody takes is a window/crossing box (`onDragStart` returns whether
it is taken; `SketchBox`, `boxSelect`). `removeFromSketch` takes entities
and cleans up (`entityRemoval`); `SelectionPanel` (bottom-left of the
view) edits X/Y (`moveTo`), radius (`setRadius`) and construction.
ADR-0019 (P1-10) added the modify tools: pure operations in
`@extrudo/sketch/modify` (trim/break/extend split a curve into pieces of
its parameter, the first keeping its ID; fillet/chamfer leave a virtual
sharp point that inherits the corner's constraints and dimensions; offset
works on joined chains; copies and patterns bring their constraints and
dimensions; mirror adds symmetric constraints; scale re-expresses
dimensions) return a `SketchChange` that core's `modifySketch` applies as
one named undo step. A tool's `SketchEdit` can now carry `update`,
`replace`, `remove`, `exprs`, `links` (a new dimension's expression is
another new one's parameter), `auto` dimensions, `hold`, `move` (Move
drags with the solver), `label` and `error`. Tools in
`sketch/tools/split.ts`, `corner.ts`, `offset.ts`, `transform.ts`.
ADR-0020 (P1-11) added profile detection: `detectProfiles` in
`@extrudo/sketch/profiles` (pure; import it like `/inference`) cuts exact
lines/arcs/circles and ellipse/spline polylines where they cross, touch or
end on each other (0.1 µm vertex tolerance), traces faces with half-edges
and nests groups as holes; region IDs hash the boundary's (curve,
direction) set. The app caches per `SketchData` (`sketch/profiles.ts`),
shades them (`--x-profile-fill`, palette "Show profiles"), and with no
tool the host hovers/selects a profile where no entity is (kind
`profile`, ID `profileRefId(sketch, region)`); the properties panel shows
the area. **Its amendment (2026-11-10), the pair search:** from 32 segments `cutSegments` takes its pairs from `nearPairsWithin` (`profiles/pairs.ts`, a grid sized by the median box); **the output must stay bit for bit** (IDs are stored): the grid may only leave out pairs whose boxes are apart (its boxes widened 2 × `PROFILE_TOLERANCE`, then the same `overlap` and `cutPair`), pairs come in the all-pairs order (`i`, then `j`), a non-finite box falls back to every pair (replaced 2026-11-15: NaN boxes stay out of the grid, others are refused), the hole search skips a region only outside its polygon's box (y exact, x by a margin, NaN never), no spreads of segment lists; `pairs.test.ts` checks against `detectProfilesAllPairs`. **Its amendment (2026-11-15), the crossing limit:** `cutPair` counts cuts inside curves (a crossing 2, an end on a curve 1, ends meeting 0) and throws `ProfilesRefusedError` past `MAX_PROFILE_CUTS` = 20,000 (about 10,000 crossings), checked after every pair; one constant for the app and the kernel: the kernel's sketch feature detects **before** `planarFaces` and on a refusal makes no faces (warning = the error's message, `profilesRefused`, curves/points/lines kept), features on its profiles fail with `TOO_MANY_CROSSINGS_TO_PICK`; the app's `sketchProfiles` gives none and `sketchProfilesProblem` feeds the palette's line under the DOF counter; the API throws `ApiError` (cause the error), importers return their reason (`profilesRefusal`); under the limit the output must stay bit for bit (`limit.test.ts` digests); never a time or memory budget; `ProfilesRefusedError` has a `reason` (`crossings` | `size`; `profilesRefusal` unwraps an `ApiError`): all pushed cuts are counted too, refused past `MAX_PROFILE_CUTS` + `PROFILE_CUTS_PER_SEGMENT` (8) × segments; a segment box past `MAX_PROFILE_COORDINATE` (10⁹ mm, infinite too) is refused before any pair (`TOO_LARGE_COORDINATES`, features `TOO_LARGE_TO_PICK`, kernel output `profilesRefused` holds the feature message); NaN boxes stay out of the grid (never switch it off), non-finite vertices never scan cells, `inside` fails closed. **Its second amendment (2026-11-15), work linear and bounded:** a text's polylines are sampled once per detection (`TextLines`, shared by its segments and its ink), its ink rings prepared once (`windingRings`, `windingNumberOf` skips rings by box: rows exact, sideways by 1e-9 × coordinates); `nearPairsWithin` keys cells by column and row (`Cells`; never cap the grid's side by the extent) and puts each box at the level `(a, b)` that fits it in ≤ 4 cells per axis (`levelsOf`; a box ≤ 1/8 of that goes to a finer level, the same on both axes, no finer than 2⁵⁰ cells over the extent; a wide low box is also kept at `(a, b')` for each higher height `b'` of the narrower levels; each box looks only in the levels that can hold a partner), **still yielding all non-apart pairs in all-pairs order**, and **charges all its own work** (cells made and looked up, boxes looked at, look lists, kept boxes counted before any is kept) to `stats.tests` against `PairSearchBudget`, which detection sets to `MAX_PROFILE_TESTS` with the pairs' tests; the hole search asks `BoxesAt` (from 4,096 outline × region pairs) and tests the candidates in ascending order with the old rules; `detect` counts `Work` and refuses with reason `curves` (`TOO_MANY_CURVES`, features `TOO_MANY_CURVES_TO_PICK`, importers "too many curves") past `MAX_PROFILE_SEGMENTS` 200,000 or `MAX_PROFILE_POINTS` 2,000,000 (counted curve by curve, before pairs; an ellipse, spline or text is charged its polyline's pieces **before the polyline is made**: `splineSampling` + `splinePolylinePieces`, a text's placed curves) or `MAX_PROFILE_TESTS` 10,000,000 (pairs passing `overlap` in `cutPair`, plus the hole search's regions and polygon points); a new reason needs every caller (palette, kernel warning and `profilesRefused`, API, emitter, agent, f3d, fcstd); `detectProfilesWork` exposes the counts for tests and censuses. **Its amendment (2026-11-16), remembered per sketch:** `detectProfiles` keeps the regions of **data frozen all the way through only** (`canRemember`: `Object.isFrozen(data)` first, so the kernel's parsed inputs, builders and literals pay one check, are detected every time and pin nothing; the engine keeps 256 results, each holding its sketch) (profiles, loops, edges and their lists frozen, **never the polygons or points**: frozen number arrays slow V8's readers of all arrays, 8× in `insidePolygon`; every call gets its own list) or refusal reason in a `WeakMap` (a hit throws a new `ProfilesRefusedError` of the same reason; other errors are not kept); sketches with a non-construction text are detected every time (fonts load later); `detectProfilesWork`/`detectProfilesAllPairs` never use it; **never remember unfrozen data, never key by `data.entities` alone** (builders' maps grow under it), and never write into a returned profile or its points. **Its amendment (2026-11-19), fills:** `viewport/profileFills.ts` builds a region list's triangles once in sketch coordinates (`profileFill`), `SketchFill.tsx` draws them in one mesh: **the frame only sets the matrix and hover and selection only set draw groups; nothing but a new region list may build triangles**; a fill never takes more than `MAX_FILL_GROUPS` (32) groups (`fillLayout` writes a vertex order past that, one pass per selection change; `fillGroups` cuts the hovered region out without passing over the regions); never keep built fills in a cache keyed by the list (the undo history keeps old lists alive), keep `SketchFill` outside the fonts' key, and `sketchProfiles` hands back the same list when new fonts change nothing. `MAX_FILL_WORK` (one sketch) and `MAX_DESIGN_FILL_WORK` bound the time to build what is built on the UI thread (since ADR-0154 the open sketch and the fallback; the vertex budget became ADR-0154's `MAX_REGION_BYTES`); `fillCost` must never be under what `profileFill` builds and `fillWork` must be known before building; a sketch whose fill failed to build (`noteUnbuiltFill`) goes without; outlines of marked regions are bounded by `MAX_OUTLINE_POINTS` segments. ADR-0021 (P1-12) added the timeline and browser menus
(`shell/featureActions.ts` shared by both, `FeatureMenu.tsx`, design
system `ContextMenu`): rename (F2, popover on a chip, field in a row),
optional `Feature.visible` (`setFeatureVisibility`, one undo step per eye
or folder eye), suppress, delete (refused while another feature refers to
it or an outside expression uses its named dimensions; suppress/delete
wait until an open sketch is finished), and hover (session hover kind
`feature` draws the sketch in the accent). ADR-0022 (P1-13) added export:
`@extrudo/io` (MIT, no internal deps) has a neutral 2D `Drawing` (layers,
contours of exact lines, arcs, elliptical arcs, Béziers; mm, y up) and
`writeSvg` (mm width/height, bbox viewBox, y negated) / `writeDxf` (R12;
ellipses and splines flattened, fill layers as closed bulge polylines);
`@extrudo/sketch/export` (pure; `sketch → core, io`) builds drawings of a
sketch's curves or profiles, splines as Bézier pieces. The app's
`sketch/ExportSketchDialog.tsx` opens from the Sketch tab's Export tile
and a sketch's feature menu (`FeatureActions.exportSketch`). ADR-0023 (P1-14)
added commands: **keys are declared only in `commands/keymap.ts`**
(`DEFAULT_KEYMAP`, `keysFor`; tool IDs are command IDs; toolbar and menus
read it); `shell/commands.tsx` `buildCommands(ctx)` lists the commands
offered in the current mode (shown tabs' tools, edit, view, panels, file,
theme) and drives the shortcuts and **one search** (ADR-0023's amendment,
UI review 3 R3-05: `shell/CommandSearch.tsx` on the design system's
`FloatingDialog`, opened centred by Ctrl+K (`search`), at the pointer by S
(`searchAtPointer`) or dropped from the top bar's Search button; fuzzy scorer
in `commands/search.ts`; pins in the `toolbox.pins` preference, at most ten
shown, `shell/searchPins.ts`). A new command goes in `buildCommands`. **Chords** (ADR-0023's
amendment, 2026-10-18): a keymap entry may be two combos, `'K H'`; the 13 constraints are
K plus a letter. `commands/shortcuts.ts` `matchChord` (pure) and `useShortcuts` (returns
the pending prefix): Escape or any other key cancels and is swallowed, bare modifiers
are ignored, blur / pointerdown / the chord no longer offered also end it, no timeout;
`shell/ChordHint.tsx` (`data-chord-hint`) lists the second keys from the offered
commands. A chord runs the tile's command (a pick tool; tiles ignore a preselection).
Rules: a chord's prefix may not be a single key offered in the same mode
(`commands.test.ts`); `menuModel` gives chords no native accelerator; labels go through
`shortcutLabel`, which maps each part. ADR-0024 (P2-01) added
the recompute engine (`packages/kernel/src/recompute/engine.ts`): a
feature is a `KernelFeatureDefinition` (core's definition + `evaluate` +
`bodyAccess`) registered in `kernelFeatures()` (`src/features/`; the
sketch evaluator only checks its plane until P2-02); its result is cached
under a hash of type, ID, inputs, expression values, referenced features'
keys (`<feature>/…` ref IDs) and, unless `bodyAccess` is `none`, the body
set before it. Shapes in the cache are reference-counted; **an evaluator
must release every shape it doesn't return** (`kernel.scope()`,
`ShapeScope.keep`); the engine checks the live shape count per evaluation
(`strictLeaks` in tests). A newer request cancels a running one at the
yield before each evaluation; `preview` walks a trial timeline. On the UI
thread `Recomputer` (`src/recomputer.ts`, started by `useRecompute` in
`project/ProjectPage.tsx`) owns the kernel client, fills the model store,
and marks a feature that crashed the kernel as an error until it changes. **Amendment 2026-11-24, unchanged bodies keep their mesh objects:** a version changes with the making entry's key, which takes in every body-writing feature before it, so an edit of an early feature sends every later body again; `Recomputer.#kept` hands out the held mesh for a body when `sameMesh` (`mesh.ts`) says the new one is the same in every field (typed arrays bit for bit, names element by element, unknown fields make them different); **never compare positions alone, and a new `BodyMesh` field must be one `sameMesh` compares**; previews don't compare (unchanged preview bodies already come back by version; while an existing feature is edited the view shows only the bodies before it); no worker protocol change; `mesh-same.test.ts`, `recomputer-keep.test.ts`. **Amendment 2026-11-24, `add` access:** `BodyAccess` `add` (only adds bodies, reads none): the engine hands the evaluator `NoBodies` (empty; a `get`/`has`/`size`, `names` or `resolve` is noticed, the result dropped and the feature evaluated as `write`, its key remembered in `#readsBodies`, which `clear()` empties and which holds at most `maxEntries` keys, least recently used first; a `write` result found there is a cache hit, counted as reused; an iteration is not noticed), keys it with `'add'`, appends its bodies (`mergeBodies(bodies, ∅, out)`) and chains `bodiesKey = hash('add', bodiesKey, key)`; treated as `write` in an isolated expansion and when a body with its own ID prefix exists (reached by IDs like `ex0:a` before `ex0`); the extrude answers `add` (`addsOnly`) for New Body, no picked bodies, distance extents, sketch profiles/text only; **never answer `add` for a feature that joins/cuts/intersects/patterns/splits/moves bodies, finds bodies it touches or goes through, resolves a reference among bodies, is placed on a body's face, names bodies from earlier ones, or makes body IDs outside its own `<feature>:` prefix**; an `add` entry's output holds only its new bodies (nothing but the engine reads outputs' `bodies`); versions of `add` bodies no longer change with unrelated earlier edits (readers compare one body's version); results equal a cleared engine's only while no box a feature reads depends on meshing (ADR-0035's amendment of 2026-11-24: cached `add` bodies are meshed, a later "through all" measures them); fuse, cut, common and the distance check gave the same results over operands meshed coarse, fine or not at all for the three curved bodies tested (a torus, a body with a B-spline face, a filleted box with a hole; `meshed-operands.test.ts`), not shown for others; a cut keeps untouched faces' triangulations, so **nothing but the view's meshing at the view's tessellation may leave a triangulation on a cached body**; the cached torus/loft difference (a boolean raised its tool's tolerance in place) is settled by ADR-0035's 2026-11-25 amendment, and the curved design is in the differential set; proof `recompute/add-access.test.ts` (seeded differential vs a cleared engine with every predicate term edited both ways, "through all" and "to object" included, and the edited extrude computing; cases by name: through all over cached bodies, two-profile `add`, the own-prefix check; three negative controls, step 0 clean only for the two that need a stale cache; exact counters); add an edit kind there for any new term of `addsOnly`. **2026-11-25, more features answer `add`:** box, cylinder, sphere, torus and the coil (`placedAddsOnly`: New Body, no picked bodies, placed on a plane), the revolve (`revolveAddsOnly`: also extent `angle` only, since `sweepToObject` iterates every body unnoticed even for a plane, the axis `axis`/`sketchEntity`, profiles `profile`/text), the sweep (profiles `profile`, path `sketchEntity` only), the loft (sections `profile`/`point`/`sketchEntity`) and the import always (no reference input); `splitSolids` collects the IDs before it by iterating (`earlier`), so **a helper an `add` feature reaches must not look bodies up (`has`/`get`/`size`) when the answer under `write` is fixed**; an edit before an import no longer runs its `prepare`/`evaluate` (no file read, parse or compile); proof `recompute/add-access-features.test.ts` (a differential per feature with every predicate term edited both ways and back, the generic edits, no fall-back, counters, the import's file read), shared helpers in `recompute/add-access-test-support.ts`; thread, emboss, rib, hole and mesh to solid never answer `add` (they resolve, look up or iterate bodies); add an edit kind for any new predicate term. **2026-11-25, `view` access:** `BodyAccess` `view` (reads and changes only the bodies its references name): `#viewOf` gives the bodies a `body` ref names and every body whose naming table holds a face/edge/vertex ref's **exact** name, in walk order, else `write` (no such ref, another kind, a ref no body has by that exact name, any body before it without a naming table, a view body without a version, an isolated expansion, a key in `#readsBodies`, an `OutsideError` with `retry: 'bodies'`); the evaluator gets a `BodyView` (`get`/`has` outside it, `size`, `names` of another body and a reference resolved other than by its exact name are noticed → dropped, `write`, remembered; iterating and a `delete` of a body outside the view from the evaluator's copy are not); key = the view's `[id, version]` pairs; result merged in place (`mergeInPlace`), checked by `fitsView` (else dropped → `write`, remembered), `bodiesKey = hashOf('view', bodiesKey, key)`; `stats.viewed`; the fillet and the chamfer answer `view` always; **answer `view` only for an evaluator that resolves nothing but its own refs, looks up only the bodies they resolved in, iterates only to copy its input map, and returns a copy of `ctx.bodies` changed by `set` and `delete` alone, never putting back an ID it deleted and deleting no body it didn't name**; `#viewOf` must take **every** body with an exact match (twins: `closest` decides among them; the fall-back can't notice a missing twin); "cached equals cleared" holds for versions too except after an `OutsideError` `retry: 'bodies'` whose cause went away (remembered `write` vs a cleared engine's view: same content, other versions and later keys) (audit table in ADR-0024); the view is exact because `resolveRef` returns from the exact matches whenever there is one (`naming/resolve.ts:116`); proof `recompute/view-access.test.ts` (seeded differential with versions and `measure` boxes, every term both ways, twins, `view` = `write`, reads outside caught, counters, four negative controls). **2026-11-26, more `view` features:** the shell, draft, offset faces, remove faces and thread answer `view`; a `view` result must not replace a body outside the view (runs as `write`, remembered), and a `plane`, `axis`, `point`, `sketchEntity` or `profile` reference takes no part in the view (`PASSED_OVER`: origin or construction ones, a sketch's line or profile: no body read, the feature's key is upstream). **A new `view` feature must show:** an audit with file:line of every `ctx.bodies` read (look-up, iteration, `size`, deletion), every reference (top-level `ref` inputs only, none computed), every body-wide search (`touchingBodies` must not run) and every read of other bodies; a result that is `new Map(ctx.bodies)` changed by `set`/`delete` of view bodies, never deleting an ID and setting it again (the order check catches that only when a later view body follows); a seeded differential (`recompute/view-access-features-test-support.ts`: `proveDesigns`, every rule term both ways, a cleared and an all-`write` engine at every step, a body outside the view that a body-wide search would reach), exact counters (`countEdits`), and each opt-in line failing a named test when taken out; one test file per feature (`recompute/view-access-<feature>.test.ts`). **2026-11-26, picked-body features:** Move and Scale, Mirror of bodies (copy and join included), Remove and Combine answer `view`; mirrors and patterns of features stay `write` (they replay tools on what they meet). **2026-11-27, new bodies in a `view` result:** patterns of bodies (`bodiesAccess`, `pattern.ts`) and Split Body answer `view` too; the rule is the engine's, so every `view` feature whose result splits keeps its view (a Combine of any operation, a thread whose cut splits its body); a `view` result may hold new bodies when (`fitsView`, `placedAsWrite`, `mergeInPlace`, `engine.ts`): no body has the feature's own prefix `<feature>:` (`hasOwnBodies`; else `write` at once), so its fresh IDs are the ones `write` picks; no ID of a body outside the view, the view's bodies in its order, no new body before the first view body; a new ID that a view body follows goes right after the view body before it (a `splitSolids` piece), new IDs after the last view body whose `origins` entry is that body right after it, the rest at the end (a `set`); **a mesh piece of the last view body with a body outside the view after it runs as `write` for that walk only** (Split Body's mesh side has an origin but a `set` place, and the result can't tell it from a `splitSolids` mesh piece, which falls back too): `placedAsWrite` depends on the bodies outside the view, so its failure keeps the view entry and is **never put into `#readsBodies`** (else the feature stays `write` after the outside body goes, and its versions differ from a cleared engine's); only failures that depend on the result alone (`fitsView`, a read noticed, `retry: 'bodies'`) are remembered; versions as for any body (the key holds the view's versions and the inputs). **Rules for evaluators:** only `splitSolids` may write an `origins` entry for a B-rep piece and place a new body anywhere but the end; a new evaluator path that places a new body after its source must go through `splitSolids`, or the merge puts it at the end; fresh IDs must be `<feature>:<n>` picked among the evaluator's own map or count, never by a look-up of all bodies; never put back an ID after its `delete`. Proof `recompute/view-access-new-bodies.test.ts` (copies, patterns, joined patterns with the join toggled, splits and Combine cuts with the operation cycled, among bodies outside the view, seeded; every placement, with the designs that tell each placement rule apart named in its header; the order a later cut reads; a mesh split's fall-back over three steps; the own-prefix check; counters); a new placement rule needs a design where its two candidate places differ. **2026-11-27, `read` features keyed by the bodies their references name:** the engine applies `#viewOf` to `read` as to `view` (`engine.ts`, where `looked` is set): a sketch on a face or with projections, construction planes, axes and points on faces, edges or vertices, and a canvas on a face key their view's versions and see a `BodyView`; a sketch's projections are references for the view (`sketchData` inputs, as `featureDependencies` takes them; a whole-sketch `feature` projection gives no view); no view, a look-up outside it, a non-exact `resolve` or `retry: 'bodies'` → keyed by every body before it (remembered); a `read` result has no bodies, so `bodiesKey` doesn't move and the merge rules don't apply; **answer `read` only for an evaluator that reads bodies through its references alone** (no iteration, `size` or look-up by an ID no reference states; nothing computed from other bodies); a `write` feature after a `read` one is still keyed by every body; `allWrite` (`add-access-test-support.ts`) turns `read` into `write` too, so every differential compares with `read` keyed by every body; proof `recompute/view-access-read.test.ts` (sketch-on-face and construction designs with edits of the face's box and of boxes before, between and after, the sketch, a projection added and removed; chain counters; never-stale cases: the face's box changed keeping the face's name, a projected edge's box, the body replaced by a same-ID body; a related-name face); a new `read` feature needs its audit and a design there. **2026-11-27, operations keyed by the bodies they change:** an extrude that cuts or intersects picked bodies by a distance or through them answers `view` (`cutsPicked`, `extrude.ts`); one with automatic participants that joins, cuts or intersects by distances with sketch or face profiles answers `touch` (`touches`; `BodyAccess` `touch`): the engine keeps its tool by the tool key (`keyOf(hashOf('touch', …))`: its inputs and upstream outputs and, by rule R below, the versions of the bodies it is built on) in `#touched` (bounded by `maxEntries`, the kept entry must still be the cache's under its key, answers per body **version**, cleared past `8 × bodies + 256`), asks `touchingBodies` again only of bodies whose version it hasn't asked this tool (`#touching`; **the feature is reported (`onFeature`) before the ask**, and **a failed ask drops the tool** so the feature is evaluated with every body and fails as a cleared engine's would; no `touch` key while any body before it has no version), and takes the touched bodies in walk order, with the bodies its references name, as the view (key, `BodyView`, `mergeInPlace`, every `view` rule); with no tool kept it evaluates with every body and keys and cuts down the result by `output.touched` (`operate` sets it when it asked every body) through `#evaluate`'s `rekey`, as a cleared engine does; an empty view takes new bodies at the end (`fitsView`); **answer `touch` only for inputs whose tool reads no body, or reads bodies only through its face, edge or vertex references and `ctx.reach`** (rule B below; `to-object` sizes its target from every body itself: `write`), **and whose evaluation reads other bodies only through `touchingBodies`**; **the touch test must not decide anything from a view that a full walk would decide differently**; a picked join is `touch` too, its picked bodies added to the view (`#named`: every `body` reference; one missing keeps today's key), `operate` setting `touched` for it (also when it touches none of them); **every operation feature answers through `operationAccess` (`operation.ts`)**, whose flags are named by the answer that needs them: `add` for a new body with nothing picked when `tool.add` (the tool reads no body), `view` for a picked cut or intersect, `touch` for a join, cut or intersect of what the tool touches (automatic, or a picked join) when `tool.touch` (the tool reads bodies only through its references; true wherever `tool.add` is), `write` for a tool that measures every body (`everyBody`: a revolve `to-object`) and otherwise; with a kept tool the engine hands the evaluator its answers per body version (`EvalContext.touched`), which `touchingBodies` takes instead of asking again (an exact distance asked twice made a touched body's edit slower); `allWrite` turns `touch` into `write`; proof `recompute/view-access-operation.test.ts` (seeded picked and automatic designs with the operation cycled and the extent toggled, a box moved into the tool's way and out; one test per way the touched set can change: a box whose box misses, and one whose box meets the tool's but that it doesn't touch, each larger and smaller; comes to touch and goes; stops touching (the cut's error) and back; a touched box changes; the tool changes; a body added before and taken out; a join in the other order; a join that touches nothing; an evicted tool; a cut of a body's face keyed by that body; the access answers), the other families' in `recompute/view-access-operations.test.ts` (seeded designs, picked designs, counters, the answers). **2026-11-27, rule R (tools built on a body):** a `touch` feature's tool key also holds the versions of the bodies its face, edge and vertex references name by their exact names (`#named`, the reference walk `#viewOf` shares: `ids` every named body, `built` those of face, edge and vertex references), and those bodies are in its view, so a kept tool and its answers are used only while they are unchanged; a reference with no exact match, or of a kind the view can't carry, keeps today's key; every reference input counts, also one the settings ignore (a `toObject` left on a distance extent: found, a run more; lost or by a related name, today's key); `touch` through it: the extrude of a face, primitives and coils on a face, revolves by an angle about an edge or of a face, sweeps of a face or along edges, lofts through faces or vertices; a new body on a face stays `write` (`tool.add` is false); the emboss and the deboss answer `view` (their faces' body is `operate`'s only participant, the emboss's join asks the touch test of that body alone, and the report is the emboss's own), proof `recompute/view-access-emboss.test.ts`; **a new feature whose tool is built on a body needs an audit with file:line of every body its tool reads, and a seeded design**; proof `recompute/view-access-built.test.ts` (the face's body changed builds the tool again and reaches what the old one didn't, replaced by a same-ID body, suppressed, found by a related name, a box come into the tool's way, a tool built on a body it doesn't touch, a boss from a face joined to a picked box, a leftover to-object face, each family's counters, seeded designs). **2026-11-27, rule B (boxes by version):** the engine keeps each body version's box (`#boxes`, one `measureBox` per version, cleared past `8 × bodies + 256`) and hands a `touch` evaluator `EvalContext.reach(point, along, bodies?)`, the reach of the boxes of every body before it (or of the bodies named) by `reachAlong` (`features/operation.ts`); the engine records the calls an evaluation with every body made and their answers (`#probes`, by rule R's tool key, kept as long as the kept tool, never an empty list), works the answers out again from the boxes on a later walk (after reporting the feature; a failure keeps no calls, so the evaluation with every body shows the error), and puts the calls and answers in the tool key and the view key (`reachPart`); the tool key is worked out again from an evaluation's own calls after it, and `rekey` keys the result by them; an evaluation in the view whose calls or answers differ from its key's runs as `write` (remembered, as a result that doesn't fit its view); **a tool sized from the bodies' boxes must ask `ctx.reach` and nothing else of them, and the evaluator and the engine must compute the reach with the one function (`reachAlong`; the OpenSCAD export's `reachLength` calls it too)**; `reach` covers every body before the feature, also in a view; an extrude through all answers `touch` (`touches`: one side, symmetric or two sides, automatic participants or a picked join, sketch or face profiles; to an object stays `write`, `objectSide` reads every body's box itself); the hole has a through extent too (below), no other family has one; `reachOver` is unclamped (from −∞: a caller that needs at least 0 clamps itself, as `throughMargin` and the hole do); proof `recompute/view-access-through.test.ts` (seeded designs with the far box taller, flips, the direction cycled and the second side toggled; a box moved past the old reach that only the new tool cuts; the box that sets the reach suppressed, moved by a same-ID move, deleted, one added; no bodies; the reach the same with a box wider; a box come to touch and gone; a mesh body; the evaluator's reach in a view equal to a full evaluation's; a face profile and a picked join through all; the answers). **2026-11-27, the hole:** answers `touch` (`hole.ts`): its face by rule R, a through hole's length by `ctx.reach` (rule B: `reachAlong` gives the raw reach, the extrude adds `throughMargin`, the hole 1 mm), the bodies it cuts by the touch test; its count of holes that reach no body reads the bodies it is given, which in a view are the touched ones and the face's: the same count as over every body **only while the holes don't overlap or touch** (then `mergeTools`' compound holds the holes' own shapes, so the touch test asks each hole the same box and distance as the count); **when `mergeTools` fused holes (`interfered`) the hole drops `operate`'s `touched`, so it is keyed by every body**; a new caller of `mergeTools` that keys by the touch test needs the same; the engine keeps each version's box as its eight corners (`#boxes`, read by `reachOver`, the inner loop of `reachAlong`, so the answers are `reachAlong`'s bit for bit) and a tool's calls with their hash (`#probes`: `Asked`, hashed once when kept; keys hold that hash and the answers); proof `recompute/view-access-hole.test.ts` (seeded blind, through and three-point designs with the type, diameter, depth and extent edited; the face's box changed, replaced, suppressed, by a related name; a box moved under a missing hole and the warning's count; the reach; overlapping holes keyed by every body; a mesh body; the answers). **2026-11-28, up to an object:** an extrude or revolve up to a face, a vertex or a plane that joins, cuts or intersects answers `touch` (the extrude's picked cut or intersect `view`), as its distance twin; a New Body one up to an object stays `write` (its twin is `add`): the object by rule R; the extrude reads the box round every body only up to a curved face (`objectSide`), as six reaches along the axes from the origin (`bodiesBox`); the revolve sizes its target by `ctx.farthest(point)` (a call with no `along`, answered by `farOver`: the farther of each box's first and last corner from that point, `axis.origin`); **a tool that needs every body's box without the engine's questions reads them through `everyBodyBox`, whose `size` read a view or `NoBodies` notices**; up to a body stays `write` (`trimTarget` cuts with it, and rule R keys no body reference), and so does a New Body extrude or revolve up to an object, and so does the revolve's picked cut or intersect up to an object (`everyBody`); proof `recompute/view-access-object.test.ts` and `recompute/view-access-revolve-object.test.ts` (seeded designs up to a flat face, a picked cut, a sphere, a revolve to a plane; the box round every body grown each way and back, a box inside it kept; the object's box changed, replaced, suppressed, by a related name; a mesh body; a picked cut up to a sphere running as `write`; a picked join; the farthest box; the reach unclamped; the answers). **Errors from outside the document (2026-11-25):** an evaluator whose failure has a cause outside the document throws `OutsideError` (`recompute/types.ts`, a `KernelError`): `next` keeps no entry, so the next recompute tries again (`MissingFileError`, OpenSCAD not loaded or not downloaded yet); `bodies` makes the `add` evaluation fall back to `write` (`#readsBodies`), kept under the key with the bodies before it, so an edit before it tries again (a compile stopped by its time or memory limit, a trap or its worker: the compiler marks it, `ScadResult.cause`, never read from the words). **Never throw it for an error the document itself decides** (a bad file, a syntax error: plain `KernelError`, cached); only the import throws one; a new `KernelError` subclass goes into `fcstd/src/budget.ts`'s lists; tests `recompute/outside-errors.test.ts`. Since ADR-0024's amendment of 2026-11-10 a crash in a document feature (of `#sent`) not yet in `#crashed` doesn't count against `KernelClient`'s restart budget (`KernelClientOptions.counts`), for up to `MAX_CRASHED_FEATURES` (8) per open document; keep that test against the sent document, or a culprit no list skips (a script's generated feature) restarts the kernel forever.
Timeline chips show ✕/⚠ with the message in the tooltip; the status bar
counts errors and shows the kernel state. **The model store's `pending`
(2026-11-28)**: `Recomputer.#schedule` sets it when it arms the gather timer,
`computing()` clears it, and `#send` clears it when nothing needs sending;
**`computed()` and `failed()` must not clear it** (a change gathered while a
recompute runs keeps it set through the old result); the status bar shows it
only as `data-model-pending`, which `kernelReady` (e2e) reads with the status.
Cost: one more model-store notification per gather (changes inside one window
share it; the clear rides on `computing()`'s), and one on a send not needed,
which notified nothing before: every `model.subscribe` listener and selector
runs once, only the Kernel output re-renders; a listener that works on every
"ready" notification runs again on it (`followModelCache` rebuilds and compares
its body IDs). Tests: "pending" in `recomputer.test.ts` and
`recomputer-stop.test.ts`. Engine tests use the test
features in `recompute/testing.ts` (real OCCT, call counters). ADR-0025
(P2-02) turned sketches into faces: the evaluator
(`src/features/sketch.ts`) stages exact curves in entity ID order
(`planarCurves`), `Kernel.planarFaces` (`src/planar.ts`, facade
`sketch*`/`sketchProfiles`) splits them with General Fuse, drops bridges
and dangling pieces, and makes one face per region placed in the plane;
`profileFaceIds` keys each face with `@extrudo/sketch/profiles`'
`profileKey`/`profileIds`, so **kernel region IDs equal `detectProfiles`
IDs** (a geometric fallback covers the rest; tests expect none). The
output's `shapes` are the faces by region ID, `data` a
`SketchOutputData` (frame; per profile area, holes and the sketch curve
of each face edge). Its 2026-11-09 amendment: **every region `detectProfiles`
shows must have a kernel face under its ID** (the UI picks from
`detectProfiles`; `detectProfiles` itself must not change for this, IDs
are stored). `planarCurves` stages a spline that folds back on itself
(`splineFolds` in core) as its pieces between the folds, same ID; when a
detected region still has no face, `sketchFaces` runs `planarFaces` once
more at `PROFILE_TOLERANCE / 10` and takes only faces that are missing
regions. A sketch with no missing region must keep exactly one run and
identical faces. ADR-0026 (P2-03) added model-mode selection
(`apps/web/src/selection/`): topology items `{kind, body, index}` in the
session selection as `<body>:<index>`, `GeomRef`s via
`topologyRef`/`selectionRefs` from `BodyMesh.faceIds/edgeIds/vertexIds`
(never store `index:` fallback refs), pure picking (`pick.ts`: indirect
three-mesh-bvh faces, screen-space edges 6 px / vertices 8 px, an
occlusion ray; `pickTop`/`pickStack`/`pickBox`), face tints through a
colour attribute, "Select other…" (long press / right-click), the
selection filter beside the nav bar's Select (session state), the status
bar summary; pointer input for both modes is `viewport/pointer.ts`. **Amendment (2026-11-24):** a crossing box's centre-in-triangle test (`faceIn`) runs only for triangles whose doubled area on screen (`doubleArea`) isn't exactly 0; a triangle seen edge-on (or on one point) is taken only where a node lies inside the box or a side meets it (it used to be taken whenever the box's centre lay on its line); window boxes unchanged; **a box test takes a triangle only where the box meets what it shows on screen**; `pickBoxEdgeOn.test.ts` (seeded, against the old test written out), the Top-view test in `model-select.spec.ts`. **Amendment (2026-11-24), box culling:** `pickBox` rejects a body (its faces' box), a face and a body's edges whose world box shows wholly outside the box on screen (`missesOnScreen`: eight corners through the pick's projector, widened by a millionth; **never rejects with a corner behind or at the eye, beyond 1e7 px, empty or non-finite**); boxes per mesh in `cullBoxesOf` (a `WeakMap`; **each holds exactly the points the exact test reads**, so a change to what `faceIn`, `polylineIn` or the edges' loop reads changes it too), built in idle time by `warmPickIndex` or by the first box; **a cull only rejects, the exact test decides the rest; a new reject must hold for window and crossing**; vertices, profiles, sketch curves and construction items aren't culled; `pickBoxWith(…, false)` is the exact test for tests; `pickBoxCull.test.ts` (seeded, culled = exact, work counted), `pickWarm.test.ts`.
ADR-0005 (P2-04) added topological naming (`packages/kernel/src/naming/`):
faces named `op:feature:role[:source]` plus `#n` and carried through
OCCT history, edges and vertices `e[faces]`/`v[faces]` plus `@n`;
evaluators return `FeatureOutput.names` built with `namedPrism`,
`namedRevolve`, `namedBoolean`, `withHistory`, and **resolve every face,
edge or vertex reference with `ctx.resolve`** (exact name, related name,
fingerprint with a warning, else an error; a related face is a piece of it
or, since 2026-10-23, a name made from a related nested name: the round of an
edge and the round of a piece of it, `topo-id.ts` `nestedRelated`; amendment of 2026-11-23: `featuresOfName` and the related-name walk read at most `MAX_NAME_DEPTH` = 64 nested names (core `refs.ts`; deeper names relate only when equal), and one comparison memoises each face pair's relation per depth (`Relations`, so the order pairs are tried in never changes a result): a new walk over nested names keeps both);
`KernelApi.reference` turns a pick into a `GeomRef` with a fingerprint. ADR-0027 (P2-05) added feature
dialogs: a declarative `FeatureDialogSpec` (`apps/web/src/features/`:
selection/expression/choice/toggle fields, `toInputs`/`fromInputs`,
`validate`, `manipulators`, `previewStyle`) registered in
`featureDialogs()` makes its tool run a generic draggable dialog; one
controller per project (`features/dialog.ts`) does pre-selection, picks
as persistent refs, per-dialog `dN` names, live previews through the
`Recomputer` (evaluators may return `previewTools`, meshed as `tools`;
`preview(…, base)` gives the bodies before an edited feature) and OK as
one command. **Undo with a feature or Joint dialog open only cancels the
dialog** (ADR-0027's 2026-11-03 amendment, issue #176: it undid the step
before, a sketch's edits); redo ends it, then redoes. Every undo control
(keys, search, marking menu, the top bar's buttons) runs `AppShell`'s one
`undo`/`redo`; never call `store.undo()` from a control. ADR-0028 (P2-06) added extrude: `packages/core/src/extrude.ts`
(optional inputs with shared defaults, `extrudeSettings`/`extrudeInputs`),
the evaluator `packages/kernel/src/features/extrude.ts` (profiles unioned
before the sweep, taper through `DraftAngle` in the facade `prism`,
to-object trim (**P4-12**: a curved face or a body too — the sweep is cut
back where it first meets the face's surface extended past it, facade
`extendFace` + boolean op 3 `Kernel.split`, or the body, `cut`; the pieces
touching the profile stay, `trimSweep` in `features/to-object.ts`, shared
with revolve; `offset`/`offset2` move the target along the sweep; the new
ends are `cap:end`, a mesh target is refused), through all, participants by `distance`, one body per
solid, `previewTools`) and the dialog `apps/web/src/features/extrude.ts`
(fields named like the inputs; per-side arrows, symmetric at half
length, taper arcs; press-pull through the spec's `propose` hook: join
outwards, cut inwards until the user picks an operation). **P4-12's
second amendment (2026-10-06)** added **`symmetricMeasure`** (`whole` —
`distance` is the whole length, the default — or `half`, the length of
each side; `revolve`'s symmetric `angle` takes the same input; read only
when symmetric, stored only when `half`): the dialogs' Measure select
shows while Direction is Symmetric and the arrows reach the value each
way with `half`. **P4-12 (2026-10-07)** added the taper on ellipse and
B-spline sides: `prism` keeps `DraftAngle` for lines and arcs and takes
`taperLoft` otherwise — a ruled loft between the profile and its 2D offset
(`BRepOffsetAPI_MakeOffset` with `GeomAbs_Arc`, `ThruSections` per wire
pair, caps sewn in) — with a prism's names, refusing an offset that
crosses itself or closes a hole. **Each profile wire is lofted to its own
offset** (the offset wire holding the edges `MakeOffset::Generated` gives
for its edges, never by size or order: the review of 2026-10-07 found a
box-area sort swapping a slot and a hole), and an offset that splits a wire
is refused ("The taper pinches the outline in two…"). The browser
lists the model's live bodies (`shell/bodies.ts`). The Wall bracket
template computes a real bracket. ADR-0029 (P2-07) added revolve
(`packages/core/src/revolve.ts`, `packages/kernel/src/features/revolve.ts`,
`apps/web/src/features/revolve.ts`): profiles or flat faces about an
axis `{kind:'axis', id:'origin:x|y|z'}` (`ORIGIN_AXES`, `originAxisRef`
in `sketch/planes.ts`), a sketch line (`<sketch>/<line>`, placed by
`SketchOutputData.frame` and `.lines`) or a straight edge; the axis
must lie in the profiles' plane; 360° is a whole turn (no caps);
**P4-12**: `extent: 'to-object'` + `toObject` (face, body or plane) turns
one side until it first meets it, no offset;
symmetric and two-sided are one sweep from a rotated start; side 1
turns right-handed about the axis. Extrude's body operations and
sources moved to `features/operation.ts` and `sources.ts` (shared
input pieces in core `feature-inputs.ts`); **a new solid feature calls
`splitSolids(ctx, scope, operate(…))`**. Origin axes are pickable
(`PickScene.axes`, ranked after profiles and faces); pre-selection
fills every selection field that takes part of it, in field order.
ADR-0030 (P2-08) added bodies: every live body gets stored
`doc.bodies` metadata when a recompute first shows it
(`followBodyNames`: `nameBodies` amended into the latest undo step via
`DocumentState.amend`; names "Body<n>", never reused); deleting a body
adds a Remove feature (`packages/core/src/remove.ts`, `kernelRemove`);
`splitSolids` (`packages/kernel/src/features/bodies.ts`) makes one body
per solid (the largest keeps the ID, others the feature's next
`<feature>:<n>`); the browser's Bodies folder has a count badge,
rename, eye, Appearance (colour swatches, opacity via
`BodyMeta.opacity`) and rows that pick into the selection; wireframe
and hidden-edge styles draw silhouettes of curved faces
(`viewport/silhouette.ts`). **ADR-0030's amendment (2026-10-09) added ghost
bodies**: `BodyMeta.ghost` (stored only as `true`, only with `visible: false`;
`updateBody` keeps the pair, `bodyDisplay` names shown/ghost/hidden) draws a
body as a vague grey shape at 30 % opacity through a separate `GhostBodies`
component that takes no part in picking, Fit or any analysis — **no edge lines, a soft
halo** round its outline since R3-06 (`viewport/ghostHalo.ts`: three back-face shells
pushed out 2, 4 and 7 CSS px along welded normals in clip space, drawn only where the
ghost's faces didn't set stencil bit 0x80; baseline `e2e/bodies.spec.ts-snapshots/ghost-body`); **since
2026-10-15 a depth-only pass first, so only the nearest surface is blended** (no stacking where
its faces overlap; render orders 6.5/6.6/6.7 for depth, faces, halo: after the depth-tested
overlays, up to 6, and before the ones drawn on top, 7 and up — keep that gap); the browser
row's eye cycles shown → ghost → hidden (`EyeDashed`), `data-ghost-bodies`
names the ghosts, and the body and marking menus offer the states a body is
not in. ADR-0031 (P2-09) added sketches on flat
faces (`faceSketchFrame` in core: world origin projected on the plane,
X along world X on faces within 40° of horizontal, else Y up the face;
the kernel reports frames through `FeatureOutput.report` →
`ModelState.sketches`, the fingerprint's frame until then) and the
Project tool (`P`; `SketchData.projections` records whose curves are
ordinary entities the solver holds fixed; the kernel projects through
facade `edgeGeometry`/`faceSilhouettes`; `ToolHost.syncProjections`
catches the sketch up after a recompute and re-solves, amended into
the latest undo step). **P4-12 (ADR-0031's amendment)**: `faceSilhouettes`
covers every curved surface (cylinders and cones in closed form, the rest
through TKHLR's `Contap_Contour`: exact lines and circles — a sphere's outline
is its great circle — and walked polylines on the surface) and returns
**curve pieces** (`[0, a, b]` line, `[1, …]` circle arc, `[2, n, …]` polyline,
`[3, …]` ellipse arc; `decodeCurvePieces`), which `projectPieces` joins (arcs of
one circle, polylines that meet smoothly) and turns into lines, arcs, circles or
**control-point splines** (`fitControlPoles` in core, within 1 µm, split at
cusps; a closed one in two). Project also takes a **vertex** (a fixed point, key
`vertex`) and a **body** (by its browser row: outline edges, every face's
silhouettes `sil:<face>:<n>`, and the sharp edges the facade's `edgeVisibility`
— `HLRBRep_Algo` from the normal's side — says are seen); the tool **Intersect**
(`intersect`, `Shift+P` in a sketch) stores `mode: 'intersect'` and the kernel
cuts the face or body with the sketch plane (facade `sectionWithPlane`, keys
`cut:<n>`); and the tools' panel's **"Keep linked"** off stores `linked: false`,
which `ToolHost.syncProjections` turns into plain entities (`includedCurves`,
`includeProjection`) amended into the same step and **relabelled** "Include
<n> curves" (`DocumentState.amend(command, { relabel })`). `withoutRepeats` drops
a curve that repeats an earlier one. **The sketch palette's Slice is done
(2026-10-07, §5 of the P4-12 amendment)**: with a sketch open and the
`sketch.slice` display setting on, the bodies are clipped at the sketch
plane, the camera's side removed — view state, one more `SectionClip` in
`useSection`'s list, last after the person's own planes; the removed side
is decided once per sketch or Slice turn-on (the session's
`sketchSliceFlip`) and kept while the camera orbits. Native harness:
`spikes/p4-12-project/` (`run.sh`, `run.sh leaks 100`). **ADR-0125** extends
Project and auto-project to an **earlier sketch**: a curve, point or whole
sketch is a source (a `sketchEntity` or `feature` ref); see its paragraph. **In the app a sketch's frame comes only from
`sketchFrame(feature, plane, model.sketches)`** (`sketch/frame.ts`),
never `planeFrame()` alone. ADR-0032 (P2-10) added the primitives
`box`, `cylinder`, `sphere`, `torus` (`packages/core/src/primitives.ts`,
kernel `features/primitives.ts`, dialogs `apps/web/src/features/primitives.ts`):
own feature types (= tool IDs), placement `plane` (origin plane or flat
face; default XY) + `x`/`y` in its sketch frame + `offset` (+ a box's
`rotation`); solids are planar faces swept by `namedPrism`/whole-turn
`namedRevolve` (names like `box:<id>:side:front`, `cylinder:<id>:side:wall`,
`sphere:<id>:side:surface`), no facade primitives. A dialog whose pick
field accepts `plane` gets Create Sketch's plane-or-face picker
(`features/planePicker.ts`) instead of the model selection. **P4-12's
amendment (2026-10-06)** gave every primitive dialog **position handles**
(`positionManipulators`: X from the plane's origin along its X, Y from there
along its Y to the centre, Offset along the normal up to the base; after the
size handles in `data-manipulators`), a **click-to-place** (`placeAt`:
`primitivePlaceAt`, X and Y from the click in the plane's frame, as the
hole's) and the Box's **Two corners** button (`features/primitiveCorners.tsx`,
a `spec.extra`; its marks are `cornersStore`, drawn through the view's
calibration marks); the torus's **`axis`** (normal, the default — or `x`/
`y`, the ring on edge) and **`seat`** (`centre`, the default — or `plane`,
resting on the plane, `offset` still adding on top) are P4-12's second
amendment's inputs, stored only when not the default. ADR-0034
(P2-12) added export: facade `exportMesh` (meshes a
`BRepBuilderAPI_Copy` at the export's deflection, so the display
triangulation is untouched, and welds nodes through each edge's
`Poly_PolygonOnTriangulation`: closed, manifold), `writeStep` (AP242,
mm, `DESTEP_Parameters` per transfer, products renamed to body names,
`WriteStream`, OCCT printers removed) and `readStep`; `Kernel.exportMesh`
/ `writeStep` / `readStep`, `stepString` (non-ASCII as `\X2\`);
`KernelApi.exportMeshes`/`exportStep` export the engine's
`latestBody` shapes (last finished recompute). **P4-12 (ADR-0034's
amendment) added colours**: `stageStepColor(r, g, b)` per part (−1 none) makes
`writeStep` go through XDE (`STEPCAFControl_Writer`, an XCAF document per call,
one label transferred at a time so products are renamed as before) only when a
part has a colour — uncoloured exports are byte-identical — and
`readStepColors(text)` gives per solid (in `readStep`'s solid order) its own,
part's or assembly instance's colour, face colours only counted; `exportStep`
takes `{ id, name, color? }` (`StepBody`). **ADR-0034's second amendment
(2026-10-12)** added **STEP part names as body names**: a sibling facade read
`readStepNames(text)` (same XDE walk, name mode on, names through
`readNamesPtr/Size` joined by `'\0'`, never an OCCT type) gives, per solid in
`readStep` order, the solid's own `TDataStd_Name`, else its part's, else its
assembly instance's; the import feature reads it only when the text has a
`PRODUCT('…` name, matches the count to `solids(read)` or drops the names, and
puts them in **`ImportReport.names`** (`Record<BodyId, string>`, empty when
none): trimmed, empty/generic (`SOLID`, `PART`, `Body`, OCCT's translator
name)/all-digits names dropped, repeats numbered `" (2)"`. **The app's
`followBodyNames` gives a body the report's name in place of "Body n" once,
when it first names it, so a renamed body keeps its name on recompute** (the
colours rule). No schema change. **ADR-0034's third amendment (2026-11-03)**:
every STEP path transfers `stepShape()`'s copy, which for a body with a face
on an indirect frame **that has a seam** is `ShapeCustom::DirectFaces`' result
with every reversed wire rebuilt forward (OCCT's writer otherwise reverses the wire itself and its
`ShapeFix_Wire` reorder flips a seam wire's circles); any other body goes in
as it is, byte-identical. Guarded by `export.test.ts`'s rim-fillet test
(`badEdgeUses` in `step-test-support.ts`: every edge two opposite uses). **Its fourth amendment (2026-11-11, P6-25 S1)**: the
rebuilt face is made on the **bare** face (`Located(TopLoc_Location())`) and
given the explorer face's location back before `Replace` (never
`EmptyCopied()` of a located face plus its relative wires: `BRep_Builder::Add`
moves a child by the parent's inverse location); one rebuild per `TShape`.
Guarded by `step-located.test.ts` (three FreeCAD-made B-rep shapes, plain,
coloured and assembly STEP).
`@extrudo/io` has
`TriangleMesh`, `checkManifold`, `writeStl`/`readStl` (binary) and
`write3mf`/`read3mf` (fflate; colours as `m:colorgroup` with object
`pid`/`pindex` and per-triangle `pid`/`p1`). The app's
`apps/web/src/export/` (`ExportModelDialog`, `modelExport.ts`) opens from
Make › Export, Home › Export Model (ADR-0079) and a body's menu. ADR-0033
(P2-11) added timeline v2 (**P4-12 draws the ghost of lost geometry**: the
fingerprint stored with a lost or guessed reference becomes dashed
`--x-error` marks, `viewport/ghostGeometry.ts` pure and `Ghosts.tsx`, for the
hovered chip or row, the feature whose Fix References is open and the picked
chips only, `data-ghosts`; ADR-0005's and ADR-0033's amendments):
`packages/core/src/timeline.ts` (a feature
depends on the features whose IDs appear in its stored references:
profiles, bodies, face/edge names; `moveFeature` refuses a move that
breaks that, the marker stays between the same other features;
`replaceReferences`; expressions don't order features),
`redefineSketchPlane`; the kernel lists lost/guessed references in
`FeatureStatus.refs` (**throw `LostReferenceError` with the reference
for anything an evaluator can't find**, so Fix References can offer it);
the marker is a slider with drag and keys, chips drag to reorder, menus
have Roll Back to Here, Move to End, Redefine Plane, Fix References
(`dialog.edit(id, { fix })` or Redefine Plane for a sketch) and Keep
Closest Match. **Its 2026-10-11 amendment** records that a reference lost only on a warning (a fillet or chamfer built without the edges its `skipLostEdges` dropped, ADR-0038's and ADR-0043's amendments) still goes in `FeatureStatus.refs`, so Fix References and the ghosts of lost geometry work on it as on an error. ADR-0035 (P2-13) added measuring: `KernelApi.inspect(targets)`
(topology items of the last finished recompute, like export) returns an
`Inspection` (`packages/kernel/src/inspect.ts`: per item exact volume,
area, length, radii, normal/axis, centre, tight box; for two, the
distance with closest points, the angle, the centre distance) from new
facade calls (`distance` leaves the closest points, `properties`,
`surfaceGeometry`); **`measure()` keeps its loose, fast box** for
extrude. **Amendment 2026-11-24, two boxes:** every `BRepBndLib::Add` in the facade passes `useTriangulation = false`, so `measure`'s (loose) box never depends on whether a shape was meshed and equals a from-scratch recompute's; **a box that feeds a feature's result, an export's geometry or a box filter comes from `measure`; a box shown to a person or recorded as a body's size comes from `properties` (exact, `AddOptimal(…, false, false)`)** — the interference result's box, the agent test host, the feature goldens; the Measure tool, status bar, print aids, agent host and parts lists already used `inspect`/`properties`; never bound a shape from its triangulation where a result reads the box (`hlrPolySpans` and `mesh` still reuse triangulations); `measure-box.test.ts`, `interference.test.ts`. **Amendment 2026-11-25:** **a STEP file is read by its exact geometry; a tessellated copy of a part that also has exact geometry is ignored; a file with a part given only as triangles is refused with a message; no body has a face without a surface.** Every STEP read (`readStep`, `readStepColors`, `readStepNames`, `readStepHidden`) uses `stepReadParameters()` (OCCT's `read.step.*` with `ReadTessellated = RWMode_Tessellated_OnNoBRep`) and calls `dropTessellatedCopies` on the model before its transfer (takes out tessellated solids, shells and faces linked to the exact geometry they copy); **a new STEP read must do both, or its solids stop matching `readStep`'s** (OnNoBRep alone reads a linked copy as its solid once more, or, listed first, as surface-less faces; On puts the file's triangles on exact faces); `readStep` refuses any face without a surface anywhere in the shape (`hasSurfacelessFace`; message says to export with surfaces or as STL/3MF; an unlinked copy is refused too); `readBrep` refuses one in a solid or shell (`hasTriangleFace`) and reads a lone one, which reaches a body only through `storedShapeToStep` → `readStep`; **a new reader of shapes must refuse them too**; the import centres by what becomes bodies (`bodiesBox`: with two or more solids, the solids alone); a lone such face is measured by its triangles: `describe` gives it as `other` (area, centre, no direction), `properties` adds its triangulation points (`addSurfacelessFaces`; union with faced faces; no faces as before); every exact-box reader goes through `Kernel.properties`; the one-face facade calls (`surfaceGeometry`, `faceSilhouettes`, `threadFace`, `coneFace`, `faceHit`, `faceSlab`, `projectOnFace`) answer it with "The face has no surface, only triangles." (whole-shape calls don't check); fixtures `imports/tessellated.step`, `tessellated-mixed.step`, `tessellated-copy.step`, `tessellated-stray.step`; the tangent plane on a free-form face meshes an identity-`transform` copy of its body and releases it (`meshTangent`), **never mesh a body in place for a result** (it keeps the triangulation and the view draws it finer; a finer one already there changes the result); `import.test.ts`, `measure-box.test.ts`, `construction-more.test.ts`. **Amendment 2026-11-25, arguments unchanged:** **no kernel call changes a shape it is given** (cached bodies and sketches' profile faces reach the next edit as they are); the plain boolean (`finishBoolean`) runs on copies of both arguments made in one copy (`copyTogether`, shared sub-shapes stay shared; **topology-only copies over the inputs' own geometry and meshes**: copying the geometry splits a surface two faces share and loses seam flags, e.g. thread roots), `sectionWithPlane`/`facesMeetPlane` section copies, `fillet`/`chamfer` build on a copy; OCCT's default mode raises an argument's tolerances in place (`BOPAlgo_PaveFiller::UpdateVertex`), its non-destructive mode changes results (rejected); exempt: `mesh` adds or replaces triangulations (no box reads them; display meshes and `hlrPolySpans` do, and results inherit them); prisms/revolves add p-curves to profile edges (not shown to change a result); since 2026-11-26 also checked: revolve, tapered prisms (draft and loft paths), loft (closed too), sweep (a profile with a hole too), `path` of a body's edge and a sketch line, `threadSweep`, the wraps, `filletVariable`, `shellFaces`, the XDE writers, each must compute, and each one's profile, path or body used again gives later results bit for bit equal to a fresh one's (none of a fresh profile's later results may be refused but the two listed) (the box comparison can't see p-curves or continuity records; the facade has no B-rep writer); the tapered prism's loft path re-set its profile's tolerances, so it works on a topology-only copy; `hlrPolySpans` meshes a body without a triangulation in place (exempt; the engine's quick view meshes every body at the view's tessellation first); **a new facade call that hands a caller's shape to OCCT's booleans, sections, fillets or healing must work on a copy**; `arguments-unchanged.test.ts`, `recompute/cached-body-unchanged.test.ts`, `features/thread-seams.test.ts`. **A flat face's normal is the facade's `outwardNormal`** (2026-11-04 amendment): never a plane's axis alone, which points into the body for a left-handed frame (every plane of a mirrored body, some chamfer slopes); `surfaceGeometry`, Shell's wall checks and the press-pull prism path use it. The app's `apps/web/src/measure/` has `useInspection` (the
status bar's "Selection size"), the Measure tool (`I`, session tool
`measure`, two plain clicks pick two things: `createMeasureSelect`), its
panel and the in-view line. **Amendment 2026-11-26, a box without the integrals:** the facade's `measureBox` / `Kernel.measureBox` is `measure`'s box from the same helper (`looseBox`), the same numbers, with no volume or area integral; **a caller that reads only the box uses `measureBox`, one that reads a volume or an area uses `measure`** (the table of every caller is in ADR-0035's amendment); `measure-box.test.ts` checks the equality and that `touchingBodies` asks only for boxes. ADR-0036 (P2-14) added versions:
`ProjectStore.saveVersion`/`versions`/`loadVersion`
(`projects/<id>/versions/index.json` + `<n>.json.gz`; `.extrudo` files
carry `versions/`), core's `restoreVersion` command (one undo step; ID,
name and dates stay), `apps/web/src/project/versions.ts` (restore keeps
the current state as a version first; Open copy makes a new design) and
`VersionsDialog.tsx` (Ctrl+S, Home › Versions, the clock beside the name).
ADR-0037 (P2-15) added the offline precache: a hand-written service
worker (`apps/web/pwa/sw.js`; `pwa/precache-plugin.ts` lists the build's
files into `dist/sw.js` and versions it; registration in
`platform/serviceWorker.ts`, production web builds only), a web app
manifest and icons; `scripts/measure-startup.mjs` measures size and
startup against NFR-02 (all three targets hold with a wide margin). It
also found that the kernel uses no raw OCCT bindings, so the build's
binding list is now just `ExtrudoFacade` (built by CI: WASM 20.61 MB raw,
6.67 MB gzip, 4.64 MB brotli (Node's zlib at its best settings), after
P4-04/P4-05/P4-10's facade methods, P4-12's `DYNAMIC_EXECUTION: 0`, P4-12
§H3's `integrateVolume`, P4-12's split boolean and `extendFace` (about 10 kB)
and P4-12's `shellFaces`, `pushWall`/`clearWalls` and the shell's plugs (about
30 kB) and P4-12 Project's `sectionWithPlane`/`edgeVisibility` and the contour
finder in `faceSilhouettes` (TKHLR's `Contap_Contour` and `HLRBRep_Algo`: 388 kB
raw, 0.08 MB brotli; 18.80 / 6.13 / 4.26 MB before) and P4-12's STEP colours
(XDE's reader, writer and XCAF document: +0.83 MB raw, +0.16 MB brotli; 19.19 /
6.25 / 4.34 MB before) and P4-12's emboss faces (`wrapOnCone`, `coneFace`,
`projectOnFace`: +26 kB raw, under 0.01 MB brotli; 20.01 / 6.48 / 4.50 MB
before) and P4-12's taper on ellipse and spline sides (`taperLoft`:
`BRepOffsetAPI_MakeOffset` and a ruled `ThruSections`: +0.48 MB raw, +0.10 MB
brotli; 20.04 / 6.49 / 4.50 MB before) and the taper caps' point-to-plane
match (2026-10-07, under 0.01 MB) and the taper review's identity pairing
(2026-10-07, −19 kB raw; 20.52 / 6.62 / 4.60 MB before) and P4-12's exact
conics (`sketchConic`, the Gauss–Kronrod volume and `GCPnts_AbscissaPoint`:
+75 kB raw, +34 kB brotli; 20.50 / 6.62 / 4.60 MB before) and P4-12's tapered
threads (`threadFace` on cones, `threadSweep`'s taper, `helixWire`: +339 bytes
raw, +1.3 kB brotli, 20.57 / 6.66 / 4.63 MB unchanged) and P6-05's STEP
assemblies (`pushStepGroup`, `writeStepAssembly`: +4.9 kB raw, +3 kB brotli;
20.57 / 6.66 / 4.63 MB before) and P6-05's pose proximity (`proximityOpen`,
`proximityPose`, `proximityClose`: +32.6 kB raw, +10.1 kB brotli; 20.58 / 6.66
/ 4.63 MB before, 20.61 / 6.67 / 4.64 MB after) and the 8 MB stack, its guard
and ADR-0038's rod refusal (2026-10-11: +12.3 kB raw, +3 kB gzip; 20.62 / 6.67 /
4.64 MB after) and ADR-0051's seam retry and far-face check (2026-10-11: +13.2 kB
raw, +9.2 kB gzip; 20.64 / 6.68 MB after); the 15.76 MB / 3.69 MB brotli
of ADR-0037 was P2-15's; OCCT input hash
`e67295b269ca` (release `occt-e67295b269ca`); **the WASM stack is 8 MB**
(`STACK_SIZE` in `libcascade.config.ts`; Emscripten's default 64 kB was run past
by booleans and chamfers on B-spline faces, silently corrupting static data until
a later call trapped: ADR-0001's amendment of 2026-10-11), and the facade aborts
when anything reaches the stack's lowest 64 kB (`checkStackGuard` in `beginOp`
and `store`); **don't
expose an OCCT type in a facade method**, and no raw access from JS: the
memory test's leak control leaks through the facade).
ADR-0039 (P2-17) built benchmarks B2 and B3 through the UI
(`e2e/benchmark-b2.spec.ts`, `-b3`, shared steps in
`e2e/benchmark-helpers.ts`) and keeps the designs of B1, B2 and B3 as
`.extrudo` fixtures the app exported (`fixtures/benchmarks/`,
`WRITE_FIXTURES=1` rewrites them), recomputed headless in
`packages/kernel/src/benchmarks.test.ts` (B3 merges its two bodies with a
real Combine since P3-06). Its amendment (P3-14) adds B4, B5 and B7 the
same way, B4 and B5 from primitives so every parameter changes headless
too; B4's headless test checks the lid's fit exactly (no shared volume,
lifted 1 mm it is `clearance` from the box). ADR-0038
(P3-01) added fillet: `packages/core/src/fillet.ts` (`FILLET_MAX_SETS` edge
sets as plain inputs `edges`/`radius`, `edges2`/`radius2` …: `filletSets`,
`filletInputs`; **32 sets since P4-12**, a document with fewer reads
unchanged), the evaluator `packages/kernel/src/features/fillet.ts`
(edges by `ctx.resolve`, one body at a time, faces `fillet:<id>:from:(<edge>)`
through `withHistory`), the facade's `fillet(shape)` (staged edge indices
+ one radius per edge, builder on the C++ stack, result checked with
`BRepCheck_Analyzer`; on failure it **diagnoses**: which chains fail alone
and the largest radius that works by bisection, or all radii scaled together,
or an edge that can't be filleted, or two radii in one chain, read through
`Kernel.fillet`'s `FilletError.problems`) and `tangentChain(shape, edge)`
(OCCT rounds the whole tangent chain of any edge you add, so a set is whole
chains: `KernelApi.tangentChain`, and `SelectionField.tangentChain` makes the
dialog add or remove a picked edge's chain). Messages are worded in the
evaluator ("Radius 50 mm is too large for edge 12 (max ≈ 19 mm)", maximum
rounded down to two digits so it works). The Wall bracket's Fillet1 has two
sets (inside corner `wall / 2`, outside `wall * 1.5`), its edges named from
Extrude1's id and Sketch1's lines, and the bracket has 12 faces. **P4-12
(ADR-0038's amendment) added a `distance` handle on set 1's Radius**
(`features/edgeHandles.ts`): the middle of the set's first edge and the
unit bisector of its two faces' outward normals there, read from the model
meshes through the edge's own name (`e[<face>|<face>]`, `parseCompound`), so
dragging away from the body grows the round (the bisector points into the
void whether the corner is convex or concave). **No handle** where it can't
be read honestly: a seam (one face), more than two faces, a face the meshes
don't have, or normals within 60° of each other. The handle stands on the
edge's middle, so re-picking that edge takes a click a little along it.
**P4-12's second part (2026-10-05)** gave **every set with edges** its own
arrow (`radius2` …; empty sets compute nothing; `DistanceManipulator.quiet`
and `follows`: the overlay draws the arrow whose field or `follows` field was
touched last as before, the others small and faint,
`data-manipulator-state="active|quiet"`; `pickInto` also sets `activeField`;
heads within 12 px lift 14 px apart) and a **variable set two arrows**, Radius
and End radius at the two free ends of the tangent chain (`chainEnds`: the
round starts at the end the edges' own polylines flow away from — measured in
`kernel/src/features/fillet-variable-start.test.ts`, not documented OCCT; a
closed, broken or mixed-direction chain gives **no** arrows; swapped, the
`radius` arrow stands at the end). The handles also found a bug of their own: a dialog's heads-up box took
**every** plain digit while it was open, Shift+1…7 (the view commands) with
them, since its keydown listener runs before the shell's and prevented the
default — which is why B8's fourth fillet edge (picked from the back view)
found nothing. A key with a modifier is a command, so the box takes plain
typing only (`e2e/fillet.spec.ts` covers Shift+4). **Amendments of 2026-10-11 and 2026-10-12 added `skipLostEdges`** (the chamfer takes the same input, ADR-0043's amendments): an optional bool input; with it true the evaluator resolves the edges and builds from the ones still found, and a `too-large`/`unfilletable` diagnosis drops at most a third of the edges (the chains that build), warning which were left out instead of failing the whole feature; the `.f3d` import sets it on every round it writes (`docs/file-format.md` §6.9). **Amendments of 2026-10-14** (`round-fallback.ts`, all only with `skipLostEdges`): before any chain is dropped, edges OCCT can't round at any size (`unfilletable`/`unchamferable`: smooth, or not between two faces) are left out first and don't count toward the third; then a round whose every problem is `too-large` with a share ≥ `NEAR_LIMIT` (0.99), or a lone `together` with a factor ≥ 0.99, is built a hair under (× `UNDER_LIMIT`), else at the share found working, with a warning; only then are chains dropped. Keep the order (a round at its limit is built smaller, not dropped). **Amendment of 2026-11-10:** a round feature's builds share `MAX_ROUND_BUILDS` (1,000) across its bodies (`RoundBudget`, passed as `budget` with `cost: diagnosisCost(problems)`); a retry runs only while the budget holds the last failure's cost, else the original error stands with `CUT_SHORT` appended. The first build of each body always runs. The facade's diagnosis itself is not budgeted (needs a facade flag). Rejected with numbers in ADR-0038's amendment: two passes, another edge order, healing unsound OCCT results (it broke a later offset), relaxing `filletRollsOff`.
ADR-0041 (P3-16) added the notification history: the toasts'
store (`design-system/notifications.ts`, vanilla Zustand, `useToasts()`
returns it as `notifications`) records every `push` for the session
(repeats merged with a count, at most 100), the bell at the
status bar's right edge (`NotificationHistory.tsx`, the last item of
`Timeline`'s bottom row, always drawn, quiet when empty; moved there
2026-10-10, `Toasts` no longer renders it) and the command "Notification History" open a popover with errors grouped on
top; a `ToastAction` may carry `available()` so the history disables a
stale button. **A new toast action should say whether it still applies.**
Session only.
ADR-0040 (P3-05) added construction geometry: nine feature types
(`offsetPlane`, `planeAtAngle`, `midplane`, `planeThroughPoints`,
`tangentPlane`, `axisThroughPoints`, `axisThroughCylinder`,
`axisAlongEdge`, `constructionPoint`; `packages/core/src/construction.ts`,
kernel `features/construction.ts`, dialogs `apps/web/src/features/construction.ts`)
that make no body but a plane, axis or point, **referred to by the
feature's own ID** (`{kind: 'plane'|'axis'|'point', id: <feature ID>}`,
`constructionRef`), so the engine's dependencies, timeline ordering and
Fix References work unchanged. The kernel computes them in TypeScript from
`describe`/`surfaceGeometry`/`edgeGeometry` (no facade change) and reports
a `ConstructionReport` (`FeatureOutput.report`/`data`, `ModelState.construction`,
`Preview.construction`); a plane's frame is `faceSketchFrame` of the plane
alone. **A kernel evaluator that takes a plane, axis or point reference
reads it with `planeOf`/`lineOf`/`pointOf`** (`features/references.ts`);
in the app use `planeFrame(ref, construction)` / `sketchFrame(…, construction)`.
The view draws them (`viewport/Construction.tsx`, steady size) and picks them
(`PickScene.planes/points/axes`; planes also in `sketchTargetAt`);
the browser has a Construction folder. **P4-12 (2026-10-06) added four more
types and box selection**: `pointOnPath` and `planeAlongPath` (a `by`
`position`/`length`, `position`/`distance`, `flip`, along a path of sketch
curves and edges through `pathFromRefs`; the plane's normal is the path's
tangent and its frame follows `faceSketchFrame`, so a Sweep section can be
sketched on it), `pointAtIntersection` (`entities`, up to three of
`edge`/`plane`/`face`: two edges through `closestPoints` of their edge
sub-shapes, an edge crossed with a plane, or three planes solved in
TypeScript) and `midplaneAngled` (`planes`, two non-parallel, `flip`; parallel
ones are refused pointing at `midplane`). `tangentPlane` gained a `point`: the
face point nearest it (a torus analytically, a free-form face from its display
mesh, `basis: 'mesh'` in the report); a point/plane report also carries
`path` (`from`/`tangent`/`length`/`straight`) so the app draws a distance
handle from the path's start along a straight path. `pickBox` takes
construction planes/axes/points as a `construction` kind last in `BOX_ORDER`.
No facade change. **2026-10-07 addendum**: `tangentPlane`'s `point` on a cone is the exact foot on the nearest generatrix (the apex past it; a point on the axis warns and follows the angle), and `pointAtIntersection` takes an edge and a **curved** face (`edgeMeetsFace`, closest points within 1 µm). **2026-10-15 addendum (facade change)**: `pointAtIntersection`'s three-reference case also takes curved faces — the facade's `facesMeetPlane` sections the two faces (or a face and a plane) and cuts the curve with a plane (`planeOf`'s origin/normal; two curved faces cut with the flat's plane, one curved face and a flat face sectioned with the flat face and cut with the other flat, one curved face and two planes sectioned with the first and cut with the second), 0 points is "The faces don't meet on that plane.", several crossings take the point nearest the plane's `anchor` and warn "`n` points meet there; the one nearest the plane's centre was taken.", and three curved faces are refused with "At least one of the three must be a plane or a flat face." **2026-11-25 amendment**: the free-form `tangentPlane` meshes an identity-`transform` copy of the body at `MESH_NORMAL` (0.01 mm) and releases it (`meshTangent`); the body's own triangulation is never touched, so the plane doesn't depend on how the body was drawn; `construction-more.test.ts`.
ADR-0042 (P3-11) added the right-click marking menu:
`design-system/MarkingMenu.tsx` draws eight wedges, alone, or one list in the list
style (R3-08, ADR-0042's 2026-10-11 amendment: the ring has no list under it, and the
list shows every row, scrolling only in a window shorter than it; pure geometry in
`marking.ts`); **a wedge is a command ID** in the two tables in
`commands/marking.ts` (`MODEL_SLOTS`, `SKETCH_SLOTS`; `resolveSlots` matches
them with `buildCommands`, a missing or `unavailable` command leaves its
wedge dimmed, so **a task that adds Move, Press Pull or Fillet only adds
the command** and drops `comesWith`); the list is `shell/contextEntries.tsx`
(pure; reuses commands, `BodyActions`, `FeatureActions`); `shell/viewMenu.tsx`
`useViewMenu` answers the view's request (`viewport/viewMenu.ts`), selecting
what is under the pointer; `PointerHandlers.onContextMenu` is the right-click
without movement (`onMenu` stays the long press, "Select other…", and the
right-click where no `viewMenu` is passed: dialogs, Measure, Create
Sketch). "Repeat last" is the `repeatLast` command (`ctx.repeat`, the last
tool through `runTool`/`run`, `isRepeatable`). Preference `marking.radial`.
Browser folders, origin rows, Parameters rows and home cards have context
menus. **P4-12 made the wedges remappable** (ADR-0042's amendment): the
preference `marking.slots` (`{ model?, sketch? }`, eight command IDs or `null`
each, `MarkingOverrides`; `useMarkingSlots`) is the third argument of
`resolveSlots`, where an override takes the command's own label and icon and an
ID the mode doesn't offer stays dimmed with the ID as its label; the command
`customizeMarkingMenu` ("Customize Marking Menu…", Panels, no key) opens
Settings › Marking menu, which renders `shell/MarkingMenuEditor.tsx` inline
(ADR-0090 §2; a ring per mode, a wedge opens the mode's
command search, Reset wedge / Reset all, written at once; its command lists
come from `buildCommands` with the `listing` flag in `AppShell`).
ADR-0043 (P3-02) added chamfer: `packages/core/src/chamfer.ts`
(`CHAMFER_MAX_SETS` edge sets as plain inputs, **each set with its own
type**: `edges`, `mode` = equal / two-distances / distance-angle, `distance`,
`distanceB`, `angle`, `flip`, then `edges2`, `mode2` …: `chamferSets`,
`chamferInputs`; **32 sets and a `face` per set since P4-12**, ADR-0043's
amendment: `face`, `face2` … is a one-face ref that names the face taking
`distance` for the two unequal modes, and the evaluator turns it into the
`flip` the facade understands ("the picked face is not the lower-numbered of
this edge's two faces", from `ctx.describe`'s edge→faces), refusing a face
that touches no edge of the set; an equal set ignores it and the dialog
hides Flip while a face is picked),
the evaluator `packages/kernel/src/features/chamfer.ts` (same shape as
fillet's; faces `chamfer:<id>:from:(<edge>)`), the facade's
`chamfer(shape)` (staged edges + four numbers each: mode, a, b, flip; the
reference face of an edge is the lower-numbered of its two faces, `flip`
takes the other; on failure a fillet-style diagnosis whose too-large value
is a **factor** the distances scale by, read through `Kernel.chamfer`'s
`ChamferError.problems`; it uses `largestThatWorks` and the fillet's tangent
chain query) and the dialog `apps/web/src/features/chamfer.ts` (a Type
dropdown per set, a Reference face under it, and a Distance handle per set as
ADR-0038's amendments have it: the unequal types run Distance along the
reference face and two distances a **Second distance** arrow along the other
(`faceDirections`; the directions are read locally at the edge's middle, so a
curved edge and a curved face work too, else the single bisector arrow;
ADR-0043's second and fourth amendments), and a distance-and-angle set's
**Angle** an arc from the reference face's direction towards the other face's
about the edge (`cross(first, second)` signed so that turn is positive; its
head sits on the chamfer face; none where the directions can't be read;
ADR-0043's third amendment)). The Chamfer tile has no default key. **It also takes the fillet's `skipLostEdges`** (ADR-0038's amendments of 2026-10-11 and 2026-10-12; `docs/file-format.md` §6.9), on the same terms: edges it can still find build, up to a third may be left out with a warning, and the `.f3d` import sets it on every chamfer it writes.
ADR-0044 (P3-06) added three body features: `combine` (target body + tool
bodies, join/cut/intersect through `namedBoolean`, tools used up unless
`keepTools`, strict messages instead of silent no-ops; `core/src/combine.ts`,
`kernel/src/features/combine.ts`), `move` (modes `free`: turns about the
world axes through the bodies' box centre then a move, `rotate`: about an
axis, `point-to-point`; `copy` adds `<feature>:<n>` bodies) and `mirror`
(about a plane or flat face, `copy` default true, `join` fuses copy and
original; features are mirrored since P3-07), Move and Mirror in
`kernel/src/features/transform.ts` on the facade's `transform(shape)` (12
staged numbers, a 3×4 matrix built in `features/matrix.ts`;
`BRepBuilderAPI_Transform` with copy = true, so the result is rebuilt
geometry, and history records every sub-shape as modified). **A copy's faces
are renamed `<op>:<feature>:from:(<name>)`**: with the original's names
`resolveRef` sees two exact matches and guesses by fingerprint. The gizmo is
the dialog framework's manipulators (`apps/web/src/features/move.ts`:
`moveManipulators`, an arrow per axis from its box face and a ring per axis
at the box centre); the Modify tab has a Transform group (Move `M`, Mirror,
Combine, Split Body, Scale; ADR-0079) and bodies selected before a tool fill its fields in order.
The marking menu's Move wedge is the `move` command (ADR-0042).
ADR-0045 (P3-09) added section analysis (`apps/web/src/section/`, no kernel
or schema change): **the section is view state** (`viewport.section`:
`SectionState` = a plane `GeomRef` (origin plane, construction plane or
flat face, resolved each render by `sectionFrame` so a face follows the
model), an `offset` expression, `flip`, `on`), not in the document and not
undoable; `useSection` (called in `AppShell`) turns it into a
`SectionClip` (origin and the normal of the **removed** side) that
`Viewport` takes as `sectionClip` and puts in the pick scene
(`PickScene.clip`). Bodies, edges, silhouettes and dialog previews get
three.js clipping planes (`clipPlanes`, `localClippingEnabled` only while
on; **every drawn plane comes from `planeOf`, which sets it `CLIP_INSET`
(1e-3 mm) into the kept side** so a face lying in the plane is cut away
whole and capped, not speckled by float rounding); the grid, origin and sketches stay unclipped; the cut is capped per
body by the stencil method in `viewport/SectionCap.tsx` (the canvas asks
for `stencil: true`), tinted through `capColors`. **`pick.ts` skips what
is clipped and treats what lies behind a cap as occluded** (`capDepth`),
so a new pick path must go through `pickStack`/`pickBox`. The tool is
Construct › Inspect › Section Analysis (ADR-0079, R3-10; `Shift+S`, session tool `section`,
panel `SectionPanel`, arrow `SectionOverlay`), the browser has an
Analysis folder while a section exists, and a selected flat face takes it
at once ("Section Here" in the context list). **P4-12 (ADR-0045's amendment)
made it several planes and a box**: `viewport.section` is a **list** of up to
three `SectionState`s (`MAX_SECTIONS`; `setSection` still takes one state, read as
a list of one, plus `addSection`/`updateSection(patch, index)`/`removeSection`)
and `viewport.sectionBox` (`SectionBoxState`: centre and half-size expressions)
is exclusive with them (a box counts as six planes; setting one clears the
other). `useSection` gives `rows` (a plane's state, frame, offset, clip), `box`
(values in mm) and `clips` (a `readonly SectionClip[]`: every plane, or the box's
six from `boxClips`); **the view, `PickScene.clip` and the thickness mark take
the list** (`isClippedAny`: outside any plane is clipped), `capDepth` finds a
cap per plane only where the other planes keep the crossing, and `SectionCap`
draws **one cap per plane**: its stencil passes clip by that plane alone (the
count of faces behind the plane decides "inside the solid") and its quad
shader discards what the other planes cut (a uniform array). **The sketch
palette's Slice (P4-12, ADR-0031 §5) is a fourth clip source**: the open
sketch's plane, the camera's side removed, appended to `clips` while a sketch
is open and `viewport.sketchSlice` (the `sketch.slice` preference) is on —
and with it on, the person's own planes keep clipping in sketch mode too.
The panel lists
rows (plane, Offset, Flip, Show, Change, Remove from the second row) with "Add
plane" and "Box"; `SectionOverlay` has one handle per drawn plane or box face;
`SectionBoxWire` draws the box's edges. Section Here adds a plane (replaces
the only one, the last at the limit, a box). **A named view keeps its section
(ADR-0045's amendment of 2026-11-06):** `NamedView.section` (optional, core's
`ViewSectionSchema`: `kind: 'planes'` with 1–`MAX_SECTION_PLANES` of
`{ plane, offset, flip, on }`, or `kind: 'box'` with `center`/`half`
expressions and `on`) is exactly the view state's `SectionState` /
`SectionBoxState`, **which are core's types, and `MAX_SECTIONS` is core's
limit**. Save and Update to Current View store the section **only while a plane
or the box is shown**, all rows as they are (Update with none shown removes it:
`updateView`'s `section: null`); restoring a view with a section replaces the
one on screen, **a view without one leaves it alone**; both stay view state. A
view's `GeomRef` is never checked or refused (a lost plane restores into the
panel's `lost` state); **a parameter rename must rewrite views' section
expressions too**, a parameter delete isn't refused by them. The browser row and
the nav bar entry carry the section icon and `data-view-section` (`planes:<n>`
or `box`). Render Picture and the API ignore it.
ADR-0046 (P3-03) added shell: `packages/core/src/shell.ts` (inputs `faces`,
`bodies` (bodies hollowed closed), `thickness`, `direction` inside/outside:
`shellSettings`, `shellInputs`), the evaluator
`packages/kernel/src/features/shell.ts` (faces by `ctx.resolve`, one body at
a time, `nameShell`: **the outer skin keeps the original face names in both
directions**, new faces are `shell:<id>:inner|rim|round:(<source>)`) and the
facade's `shell(shape, thickness, outside)` (`MakeThickSolid` on the stack
and **on a copy of the body**; a result must pass
`BRepCheck_Analyzer`, a positive volume and **a minimum distance from the
offset faces to their originals of at least the thickness**, because OCCT
builds valid junk for a wall thicker than a curved face's radius; with no
removed face OCCT returns only the skin, so the solid with a void is assembled
by hand; on failure the thickness is bisected: `[status, value]` read through
`Kernel.shell`'s `ShellError.problems`). The Shell tile has no default key.
**P4-12 (ADR-0046's amendment)** added **wall sets** — `wallFaces`/`wallThickness`
… `wallFaces8`/`wallThickness8` (`SHELL_MAX_WALLS`, `shellWallSets`; the
dialog's "Wall faces"/"Wall thickness", set n + 1 shown once set n has faces,
`tangentChain`) — built by the facade's **`shellFaces`** (walls staged with
`clearWalls()`/`pushWall(face, thickness)`; `BRepOffset_MakeOffset` with
`SetOffsetOnFace`, **sharp joins**, because round joins spread a face's offset
over every diverging edge; a smooth chain takes one thickness, two sets in one
chain are refused, and a body with a sharp edge inside a smooth chain is
refused before OCCT runs, ADR-0051's trap); `Kernel.shell(…, walls)` calls it
only when there are walls, so a shell without sets computes as before. And a
removed face that runs smoothly into a neighbour (`touchesTangentFace`) is no
longer refused when it is **flat, each other edge meets a neighbour that runs
smoothly into it or is flat (square or slanted), and it touches no other
removed face** (`openingRoute`, `pluggable`): the body
is hollowed closed and the opening cut as a **plug** (`buildPlugged`: the
face's prism in common with the cavity moved out by two walls; history through
`recordPlugged`, the plug's faces are the rim). The old refusal's heap trap
didn't reproduce in about 3,000 unguarded builds (mimalloc `-O3` and
`emmalloc-memvalidate` too); OCCT simply never builds those openings, so
the faces plugs can't open stay refused (status 6). Native harness:
`spikes/p4-12-shell-faces/` (`run.sh`, `run.sh sweep`, `run.sh sweep2`).
**ADR-0046's second amendment (2026-10-12)** widened `pluggable` from "square"
to "flat" (a crease at any angle): the plug's lateral boundary is the removed
face's own outline, and the moved cavity only has to land on the neighbour's
planar inner surface, so an **opening past a slanted neighbour** next to a
fillet computes (case 2, the harness's `run.sh slanted` corpus). It also adds
a **corner plug** where two removed faces share an edge (or three share a
vertex): their prisms in common, in common with the cavity moved out along
the **sum of their normals**, so the bar between the openings is removed
(case 3, `run.sh corners`); the plugs are **fused** into one tool before the
cut (a compound cut drops the shared region) and `recordPlugged` carries the
corner plugs' faces into the first removed face's rim. An opening through a
**curved** face and **round joins with wall sets** stay refused (status 6).
ADR-0048 (P3-10) added the 3D-print aids (`apps/web/src/print/`, no
facade or schema-version change): **Place on Bed is its own feature
`placeOnBed`** (`core/src/place-on-bed.ts`, kernel `features/place-on-bed.ts`,
dialog `features/place-on-bed.ts`; flat `face` inputs, one per body, and an
optional `spin` angle about the vertical through the face's centre (P3-17);
the kernel works out the smallest turn and the drop to z = 0 with `faceDown`
in `features/matrix.ts` on every recompute, through the same
`transformBodies` as Move, so names survive; warns when the faces are already
on the bed or a body reaches below it; also a flat face's context entry).
**Print Info** (`usePrintInfo`, `PrintInfoPanel`) sums `KernelApi.inspect`
body volumes **and areas** and turns them into the printed volume, weight,
filament length and cost (`printEstimate` in `material.ts`; the walls, line
width, infill, price and the material are the `print.material` preference, not
a document setting: `skin = min(volume, area × walls × lineWidth)` per body,
`printed = skin + interior × infill`, at 100 % infill exactly P3-10's solid
numbers; every field is a plain number of its own unit — the line width is mm
whatever the document's units — checked by `checkPrintField`; support volume
needs a slicer, so it is not modelled (P4-12)). **Overhang analysis is view state** (`viewport.overhang`,
`OverhangState`: an angle expression, a `down` axis or a picked flat `face`
(its outward normal is down, its plane the bed; P3-17), `on`), classified
per triangle on the CPU for the counts (`print/overhang.ts`: normal ·
down > sin N, bed contact excluded; `data-overhang`) and shaded per fragment
by a patch of the face material (`viewport/overhangShading.ts`,
`onBeforeCompile`, colour token `--x-error`); a row in the browser's
Analysis folder next to the section's.
ADR-0072 (P5-06) added the **wall-thickness check** (`apps/web/src/print/`,
no facade, kernel, schema or file-format change): **thickness is a ray per
triangle of the display mesh** (`print/thickness.ts`: from the centroid
`1e-4 mm` inside along the triangle's inward normal to the first hit on the
same body's mesh, `NaN` where the ray misses and never flagged; thin is
strictly below the minimum), cast once per mesh and cached by its identity
(`measureThickness`; a new minimum only re-classifies), against the **picking
BVH** (`meshBvh` in `selection/pick.ts`, one per mesh, built on demand so the
home screen's bundle keeps out of three-mesh-bvh). The analysis is **view
state** like the overhang's (`viewport.thickness`: `ThicknessState` = `min`
length expression, `on`; the default minimum is two line widths of
`print.material`, "0.9 mm" at 0.45 mm) and follows every recompute. The
panel is Make › Prepare › **Wall Thickness** (`wallThickness`, no key;
`WallThicknessPanel`, `useThickness`): Minimum as an `<ExpressionInput>`, a
"Show thin walls" checkbox, "Thinnest wall: 0.80 mm" and "Thin area: 226 mm²
in 2 bodies" or "No wall is thinner than 0.9 mm.", Done and Remove. Thin
triangles are shaded `--x-error` through a **per-node `aThin` attribute** on
the face material (`viewport/thicknessShading.ts`, always in the geometry,
mixed at `<alphatest_fragment>` so it runs after the overhang's
`<color_fragment>`: **thin wins** where both flag a triangle), the thinnest
spot is marked on a leader (`print/ThicknessOverlay.tsx`, hidden where a
section clips it or it is behind the camera), `data-thickness="min=0.9
thin=12 area=226 thinnest=0.8 bodies=1"` (`… off` while the shading is off,
`pending` while measuring, absent with no analysis) and a row in the
browser's Analysis folder (`data-thickness-row`, eye "Hide/Show wall
thickness"). **Hidden bodies are not measured or counted** (the attribute's
`bodies` is the measured count; the panel's "in N bodies" the ones with thin
area), a mesh body measures like any other, and the numbers are view-side
estimates on the display tessellation (a wall within the mesh deflection of
the minimum can be classified either way). Above `SLICE_AT` (15,000)
triangles the rays are cast in slices across animation frames with the panel
on "Measuring…" (ADR-0072's 400,000 was over its own 50 ms at the measured
300,000 rays a second — see its Results).
ADR-0047 (P3-07) added patterns: `rectangularPattern`, `circularPattern` and
`pathPattern` (`packages/core/src/pattern.ts`, kernel `features/pattern.ts`,
`pattern-layout.ts`, `pattern-path.ts`, dialogs `apps/web/src/features/pattern.ts`;
the tools are Solid › Pattern's tiles since ADR-0079). The **original counts as an instance**
(count 3 = two copies). `objects` is `bodies` (copies, or `join` into the
original) or `features`: the tool a solid feature that joins or cuts made
(`operate`'s `PreviewTool` now carries its `names`) is copied to every
placement and applied by `operate` again. A feature is referred to by
`{kind: 'feature', id}` (a new `GeomRefKind`; the engine's and the timeline's
dependency rules follow its ID, so ordering, delete-refusal and Fix
References just work; `EvalContext.featureName` is for messages). Every layout
is a list of `Placement`s (`Matrix12`, label, slot; `seriesOf`, `seriesStep`,
`angularStep`, `slotOf` in core are the shared maths); **instance faces are
`pattern:<id>:<label>:from:(<name>)` and copy body IDs come from the
instance's position, so both survive a growing count**. Many instances are
one boolean: `mergeTools` fuses instances that interfere in trees and passes
the groups as one compound (OCCT refuses a compound argument whose solids
interfere); **a pattern of a cut colours the interference graph and cuts one
class at a time** (`toolSet`, `ToolSet` in `features/operation.ts`; P3-17),
and **`operate` finds the bodies a tool touches solid by solid**
(`touchingBodies`: boxes first, then the exact distance to the solids whose
boxes meet). **P4-12's amendment made that search cheaper**: a pattern's copies
(and a mirror's) are grouped on their **boxes alone** (`mergeTools`, no exact
`distance`; over-grouping only fuses an instance that needn't have been, a
valid boolean argument) and `toolSet` colours its graph on boxes alone too,
while a feature's own tool parts (thread, hole, emboss) keep the exact test — a
10 × 10 join went 2.5 s → 1.7 s. A path is a polyline (`pathFromRefs`; the sketch output has
`curves`). Mirror's `objects: 'features'` uses the same `replayFeatures`.
The dialogs have a new field kind `features` (a checkbox list of
`repeatableFeatures`). No facade change.
**P4-12 added a skip list, count handles and a path handle** (ADR-0047's
amendment, no facade change): all three types take an optional `skip` input, the
**position labels** (`"2"`, `"m1"`, `"1x3"`) of the instances they leave out, as
the new `labels` input kind (`skipLabels`, `toggleSkip`, `isOriginalLabel` in
core). **A label names a position, so nothing in the list can go stale**: the
kernel drops those placements before any boolean (`splitSkip`; the rest is
exactly what the pattern would have made), the original can't be skipped ("The
original can't be skipped."), a label past the count is ignored **and kept**,
every instance skipped warns, and a skipped instance is previewed as a faint
ghost (the new `PreviewToolStyle` `skip`, drawn beside the rest of the preview,
never instead of it). The evaluators **report the layout** (`PatternReport`:
every instance's centre, its label and whether it is skipped, plus a
`PatternSeries` per direction — direction, step, count and where its first and
last instances are; `rectangularSeries`/`circularSeries`/`pathSeries` and
`patternReport` are pure in `pattern-layout.ts`), which comes through
`Preview.pattern` for the dialogs, so the app never repeats the layout maths
(the path pattern cannot work it out at all: its points come from OCCT). Three
new manipulator kinds: **`toggle`** (a dot on every instance's centre, filled
while it is made and a ring with a slash while it is skipped, a click skips or
keeps it; off above `MAX_PATTERN_TOGGLES` = 100 instances), **`count`** (a
handle on the last instance of each series, dragged along the row or round the
arc: `draggedCount` makes it the nearest whole number of steps reached, or, when
the measure is an extent, the count scaled by the share of it the drag reached)
and the path's **`distance`** handle at the last instance (its scale is
`count - 1`, since with the distance read between neighbours the arrow spans the
whole run). **A pattern's handles carry a `lift` (14 px)** — drawn across the
shaft, or straight out from the axis for a turn, with a tick back — because an
arrow's tip and a count handle land on an instance's centre, where its dot is;
a lifted drag measures from the origin, since where a lifted head was pressed
says nothing about the value. A `labels` **field** kind is the read-only
"Skipped" line with a Clear button; an empty list makes **no input at all**, so
every existing pattern file is unchanged. **The `labels` input kind reaches
`@extrudo/api` too** (ADR-0068): `generate.ts`'s `readInput` gives it the type
column `string[]` and `inputs.ts` maps a call's plain list to it
(`d.rectangularPattern({ …, skip: ['2'] })`), like `file` has no metadata of its
own, so **a new input kind needs a case in both**.
ADR-0049 (P3-04) added hole: `packages/core/src/hole.ts` (one feature type
that **always cuts**: `plane`, `points`, `x`/`y`, `type` simple /
counterbore / countersink, `extent` blind / through, `diameter`, `depth`,
`tipAngle`, `cb*`, `cs*`, `flip`; `holeSettings`, `holeInputs`, and
`HOLE_PRESETS`: M2 to M8 normal-fit clearance with counterbore and
countersink sizes, M2 to M5 heat-set inserts), the evaluator
`packages/kernel/src/features/hole.ts` (**no facade change**: each hole is a
half section `holeSection` turned by `namedRevolve`, the holes merged by
`mergeTools` and cut by `operate`; depth is to the end of the full diameter,
the drill point adds to it; faces `hole:<id>:side:wall|tip|floor|cbwall|
cbfloor|cone`, prefixed `<point>.` with sketch points; a hole that cuts
nothing is an error, some of several a warning) and the dialog
`apps/web/src/features/hole.ts`. **A click on a face places the hole**: the
plane picker passes the pick ray's world point (`SketchTarget.at`), and a
spec's `placeAt` turns it into X and Y (and makes a click add, not toggle,
the face); `FeatureDialogSpec.onChange` lets the Preset dropdown fill the
sizes (the preset is not an input: `presetOf` shows the preset the sizes
match). **Sketch points** are `sketchEntity` refs to points
(`SketchOutputData.points`); a dialog field with `sketchPoints: true` turns
on the hidden selection-filter key `sketchPoints`, the view then draws and
picks the points of the shown sketches. A hole is a patternable feature
(`repeatableFeatures` counts it as a cut).
ADR-0050 (P3-13) hardened things: `packages/kernel/src/fuzz.test.ts` makes
seeded random edits on `fixtures/benchmarks/*.extrudo` as the app would
(solve, recompute warm with `strictLeaks`, sync projections) and fails on a
crash, an "Internal error", a leak or a warm/cold difference (add new
fixtures to its list). **Big sketch changes are solved in steps**
(`solveGradually` in `@extrudo/sketch/inference`, used by the host's
`settle` and `settleProjections`): planegcs takes the nearest solution and
dimensions are unsigned, so one solve put B2's inner wall on the far side of
an edge that moved further than the wall. `loadDocument` **leaves out
unknown keys** (`LoadResult.dropped`) and reads a newer format version when
only keys are new; `loadNotice` words it, `ProjectStore.load`/`importFile`
take `{ onNotice }`, the app shows it when the project opens; the engine
ignores unknown feature input names with a warning. Versions: the index is
rewritten under `ProjectStoreOptions.lock` (Web Locks in the browser),
records `next`, and `deleteVersions` exists (Delete, "Delete older
versions"). A recompute's first new error is a **quiet** notification
(`ToastOptions.quiet`: history only) with Edit (`shell/recomputeErrors.ts`).
`exportMeshes(…, onProgress)` meshes body by body; `false` cancels;
**`RecomputeEngine.hold(bodies)` keeps shapes alive across yields**.
Silhouettes use `silhouettePlan` (facing per node). `e2e/a11y.spec.ts` is an
axe audit of the main screens in both themes (`KNOWN` is empty since P3-17).
ADR-0051 (P3-08, first half) added **Offset Face** and **Press Pull**:
`packages/core/src/offset-face.ts` (feature `offsetFace`: `faces`, `distance`,
**positive moves along the outward normal**, so a pad grows and a hole's wall
closes in), the evaluator `packages/kernel/src/features/offset-face.ts`
(**every face keeps its name**: the facade's face-to-face `generated` is read
as `modified`, `facesKeepNames`) and the facade's `offsetFaces(shape,
distance)` (`BRepOffset_MakeOffset` with a global offset of 0, `SetOffsetOnFace`
on the picked faces, sharp `GeomAbs_Intersection` joins, on a copy, builder on
the stack; the skin is closed into a solid by hand; a result must be valid,
have grown or shrunk the right way and keep the moved faces at least the
distance from their images, since OCCT returns valid junk for a wall pushed
past a cylinder's axis; bisection gives `[status, value]` read through
`OffsetFaceError.problems`; solids with a sealed void are refused, and **so are
bodies where one smooth chain has a sharp edge inside it** (two fillets
meeting at a corner, `smoothChains`): OCCT's offset traps the wasm heap on
them whichever face is offset, even the floor). **ADR-0051's amendment
(2026-10-11)**: a notch across a cylinder's seam made OCCT's offset return a
null shape for every face, so a body with a seam is retried on a copy with its
closed faces divided (`ShapeUpgrade_ShapeDivideClosed`) and merged back
(`UnifySameDomain`), the history composed through the three steps
(`DividedOffset`), and `offsetIsGood` also asks `farFacesKept` (a face neither
moving nor next to a moving one keeps its area and centre), which refuses the
valid junk OCCT can make of a face pushed through the body.
**ADR-0051's amendment (2026-10-25): a flat face OCCT can't offset is moved by
extruding it and fusing or cutting the prism** (`buildPrismOffset`, tried after
the plain offset and the seam-divided retry, and in `offsetWorks` for the
bisection). It runs **only behind `prismOffsetGate`**: every picked face a plane
and `moving == picked` (no smooth neighbour rides along), and every face sharing
an edge with a picked one a plane square to its normal (|dot| < 1e-6) or a
cylinder parallel to it — a slanted neighbour is refused (the prism would step
over it instead of extending it). The result must be a valid single solid with
one shell whose exact volume is the input's plus each moved face's area times the
distance; its history (`PrismOffset`) maps each picked face to the prism's far
cap and every other face through the Boolean's `Modified()` after
`SimplifyResult` (the picked face is modified, not deleted, so it keeps its
name). Do not extend the gate to slanting neighbours without handling their
extension.
**ADR-0051's amendment (2026-10-25b): the fallback before the smooth-chain
refusal.** When `smoothChains` finds a crease inside a chain (status 6), `offsetFaces` first tries `buildPrismOffset` if **no crease is between two
non-planar faces** (`curvedCrease`); a fillet corner (two curved faces at a
crease) keeps the refusal, and OCCT's offset is never reached on a sharp chain.
Details in ADR-0097's 2026-10-25b amendment.
**ADR-0051's amendment (2026-10-14): a round next to a moved face keeps its
radius.** The evaluator passes the unpicked fillet rounds (name `fillet:…` or a
copy of one, cylinder or torus) of the picked faces' smooth chains
(`roundsNextTo`; `Kernel.offsetFaces(…, blends)`, facade `pushBlend`, cleared by
`clearArgs`); the facade first tries `buildReblendedOffset` (remove the rounds
next to a moving face with `BRepAlgoAPI_Defeaturing`, offset the picked faces,
re-fillet each round at its radius between its two smooth sides; the moving set
doesn't pass through a round, so faces past it stay) with the history composed
in `ReblendedOffset` and **each old round face recorded as modified into its new
face** (keeps its name); any failure falls back to the plain offset unchanged.
A picked round is offset as before. **ADR-0051's second amendment
(2026-10-14): only with the input `keepRounds` on** (`bool`, optional;
absent or off passes no rounds, so every offset saved before computes as it
did; no format bump, no migration). The dialog, `offsetFaceInputs` and the
`.f3d` import write it on; the dialog's toggle "Keep rounds' radius" (read as
off for an old offset, `fromInputs`) makes the face field (`keepRounds:
'keepRounds'` on the selection field) pick through the kernel's `smoothFaces`
(`features/offset-face.ts`; engine, service, `KernelApi`, `Recomputer`): the
chain walked across shared edges but not into a kept round (`isKeptRound`, the
`roundsNextTo` rule), a click on a round takes its whole chain, walls are
started first; the kept rounds' face IDs live in the values' labels under
`keptRoundsKey(field)` (no input) for the info line "N rounds keep their
radius", re-asked after each pick, on edit and when the toggle changes (which
re-picks: on drops rounds, off adds whole chains).
**OCCT moves the faces that run smoothly into a picked face together** (angle
under 4 degrees), so the facade's `tangentFaces` and `KernelApi.tangentChain(…,
kind)` let the dialog's face field (`tangentChain: true`) pick the whole chain
like fillet's edges. **Press Pull (`Q`) is a command, not a feature**
(`features/pressPull.ts`, `pressPullTarget`; `AppShell.run`): it opens the
dialog that fits the selection with it filled in, a profile Extrude, a face
Offset Face, an edge Fillet, or toasts what to select. **Extrude and Revolve
propose their operation through one rule** (`features/operation.ts`:
`proposeSweep`, `isOnBody`; `extrudeTravel`, `revolveTravel` say which way the
sweep leaves the face): new body for plain profiles, join out of a body or both
ways, cut into it, for faces and for profiles of a sketch on a face. Patterns
of faces did not fall out of Offset Face and stay open.
ADR-0053 (P3-08, second half; B6 of P3-14) added **Split Body**, **Scale** and
**Draft** (core `split-body.ts`, `scale.ts`, `draft.ts`; kernel
`features/split-body.ts`, `scale.ts`, `draft.ts`; dialogs of the same names;
tools in the Modify tab since ADR-0079: Split Body and Scale in Transform, Draft in Modify; no keys). **Split Body needs no facade
change**: each side is the `common` of the body and a box on that side of the
plane (placed by `transform`), the two sides named as one compound so a face
cut in two is `#1`/`#2` (names stay unique across bodies, which `resolveRef`
needs) and the plane's faces `split:<id>:cut:above|below`; `splitSolids` gives
the largest piece the body's ID; `keep` both/above/below (above = along the
plane's normal). **Scale** is the facade's `scale(shape)` (six staged numbers:
centre and X/Y/Z factors > 0; centre default the bodies' box centre,
`centreOf`): equal factors through `gp_Trsf`, unequal through
`BRepBuilderAPI_GTransform`, **which makes every surface and curve a B-spline**;
`restoreCanonical` puts flat faces back on planes and straight edges between
them on lines (`BRepTools_ReShape`), history through `ModifiedShape` (its
`Modified` is broken) in `recordImages`. **Draft** is the facade's
`draft(shape, point, normal, angle)` (staged faces; neutral plane through the
point, its normal the pull, `flip` reverses; positive narrows along the pull):
`BRepOffsetAPI_DraftAngle` on a copy (`ConnectedFaces` throws: don't call it),
faces other than planes, cylinders and cones and planes parallel to the
neutral plane refused before OCCT runs, **results whose faces crossed refused**
(edge ends out of order through their vertices' images, a cone's tip inside
its face), the largest angle by bisection, `DraftError.problems`. Every face
keeps its name through all three; Scale copies are renamed like Move's. The
Draft dialog's angle arc starts along the pull. B6 (wall hook) is three joined
boxes, Draft1 on the arm about the plate's front face, Fillet1 on the plate's
top edges and the inside corner (`e2e/benchmark-b6.spec.ts`, fixture
`b6-wall-hook.extrudo`, in the fuzzer's list).
ADR-0052 (P3-12) added onboarding (`apps/web/src/onboarding/`, no kernel,
facade or schema change). **The tutorial reads the design, never clicks**:
`tutorial.ts` has five steps (sketch, a sketch with four lines, a dimension, an
extrude, a fillet/chamfer/shell) as pure `done({doc, mode, activeTool})`
functions, the current step is the first undone one at or after the "Skip step"
floor, so undo steps it back and any route works; **a new step needs a
`done` over document facts, not a flag**. The card (`TutorialCard`) is not
modal, takes no focus, is an `aria-live` region and hangs under the toolbar
tile `[data-tool="<id>"]` (every tile has `data-tool`; `useTargetBox` polls
it), Esc closes it while focus is in it. It runs on an empty design: the home
card, the Menu's Tutorial and the Ctrl+K command `tutorial` start it (a design
with features gets a new one: `FileActions.startTutorial`, `requestTutorial`
taken once by `useTutorial`); the `onboarding.tour` preference (`new` shows
the home card, `started`, `dismissed`, `done`) is all it remembers. An
empty design shows no hint (`ViewportHint` was removed in the owner's UI review 3,
R3-15; ADR-0052's amendment). **The
home screen's gallery is `home/gallery.ts`** (the Wall bracket from code, B2,
B4, B5 from `fixtures/benchmarks/*.extrudo` as hashed assets through
`readArchive`, so migrations apply and they are precached; each opens as a copy
under a new ID with its checked-in `home/templates/*.png` as thumbnail).
**Tooltips take a `demo` slot** (`ToolDemo`, a muted looping `<video>` of
`public/demos/<toolId>.webm`, rendered only while the tooltip is open, a still
under reduced motion, removed on a load error); **demos are not precached**
(`SKIPPED` in `precache-plugin.ts`, and `sw.js` leaves `/demos/` to the
network); `DEMO_TOOLS` in `demos.ts` lists the tools that have one (every tile of the Solid, Modify, Construct, Make and
Sketch tabs since the owner's UI review 3, R3-16, and of the Drawing tab with Finish Drawing since P6-24 S6;
`WHOLE_TABS` in `demos.test.ts` checks it per
tab; and every tool of the Sketch tab's ▾ menus but Import Drawing since ADR-0116's batch 5) and `demos.test.ts` checks it against the files (150 kB each, 6 MB in all). **`pnpm demos`**
(`scripts/record-demos.mjs` → `e2e/record-assets.spec.ts`, which skips itself
without `RECORD_ASSETS=1`; `-g "demo: extrude$"` records one) records the clips and the template pictures through
the real app: a screenshot loop (`e2e/demo-recorder.ts`) piped into Playwright's
own ffmpeg (`playwright install ffmpeg`: MJPEG in, VP8 out, `crop`/`scale`
filters), a drawn cursor in the page. **A clip is framed round the action**
(ADR-0052's amendment of 2026-10-11): a 400 × 250 px region (`FRAME`) that
`frameWorld` zooms the geometry into and pans clear of the browser, toolbar and dialog
(`safeArea`), no chrome and no text the clip depends on; each scene imports its small
design from `fixtures/demos/<tool>.extrudo` (written through `@extrudo/api` by
`packages/cli/src/demo-designs.test.ts`, `WRITE_FIXTURES=1`), pans with the nav bar's
Pan tool and a left drag (a right drag opens the marking menu), and is encoded again
at a lower bitrate when it is over 140 kB (200 kbit/s first). Look at three frames of every clip at 236 px before
committing it. **A scene that picks planes keeps its bodies in front of the origin planes**
(x > 0, y < 0 in the home view): their squares show while a field picks planes and take the
click (`constructScene`); a sketch scene draws its shapes with Ctrl held so nothing is
inferred (`sketchScene`); Send to Slicer's clip is the Export dialog, because the web build
that records has no slicer (ADR-0052's amendment of 2026-10-15).
ADR-0054 (P3-15) prepared the public release: **hosting is Cloudflare Pages**,
deployed by `.github/workflows/deploy.yml` (after CI succeeds on main; skips
cleanly without the secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`;
the owner's steps are in `docs/deploy.md`). **`apps/web/public/_headers` is
the host's header file and is also applied by `vite preview`** (the global
`/*` block, read by `pwa/headers.ts`), so every e2e spec runs under COOP
`same-origin`, COEP `require-corp` (the app loads nothing from other origins:
fonts are bundled) and a CSP; **a new feature must not load a cross-origin
resource or evaluate strings**: script-src has had no `'unsafe-eval'` since
ADR-0067 §H1 (both WASM builds with `DYNAMIC_EXECUTION: 0`, zod's JIT off),
and `e2e/hosting.spec.ts` fails on any violation. Cloudflare **joins** the
headers of every matching rule, so Cache-Control rules must not overlap (tested).
**The app's public address is `SITE_URL`** (`pwa/site.ts`, default
`https://app.extrudo.org` since ADR-0057; `__SITE_URL__` in `index.html`):
never hard-code a domain (`extrudo.app` was taken). **The service worker never serves a redirected response** (Pages
redirects `/index.html` to `/`; Chrome fails such a navigation with
`ERR_FAILED`: `plain` in `sw.js`, ADR-0054 amendment). **The service worker waits** instead of
`skipWaiting()` on update: `platform/updates.ts` watches the registration,
`useUpdateNotice` (home and project pages) shows "A new version of Extrudo is
ready." with Reload, which runs `saveEverything()` (`project/autosave.ts`, every
live autosaver) before activating and reloading, and refuses when a save
failed. **A page that already runs the waiting version** (installing rewrote the
precached `index.html`, so a plain reload brings it) **lets the worker take over
quietly** and shows no update: `pageIsOlder` compares the page's entry script with
the precached `index.html`'s; a page older than an already active worker (another
tab let it in) still shows the update and Reload only reloads (amendment
2026-11-23, issue #273). An e2e update must change `index.html`'s entry script
too (`publishUpdate` in `e2e/pwa.spec.ts`), or the page counts it as its own. `scripts/check-licenses.mjs` (in `pnpm lint`) allow-lists the
production dependencies' licenses; **a new dependency with a new license needs
the allow-list and `NOTICE`**. The repo has README, CONTRIBUTING,
CODE_OF_CONDUCT (contact `conduct@extrudo.org`, forwarded by Cloudflare
Email Routing: `docs/deploy.md`), SECURITY (GitHub private reporting), issue
forms and a PR template; `docs/file-format.md` is MIT.
ADR-0057 (2026-10-03) split the addresses: **`extrudo.org` is a landing page**
(`apps/site`: static Vite page, brand tokens, no internal packages, its own
stricter `_headers` (which allows Cloudflare Web Analytics' two hosts, the
amendment; the app has no analytics), addresses (and the contact email) from
`apps/site/addresses.ts`), **the stable app is
`app.extrudo.org`** (Pages project `extrudo`, production, deployed only by a `v*`
tag whose commit passed CI on main, or "Run workflow" target `stable`) and **the
latest build is `edge.extrudo.org`** (branch `edge` of `extrudo`, every green main
run, with the landing page in project `extrudo-site`); `deploy.yml` has `plan`,
`app` (per channel) and `site` jobs. The site's **`public/sw.js` retires the
app's old service worker** at extrudo.org (skipWaiting, delete caches,
unregister, reload; handles the old app's `SKIP_WAITING`), and `#/<route>` links
go on to the app. The walkthrough's nine pictures
(`apps/site/src/images/walkthrough/`) are recorded from the real app
(`pnpm demos -g walkthrough`, `e2e/record-assets.spec.ts`). **The amendment of
2026-10-05 made the landing page dark only** (`site.css` re-declares the dark
tokens with `:root:root`; `tokens.css` and the API docs still follow the system
theme), put its content in `index.html` (no runtime DOM building; **no `style`
attribute anywhere**: category colours are `.cat-*` classes, icons an SVG sprite
used with `<use>`, scripts write only through the CSSOM), added **the parametric
toy** in the hero (`toy-model.ts` pure and unit-tested, `toy.ts`; the build writes
the default tray into the page) and **a pinned scroll stage** instead of the sticky
side-by-side walkthrough (`walkthrough.ts`: the app's window tilted below the
hero, the scroll deals the nine pictures like a deck, a timeline rail of chips with
the amber marker; the `ol` of figures stays, visually hidden, for screen readers).
ADR-0055 (P4-01) added **Sweep, Loft and Coil** (core `sweep.ts`, `loft.ts`,
`coil.ts`; kernel `features/sweep.ts`, `loft.ts`, `coil.ts`; dialogs of the
same names, Solid › Create's tiles since ADR-0079, no keys; all three patternable). The
facade's `pathSketch` (curves staged with `sketch*`, placed in a frame: paths
stay exact; the sketch output's `exact` curves feed it), `pathEdge`,
`pathWire` (chains pieces in any order), `helix` (**one edge per turn**: one edge for all turns made booleans slow and wrong), `sweep` (MakePipeShell per
wire, holes cut out with history; follow = corrected Frenet, fixed, binormal
for coils; **twist through an auxiliary spine** on a rotation-minimising
frame, refused on sharp paths; **scale through a `Law_Linear`**; a failed pipe
is retried from another section edge, since OCCT's result depends on the
wire's first edge) and `loft` (ThruSections; **a closed ring needs the
sections lined up by `BRepFill_CompatibleWires` first**, or OCCT caps it; rings
skip the self-intersection check, which flags their seams). **The profile
travels from the path's end nearer to it**, so it need not touch the path — but
it lands exactly where its sketch drew it, so a sweep **warns** when its
centroid is more than max(1 % of the path's length, 0.5 mm) from the path's
start line (`PROFILE_PLACEMENT`, `placementOffset` in `features/sweep.ts`:
measured across the path, so a section drawn anywhere along it is fine and only
its offset is wrong — B10 got 6 mm walls instead of 3). **The placement line
(ADR-0055's amendment, 2026-10-07)**: the evaluator also reports a
`SweepReport` (`{ kind: 'sweep', offset, limit, pathLength }` through
`Preview.sweep` as the emboss report travels) and the dialog's read-only
Placement line (`[data-info="placement"]`) says "Profile on the path's
start." or "Profile 6.2 mm from the path's start: the sweep carries it where
it is drawn." before OK.
Names: `sweep|loft|coil:<id>:cap:start|end`, `side:<source>` (`#n` per path
piece; a loft side after its earliest section's edge, `nameLoft`). `helixSweep`
(`features/coil.ts`: frame, radius, pitch, turns, taper, hand, any section
curves) could later serve P4-02's threads, which use their own `threadSweep`. Native harness: `spikes/p4-01-harness`
(`run.sh`, `run.sh leaks [n]`, `syntax.sh`, `occt-src.sh`). **Feature patterns
skip repeats that lie on the original** (`distinctPlacements`: a coil cut
repeated at distance 0 took OCCT 44 s). The fuzzer also edits
`fixtures/benchmarks/p4-01-sweep-loft-coil.extrudo` (written by
`features/sweep-loft-coil-fixture.test.ts` with `WRITE_FIXTURES=1`).
ADR-0056 (P4-02) added **modeled threads**: feature `thread` (`core/src/thread.ts`:
`faces`, `diameter`/`pitch` (**both absent: the kernel fits the ISO coarse thread
to each face**, `autoThread`), `extent` full/length, `length`, `offset`, `flip`,
`hand`, `tolerance` (radial, into the part's material; default 0.1 mm, the dialog
proposes the parameter `tolerance` when the document has one), `chamfer`;
`THREAD_PRESETS` ISO coarse/fine, UNC, UNF; `threadRadii` the ISO 68-1 basic
profile). **P4-12 (ADR-0056's amendment)** added a `profile` input (`iso`
default, `trapezoidal`, `buttress` with `loadFlank`, `bottle`) and the one
profile table `threadProfile(profile, pitch)` in `core/src/thread.ts` (lines
and arcs in (axial, radial) plus the depth), which the kernel's `toothSection`
stages so it knows no angles; `threadRadii(profile, …)` places the depth and
`THREAD_PRESETS` gains a Trapezoidal group and PCO-1881. The evaluator
(`kernel/src/features/thread.ts`) cuts ring − tooth per
face: the tooth swept by the facade's `threadSweep` (one helix edge per turn: one
long edge broke the boolean), lead-ins where the facade's `threadFace` says an
end is open; it always cuts, so it is patternable. Faces
`thread:<id>:side:f<k>.crest|flank0|flank1|root|end0|end1|lead0|lead1`. **P4-12 (ADR-0056's second amendment, 2026-10-07)** added **multi-start threads**: an optional `starts` input (unitless `expr`, 1 to 8, stored only when not 1) makes the helix's lead `starts × pitch` while the tooth keeps `pitch`; each piece has one tooth per start (the same section a pitch higher, faces `f<k>.s<j>.<role>`), the teeth one compound cut in one boolean, and `MAX_TURNS` counts turns per helix. **Its third amendment (2026-10-07)** added **tapered threads**: no input, the face decides — `threadFace` reads a cone too (`ThreadFace.taper`, the half angle signed along the axis, `radius` at `from`), the radii hold at the cone's small end (`ThreadPlan.anchor`) and every section moves by `shiftAt` with the slope, `threadSweep`'s trailing `taper` sweeps the tooth on a conical helix (`helixWire`, shared with `helix`, each keeping its own construction so straight threads and coils are bit for bit as before), an **NPT** preset group (`npt-1q8` … `npt-1`, `taper: NPT_TAPER`) fits a cone within 0.2° of 1:16 with Size `auto` (`autoTaperThread`), NPT on another taper warns and is cut with the face's, and the report (`ThreadReport`) gives the dialog's Thread line ("NPT 1/2", "Ø20 × 1.5, taper 5°"); BSPT is deferred. Native harness `spikes/p4-12-thread-taper/`. **Its fourth amendment (2026-10-31)** adds the **`print45` profile** (45° flanks, 0.2 P crest and root flats, 0.3 P deep: it must tile one pitch and be symmetric inside and out; mates only with itself), the **`print` preset group** ("Print 10 × 2.75", ids `print-<d>`: ISO coarse diameters M4–M30 at the pitch as deep as the coarse thread, rounded to 0.25/0.5 mm, so the minor stays ISO's; keep the table's rule, don't tune single rows), **Fit the face for `iso` and `print45`** (`autoThread` by preset group, each size's minor from its own profile's depth; other profiles without a size are refused), the **hole-at-nominal rule** (a hole within 0.01 mm of a size's diameter is that size: holes only) (its warnings for a hole wider than the minor or a shaft thinner than the major were replaced by the fill, the fifth amendment), and the dialog's **Fit** choice (Tight 0.05 / Normal 0.1 / Loose 0.2 mm / Parameter / Custom; not an input: only `tolerance` is stored). Sources of these ideas are listed in `docs/references.md` ("Threads in other tools"); the ScanRuler plugin there is AGPL-3.0-only: never copy its code or text. **Its fifth amendment (2026-11-01), the fill:** a hole wider than the part's crest (minor + tolerance) — one at or past the root included — or a shaft thinner than it (major − tolerance) gets `ThreadPlan.fill`, a **sleeve** over the thread's run (`sleeveOf`: hole `crest − reach/2` to the face, shaft the face to `crest + reach/2`, both edges on a cone's slope; faces `f<k>.fill|fillWall|fillEnd0|fillEnd1`) fused to the face's body alone before any tool is built (all sleeves first, bodies chained through a `step` context, then the tools merged and cut once); the ring and lead-ins are then built with `radius` = the crest. Keep the sleeve's band **inside the ring's** (so only the tooth of it survives and no face coincides with the crest flat) and its other side exactly on the face (the fuse's `simplify` merges it). A hole's sleeve whose run reaches either end of the face is trimmed by `common` with the **hull** (the hole's `removeFacesPick` group removed by `removeFaces`); a `RemoveFacesError` leaves the face as drawn with the `unfilled` warning — except a hole **at or past the root** (`ThreadFill.required`): without the sleeve nothing would be cut, so the feature is an **error**, and the old hole-at-the-root refusal is gone; a shaft's sleeve is never trimmed (it lies inside the ring and never reaches past the face). The only word is a **note** when the face's *diameter* is off the crest's by more than the thread's depth ("… it is filled in to it along the thread." / "… built up to it …"). No facade change; tests `thread-fill.test.ts`. **Its sixth amendment (2026-11-03): the lead-in runs through the end**: the facade's `threadFace` returns `across0|1` (how far the faces across an open end reach past it, from their vertices; 0 for a flat or not-open end) into `ThreadFace.across` / `ThreadPlan.across`; at an end with the lead-in, `leadCapSection` (the lead-in's 45° cone continued from the end plane to `across` past it, out to `leadSection`'s outer bound, a shaft's stopped short of the axis) is revolved and merged into the tool, so a chamfered shaft end or a countersunk mouth leaves no collar; keep it **bounded by `across`** (an unbounded cone nicks a thinner stem and points at the axis) and **starting at the end plane** (started inside the run its cone lies on the tool's lead-in faces and the fuse goes invalid); the cone **stops where material continues** (`threadFace`'s `beyond0|1`, 18 numbers: the radius at the far edges of the faces across where the face across them doesn't turn away, or, through one that does, across its other edges; a shaft the largest, a hole the smallest; 0 when nothing continues): a shaft's never under it, a hole's never past it, then a cylinder at it (`leadCapSection`'s fifth corner, or that cylinder alone when the cone starts past it), so a stem or a counterbore past a chamfer runs up to the thread with no neck; faces `f<k>.lead<end>` (the same cone name), `f<k>.lead<end>step` (the 0.1 P annulus on the end plane) and `f<k>.lead<end>beyond` (the clamp's cylinder). **Its amendment of 2026-11-10** adds the **`whitworth` profile** (BS 84, 55°, the BSP G form: `2H/3 = 0.640327 P` deep, flats `P/12` each side, the same inside and out, through `straightTooth`; the standard's crest and root arcs are not modelled: rounding both crest corners at its `r` leaves a zero-length crest edge). A new value of the stored `profile` enum: keep `docs/file-format.md`'s `profile` row and the profile paragraph in step; no presets, refused without a size like the other non-ISO profiles. About
0.1 s per turn (booleans); **the facade's booleans used to build twice** (fixed
in `finishBoolean`). Native harness: `spikes/p4-02-harness/`.
ADR-0058 (P4-03) added **sketch text**: the `text` sketch entity (`core/src/sketch/schema.ts`,
sized and placed by two points, so its height is the cap height and its
direction the rotation), shaped by opentype.js **only in `@extrudo/sketch/text`**
behind core's shaper registry (`registerTextShaper`, `placeText`,
`textPolylines`; the curves are `<text>.<n>` sub-IDs of lines and exact
B-splines, so no facade change). Rules a change must keep: **a font ID never
changes its file** (`family-style@n` in `packages/fonts`), **the whole-text
reference is `{kind:'sketchEntity', id:'<sketch>/<text>'}`** (`partsOf` in
`kernel/src/features/sources.ts`: every ink region of that text, and it survives
editing the string, the font and the size — per-letter profile IDs don't),
**ink regions are marked** (`Profile.text`: a region whose whole boundary is one
text's sub-curves and whose interior has a non-zero winding number; counters
have winding 0 and stay open), and **`KernelApi.addFont` sends a font before the
recompute that needs it** (`Recomputer`, and `fonts.ts` on the UI thread, which
bumps a version every text-geometry cache keys on). The tool is `text`
(Shift+T) in the Create group with its panel in `panels.tsx`; the draft lives in
`textDraft.ts` so the panel doesn't pull the tools' chunk in with it.
**Amendment of 2026-10-21:** five more bundled fonts, stand-ins with the widths of the
families `.f3d` files use most (ADR-0083's amendment of the same day): `arimo-regular@1`,
`arimo-bold@1`, `archivo-narrow-regular@1`, `archivo-narrow-bold@1` and
`sofia-sans-extra-condensed-bold@1` (the one subset with Cyrillic `U+0400-045F` too).
They are ordinary bundled fonts (picker, CLI, precache). Re-running `build-fonts.sh` gives
every pinned font new bytes: commit only the new files (`packages/fonts/README.md`);
`index.test.ts` checks that the manifest lists exactly the files in `fonts/` and each
family has its `OFL-<family>.txt`.
ADR-0059 (P4-07) added the **Customizer and configurations**: a user parameter
carries an optional `customizer` (`min`, `max`, `step`, `group`) that exposes it
for changing, and a design holds named value sets (`configurations[]`). Core is
`packages/core/src/customizer.ts` (commands `setParameterCustomizer`,
`addConfiguration`, `updateConfiguration`, `removeConfiguration` and
`setParameterExpressions`; pure helpers `customizerRows`,
`configurationChanges`, `currentConfigurations`, `capturedValues`,
`isPlainValue`; `removeParameter` drops a deleted parameter from every
configuration). The app is `apps/web/src/customizer/` (the panel, its
controller) plus the Parameters dialog's star and its Min/Max/Step/Group row with
a Clear button each (since ADR-0086: an inspector with a Customizer switch, ranges as
expressions, the group on the parameter). **Every parameter write goes through the shell's `apply`**,
applying a configuration included (so the sketches whose dimensions use a
parameter are re-solved in the same undo step, ADR-0016); **no stored active
configuration** — one goes stale after any edit or undo, so the panel shows the
one whose values the document has ("Custom" when none); **ranges are slider
ranges, not limits** (a value outside is kept and the row warns); **a slider drag
is one undo step** (a transaction, which is why `useShortcuts` asks
`ownsKeys`, so Ctrl+Z after a focused slider still undoes the drag);
**the templates' exposure lives in `home/gallery.ts`**, not in the fixtures (the
benchmark e2e specs rewrite those), applied to the copy through core's commands.
ADR-0060 (P4-04) added **emboss and deboss**: one `emboss` feature
(`core/src/emboss.ts`) with a `mode`, which puts the profiles or a whole text of
a sketch in any plane **parallel** to a face **onto** that face in one step —
Emboss joins material outwards, Deboss cuts inwards, and only the body that owns
the face is touched. A **flat** face's profiles are moved onto its plane (a
translation along its outward normal) and swept with `namedPrism`; a
**cylindrical** face's are **wrapped round it** through `Kernel.wrapOnCylinder`
(the evaluator `kernel/src/features/emboss.ts`), where the map `(s, z) →
(s / R, z)` is exact: a line to a line, a circle to an ellipse, a B-spline pole
by pole, both caps exact surfaces on R and R ± depth and the walls between them
exactly radial. **The frame rule**: the sketch plane's normal must be square to
the axis (within 1e-6), `r` points from the axis towards the sketch plane,
`across = a × r` and `corner` is the foot of the axis on the plane (the plane's
distance from the axis doesn't matter); which way round the wall the letters
grow is the face itself, read with `Kernel.threadFace` — a boss's wall is convex,
a hole's concave — so an emboss on a hole fills its free space in and a deboss
cuts into the material round it. Names are the prism's: `emboss:<id>:cap:end` and
`…:side:<sketch curve>` per wall (`namedWrap`, whose history is a prism's).
**P4-12 (ADR-0060's amendment)**: a **cone** wraps the same way (facade
`wrapOnCone`, the cylinder's map with the frame on the axis at the profiles'
area centroid's height, `z` along the generator; `coneFace` gives convex or
concave), and **any other face** (sphere, torus, free-form) takes the profiles
**projected** along the sketch's normal (`projectOnFace`: the prism `common`
the face's thick piece, a sphere's or torus's exactly concentric; refused past
the face's edge or outline as seen from the sketch); the method is no input but
an `EmbossReport` (`Preview.emboss`, the dialog's read-only "Method" line). A
cone also takes a sketch on a plane parallel to one of its tangent planes (the
normal at 90° ± α to the axis), turned about `across` through the profiles'
centroid until the plane runs along the axis first (`rollOntoAxis`); any other
plane is refused with "Sketch on a plane parallel to the cone's axis, or to one
of its tangent planes, to emboss on a round face." A wrap may run up to a whole
turn ("The profile is wider than the face's circumference."). With `tangent` (a `bool` input, default off) the profiles are
laid on the face first (`layTangent`): the anchor is the nearest `faceHit` of
the line through their area centroid along the sketch's normal (a tie goes the
way the normal points; no hit is "Tangent to the face needs the face in front
of the profiles: the line through their centre along the sketch's normal misses
it."), they fold about the centroid onto the face's outward normal there (a
sketch facing away turns over about the sketch's up first, so up stays up), and
the face's method runs on the laid profiles — a projected face moves them out
by depth + 1 mm along the normal first. The report gains `anchor` (origin,
normal) for the dialog's arrow; with `tangent` off the golden table stays
byte-identical. Native
harness `spikes/p4-12-emboss-faces/`. The second amendment's facade (2026-11-04): `faceHit` (the line's hit with the bounded face nearest the point either way, a tie the way the line points, and the outward normal there; `Kernel.faceHit` is `undefined` on a miss), `faceSlab` (a face's simple-offset slab, history `first`/`last` from the face and `generated` from each of its edges by the edge's index in the body) and `projectOnFace`'s last argument `clip` (no past-the-edge refusals, a partial sphere or torus takes the simple offset, walls of the slab get no history; with `clip` false every result must stay byte-identical). **Several faces** (B3, `embossOnFaces`): `face` takes faces of one body ("Pick faces of one body to emboss on."); each face's piece takes its method as alone, then the mixing rule (any projected face, a flat face not parallel to the profiles included, makes every face but the parallel flats projected), and is clipped to its face — moved and wrapped pieces `common` `faceSlab` (outward = emboss, for holes too), projected ones through `projectOnFace`'s clip (a part that misses that face is skipped on that exact message) — then `mergeTools` fuses the pieces; **one face takes the old path, unclipped, so its names, messages and the golden table never change**. A face with no piece warns "No letters land on face *k*."; none at all, or a tool that misses the body, is "The profiles don't touch the faces."; the walls with no history (from the slab or the clip) are renamed `emboss:<id>:clip:<k>` per piece (`renameFaces`, `naming/names.ts`; a face role in `EMBOSS_FACE_ROLES`) before the merge. `EmbossReport.faces` lists each face's method in order (`method` = `faces[0]`, also for one face), `embossMethodsText` the dialog's line. The tool is `emboss`, a tile of Solid ›
Features (ADR-0079), no key; `e2e/emboss.spec.ts` covers both kinds of face
in both modes. The dialog (second amendment): **Faces takes several faces** (no `max`), `tangent` is stored only while on (`toInputs`), the method line is `embossMethodsText`, and the depth arrow stands at the report's `anchor` only with the toggle on. A flat face's outward normal for the emboss comes from `describe`, not `surfaceGeometry` (a chamfer face's plane axis points into the body: the pad grew inwards); `e2e/emboss.spec.ts` also has a tangent plane on a cone, Tangent to the face on a chamfer and two faces across a fillet's seam. Native harness: `spikes/p4-04-harness/`.
ADR-0061 (P4-03b) added **user fonts as attachments**: `doc.attachments` holds
only what each file *is* (name, file name, media type, SHA-256, size) and the
bytes live beside the document — `projects/<id>/attachments/<sha256>` in the
project store, `attachments/<sha256>` in the `.extrudo` file, one copy however
many attachments or versions name that hash. Rules a change must keep: **the
bytes are written before the document that names them** (`writeAttachment` then
`addAttachment`, and `importFile` likewise; one design must never name a file
that isn't there), **a text's `attachment:<id>` font must exist in
`attachments`** (the schema refuses the document, so don't route it through a
command to "repair" it), **WOFF2 is refused** from the file name (opentype.js
can't read it), **garbage collection runs only from `saveVersion` /
`deleteVersions`** (`collectAttachments`, under the version lock — never per
autosave), and **the size limits live in storage** (`writeAttachment`, plus
preflight before an import or copy writes files; ADR-0066 raises the limits to
25 MB a file, 100 MB a design). Preflight checks the document and each saved
version separately, counting a hash once and using at least the bytes' actual
size: valid history can retain more than 100 MB across different states.
`writeAttachment` also refuses bytes that do not match their hash.
**Amendment of 2026-12-08:** asynchronous callers hash with
`sha256HexAsync` (Web Crypto's digest where `crypto.subtle` exists, else
`sha256Hex`; a `digest` that throws or rejects falls back, never skips the
check): `writeAttachment`, the page's file picks (font, model, picture, plugin
attachment), linked files' write-back, conflict check and "Load from disk", the
desktop's Save as and opening a file, and the plugin store. Synchronous ones
keep `sha256Hex`: `readArchive`, the import readers in their workers and the
CLI (the f3d import's `stepFile` in `packages/f3d/src/body-check.ts`, `map.ts`,
the FreeCAD import's `shapes.ts` and `meshes.ts`). `writeAttachment` copies
the caller's bytes with `new Uint8Array(bytes)` (never `slice()`, which shares
a Node `Buffer`'s memory) before its first `await`, and the plugin store's
install does so when its queued task starts. Both hash, count and write that
copy. "Add font…" reads the document after the hash and looks again after the
write. The model import and the canvas picture read it after the hash only.
`storePluginAttachment` uses the document its caller passes in. A lost race
there gives a second record for the same stored file. "Load from disk" hashes
before its restore. In Chrome the digest still runs on the page's thread, only
about four times faster.
On the app side `fontBytes` reads `attachment:<id>` through a project-scoped
resolver that `ProjectPage` sets (`useFontAttachments`, the cache follows the
project), so the UI thread and the `Recomputer` need no other change; both Font
selects list the design's fonts and offer "Add font…"
(`sketch/addFont.ts`, which parses the bytes with `fontName` before storing
anything). The Text tool's anchor click lives in `textDraft.ts`
(`TextDraft.placedAt`), because adding a font changes the document and the host
starts a tool afresh on any document change.
ADR-0062's P6-02 amendment added **the slicer launch on desktop**: `apps/desktop/src/main/slicers.ts` (pure over an injected environment: `findSlicers` per OS, the `slicers.paths` preference override, `openInSlicer` writing `<temp>/extrudo-slicer/<sanitised name>` and spawning detached, true unless ENOENT or a non-zero exit within 1.5 s), channels `slicer:list`/`slicer:open`, `desktopPlatform` setting `openInSlicer` and the new optional `Platform.installedSlicers`, which the Export dialog uses to disable missing slicers; the Send to Slicer tile is ready where `openInSlicer` exists. ADR-0062 (P4-08) added **print tolerance**: the document parameter named
`tolerance` (`TOLERANCE_PARAMETER`, thread's constant, re-exported from core's
`tolerance.ts`), set from the Make tab's Tolerance panel (a field, the
Tight 0.1 / Normal 0.2 / Loose 0.3 mm buttons and a usage count from
`toleranceUsage`); **every parameter write goes through the shell's `apply`**, so
each change is one command and one undo step. **Hole presets add the tolerance
to every diameter they write** (`presetSizes(preset, hasTolerance)` →
`"3.4 mm + 2 * tolerance"`, depths plain; `presetMatches` recognises both forms,
whitespace apart), and the dialog's `onChange` takes a `Pick<DialogContext,
'doc'>` for it. The slicer hand-off is **desktop-only**: `Platform.openInSlicer`
is optional, the web platform leaves it out and the Export dialog's Slicer
select and "Open in slicer" button appear only where it exists (the launch is
P6-02, above).
ADR-0063 (P4-05) added **control-point splines and conics**: still one
`spline` entity, with `mode` (`fit`, absent in P1-05 files, `control` or
`conic`) and, for a conic, `rho` (0 < rho < 1, and then exactly three points:
start, shoulder, end). **Every entity spline's curve comes from `splineCurve`**
(`sketch/curves.ts`), which dispatches on the mode: `controlSpline` for poles,
`fitSpline` for fit, `conicSpline` for a conic. A conic's own curve is a
*rational* quadratic, which the facade's `sketchSpline` cannot take (no facade
change, so no OCCT build), so the conic is **stored exactly** (three points and
rho) and drawn as a **non-rational cubic within 1e-5 mm**
(`CONIC_TOLERANCE`, a tenth of the profile detection's vertex tolerance):
cubic Hermite pieces of the exact curve over parameter intervals that are
**subdivided adaptively** (over the tolerance → split at the middle, breadth
first, `CONIC_MAX_PIECES` = 160), joined as one cubic B-spline with **double
interior knots at the pieces' parameters** — so `splinePoint(spline, t)` is
the exact conic at every join — whose poles are the pieces' control points
with each join's shared point dropped. Every rho the UI offers reaches the
tolerance: 4 poles for the one-span parabola (rho 0.5), 66 for rho 0.3 and 290
for the fullest (rho 0.95, whose speed swings 19:1 between its ends). Because
the pieces are short, `curvePolyline` gives a conic **four segments per span**
(at least 96 in all), so a full conic is drawn, picked and profiled in under
600 points; fit-point and control-point splines keep sixteen.
Transforms (mirror, scale, copy, patterns) carry `mode` and `rho` over
unchanged (B-splines and conics are affine-invariant in their control points,
and rho doesn't change under an affine map); trim, break, extend and offset
refuse every spline mode as they refuse fit splines; projections stay fit.
The tools are `splineControl` and `conic` (`sketch/tools/conics.ts`), the
control polygon is `sketchSegments(…, controlPolygons)` and the panel's Rho
field writes core's `setSplineRho` through `ToolHost.apply`.
**P4-12's amendment (2026-10-06)**: a control spline may store its own `knots`
(the full clamped cubic vector, `points + 4`), and fit and control splines may
be `closed` — the periodic curve is emitted as the clamped B-spline that is
exactly it (`closedFitSpline`, `closedControlSpline`, `periodicToClamped`), so
nothing downstream has a new curve kind; the tools close on a click back on the
first point and the panel has a Closed checkbox (`setSplineClosed`). Trim and
break cut fit, control and closed splines by **knot insertion** (`splineRange`)
into control splines with knots, exactly their part of the curve (a trimmed fit
spline is a control spline from then on; dropped points take their constraints
with them); offset makes a **fit spline** through offset samples checked to
`OFFSET_TOLERANCE` (1e-3 mm), refused past the tightest bend, a chain with a
spline getting no dimension and a fixed offset spline. Extend and cutting a
conic stay refused.
**P4-12's second amendment (2026-10-07)**: **the conic is exact in the
kernel** — `planarCurve` stages a `mode: 'conic'` spline as a `PlanarCurve`
`{ kind: 'conic', start, shoulder, end, rho }` and `Kernel.#stageCurve` sends
it to the facade's **`sketchConic`** (the rational quadratic Bézier as a
degree-2 B-spline with weights `(1, rho / (1 − rho), 1)`), in profiles and in
sweep paths alike; profile IDs are unchanged and **the app still draws, picks
and detects profiles on the cubic** (`conicSpline`), export keeps its Béziers.
Because OCCT's fixed Gauss order is not exact on a rational edge, the facade's
`hasRationalCurve` makes `integrateVolume` use Gauss–Kronrod, `integrateArea`
go face by face (bounded on a plane with a rational edge) and a rational
edge's length `GCPnts_AbscissaPoint` (`edgeLength`; `LinearProperties` has no
error bound); a shape with no rational edge integrates as before. Native
harness `spikes/p4-12-conics/` (`run.sh`, `run.sh probe`, `run.sh leaks 300`).
**Amendment 2026-11-26, a planar face's share:** the rational branch is the facade's
`rationalVolume`, `VolumePropertiesGK`'s own sum written out (the shape's location, every
FORWARD/REVERSED face with a surface, all about the **average of the shape's vertices**, mass
only), a curved face integrated by `BRepGProp_VinertGK` as OCCT does and **a planar face's share
taken exactly**, `(C − P)·N · A / 3` from the bounded area integral; the centre `properties` reports
is the centre of mass (amendment of the same date, below). **Never add faces measured one at a time**
(a lone face is integrated about its own vertices: a plane's share comes out zero), and a
`GProp_GProps` location doesn't move `VolumePropertiesGK`'s point. The non-rational branches are
unchanged. Tests: `mass-properties.test.ts` (coils against Pappus, 2.25 turns so the caps' shares
count; a conic prism moved, turned and mirrored).
**Amendment 2026-11-26, the centre of mass:** `integrateVolume(shape, props, centre)` (only
`properties` asks for it). **The volume is main's sum by construction**: the same `VinertGK` calls
and the same planar expression (C − P)·N · A / 3 (`planarCone`, C the area centroid), added in face
order; the centre is worked out afterwards and takes that mass. The centre: every face's first
moment about P over the volume — a planar cone's centre P + ¾(C − P), a curved face's first moment
from the fixed-order `BRepGProp_Vinert` **when its mass agrees with the Gauss–Kronrod mass to
`CENTRE_AGREEMENT` (1e-9 of the volume)**; at the first face that disagrees, **the whole shape's**
centre by `gaussKronrodCentre` (Gauss–Kronrod with the centre flag, asked `CENTRE_EPS` = 1e-5, about
an apex moved `CENTRE_APEX` = 0.1 of the box diagonal off P: `VinertGK` always takes its location as
the apex, so a face can't be redone alone); if that pass fails, the fixed-order moments stand.
**The centre's accuracy is asked, not bounded** (`CENTRE_EPS` per integral; measured on the shapes tried:
the second pass within 1.7e-10 mm, agreeing faces within 2.1e-10 of the box diagonal). A curved face's failed integral → the whole
shape's bounded `VolumeProperties` (volume and centre; the one case where the volume differs from the
plain sum on purpose). Conic prisms of rho ≥ 0.9, the loft measured and rational B-spline cylinders,
spheres, tori and cones take the second pass. Readers: Measure's centre (`inspect`), the FreeCAD
import's stored-shape check, the rib's side (a rib next to such a body chooses its side by that
centre). **`properties` only where the centre is read or a volume must be 0 without a solid** (a
sheet's parts list, the joint check's overlap: `measure` gives a face a signed volume); the exact box
alone is `Kernel.exactBox` (facade `exactBox`, `properties`' box code in the private `tightBox`). Tests: `mass-properties.test.ts` "the centre of mass of a body with a rational edge"
(coils: the fixed-order path; a rho 0.95 prism within 1e-5 of its box diagonal, a margin over the
measured error: the second pass) and
`features/rib.test.ts`'s side test with a coil beside the bracket; `solid-gate.test.ts`.
**P4-12's third amendment (2026-10-16)**: an **open fit spline** may store
`tangents: { start?, end? }`, its end **derivative vectors** (mm per unit of the
0..1 parameter; `fitSpline(points, tangents)` adds a pole and a Piegl & Tiller
§9.2.2 row per end, and **without tangents runs the old code bit for bit**), and
a **control spline** a `degree` 1 to 5 (not closed, at least `degree + 1`
points; stored `knots` are checked by `knotProblem(…, degree)` and dropped by
`setSplineDegree`); closing drops both, transforms turn `tangents` by their
linear part, trim/break drop them and keep `degree`, degree 4/5 export as cubics
within 1e-3 mm (`cubicApproximation`). The grips (`apps/web/src/sketch/splineEnds.ts`,
at `start + D0/3` and `end − Dn/3`) are **not solver points**: the host drags
them in a cancelled transaction and applies one `setSplineTangent`. Extending a
spline stays rejected (A3).
**Its amendment (2026-11-15), the banded system:** `fitSpline`/`tangentFit` build
only sparse rows (`SparseRow`: a span's basis values from column `first`) and
`solveBanded` reads its half-width (largest |column − row| of a non-zero) and band
from them; up to `BANDED_FIT` (32) the rows are filled out (`denseRow`) for the
dense `solve`. **Never build an (n + 1)² matrix**, and keep every fit spline the
same to the last bit (spline shapes are stored geometry; `curves.test.ts` digests).
ADR-0064 (P4-10, slice 1) added the **rib**: a thin wall from one sketch
**line** to the body beside it (a gusset, a web; the stiffening triangle in a
bracket's corner). Core holds the definition (`curve`, `thickness`, `side`,
`flip`) and lists the type as patternable; the kernel builds a **slab** around
the line — the line extended by the bodies' box diagonal at both ends, swept
that far to one side of it, prisms the rectangle along the plane normal by the
thickness with `namedPrism` — **cuts every body out of the slab** and keeps
**the piece at the line's midpoint** moved `1e-4 · L` into the material side at
mid-thickness (the exact distance of a 1 µm probe box is 0 inside or on), then
`operate` joins it into the bodies it touches. Two errors, worded for the
user: a line inside a body ("The rib's line lies inside the body.") and a
piece that would run past the body instead of closing on it ("The rib doesn't
close against the body: make the line's ends reach it, or flip the rib."). The
slab-minus-bodies rule means nothing is placed by hand: the wall stops where
it meets the body, and the ribs of a bracket are the triangles its diagonals
cut. `d` (which side of the line the wall grows on) is `n × u` signed by the
bodies' **centre of mass**, not the middle of their box as the ADR's first
draft said: an L's legs are on the corner side of its diagonal, which the box's
middle is not. The dialog's Flip carries a **direction arrow** — the new
manipulator kind `kind: 'arrow'` (`spec.ts`, drawn by `DialogOverlay`), whose
head a click turns. **Straight lines only** (chains of lines and arcs are
ADR-0064's Deferred), and the rib's faces are named as the prism's under
`rib:<id>`: `…:side:<sketch line>`, `…:cap:start`, `…:cap:end`.
ADR-0064 (P4-10, slice 2) added the **variable-radius fillet**: each edge set
takes an optional end radius (`radiusEnd<n>`, expr length) and `swap<n>`
(bool), so the round tapers along its tangent chain from `radius<n>` to the end
radius (core: `filletEndKey` / `filletSwapKey`; `filletSets` reports them, a
set with an end radius is **variable**). The evaluator calls the facade's new
`filletVariable` **only** when some set is variable (staging every edge with a
pair, the constant sets as `(r, r)` and a swapped one as `(end, start)`), so a
constant document takes `fillet` and computes exactly as before. `fillet` and
`filletVariable` share `filletBuild`/`addFillets`/`filletWorks`/`explainFillet`
(per-edge radius count 1 or 2); a taper's diagnosis is only the scale factor
(status 4), since which chain is too large depends on the direction the radius
runs in. Names and the two ends' messages are unchanged. The dialog's per-set
**Variable** toggle is not an input: a set is variable exactly when it has an
end radius, so the toggle off drops `radiusEnd`/`swap` again.
ADR-0065 (P4-09, slice 1) added **timeline groups**: a run of neighbouring
features under one name, folded into one chip or open on a band. A group is
stored as its **two ends** (`doc.groups[]`: `id`, `name`, `first`, `last`,
`collapsed` — `docs/file-format.md` §4.6), never as a list of members, so it
stays contiguous: its members are what is between its ends, a feature that
lands between them joins it, an end that moves or is deleted shifts to the next
member inside, an end whose ends swap makes the group run from the earlier to
the later one, a group with no members is dropped (key and all) and a group
that would share a feature with an earlier one is too. **`normalizeGroups`
(`packages/core/src/groups.ts`) is the one place those rules live**, and every
command that reorders or removes features ends with it (`moveFeature`,
`moveFeatures`, `removeFeature`, `restoreVersion`; `removeFeature` also calls
`dropFeatureFromGroups` first, while it still knows the deleted feature's
index). The engine, the naming and the recompute ignore groups. The commands
are `groupFeatures`, `ungroup`, `renameGroup`, `setGroupCollapsed`,
`groupSuppressed` and `groupVisibility`, one undo step each; the app's are
`groupActions.ts`. **Chips count features, not chips**: every drawn chip
carries `data-feature-from`/`data-feature-to`, so the marker skips a folded
group whole, a drop can never land inside one, and dragging a group's chip
moves all of it in one `moveFeatures`. **The marker never rests inside a folded
group**: `openGroupAtMarker` (`timelineGroups.ts`) gives the command that opens
the one the marker landed in, and `AppShell` amends it into the step that moved
the marker, so undo takes the opening with it. The picked chips and the picked
group are a small store (`createTimelineSelectionStore`) the timeline and the
marking menu's list share; Group is in the chip menu and in that list.
ADR-0065 §3 (P4-09, slice 2) added **linked folders**: a folder of `.extrudo`
files on disk, beside the browser's own copy, which stays primary (permission
lapses, other browsers lack the API). **`Platform.folders` is optional** and
only where `window.showDirectoryPicker` exists, so the app behaves as it did in
Firefox and Safari (`platform/folders.ts`: `link()`, `current()`, `unlink()`,
and `permission`/`request`/`list`/`read`/`write` on a link; the handle is in
its own IndexedDB store, `packages/storage/src/handles.ts`, because a
`FileSystemHandle` survives a reload). **The link lives in the project index**
(`ProjectSummary.linked` = `{ file, modified }`, `ProjectStore.link`), never in
the document: it is about this browser, not the design, so nothing in
`docs/file-format.md` changes. **A linked project writes its file after every
successful autosave**, throttled to once every 10 s with the throttle trailing
(the newest state goes) and once more when it closes; the bytes are
`ProjectStore.archiveBytes`, the same builder Home › Export Design uses. The
decisions are pure (`project/linkedSync.ts`: `createLinkSync`), and a save
inside the throttle only *schedules* the write — which is why the context
carries `report(outcome)`: a trailing write the caller didn't await still has to
be able to say that the file changed on disk. **The conflict rule**: before
writing, the file's own `lastModified` is compared with the recorded one, and a
difference means nothing is written and a toast says `<file> changed on disk.`
with "Load from disk" (one undo step through `restoreDocument`, ADR-0036's
path, keeping what you had as a version) and "Overwrite" — a toast can carry
several buttons (`ToastOptions.actions`, with `action` the first of them), both
with `available()`. Errors (permission lost, file removed) are toasts. The home
screen's "Linked folder" section opens a file as a project **linked** to it;
"Save to Linked Folder" (Home › Export tile, Ctrl+K) links an unlinked one, refusing a
name that is already in the folder. **Amendment (2026-11-03, issue #155):** a
moved time over the same bytes is no conflict: the link keeps `sha256` of the
bytes last written or read (every write, Load from disk, Open…, Save As…), and
`linkedSync` reads and hashes the file **only when the time moved**; a link
without a hash keeps the time-only rule. A conflict is said **once per (file,
time)**, Load from disk records the file it read in the link, and a project
checks the file when it opens (`LinkSync.check`, `LinkedProject.opened`,
conflicts only). **A link made while the project is open** (desktop Save As…)
goes through **`LinkedProject.adopt`** (`useLinkedFolder`'s `adopt`), never
`ProjectStore.link` alone: the open project reads the link only when it opens,
and kept writing (and re-recording) the old file until it was opened again.
**Amendment (2026-12-09, one owner):** `createLinkSync` runs writes, `check`,
`link(file)` and `exclusive(fn)` **one at a time** (`turn`), one queue per open
design, so a link is recorded after its write and before the next one starts.
`adopt` (only the link change), "Load from disk" and Overwrite's link change go
through `LinkSync.exclusive`, never around it, and `fn` must not await a write
of the same sync (it would wait for itself). **Owed** = a save since the last
write built its archive (`dirty`, set by a `saved()` while a turn runs), a
throttled write waiting, or a last write attempt that ended in an error
(`failed`; never retried by itself, cleared by `adopt` through
`forgetFailure`, and a conflict is not owed). When the queue
empties, `dirty` is one save through the throttle. **The throttle counts from
the last write attempt** (written, conflict or error: `attempt`), never from a
check or `exclusive` work. A write clears `dirty` just before it builds the
archive, cancels the waiting write, and checks the file against `ctx.link()` as
it is when it starts. **`flush(unsaved)` (close) writes iff owed or `unsaved`**
(`LinkedProject.close` passes autosave's status before its flush, "error"
included: the app unsubscribes first), cancels the waiting timer when it
starts, and sets `closed`: later saves are skipped and arm nothing. A
`written` outcome clears the conflict; a closed project's conflict buttons are
unavailable and ignored (`applies`). **`loadNow` returns if closed after the
read, and after `ctx.restore` stores the design through `Autosaver.store`**
(the autosaver's serialized save, forced dirty, works disposed or in error,
never forces the thumbnail; the app's `thumbnailReady` is `modelSettled`,
false while a recompute runs or is `pending`) **before recording the link**
(index, then memory); a failed store says "Loaded …, but couldn't store it …",
a failed link record "Loaded …, but couldn't record it as the linked file …",
and both keep the link. Never add a second writer (a direct `projects.save`) beside the
autosaver, and never `flush()` there (it forces a thumbnail of a model not yet
computed). **Overwrite** re-checks `closed` and `link === clickedOn` inside
`exclusive`, writes the index before memory, says a failure, then `writeNow()`
(joins a queued write). A second `link(file)` for the file already linked is
`skipped`. `openExternalFile` joins an open of the same path that is still on
its way (`opening`). Not coordinated: two tabs; a hung step holds up every
linked-file action of that design (no timeout; a reopen waits for it 10 s, see
below).
**Amendment (2026-12-09, Load from disk takes the file's design and leaves the
file as read):** Load from disk takes the file's **name** too (`restoreDocument`
dispatches `restoreVersion` with `name: true`, one undo step, trimmed as a
rename stores it, a blank one not taken); the versions panel's restore keeps
the name. **A restore keeps a "Before restoring" version unless
`sameDesign(newest version, design)`** (`versions.ts`: everything but `id` and
`meta`, the name only for Load from disk); never go back to comparing a list of
fields (it missed sheets, annotations, components, joints, configurations,
groups, render, attachments). After a successful load nothing is owed until autosave
stores another design. `LinkedProject.holding` = the restored document and the
recorded link, set only after the link record succeeded **and only when
`sameDesign(restored, archive doc)`** (everything but `id` and `meta`, keys
sorted; the restore never lowers the annotation counter and normalizes groups,
so they can differ: then the load's own save stays owed, one write; it settles
because the counter only goes up: a load whose counter isn't higher writes
nothing). `sameDesign` is called outside the load's "Couldn't load" try; a throw
counts as different. Never compare `meta` (`appVersion` is
set on save: different app versions would write on every load).
`LinkContext.holds()` = the link is still that one and `Autosaver.lastStored()`
(the document its last successful save stored) is still that document. While it
holds, `saved` arms nothing and `quiet` drops a waiting write, and every write
(throttled, a close's, one owed by an earlier save or a failed attempt) is
skipped and is no attempt; this comes before the close's "owed or `unsaved`"
rule; Overwrite changes the link first, so its write is not held. Compare with
the **stored** design, never the one on screen (that wrote the stored loaded
design again ahead of an unstored edit). A load that fails at any step sets
nothing. Never clear the sync's owed state at the end of the load instead: an
edit saved in the stretch after the restore would wait for the next edit. Not
coordinated: the app's own changes after a restore (`followBodyNames`,
`openGroupAtMarker`) are written like edits; `ProjectStore.saveVersion` stores
outside the autosaver, so `lastStored()` can be older than storage after a
failed autosave.
**Amendment (2026-12-09, Save As… with a write owed):** Save As… runs in
`saveProjectAs` (`actions.ts`), which takes **`Autosaver.lastStored()` after
the flush and before the export** and passes it to `adopt(link, exported)`
(required; `undefined` = nothing stored in this page). `adopt`'s exclusive
turn **records the link in the index first**, then memory; a failed record
changes nothing (what was owed stays owed to the old file) and throws to Save
As…. Then: stored design `=== exported` → `holding = { exported, new link }`,
so `holds()` makes nothing owed to the new file (a save owed to the old one, a
waiting throttled write, a failed write) until autosave stores another design;
stored `!== exported` (stored after the export: the app's own changes after a
recompute, the agent bridge, an edit after the modal dialog closed; even one
whose write-back went to the old file or met a change there) → `void
sync.saved()` inside the turn: one owed write after it, through the throttle.
Never compare with whatever is stored when `adopt` runs, never take `exported`
after the dialog, never move memory before the index, and never clear the
sync's owed state instead (the design would miss the new file). Dev builds:
the app's page was never hit by StrictMode's double mount (the autosaver, and
with it the project, exists only after the first mount); `useLinkedFolder`'s
cleanup closes for good and relies on that, guarded by
`useLinkedFolder.test.tsx`.
**Amendment (2026-12-09, the index entry, and a design opened again):**
**every read-and-put of one design's index entry runs under
`extrudo:entry:<id>`** (`withEntry` in `project-store.ts`, through the store's
`lock`: Web Locks in the browser, `localLock` on the desktop and in memory):
`save` (document and entry), `rename` (load and save), `writeThumbnail`
(`summaryOf` before any write), `link`, `trash`, `restore`, `purge` (read,
delete, remove the folder); `rename` loads and saves in one hold, so a save
meanwhile lands after it. Never read an entry and put it back outside it
(`index-entry.test.ts` holds one update after its read for every pair, on the
memory, IndexedDB and Node indexes); take it inside the versions lock, never
around it; reads take none; one lock per design. **A design opens only once
its closed pages' linked work has ended**: `LinkedProject.close` registers its
promise (`closingLinked`, `linkedClosing.ts`; it also awaits `linkNow` runs
still on their way, `linking`) unless the link is known absent, `sync.idle()`
and no `linkNow` runs, and **registers it already `overtaken` when overtaken
work of the design still runs** (it cannot end sooner); `ProjectPage` awaits
`settledForOpen(id, () => !cancelled)` (`allSaved`, then `linkedSettled`)
before reading the design or the index. **At most `LINKED_CLOSE_WAIT_MS`
(10 s)**: then, only if the page is still there, the waiting entries are
`overtaken` (no open waits for them again) and a load still running returns
after its restore and after its store (`overtaken()`). **The linked project
takes one snapshot, `prior = linkedEnded(id)`, when it is made: `ready` (the
link read) and the sync's first turn (`LinkContext.after`, the queue's first
`tail`) wait for it with no bound**, so a late close write or Save to Linked
Folder records its link and the new page reads that link (no false "changed
on disk", no page that thinks it isn't linked), and no write of the new page
lands before a late one. Never read the link or start a write, check or link
change while a snapshot entry runs; read autosave's status for `close`'s
`unsaved` synchronously at `close()`, never after `ready`; offer "Save to
Linked Folder" from `LinkedProject.known()`, and `linkNow` returns `skipped`
when linked by then. Another design, the home screen and an unlinked design
never wait. Not coordinated: two tabs (entry updates are ordered across tabs,
the links' meaning is not); a hung linked step holds up the link read and
linked-file work of every later page of that design (each such page keeps its
entry until it ends); a hung storage call under the entry lock holds up every
later update of that entry, in every tab; a load overtaken during its store
can store the loaded design after the new page read the old one; a delete
whose folder removal throws has already removed its entry.
**Amendment (2026-12-09, what reading the file left out):** `loadNow` says
**`loadNotice(archive, 'drops')`, `damagedNotice(archive)` and
`missingFontsNotice(n)`** as info toasts with `NOTICE_LIFETIME_MS`
(`actions.ts`, shared with the open's notices), `n` = fonts the loaded
document names that neither the archive nor the project's storage holds
(never `attachmentNotices` there: it counts the versions' fonts and ignores
storage). Said wherever the load says "Loaded …": after "Loaded …", "…
couldn't store it …" and "… couldn't record it …", a page closed meanwhile
included (`sayLeftOut`, guarded by `overtaken()` only); never after
"Couldn't load", never for an overtaken load, never at the open check or
Overwrite; never `'copy'` there. **`holding` is set when
`sameDesign` or `archive.dropped` is not empty**: for a file whose read left
keys out the load's own save is never owed (it would write the file at once
without them); with nothing left out `sameDesign` decides as before. Never
make such a file count as not held because the stored design lacks its
keys. The first write after an edit leaves the keys out; nothing keeps them.
**`saveVersion` stores through `Autosaver.storeWith`** (after a save on its
way; records the document it stored as `lastStored()` unless an autosave
save **succeeded** meanwhile (count successes, never starts: a failed save
stores nothing); leaves the status; not part of autosave's queue, so
`flush`, `closeAutosaver` and `allSaved` never wait for it); **a linked
project's close awaits `Autosaver.storesSettled()`** after its flush, before
`sync.flush`, and nothing else does; `holds()` is by identity
alone, never by autosave's status (a full storage would make the close write
the loaded design over the file). **An open that links the design to the
file it read** (`openLinkedFile`, the home screen's linked folder;
`openExternalFile` unless gzipped) passes `importFile(…, { saving: 'drops' })`
(`ImportOptions`; the desktop proxy sends a second argument only for
`'drops'`, main takes only `'drops'`); a copy (Import…, an `.extrudo.gz`)
keeps the default `'copy'`, "The file itself is unchanged.".
**2026-10-29:** in the kernel's booleans (`finishBoolean`: fuse, cut, common, split) a **simplified** one runs **on copies of both inputs** (the face merge, `UnifySameDomain`, changed sub-shapes shared with the live body in place, safe input mode or not) and **checks the merged result, falling back to the plain boolean built again from the inputs** when the merge broke it (faces on one cylinder came out unorientable); **never `SetNonDestructive(true)`** on a boolean (a fillet after such a cut ran forever); the recompute engine's **`#checkSound`** refuses a feature whose fresh body fails `Kernel.isValid` or has no face ("The <feature> made a broken body …", "… an empty body …"), releases its handles and keeps the bodies before it, so **no evaluator ever gets a broken body** (a body read from a file is kept with a warning instead: `keepsBrokenBodies`, set only by the import feature); `Kernel.brokenSolidForTests` / the `test-broken`, `test-empty` and `test-broken-kept` features exist for those tests only. **2026-11-04 (#181):** after the merge, an open arc the merge rebuilt gets its input edge's circle back (same arc and direction, input 0 first) when all its faces are planar (`keepInputCircles`, between `SimplifyResult` and the validity check), so an extrude of several profiles is parametrized like its sketch and a later join merges its cylinders; never leave a merged arc on OCCT's new circle. **2026-11-06:** `finishBoolean` counts the overlaps a boolean **missed** (`missedOverlaps`: solids only, per solid of the tool that **met** the target in the pave filler's interference table; a suspect is a cut wall the result lacks, a fuse tool swallowed or left apart, an empty common; it counts only if a point 1e-2 mm inside the tool (not closer: near-coincident pockets leave micrometre slivers) classifies inside the target, outside for a swallowed one) and, when > 0, **builds the boolean once more with fuzzy value 1e-4** (`TOUCH`; 1e-6 and 1e-5 came out wrong or invalid); the retry is kept only if valid and missing fewer, and its history names the result. Operands with no contact, and tools that only touch, never retry; never detect it by volume (as slow as the boolean), by `IsDeleted` (false for untouched tool faces), by OCCT's alerts (none in the f3d case) or on the whole result (an extrude's compound tool hides a missed prism behind one that cut). **2026-11-10:** a **fuse** whose tool solid comes out as a solid of its own (`strandedTools`: a result solid made only of that tool solid's faces, the solid **met nothing** in the interference table — one that met along an edge or line stays apart at any fuzzy value — boxes within, exact distance ≤ `kTouch`) gets the same single retry; kept if valid and missing no more with fewer solids. **`kTouch` (facade, 1e-4) and `TOUCH` (`features/operation.ts`) must stay equal** (`join-gap.test.ts` joins at 0.9 × `TOUCH`); both retries use `kTouch`. Cut and common need nothing in that band (the tool is apart).

ADR-0066 (P4-06, slice 1) added **drawings into a sketch**: `@extrudo/io`
gained `readSvg` / `readDxf` (`xml.ts` is our own small tokenizer, no
dependency), which give a `DrawingImport` — the same `Drawing` the writers
take, in **millimetres with y up**, plus the unit the file declared and what
was left out (`{ text: 4, image: 1 }`). **Units:** the root's `width` (or
`height`) with its `viewBox` give mm per user unit, without a unit a user unit
is a pixel (96 to the inch), a DXF's `$INSUNITS` gives its own (unitless as
mm), and SVG's y is mirrored on the way out. The SVG reader takes `path` (every
command, `A` through the endpoint-to-centre conversion with the radii grown
when they are too small), `rect` (with `rx`/`ry`), `circle`, `ellipse`, `line`,
`polyline` and `polygon` at any depth, with `transform` composed down the tree;
under a transform that doesn't keep circles a circle becomes an elliptical arc
(`transform.ts` takes an ellipse's image from the singular values of
`L·R(θ)·diag(rx,ry)`), and a `display:none` subtree is skipped. The DXF reader
takes LINE, ARC, CIRCLE, LWPOLYLINE and POLYLINE (bulges as arcs, the closed
flag), ELLIPSE, SPLINE (knot insertion, exactly, for a non-rational spline of
degree ≤ 3; sampled into cubics for a rational one), POINT and INSERT
(position, scale, rotation and row and column counts, eight levels deep); a −z
extrusion mirrors in x and any other extrusion is skipped and counted.
`@extrudo/sketch/import` (entry `"./import"`) has `drawingToSketch(drawing,
sketch, { scale, offset, fixed, ids })`: a line is a line, a whole turn a
circle, a whole ellipse an ellipse entity, and an elliptical arc or Bézier a
`mode: 'control'` spline of four poles (ADR-0063), one cubic per ≤ 45° of an
ellipse, so nothing is flattened. **Fixed by default** (one `fix` per curve
and no coincident constraints: profile detection joins ends by geometry); with
`fixed` off the ends within 1e-6 mm get coincident constraints. Exact
duplicates and zero-length lines are left out, **5,000 curves is refused**
("This drawing has 12,400 curves; Extrudo imports up to 5,000."), and the IDs
come from the caller, so the change is a deterministic recipe (ADR-0003). The
tool is `importDrawing` (no key) in the Sketch tab's Create menu; it picks the
file (`platform.files.pick('.svg,.dxf')`) and shows the panel "Import drawing"
(`importDraft.ts` holds the draft, `pickDrawing.ts` reads the file): the file
name, **Units** (the detected one preselected), **Scale** (an
`<ExpressionInput>`), **Position** (the drawing's origin or centred on the
sketch origin), **Fixed**, and `[data-import-summary]` ("312 curves · skipped 4
texts"); OK commits the change through `ToolHost` as one undo step ("Import
<file name>"), and a reader error or the limit shows in the panel with OK
disabled. A nested region is a hole of its parent **and** a region of its own
(ADR-0020), so a plate with a Ø10 circle reads `profiles=2 holes=1`.
ADR-0066 (P4-06, slice 2) added **attachments for imports and STEP import**:
core's `media-types.ts` holds the ten media types and `mediaTypeOf(fileName)`
(extensions, never `File.type`; `addFont.ts` uses it too), an attachment may
carry 25 MB a file and 100 MB a design, and a new `file` input kind
(`{ kind: 'file', id }`) names an attachment — the document schema checks it
exists and has a media type the feature reads (`FILE_INPUT_MEDIA_TYPES`,
keyed by feature type). **Files reach the worker like fonts**:
`KernelApi.addFile(id, bytes, mediaType)` keeps a `Map` for the session,
`EvalContext.file(id)` / `fileType(id)` read it (`MissingFileError` is a
`KernelError`, so a file the design names and the worker lacks is the feature's
error), and the `Recomputer`'s `#sendResources` sends every attachment an
`import` names before the recompute **or the preview's draft**, once per
kernel (`FileSource.bytes`; the app side is `attachmentBytes` from
`sketch/fonts.ts`, with `putAttachmentBytes` for a file just picked). The
`import` feature (core `import.ts`, kernel `features/import.ts`, STEP branch
only) is `readStep` → the `up` turn (`transform`) → `splitSolids`, faces
`import:<id>:face:<n>` from the file's face order, mesh media types refused
with "Mesh import comes in a later version."; **no facade change**. **Its
amendment of 2026-11-04** adds `position` (`file` | `centre`): one `transform`
after the `up` turn moves all of a file's bodies so their joint box (STEP:
`properties`' exact box; mesh: the pieces' boxes) is centred over the origin,
bottom on z = 0. Keep **absent = `file`** (stored designs never move; making
absent mean `centre` needs a format bump), the dialog's default `centre`, one
move for all bodies, and the mesh pieces ordered before the move (the body IDs
don't change with the position). **Its amendment of 2026-11-10** (a STEP file's
hidden solids): the facade's `readStepHidden(text)` (`Kernel.readStepHidden`,
booleans) says per solid, in `readStep`'s order, whether an `INVISIBILITY` lists
the solid itself, a styled item of it or a layer it is on; the lists are scanned
from the text (`stepInvisibleIds`: OCCT drops a solid listed directly, which is
what cadmpeg writes) and resolved through OCCT's model and transfer process. The
import calls it only when the text has `INVISIBILITY(` and reports
`ImportReport.hidden` (body IDs); `followBodyNames` (`importedHidden`) stores
`visible: false`. Keep: **every solid stays a body** (never drop one for being
hidden: stored designs would lose bodies and IDs would shift), the plain reader
(the same solids as `readStep`) and the count guard, a file that hides every
solid hides none, and the eye set **only when the body is first named**.
**P4-12**:
a file that names a colour reports an `ImportReport` (`colors` per body ID,
found through each body's first face name; `ModelState.imports`), and
`followBodyNames` takes it into `BodyMeta.color` **only when it first names the
body**, so the user's colour and a later Up change are never repainted. The UI is
the **Insert tab** (it replaces the `insertSvg` placeholder; `importDrawing`
joins it and is unavailable outside a sketch; since ADR-0079 the three are Home ›
Files' tiles): `importBody` (also the old File menu's "Import
STEP or mesh…") writes the bytes **before** the dialog opens, so the preview
finds them, and OK adds the attachment record and the feature in one undo step
through the dialog framework's `commitWith` hook (a transaction around both).
The dialog grew a read-only `info` field kind and `shown(values, ctx)` (a
mesh's `units` depends on the document). The fixture is B3's two bodies
through our own `writeStep` (`fixtures/imports/b3.step`, `WRITE_FIXTURES=1`). **Amendment of 2026-11-15 (STEP reals):** the `import` feature passes the file's text through `standardStepReals` (`kernel/src/step-reals.ts`) once, before `readStep` and the colour, name and hidden reads: every real written without a decimal point (`[sign] digits e|E [sign] digits`, after `(`, `,` or white space, ending at a delimiter) gets the standard form (`1e1` → `1.E1`; the reader takes one-digit unsigned mantissas as other numbers). Keep: never inside a string (`''` escapes), a binary or a comment, never in a name (`#12`, `.MILLI.`); one linear pass; a text with no such real comes back as the same string (every valid file byte-identical: the fixtures and the f3d corpus's STEP texts are checked); all such reals, not only the forms the reader gets wrong.
ADR-0066 (P4-06, slice 3) added **mesh bodies**: a mesh is a `ShapeHandle` at
`MESH_HANDLE_BASE` (2^30) kept in `Kernel.#meshes` as a manifold-3d 3.5.4
`Manifold`, so the engine, the cache, `hold`, scopes and strict leaks are
unchanged and a leaked mesh fails a test like a leaked shape (`release` sends a
mesh to the map and a shape to OCCT). `meshFrom(mesh)` splits surfaces that
touch along an edge or at a vertex (`splitNonManifoldEdges`, its 2026-10-09
amendment) and welds the corners
(`Mesh.merge()`) and refuses a mesh that isn't closed with `checkManifold`'s
counts on a `MeshError`; per its 2026-10-31 amendment `meshFrom` first runs
`dropBadTriangles` (`@extrudo/io`) and drops **flat** triangles (a repeated
corner or an out-of-range node) and **duplicates** (an earlier triangle's
three corners, either winding — the first in file order stays), nodes
untouched, zero-area triangles with three distinct corners kept (dropping one
can open a closed mesh). The new `onDrop` callback fires only when something was
dropped, and the import warning joins a drop and a split into one sentence,
drop first; a still-refused mesh carries the counts on `MeshProblem.dropped`
and `notClosed` words them inside the parentheses. `Mesh.merge()` is skipped
only when the mesh was split: the comparison is with the mesh that went into
the split, so a mesh that only lost triangles is still welded. `mesh`, `exportMesh`, `measure`, `properties`,
`describe`, `count`, `solids` and `transform` have a mesh branch, and **every
other public method that takes a shape throws `MeshBodyError`** naming the
operation for the user ("Shell needs a solid body: this body is a mesh
(imported, or combined with a mesh)."; booleans no longer refuse, see slice 4).
A mesh body is **one face** of all its triangles, flat across a 30°
crease and smooth elsewhere, its creases are its edges with the new `EDGE_MESH`
flag (drawn, never picked: `pick.ts`'s `UNPICKABLE`), and its centre is the
centre of its box (manifold has no centre of mass). The module loads only for
a design that needs it: `KernelApi.enableMeshes()` (the worker's
`manifold-3d/manifold.wasm?url`) called by the `Recomputer` beside
`#sendResources`, and `loadManifold` in Node — a design without a mesh import
downloads 0.54 MB less. `import`'s mesh branch parses with `@extrudo/io`
(`readStl` reads ASCII STL, the new `readObj`, `read3mf`), `units` scales the
coordinates (`auto` = a 3MF's own unit), `up` is Move's turn, each piece is a
body (the largest keeps `ctx.bodyId(0)`) named `mesh:<feature>` and `#2`, `#3`…
for the rest, and the errors name the file: "open.stl isn't a closed solid (3
open edges): repair it in your slicer…". The browser tags a mesh body "Mesh"
(`data-body-mesh`), the Export dialog leaves it out of a STEP file, and
`addFile` carries the file's **name** (a previewed file has no record yet), read
back through `EvalContext.fileName`. Fixtures in `fixtures/imports/`:
`cube.stl`, `open.stl`, `two-parts.3mf` (centimetres) and `ascii-cube.stl`
through our own writers (`WRITE_FIXTURES=1`), plus a hand-written Y-up OBJ.
ADR-0066 (P4-06, slice 4) added **booleans and transforms with mesh bodies**:
`Kernel.boolean` dispatches to manifold-3d when either operand is a mesh, with
the B-rep one meshed through `exportMesh` at `MESH_BOOLEAN_DEFLECTION`
(0.01 mm, 0.1 rad) into a temporary `Manifold` that is deleted again, and **the
result is a mesh body** with no history — so `operate` (extrude, revolve,
sweep, hole, pattern instances, rib joins), Combine and Mirror's join work on
meshes. `features/mesh-bodies.ts` holds the three rules that follow from a
result having one face and no history: a mesh body a **boolean** made is named
`mesh:<feature>` (`#2`, `#3`… over the bodies that feature touched,
`nameMeshBodies` at the end of an evaluator, which leaves a **transform's**
names alone — a move keeps the body's name, a copy keeps ADR-0044's or ADR-0047's
copy rule), a solid that became a mesh says so **once** per
feature (`MESH_WARNING`, "A solid body was combined with a mesh and is a mesh
from here on: fillets and face picks no longer work on it.", through `ctx.warn`,
so the engine's own de-duplication makes it once), and `transformedNames` gives
a move the name the body had (a reference to its face still resolves) and a copy
ADR-0044's copy rule (`move:M1:from:(mesh:Import1)`). `touchingBodies` asks a
pair with a mesh in it `Kernel.minGap` (manifold's `minGap`, `bodiesTouch`,
`MESH_TOUCH` 1e-6 mm) instead of OCCT's distance, so Combine's join order and a
Mirror's copy do too; `Kernel.splitByPlane` cuts a mesh body (Split Body writes
both halves out itself, the larger keeping the body's ID, since fusing them
would give the body back) and `splitSolids` splits a mesh with `decompose()`;
`Kernel.scale` dispatches a mesh to `transform` with the scale matrix about the
centre, and `transform` keeps a reflection's triangles facing out
(`#outward` is the net). A hole on a mesh face, Place on Bed and Rib still
refuse with `meshBodyMessage` naming them. With P4-12's hardening merged
(ADR-0067), `mergeTools`'s heavy-tool rule short-circuits before the mesh-aware
`bodiesTouch` (a heavy B-rep pair never asks for a distance; a mesh pair still
asks manifold's `minGap`), `stats()` reads the facade's heap through
`Kernel.heap()` and still counts a leaked mesh, and a **recycled** worker
(ADR-0067 §H4) gets `enableMeshes()` and every file again through the same
`#resend` a crash takes (`recomputer-recycle.test.ts` covers the file and the
module going to each worker before its recompute). Measured: a 204,800-triangle STL
less a Ø10 mm B-rep cylinder in 193 ms, to 0.001 % of the exact volume and
closed (`BENCH=1 pnpm vitest run packages/kernel/src/mesh-boolean-bench`).
ADR-0066 (P4-06, slice 5) added **canvas images**: feature `canvas` (no body)
with `plane`, `image`, `x`, `y`, `width`, `rotation`, `opacity` and `flip`; the
kernel's evaluator reads the plane with `planeOf` and reports a `CanvasReport`
(`ModelState.canvases`), so no image bytes reach the worker, and the app draws
one textured quad per canvas from `createImageBitmap` (never picked), while the
dialog writes `width` from the picture's pixels at 100 dpi and **Calibrate** sets
it from two clicks on the plane and their real distance.
ADR-0067 §H1 (P4-12) took **`'unsafe-eval'` out of the content policy**:
`packages/core/src/zod.ts` is the only place zod is imported from and calls
`z.config({ jitless: true })` before any schema exists (every schema module
imports `z` from it; `zod.test.ts` proves it with a `Function` that records
every attempt), `DYNAMIC_EXECUTION: 0` sits beside the other emcc settings in
`packages/kernel/occt/libcascade.config.ts` and in planegcs's link flags in
`planegcs.patch`, and `_headers` keeps only `'wasm-unsafe-eval'`.
**Embind then builds its invokers as closures**, which the ADR measures: the
solver's drag and the B1-B5 recomputes came out within noise (ADR-0067 §Results).
`e2e/hosting.spec.ts` asserts the served `script-src` and walks a whole session
(template, sketch, extrude, Ctrl+K, 3MF) under the real headers, failing on any
`securitypolicyviolation` or console error. **§H3** (also on this branch) made
the facade's `measure`/`properties` integrate BRepGProp with an error bound
(`MASS_EPS = 1e-7`) where a B-spline surface makes OCCT's fixed-order integral
wrong, and kept the cheap form where the bound is *worse* (a prism wall, a
surface of revolution: there the volume integral's terms cancel), so
`needsTolerance` asks the shape, not the call site. **§H4** added
`KernelApi.heap()` (the facade's `heapTop()` and the WASM memory size), read
after every recompute: over `HEAP_RECYCLE_BYTES` (1 GiB,
`RecomputerOptions.heapRecycleBytes`) and with no dialog open, the `Recomputer`
ends the kernel worker and boots a new one through `KernelClient.restart()`,
which re-sends the fonts and recomputes cold; the model store keeps showing the
result it has, and the app notes it in the notification history quietly
(`useRecompute`'s `onRecycle`). It only replaces a worker whose heap has been
under the limit since the last one, so a limit below a fresh WASM's own heap
can't loop, and it re-sends the fonts **and the files** of a document that
imports a mesh, and calls `enableMeshes()` again (`Recomputer`'s `#resend`
clears its resource list, P4-06 §0/§3). **§H2** found the ~400-turn thread trap to
be OCCT running out of the 32-bit WASM heap, so the tooth is cut out of the
ring in pieces (`THREAD_CHUNK`), and `mergeTools` merges two **heavy** tools
(over `HEAVY_TOOL_FACES` = 200 faces) whose boxes overlap without asking for
their distance (`isHeavyTool` in `operation.ts`; `bodiesTouch` still asks for a
mesh pair's `minGap`, P4-06 §4). **§H5** warns when a swept profile is drawn
away from the path's start. **P4-12's fillet/chamfer item** (2026-10-05, ADR-0038
and ADR-0043 amendments) is on `p4-12-fillet`: 32 edge sets each, a chamfer
set's `face` that decides `flip` in the kernel, and radius and distance
handles on every set's first edge, a variable set's two ends and a chamfer's
face directions (`features/edgeHandles.ts`, branch `p4-12-set-handles`).

ADR-0068 (P5-01, all three slices) added **the public document API**,
`packages/api` (`@extrudo/api`, GPL-3.0-or-later): `Design.create`/`Design.from`,
`d.parameter`/`setParameter`, `d.configuration`/`applyConfiguration`, one method
per feature type generated from core's registry, `d.add`, `remove`, `suppress`,
`rename`, `move`, `group`, `transaction`, `validate`, `toJSON`/`toFile`, and the
references a call needs without a kernel (`d.origin.*`, `handle.ref()`,
`handle.constructionRef()`, `handle.body()`/`bodies()`, `handle.face`/`edge`/
`vertex`, `d.ref(kind, id)`). Rules a change must keep: **every change is a
core command on the `DocumentState`** (`design.state` is there for the rest) and
inputs are checked with the feature's own schema before anything is dispatched,
so a bad call throws `ApiError` with the input path and nothing changes; **IDs
are deterministic** (a counter per kind, `f1`, `p1`, `s1`, `c1`, `d1`, …, seeded
from a loaded document so a new ID never collides, `options.ids` to inject — the
same calls must give byte-identical JSON, P5-02 runs a script on every
recompute); **names follow the app** (`nextFeatureName`, and a new driving
dimension takes the next `d<n>` like the app's host gives it); the references
are the kernel's persistent names, built as plain strings (`src/names.ts`, the
grammar of `packages/kernel/src/naming/topo-id.ts`), so **a new feature's
methods must not need geometry**. **The feature methods are generated**:
`pnpm api:generate` (`scripts/generate-api.mjs`, run through
`scripts/ts-import.mjs`, which resolves the extensionless imports core's
TypeScript uses) reads core's `documentFeatures()` and writes
`packages/api/src/generated/features.ts` from the input schemas' `.describe()`
texts, and **the reference pages under `docs/api/`** (`docs/api/features/<type>.md`
per type and their index, from `packages/api/src/pages.ts`) — **a new feature
input needs a `.describe()`** or the generator fails, and `generated.test.ts` and
`docs.test.ts` fail with "run pnpm api:generate" until the files are
regenerated. Every page's example call is the line the generator writes into a
generated `featureExamples(d)`, so **`tsc` checks every example** and
`packages/api/src/docs.test.ts` runs them against a real `Design` (a new feature
type needs an entry in `EXAMPLE_INPUTS`, `packages/api/src/example-calls.ts`, and
its example may not leave out a required input); the same test compiles every
```ts block of the three hand-written pages (`docs/api/README.md`, `sketch.md`,
`references.md`) with the package's own strictness. Each input schema also says what it is under `meta({ input })`
(core's `feature-inputs.ts`), which is how a call turns `'10 mm'`, a reference
or `true` into a stored input. **Import zod only through core's `zod.ts`**
(`import { z } from '@extrudo/core'`), like the kernel's golden tables do.
Remove and Move are the document commands, so their features' methods are
`removeBodies` and `moveBodies`; `sketch` has no generated method.

**Sketches (slice 2):** `d.sketch(plane, build, options?)` runs `build` with a
`SketchBuilder` — every entity kind of the schema, one method per constraint
type, and `k.dimension(target, value, { name })` for each kind of dimension —
and the entities, constraints and dimensions come from
**`@extrudo/sketch/build`**, the pure builders the drawing tools use, which
moved there out of `apps/web/src/sketch/tools/build.ts` (the tools import them
from there now; `BuildIds` is an ID factory and the construction flag, which a
`ToolContext` already is). **Nothing is solved** (the solver needs planegcs,
which the API keeps out); profile IDs don't depend on positions, so a later
solve keeps them. Profile references are `s.profiles()`, `s.profileAt([x, y])`
(throws where there is none), `s.profilesInside(...)`, and a sketch handle lists
its `lines()`, `circles()`, `arcs()`, `points()`.

**Face roles (slice 2):** every body-making feature definition in core lists the
roles its faces are named with (`faceRoles: { pattern, description }[]`, patterns
with `<…>` for what varies, in `packages/core/src/face-roles.ts`), filled in from
what the kernel evaluator really names. **A new body-making feature needs its
roles**, or `packages/core/src/face-roles.test.ts` and the kernel's
`features/face-roles.test.ts` (which builds one of every feature and checks every
face name it makes) say so. The roles type `handle.face(role)`/`faceName(role)`
through the generated `FaceRoleName<T>` and appear in the methods' doc comments.

**Docs site (slice 3):** `apps/site` builds `docs/api/**/*.md` into static pages
under `/docs/api/` at build time (`apps/site/src/docs.ts` reads the front matter,
rewrites relative links and renders with `marked`, a **build-only** devDependency;
`src/docs-plugin.ts` emits the pages, the brand's stylesheet — `src/tokens.css`,
which `site.css` imports too — and the two font faces with hashed names). **A docs
page carries no script at all** (plain `<pre>`, a sidebar, the brand's colours),
which is what the site's stricter `_headers` asks for; `tabindex="0"` on the
sidebar, the tables and the code blocks keeps the scrollable regions reachable.
The landing page's footer links to `/docs/api/`. Rules a change must keep: **a
docs page needs no internal package** (ADR-0057), so anything the sidebar needs
comes from the Markdown's front matter (`title`, `section`, `category`, `order`),
and **the pages are the repository's Markdown**, so a link that names a `.md`
file is a bug (`docs.test.ts` fails on one). Since ADR-0080 the build serves `/docs/` from `docs/guide/` through collections (`COLLECTIONS` in `docs.ts`, the deepest folder wins; the API's addresses unchanged). The examples page `docs/guide/examples.md` is generated from `fixtures/examples/examples.json` by `pnpm docs:generate`, and its pictures under `docs/guide/images/examples/` are recorded by `e2e/record-assets.spec.ts` (`RECORD_ASSETS=1`, `-g "picture of the"`).

**Examples (slice 2):** `docs/api/examples/*.ts` are tests, run by
`packages/api/src/examples.test.ts` — the Wall bracket, benchmark B1 (equal to
the fixture the app exported, up to its IDs, and recomputed headless) and a
parametric box with a customizer and two configurations. The kernel is a
devDependency of the API package for that one test and nothing else.

ADR-0070 (P5-02, slice 1) added **the script runner**, `packages/script`
(`@extrudo/script`; api, core, QuickJS, `sucrase`):
`loadScriptRunner()` (`wasmUrl` for the browser's own asset — Emscripten's
`locateFile` — or the package's own release-sync file in Node) and
`runner.run({ code, language, design, featureId, params?, limits? })`. User code
runs in **QuickJS in WASM** (ADR-0067: `'wasm-unsafe-eval'` and nothing else; no
`eval` or `new Function` on the host), with TypeScript stripped by sucrase, which
keeps every line — so a runtime error's line is the line in the editor. The
sandbox is ADR-0070 §2's list and nothing else: `design` (a `Design` restricted
to adds: `remove`, `move`, `rename`, `suppress`, `group`, the parameter calls,
`transaction` and `toFile` are refused by name with "A script can only add
features: …"; `removeBodies` and `moveBodies` are adds and stay), `params`
frozen, `console.log` (200 lines, 100,000 characters), `Math.random` seeded from
the feature ID, a `Date` at 0. The limits are 2 s (an interrupt handler with a
deadline), 64 MB (`setMemoryLimit`), 1,000 features (counted in the one `add`
every call comes down to) and 100,000 characters of source; each has its own
message. **Rules a change must keep:** a call's arguments cross as JSON in both
directions, and a **handle** — a `FeatureHandle`, a `SketchHandle`, a
`SketchBuilder`, an entity handle or a composite one (a rectangle, a polyline, a
slot, a polygon) — crosses as a *proxy* built by reflecting the host object
(`src/bridge.ts`) and marked `@@extrudo`, so an argument comes back as the handle
it stands for (`k.dimension(plate.bottom, '40 mm')`); `handles.test.ts` fails
when the API publishes a handle class the bridge doesn't know. **Every QuickJS
handle must be disposed** (as every OCCT shape must be): a run keeps them in a
`Scope` and frees them, then the context, then the runtime, and QuickJS asserts
at `JS_FreeRuntime` — a leaked handle aborts the process instead of failing a
test, which is what `runner.test.ts`'s last test (100 runs) is. A host function
in QuickJS is **not** a constructor, so the frozen `Date` is a small constant of
`sandbox.ts` evaluated inside the sandbox. quickjs-emscripten 0.31 types a host
function as `(this, ...args)` but passes the arguments alone; every argument goes
through `Bridge.newFunction`, with a cast and a comment saying why. The runner
depends on `quickjs-emscripten-core` and `@jitl/quickjs-wasmfile-release-sync`
only (slice 2).
ADR-0070 (P5-02, slice 2) added **the `script` feature**: core's `script.ts`
(inputs `code` — a new input kind `{ kind: 'code', value }`, `codeOf(max)` — and
`language`; not patternable, no `faceRoles`) and the engine's one hook,
**`KernelFeatureDefinition.expand(ctx)`**: the engine runs it instead of
`evaluate` and splices what it returns into its walk right after the feature,
each generated feature **under its own cache key**, at a fractional timeline
position past its script; the run itself is cached (32, no shapes) under code,
ID, name, the document before it and the parameter values. Rules a change must
keep: **the kernel never imports the runner** — it defines `ScriptHost`
(`script-host.ts`), `KernelServiceOptions.scripts` (a loader) and
`KernelApi.enableScripts()`, and whoever starts a kernel injects one: the app's
own worker entry (`apps/web/src/project/kernelWorker.ts` → `serveKernel` from
`@extrudo/kernel/worker`, spawned by `spawnProjectKernel`; the kernel's own
`worker.ts` has no runner and is the debug page's), and the CLI; **the
`Recomputer` calls `enableScripts()` for a document or draft with a script**,
once per kernel and again after `#resend`. **Generated IDs are
`<script>.f<n>` from a fresh, unseeded API counter** (`@extrudo/script`'s
`host.ts`; sketch entities etc. inside are the plain counter), names "Script1 ›
Box1" per type within the script; core's **`scriptOfGenerated`** (the part before
the last `.`, only for a token that isn't a feature ID) makes a stored reference
into a script's geometry a dependency on the script (`referencedFeatures`, so
moves are refused, and `removeFeature` refuses a used script, faces and edges
included). **The result lists the script, never its generated features**; their
statuses are in `FeatureStatus.script` (`ScriptRunStatus`: `generated`, `log`,
`line`, `column`), the script's message each failing one's own prefixed
"Script1 › Fillet1: …" (no Fix References for them); `reports` keep the generated
features' own under their IDs. A failed run makes nothing; a run without a
runner (`NO_SCRIPT_HOST`) is not cached. **The app's workers are `es` bundles**
(`worker: { format: 'es' }`), so a worker's dynamic imports (the runner,
opentype.js, manifold's glue) stay lazy chunks. Tests with both the runner and
the real kernel live in **`packages/cli`** (`scripts.test.ts`, `script-cli.test.ts`;
the only package allowed both): the plate-with-holes equivalence, a later fillet
by name, call counters, errors by line, cancel, the examples
`docs/api/examples/script-*.ts` and seeded random edits; the fixture is
`fixtures/scripts/plate-holes.extrudo` (`WRITE_FIXTURES=1`). The kernel's fuzzer
can't load the runner, so it has no script fixture.

**Slice 3 (the app):** `features/script.tsx` is the small dialog spec; its
`extra` dynamically imports `scriptEditor.tsx` and renders the loaded component
directly (never `React.lazy`). CodeMirror and the API completion support stay
lazy. The framework's `wide` makes it 560 px, `initialValues` supplies a working
box, and `previewDelay` debounces 500 ms. Source text is `values.choices.code`,
mapped to the core `code` input through `scriptInputs`/`scriptSettings`; **OK
waits for a script's current preview**, so a half-typed program cannot commit.
The editor reads the preview's `FeatureStatus.script` for diagnostics, console
output and Made N features; the chip's tooltip reads its generated count. The
completion names come from `@extrudo/script/methods`' allowed list (no refused
mutations or nested scripts), descriptions from the API generator's
`FEATURE_METHOD_DESCRIPTIONS`, and parameter values from `evaluateParameters`.
The editor owns key events and text undo. **Esc closes completion first; another
Esc enables CodeMirror's Tab-focus mode**, so Tab leaves; focus or typing restores
indentation. Theme colours mix the brand tokens with ink for AA contrast in
both themes. `docs/api/scripts.md` is a hand-written guide whose TypeScript
blocks the API's docs test compiles. Performance measures:
`extrudo-preview` (feature type in `detail`) in the page and
`extrudo-script-host-load` in the worker.
**Script-generated imports** take the same async `prepare` path as stored ones
(ADR-0071), reporting the Script ID as progress. App and CLI send model attachments
for a design or draft with a script, since its generated imports aren't stored;
the relevant compiler/mesh loader is enabled and resent after worker replacement.
The script-run cache includes attachment metadata. `script-cli.test.ts` covers a
generated `.scad` import, cache reuse and a parameter override; the recycle test
checks the file and both loaders precede each worker's recompute.

**The headless CLI (ADR-0069):** `packages/cli` (`@extrudo/cli`, GPL,
`"bin": { "extrudo": "./bin/extrudo.mjs" }`) is the library plus the command.
`src/headless.ts` is `openDesign(bytes | path)` (the archive with its
attachments, thumbnail and versions), `setParameters` /
`applyConfiguration` (**re-solve**), `compute()` (every feature's status and
every body's name, volume, box and face count), `export({ format, bodies,
resolution })`, `save(path)`, `dispose()` (frees the kernel, reports what it
held). `src/cli.ts` is the four commands and their exit codes; `bin/extrudo.mjs`
registers the same resolve hook `scripts/ts-import.mjs` does (Node strips the
types) and runs it, so the binary needs no build step. Rules a change must
keep: **the re-solve is `@extrudo/sketch`'s `settleSketches`** (the app's rule
moved out of `apps/web/src/sketch/tools/host.ts`, with `dimensionValues` and
`collapses`; the host calls it and turns `SketchSettleError` into a
`CommandError`) — its `scope` is `'changed'` in the app (only a sketch whose own
driving dimension values moved is solved, and a movement is stored, so a
parameter write costs a solve per sketch it moves: every step of a customizer
slider drag goes through it) and `'all'` in the CLI (`setParameters` and
`applyConfiguration`), where every sketch is solved so one something else moved
is repaired rather than exported stale — a sketch whose own values changed is
*refused* when it can't take the change in either scope.
`--param` names a user parameter or a driving dimension's own parameter (a
feature input's own parameter is refused with a message); **the export is the
app's** (`@extrudo/kernel`'s `model-export.ts`, which the app's
`modelExport.ts` now re-exports, Blob and slicer hand-off aside), so the
presets, file names, 3MF metadata and colours are one code path. Kernel
resources go the way `Recomputer` sends them: bundled fonts from
`@extrudo/fonts` on disk, the design's own attachments as `addFile`, and
`enableMeshes()` when a mesh file is among them. **Node runs the workspace's
TypeScript as it is**, so a constructor parameter property is out (the error
classes and `SketchChange` use fields) and the packages the CLI loads stay free
of it. The exit codes are 0/1 usage/2 the design has errors/3 a file
(`HeadlessError`, `ParameterError`, `FileError`). Tests: `headless.test.ts`
(every benchmark fixture, B4 with `clearance`, B2's offset sketch, a
configuration, a user font, a STEP and a mesh import, the errors) and
`cli.test.ts` (spawns the binary; also prints the export times). Docs:
`docs/cli.md`.

**OpenSCAD import (ADR-0071, P5-04; slice 1: kernel, Node, CLI):** a `.scad`
file is an attachment (`application/x-openscad`, `SCAD_MEDIA_TYPE`,
`isScadMediaType`; `isMeshMediaType` is true for it too, since it becomes a mesh
body) read by the **existing `import` feature**, whose `.scad` branch compiles it
and then takes ADR-0066's mesh path unchanged. `packages/openscad`
(`@extrudo/openscad`, nothing internal) holds OpenSCAD's own WebAssembly
**snapshot**, pinned by date and sha256 in `openscad.mjs` (a `wasmRelease` whose
"build" downloads, checks and patches; CI's `openscad` job mirrors it as
`openscad-<hash>`, `pnpm wasm` fetches it against its pin in
`scripts/wasm-pins.json`, `ensure` builds when the mirror or its pin is missing; `dist/` is not in git). Rules a change must keep: **OpenSCAD never runs
in the kernel's thread** — `createNodeCompiler` (`worker_threads`) and
`createBrowserCompiler` (a nested module worker) run it in a worker of its own,
**one fresh instance per compile** from the compiled module (no state or cache
carried from file to file), one compile at a time, stopped by `terminate()` after
`DEFAULT_TIMEOUT_MS` (60 s) or at `DEFAULT_HEAP_MAX_BYTES` (1 GiB; the glue's
`getHeapMax` is patched to read `Module.heapMax`); **the kernel imports only
types** from it (the worker entry's `openscad` option `import()`s the browser
compiler on the first `enableOpenscad()`, Node callers pass `createNodeCompiler`
through `KernelServiceOptions.openscad`), and `enableOpenscad()` enables meshes
too. **The compile is asynchronous, evaluators are not**, so a definition may
have **`prepare(ctx)`**, which the engine awaits right before `evaluate` (only on
a cache miss, cancellation checked after it) and `evaluate` reads as
`ctx.prepared`; a `KernelError` it throws is the feature's error, and it makes no
shapes. The overrides are **numbered pairs** `scadName`/`scadValue` …
`scadName32`/`scadValue32` (`scadOverrides`, `SCAD_MAX_OVERRIDES`): the name an
`enum` input with no listed values (the API generator types it `string`), the
value an `expr` of **any** unit (not `exprOf`: a length reaches OpenSCAD in mm,
an angle in degrees); half a pair or a name twice is an error, a name the source
never assigns a warning. Compiles are cached by the engine's key and, per
compiler, by file digest and definitions (`compileOnce`, 16 kept). OpenSCAD's
log is worded in `packages/openscad/src/messages.ts` (`explainRun`: "gear.scad,
line 4: syntax error.", a missing `include`/`use`/`import()` is an **error**
naming the file, 2D/empty results explained, at most `MAX_SCAD_WARNINGS` echoes
and warnings). Fixtures: `fixtures/imports/*.scad`; tests
`packages/openscad/src/compiler.test.ts`, `kernel/src/features/import-scad.test.ts`
(the kernel's program has no Node types, so it loads `@extrudo/openscad/node`
through a name the checker doesn't follow), the CLI's `headless.test.ts` and
`cli.test.ts`. **Slice 2** is the app: Insert › Import (Home › Import since ADR-0079)
takes `.scad`, and the Import dialog lists the
file's customizer variables as rows (`features/ScadOverrides.tsx`, the spec's
`extra`; the pure part `features/scadRows.ts`) from **`KernelApi.scadParameters
(fileId)`** (`ScadCompiler.parameters`: the list without compiling the model),
asked once per attachment (`scadParameterStore`) through the `Recomputer`, which
sends a just-picked file first. A row's text is `exprs['scad:<name>']`, the
order `labels.scad` (the file's, then stored overrides the list lacks, which
keep a row with a warning); `toInputs` **packs** the non-empty rows into the
pairs (emptying a row removes its pair, no holes) and stores each value with the
unit its expression evaluates to (unitless, then length, then angle: `24` is
unitless whatever the document's units). **`scadValue<n>`'s `unit` is required**
(the schema refuses one without; file format §6.28), and the API's `plainInput`
gives a `ParameterHandle` its own unit for an input whose meta says `anyUnit`.
The `Recomputer` calls `enableOpenscad()` once per kernel for a document or
draft that names a `.scad` attachment (it brings manifold with it), reset by
`#resend`. **`openscad-*.wasm` is cached at run time**: `sw.js` answers it from
the cache `extrudo-openscad`, else fetches and keeps it; activation keeps only
the build's own (`RUNTIME`, filled by `precache-plugin.ts`) and leaves that
cache alone. A failed fetch in `browser-worker.ts` is replied `offline: true`
and worded "OpenSCAD isn't downloaded yet: connect to the internet once to
compile gear.scad." (the module isn't kept, so the next compile tries again).

ADR-0073 (P5-05, slice 1) added **the macro emitter**: `emitScript(doc,
options?)` in `@extrudo/api` (`src/emit.ts` plus `src/emit/{print,refs,sketch,
context}.ts`) writes a design back as the TypeScript that makes it again, so a
hand-made design becomes a Script or a reusable program. **The document is the
record**: the emitter walks the timeline (or a run `[from, to]`,
`options.features`, parameters left out of a run) and inverts the API. Rules a
change must keep: inputs become the method's plain values (an `expr` string, an
enum's value, a bool, `labels`, `code`, a file's attachment ID, one ref or an
array by the schema's `meta({ input })`); references become the handle
expression where one exists (`sketch1.profileAt(interior)`,
`box1.face('cap:end')`, `box1.edge([…])`, `plane1.constructionRef()`; a body is
emitted as `design.ref('body', …)` because the kernel keys a body
`<feature>:0`), and **a name that embeds a recorded feature's ID** — a Script's
generated `<script>.f1`, a face's `side:<curve>` source — is a **template
literal through the handle's own `.id`**, rewritten boundary-aware so the `f1`
in `f1.f1` only takes the script's part. A sketch is emitted as
`design.sketch(plane, k => { … })` with its **solved** coordinates, every
constraint and dimension as builder calls (a named dimension keeps its
`paramName`, so expressions reading it resolve), and text with
`{ upright: false, height: false }` (the stored pair is emitted itself;
`SketchBuilder.text` gained the option, and `SketchHandle` gained
`ellipses()`/`splines()`/`texts()`). **Projections are emitted as the curves
they became** with a comment (a script can't project), so a round trip does not
keep `projections` or per-entity construction flags (the builder has only the
sketch-wide `construction` option); configurations, attachments, visibility and
a script's generated features are Deferred. The output is printed by a small
Biome-shaped writer (`src/emit/print.ts`), and the test runs `biome format` on
it expecting no change. The proof is the round trip: `packages/api/src/
emit.test.ts` compares the document up to IDs and names (dropping fingerprints,
labels, feature-input `paramName` and projections, and canonicalising profile
regions and sorted edge faces), and `packages/cli/src/emit-recompute.test.ts`
recomputes every benchmark and the script fixture body by body. `extrudo script
<file.extrudo> [--features a..b]` prints the code; `docs/api/emit.md` is the
page. **A new feature or input kind reaches the emitter through
`meta({ input })` and the schema; a new reference kind needs a case in
`emit/refs.ts`.**
**Slice 2 (the app, `apps/web/src/macro/`):** recording is session state
(`createMacroStore`: `recording: { from, base }` — `from` is the timeline
marker's index at Record, `base` its length, because new features land at the
marker; the run is `features[from .. from + length − base)`, and an undo below
`base` ends it); the status bar's `[data-macro-recording]` counts; the tools
`recordMacro`/`stopMacro` (Solid › Program's tiles since ADR-0079; `CommandContext.macro` and
`ToolbarProps.hidden` show one at a time) and `exportScript` (Home › Export, Ctrl+K)
are in `AppShell.run`/`buildCommands`. **Stop** emits through a lazy `@extrudo/api`
import (the web app depends on it only for this) and opens `MacroDialog` (region
"Macro", code in `CodeView`, `scriptEditor.tsx`'s read-only editor). **Replace is
one transaction** (insert the Script at the first recorded feature, then
`removeFeature` last to first, `cancelTransaction` and the reason on any
`CommandError`); **Keep both** appends the Script suppressed. A feature using a
recorded one is always inside the run, so only an expression outside it (a user
parameter reading a recorded sketch's `d1`) refuses a Replace in the UI. *Export Design
as Script…* (amendment ADR-0088, 2026-10-18) opens `export/ExportScriptDialog.tsx`,
TypeScript by default (`designCode(doc)` for the whole design); the rules are in ADR-0088.

ADR-0074 (P6-07) added **auto-project** (a body edge a sketch tool snaps to is
projected into the sketch as reference): while a drawing, constraint or
dimension tool runs, the view offers the shown bodies' edges and vertices under
the pointer behind the sketch's own geometry
(`apps/web/src/sketch/autoProject.ts`'s `modelSnapAt` through `pickStack` with an edges-and-vertices filter, a vertex before an
edge, visible before hidden; `autoProjectSnap` gates it on the preference
`viewport.autoProject`, **on** by default, whose sketch-palette checkbox and
`toggleAutoProject` command turn it off). The snap reaches the tool as
`PlanePointer.model` / `ToolContext.model()` and `infer` as
`InferenceOptions.model` (a vertex is a point target, an edge an `onCurve`
one, both carrying `Snap.model`); `Snap.point` is the vertex projected onto
the plane or the nearest point of the edge's **display polyline**, so the
exact curve arrives from the kernel on the next recompute. A point the tool
placed on it carries a `ModelAttachment` (`SketchEdit.models`, written by
`@extrudo/sketch/build`'s `place`); `ToolHost.commit` finds or adds the
projection record (`addProjection`, amended into the step that added the
geometry, an already-projected ref reused) and remembers a **pending
constraint** (session state, `PendingModelConstraint`, pinned to that step's
id) that `syncProjections` turns into a `coincident`/`pointOnCurve` on the
projected entity the kernel reported (querying `SketchSolver.check`, dropping
a refused one) and joins to that step through `DocumentState.amendInto`
(`UndoHistory.stepId`/`amendInto`/`hasStep`) — so undoing the drawing takes
its constraint, projection and follow-on solve with it, and a pending whose
step, projection (missing or `lost`) or feature is gone is dropped.
**Slice 2 (ADR-0074's amendment, 2026-10-06)**: the constraint and
dimension tools pick a body edge or vertex directly through
`ToolContext.pickModel` (behind the sketch's own geometry; a `ModelSnap`'s
optional `line` is the edge's display polyline ends, used as a stand-in),
carrying a `ModelAttachment.placeholder` for the constraint's or dimension's
side; the whole constraint or dimension is set aside in a
`PendingModelEdit` and, in `syncProjections`, has its placeholder replaced by
the projected entity, is test-solved (or measured and labelled) and joins the
same step. **The review's fixes (ADR-0074's 2026-10-07 amendment)**: a
`ModelSnap` carries `straight` and `pickModel` refuses a **curved** body edge
with "Pick a straight edge, or project the edge first (P)." (curved edges stay
snappable for *placing points* through `infer`; `tangent`/`smooth` to a model
edge is Deferred), one ref gets one projection per commit, a fresh snap
**revives** a curve the user deleted (`reviveProjectionCurve`), and
`resolvePending*` run on every `syncProjections` and turn any throw into the
host's error. Dimension's `#pickAt` never takes a model pick for the
click that would place a sketch line's label (so an existing line's length
still places); a model edge first pick still takes a second model edge, and a
sketch point takes a model vertex or edge.
**Face centres (ADR-0074's amendment, 2026-10-30, issue #140)**: `ModelSnapKind`
`faceCenter` (a point kind) is the area centroid of a flat face of a shown,
non-mesh body **lying in the sketch plane** (`faceCenterSnapAt`, mesh triangles
within 1e-3 mm, cached per mesh and frame); `autoProjectSnap(…, tolerance)` returns
it when nearer the cursor than the pick. `infer` ranks it at **priority 1 with the
sketch's points** (a sketch point wins a tie, the origin loses one), as `Snap.kind: 'center'` with `model`;
`place` maps that to a `faceCenter` attachment. It projects through
`SketchProjection.mode: 'center'` (ref kind `face` only, one point keyed
`faceCenter`, the kernel's `faceCenter` from `describe`'s centroid), never the face's
outline; `projectionFor` and the mint key match the mode (`projectionMode`), so a
face may hold one outline and one centre record. Body-edge midpoints and curved
faces: deferred.
`viewport.autoProjectFace` (off) also projects a flat face's
outline in `createSketchOn` when a sketch starts on it. No file-format or
kernel change. `data-sketch-projected` now also lists a point-only projected
vertex (`curves=0`).
**The palette's Face outline switch (ADR-0074's amendment, 2026-10-31)** is the
open sketch's own outline, not the preference: `faceOutline(plane, data)` (the
projection whose ref is the sketch's face, mode `project`; `undefined` on a plane)
with the constraint and dimension counts on its curves. On dispatches
`addProjection`; off dispatches `removeProjection`, which **refuses while any
constraint or dimension uses the curves**, and the switch is disabled then (hint
counts them) and on a plane sketch. It doesn't depend on Auto-project. Keep
`viewport.autoProjectFace` for new sketches in Settings and the app menu only.
ADR-0125 adds `viewport.autoProjectSketches` and the `sketchCurve`/`sketchPoint`
snap kinds; see its paragraph.
**A pick-only edit's own step (ADR-0074's amendment, 2026-11-04)**: a commit whose
constraints and dimensions all wait for a projection adds nothing, and
`UndoHistory.record` keeps no empty step, so `lastStepId()` would be the user's
previous step and the edit would join it (one undo then took a drawn rectangle with
the dimensions placed on it later). `ToolHost.commit` compares `lastStepId()` before
and after its dispatch: with no new step, the first `addProjection` or
`reviveProjectionCurve` is **dispatched** under the edit's label and becomes the step;
with none of those either (the projection is in, its curve not reported yet), the
pendings carry `label` and no `step`, and `writePending` dispatches them as their own
step when they land. Keep that: never pin a pending to a step id taken without
checking the commit made the step.

ADR-0075 (P6-01, slice 1) added **the Electron desktop app** (`apps/desktop`,
GPL): electron-vite builds main, preload and renderer, the **renderer being the
web app's own source** with a different entry (`apps/web/src/entry/desktop.tsx`'s
`bootDesktop`, exported through `@extrudo/web`; `main.tsx` is the web entry) so
there is no forked UI. The renderer keeps the web's posture (`contextIsolation`,
`sandbox`, no `nodeIntegration`), the web's CSP + COOP/COEP + `nosniff` on
**every `app://` Response** (`HEADERS` in `main/headers.ts`, kept equal to
`apps/web/public/_headers` by a test; the `webRequest` hook stays as belt and
braces), no top-level navigation off `app://` (or the dev origin), no new
windows and no webview (`main/navigation.ts`), and `app://` (a privileged
standard scheme) serves the packaged `dist` (`.wasm` as `application/wasm`)
because `file://` breaks module workers and WASM fetches. The renderer's
`publicDir` is `apps/web/public` (the tooltip clips in `demos/`; Vite's default
`src/renderer/public` doesn't exist), checked by `renderer/publicDir.test.ts`.
**Every privileged call goes through `shared/ipc.ts`'s channels**: that one file
lists the channels and the `ProjectStore` method whitelist, `preload/` exposes
them with `contextBridge`, and main's `ipc.ts` answers them (no `remote`); a
store or folder error crosses as `{ error: { name, message, … } }` and the
renderer rebuilds the class (`shared/errors.ts`, `renderer/errors.ts`). The
Node-fs store is `@extrudo/storage/node`'s `createNodeProjectStore(dir)`
(`index.json` written atomically by temp + rename + fsync, a `FileStore` over
`<dir>/projects/<id>/…`, a per-process lock) with `dir = userData/projects`; the
renderer reaches it through a method-by-method IPC proxy (`renderer/proxy.ts`).
`desktopPlatform()` adds preferences (a JSON file under `userData`, read once,
written debounced), storage (persistent), files (native open/save dialogs),
rescue (a file written synchronously through `sendSync` on `pagehide`), linked
folders over the real file system, and no `openInSlicer` yet (P6-02). The service
worker is never registered on desktop. Run it with `pnpm --filter @extrudo/desktop
dev` (electron-vite dev) or `build` (output under `apps/desktop/out`); auto-update
and packaging are later slices. **Slice 2** builds the native menu from the
command registry (`apps/web/src/shell/menuModel.ts`'s pure `menuModel`/`toAccelerator`,
a projection of `buildCommands`, sent over `menu:set` and validated in main by
`shared/menuModel.ts`; main's `menuTemplate.ts` accepts only the Window roles
`minimize`/`zoom`/`front` and builds `Menu.buildFromTemplate` with
`registerAccelerator: false` on every model item so the web's own keys still
run, while Open…/Save As…/Quit register theirs; a clicked id returns over
`menu:run`), opens a `.extrudo` from the OS association, `argv` or the Open
Recent list (`file:open-path`, delivered after the renderer sends `app:ready`),
and keeps `userData/recent.json` — P6-02 adds `slicer:list`/`slicer:open` (`main/slicerService.ts` validates the arguments; `will-quit` empties the temp directory); main's `recent.ts` fills `recent.json` and
main builds the Open Recent submenu from its own `list()`, never the
renderer's. A project opened from a path (Open…, the association, Open Recent)
or Save-As'd is linked as an **external file** (`LinkedFile.external`, the
index only) and written back through paths main issued (kept across restarts in
`userData/external-paths.json`, seeded from `recent.json`; ADR-0075's 2026-10-12 amendment)
(`file:write-path`/`file:stat-path`/`file:read-path`, `apps/desktop/src/main/externalFiles.ts`);
`apps/desktop/electron-builder.yml`
already carries the `.extrudo` association as data for the packaging slice. Unit
tests (the Node store, the bridge, the proxy, the platform, the `app://` MIME map,
the `_headers` parity, the navigation rules, preferences, folders, rescue, the
menu model, the recent store, the open queue, the menu template) run in Node with a
fake bridge — CI downloads no Electron binary (`pnpm-workspace.yaml`'s
`allowBuilds` keeps `electron: false`). On a headless machine the smoke script
needs `xvfb-run -a`.
**Slice 3 (packaging, unsigned)** adds `electron-builder` (`electron-builder.yml`:
AppImage + deb, NSIS + a **portable exe** (`…-win-<arch>-portable.exe`, 2026-10-18 amendment: electron-builder's `portable` target sets `PORTABLE_EXECUTABLE_DIR`, which main reads to put `userData`/`sessionData` in `Extrudo-data` beside the exe and to pass `portable: true` to `createUpdates`; `EXTRUDO_USER_DATA` still wins), dmg + zip, `extrudo-<version>-<os>-<arch>.<ext>`, asar with
nothing unpacked) and `.github/workflows/desktop.yml` (a `v*` tag or a manual
run, never per push: three OS runners; a tag attaches the installers to a
**draft** release; the Linux job smoke-tests the AppImage with `smoke.mjs --app`,
`EXTRUDO_USER_DATA` being main's throwaway data directory; on a release tag (or a manual run with `windows_smoke`), the Windows packaging job installs the NSIS installer silently and runs `smoke.mjs --app` against the installed exe, then against the portable exe on `SMOKE_PORT=9334` (2026-10-18)). Rules a change must
keep: the desktop's workspace packages are `devDependencies` and **`electron`
stays explicitly external** in main and preload, **no two files may differ only by
case** (macOS and Windows builds resolve `./Grid` to `grid.ts`), checked by scripts/check-boundaries.mjs since v0.4.1 (ADR-0078's `modelProgress.ts` beside `ModelProgress.tsx` broke the v0.4.0 desktop build; the rules are `viewport/progressRules.ts`), and signing is
**deferred** (owner, 2026-10-07: no certificates until the app has users;
macOS through Homebrew), so the installers stay unsigned and macOS only
notifies of updates (`docs/desktop.md`).
**Slice 4 (auto-update)** adds `electron-updater` (a devDependency, bundled into
`out/main`) against the **published** GitHub releases (a draft is invisible, so
publishing ships the update; no prereleases). `main/updates.ts`'s
`createUpdates` is pure over an injected `UpdaterLike`: started only when
`app.isPackaged` and `EXTRUDO_DISABLE_UPDATES` is unset (the smoke sets it), a
check 10 s after start, every 6 h and on focus after an hour; **an AppImage
(`process.env.APPIMAGE`) and NSIS download and install on quit**, **a deb,
the portable Windows exe and macOS only `notify`** (version + the release page main builds from the tag;
never `downloadUpdate`/`quitAndInstall`). Status goes over `update:status`;
`update:check`, `update:apply` (refused unless `ready`) and `update:release`
(main opens **its own** URL) take no argument. Check for Updates… (the Menu strip's Check now since ADR-0090) is
main's (`menuTemplate.ts`, disabled where the updater isn't running) and a
manual check within a minute answers "Extrudo is up to date.". On the renderer
side **`Platform.updates?: PlatformUpdates`** (`store` with `waiting`/`version`,
`apply()`, `action`) is the web's update-toast seam: `webPlatform()` sets
`appUpdates`, `useUpdateNotice(push, platform)` reads it, and the desktop's
`renderer/updates.ts` follows `update:status` (Restart, the notify toast once
per version, a quiet error). The `desktop` workflow uploads `latest*.yml`.
The atomic writer (`writeAtomic`) flushes the temp file through the **writable** handle it wrote with; an fsync through a read-only handle fails with EPERM on Windows (2026-10-17).
**The Homebrew cask (P6-01's amendment, 2026-10-07)**: on a tag the `desktop`
workflow's `homebrew` job renders `apps/desktop/homebrew/extrudo.rb.template`
from the arm64 mac zip with `render.mjs` and pushes `Casks/extrudo.rb` to the
`zoltanf/homebrew-extrudo` tap (`HOMEBREW_TAP_TOKEN`, skipped cleanly without
it), which is macOS's install and update path since the updater only notifies
there. **The cask's `postflight_steps` removes `com.apple.quarantine` from
`{{appdir}}/Extrudo.app`** after every install and upgrade (2026-10-16
amendment); `{{appdir}}` is Homebrew's token, so `render.mjs` must keep filling
only the upper-case placeholders, and stanzas stay in `brew style` order
(`caveats` last).

**ADR-0075's amendment (2026-10-09)**: **Windows and Linux have no menu bar** (`hasApplicationMenu`: `buildMenuTemplate` is `[]` off macOS, main sets `Menu.setApplicationMenu(null)`, removes the window's menu and ignores `menu:set`; macOS keeps the native menu). What only the menu had is in the app, desktop only: Open File… (`Ctrl+O`) and Save As… (`Ctrl+Shift+S`) are Home › Design tiles (`openFile` is a `FILE_COMMANDS` entry hidden where `FileActions.openFile` is absent), Open Recent is the Design group's ▾ (`Toolbar`'s `recentFiles`; `recent:names`/`recent:open` take an index and a name, main's `recentPathAt` looks the path up itself), Check for Updates… is in Help (`Platform.updates.check`) and Quit (`Ctrl+Q`) a command that saves first; `Platform.desktop` (`DesktopApp`, `nativeMenu` true on macOS) is the seam, and **on macOS the renderer binds no key for them and `NATIVE_MENU_OWN` keeps their commands out of the menu projection**. `main/updateErrors.ts` classifies a failed update check (`no-release`, `offline`, `other`): an automatic check is silent for the first two, a manual one answers in a sentence, anything else is the error's first line (140 characters), never headers.

ADR-0076 (WebGL fallback) made the app survive a browser without hardware WebGL:
`viewport/webglSupport.ts` (`detectWebgl(create?)` → `hardware`/`software`/`none`,
memoised by `webglSupport(refresh?)`, probe contexts lost again); the Canvas never
sets `failIfMajorPerformanceCaveat`, renders `software` at `dpr` 1 without
antialiasing (stencil stays) and retries once without antialiasing (`createRenderer`);
`none` draws `viewport/NoWebgl.tsx` (region "3D view unavailable", `data-webgl="none"`; in Chromium it leads with `[data-swiftshader-command]`, built by the pure `viewport/swiftshader.ts` for a separate software-GL profile);
`design-system/ErrorBoundary.tsx` is used by `viewport/ViewportBoundary.tsx` (AppShell
and the kernel debug page) and `RootBoundary.tsx` (both entries; "Something went
wrong", saves then Reload; `#/debug/crash` throws for the e2e); a lost context shows
`[data-webgl="lost"]` with "Reload view". The software notice is the status bar's
`[data-renderer="software"]` plus a one-time toast (`platform/renderNotice.ts`,
preference `render.softwareNotice = 'dismissed'`, `useSoftwareNotice`). Desktop:
`main/rendering.ts` (`enable-unsafe-swiftshader`; `--software-rendering` /
`EXTRUDO_SOFTWARE_RENDERING=1` disable the GPU). No file-format change.
Amendment (#259): a render target of the view takes its samples from
`offscreenSamples` (set in `createRenderer` by `targetSamples(requested, granted)`:
0 when the browser refused the antialiasing asked for), never a fixed 4;
`watchContext` calls `noteContextLost()`, and a picture nobody asked for goes
through `automaticThumbnail(snapshot, contextLosses())` in `project/autosave.ts`,
which takes none after a lost context (a second loss makes Chrome block WebGL
for the site). Snapshots somebody asks for are not gated. Second amendment
(#259): **every multisampled offscreen target asks `targetSamples`**; Render's Draft
takes its HDR target from `draftTarget` (`render/app/appRenderer.ts`: 4 samples, or
twice the size without samples where antialiasing was refused, up to 4096 px), and a
render that loses its context returns `RESET` and disposes the renderer. `detectWebgl`
reads `webglcontextcreationerror`'s reason into `{ kind: 'none', blocked: true }`;
`heldBack()` (that, or `contextLosses() > 0`) makes `NoWebgl` draw `ViewPaused`
(region "3D view paused", `data-webgl="paused"`), which must not offer a page reload
(`location.reload()` does not lift Chrome's block; the browser's reload button does).
The bug report's Rendering row carries "no antialiasing" and `resetNote(contextLosses())`.
A change to WebGL contexts, render targets or automatic GPU work is checked on a weak
GPU with `scripts/gpu-check.mjs` (`docs/agent/dev-environment.md`). Third amendment
(#259): the path tracer crashed that GPU's Mesa driver (the browser's GPU process), so
where `refusesAntialiasing()` is true the Render dialog warns under Quality for the
app's Standard and High (`traceRisk` prop from AppShell, `TRACE_RISK`,
`[data-render-trace-risk]`; a warning, never a block), and a traced render that loses
its context returns `RESET_TRACED` (try Draft), Draft `RESET`.

ADR-0077 (P6-03, slice 1) added **the plugin API's core, sandbox, kernel and
CLI**. A plugin is a `.extrudo-plugin` zip of `plugin.json` (core's strict
`PluginManifestSchema` in `packages/core/src/plugin.ts`: `id`, `name`, semver
`version`, `description`, `author`, SPDX `license`, `main` = `main.ts`|`main.js`,
`commands[]` and `features[]` whose `inputs[]` have the kinds `expr` (`unit`
length/angle/none), `bool`, `enum` (`options`), `ref` (`accepts`, `multiple`);
`parsePluginManifest` throws `PluginManifestError` "plugin.json › features[0] ›
inputs[2] › kind: …"), the module and an optional `README.md`/`LICENSE`, read
**only** by `@extrudo/storage`'s `readPluginFile` (`@extrudo/storage/plugin`, the
one storage entry the kernel may import: 1 MB packed, 4 MB unpacked, no path
outside the root, 200,000 characters of module; `writePluginFile` packs with a
fixed mtime). A design that uses one carries the file as an attachment of media
type `application/x-extrudo-plugin` (`PLUGIN_MEDIA_TYPE`, not a model type; its
record's `name` is "<plugin name> <version>"). The **`plugin` feature**
(`plugin-feature.ts`, file format §6.32) has `plugin` (file), `handler` (enum, the
manifest's feature `type`) and the plugin's inputs as **`in:<name>`** stored inputs
of those four kinds; any other key is reported `unrecognized_keys`.
`FeatureDefinition.openInputs` is how the API generator and `storedInputs` take
them as one object, `d.plugin({ plugin, handler, inputs: { width: '60 mm' } })` —
a string is an expression with its unit read off it, **a number a plain number**,
a choice `{ kind: 'enum', value }`. `makesFeatures(type)` (Script or plugin) is
the predicate for "needs the runner, references into it depend on it". The
sandbox's **`ScriptRunner.runPlugin`** evaluates the module afresh with sucrase's
`imports` transform into a global `exports` (no ES module evaluation, no global
`design`/`params`), calls `exports.features[type](design, inputs, ctx)` or
`exports.commands[id](design, ctx)` with `inputs` and `ctx` frozen deep, refusals
"A plugin can only add features: …", "main.ts exports no `features['x']`.". The
kernel's `ScriptHost` has **`runPlugin`** beside `run`; `features/plugin.ts`
`expand`s like the Script (shared `checkedGenerated`), checks each input against
the manifest, resolves face/edge/vertex refs with **`ctx.resolve`** — so
`ExpandContext` now has `value`, `file`/`fileType`/`fileName`, `resolve` and `warn`,
the engine's resolver is `#references` (shared with `#evaluate`), a lost ref gives
`refs` for Fix References and a guess warns — and words its failures "Name plate
1.0.0, main.ts line 3: …". The `Recomputer` and `headless.ts` send the plugin file
(`pluginFileOf`) and enable the runner. Example: `examples/plugins/name-plate/`
(typechecked by `packages/cli`), run headless by `packages/cli/src/plugins.test.ts`
(the 60 × 20 × 3 rounded plate: 10 faces, 3535.619 mm³). **Slice 2** added
the person's **installed plugins**: `@extrudo/storage`'s `PluginStore`
(`createPluginStore(files, index?)`, `plugins/<id>/plugin.extrudo-plugin` +
`plugins/index.json` `{ next, plugins: [{ id, name, version, enabled,
installedAt, sha256 }] }`; `install` refuses the same or an older version by
core's `compareSemver`, bytes before the index on install, index before the
folder on remove; `createNodePluginStore(userData)` with `nodePluginIndex`'s
atomic write, `writeAtomic` shared with the project index) — **never part of a
design or the file format**. `Platform.plugins` is required: the web's over
`BrowserProjectStore.files` (OPFS beside `projects/`), the desktop's
`createPluginProxy` over **one channel `plugin:call`** with the whitelist
**`PLUGIN_METHODS`** (`list`, `install`, `remove`, `setEnabled`, `bytes`, `read`)
in `shared/ipc.ts`, answered by `main/plugin-call.ts` (arguments checked, errors
as data). **Settings › Plugins** (`apps/web/src/plugins/PluginsList.tsx`, `PluginsSection` in the
`dialog` "Settings" since ADR-0090 §2; command `plugins` "Plugins…" in Ctrl+K opens it; session state
`createPluginsStore`) installs (`files.pick('.extrudo-plugin')`, a refusal in the
status line "Plugins status"), enables ("Enabled: <name>"), removes (`alertdialog`
"Remove <name>?"), shows README/LICENSE **as plain text** and lists a design's
plugins that aren't installed ("In this design, not installed", **Install**;
`designPlugins`). **Plugin commands** are `CommandContext.plugins`
(`plugin:<plugin>:<command>`, group "Plugins › <name>", model mode only, no key,
built in `AppShell` from the enabled manifests); running one
(`plugins/runCommand.ts`) asks **`Recomputer.runPluginCommand`**, which sends the
bytes once per kernel as `addFile('plugin:<id>@<version>', …)` (a `#resources`
key, so a recycled worker gets them again) and calls
**`KernelApi.runPluginCommand({ fileId, commandId, doc, selection })`** with the
document up to the marker; the worker (`plugin-command.ts`) runs
`ScriptHost.runPlugin` with owner `cmd` and answers a `ScriptRunResult` (failures
as data, "Tiny 1.2.0, main.ts line 3: …"). The app inserts the features **at the
marker in one transaction** named "<plugin name>: <command label>" after core's
**`remintFeatures`** (fresh `newId()`s, the app's names, every reference token
naming an old ID rewritten). **Slice 3 (custom features in the app)**:
`apps/web/src/plugins/featureSpecs.ts` builds one `FeatureDialogSpec` per manifest
feature (`type: 'plugin'`, command `plugin:<plugin>:feature:<type>`, fields from the
inputs, `toInputs`/`fromInputs` through `in:<name>`, an info line "Plugin: <name>
<version>"); the static `featureDialogs()` is unchanged and the **dynamic registry** is
`pluginFeatureEntries(installed)` (Ctrl+K `dialogCommands`, Solid › Create ▾'s "Plugins"
items via `Toolbar`'s `pluginItems`, `run`) plus the controller's `startSpec(spec)` and
`specFor(feature)` option, which `edit` asks when the registry has none:
`specForPluginFeature` builds a stored feature's dialog from **the design's own copy**
of the file (`useDesignPluginFiles`). Running a plugin feature's command first calls
`preparePluginAttachment` (the design's attachment with the same hash, else new bytes
written and cached **before** the dialog opens; `plugins/pending.ts` holds it and
`features/import.ts`'s `fileMediaType`/`fileName` answer for it), and the spec's
`commitWith` adds the record in the feature's undo step. "Update to <version>" is
`designPlugins`' `update` entry and `updatePluginInDesign` (`plugins/update.ts`, one
undo step over every feature of that plugin). `docs/plugins.md` is the guide,
`docs/api/plugins.md` the API page. **Slice 4 (the review's fixes)** bounds the file reader: `readPluginFile` inflates through fflate's streaming `Unzip` in 1 kB pushes and throws once the *real* output passes 4 MB (a header's `originalSize` is never trusted), at most 64 entries, no control characters in names, README/LICENSE 256 kB; manifest strings refuse control and bidi characters; main caps `install`'s bytes at 1 MB; a foreign `in:` kind is the feature's error (`reportFiles` ignores `in:`), generated IDs may not collide with the document's, and a plugin that replaces `Date`/`Math.random` is refused at the end of its run.

ADR-0078 (2026-10-08) made opening a design say what it is doing: the view's
top left has a **progress notice** (`viewport/ModelProgress.tsx`, pure rules in
`progressRules.ts`; "Preparing your design…" until a recompute has finished,
"Updating the model…" after 800 ms of a later one, an animated cube, "Computing
<n> features") and the browser lists the bodies the last session made as
**pending rows** before the kernel answers. The source is the **model cache**,
`projects/<id>/model-cache.json` (`{ version: 1, bodies }`, `ProjectStore.
readModelCache`/`writeModelCache`, written by `project/modelCache.ts` only when
the live body IDs change). Rules a change must keep: **the cache is derived
data, safe to lose**: never in the document, the `.extrudo` file or a version
(no file-format change), a bad file reads as `undefined`, and nothing may depend
on it existing; **the notice never takes pointer events**; pending rows are the
browser's alone (`pendingBodyEntries`: names from `doc.bodies`, no selection or
menu), the view and the commands only ever see computed bodies.

ADR-0079 (the owner's UI review, 2026-10-08) made **one top bar with the tabs**:
`shell/AppBar.tsx` is one 40 px row — the logo, the tabs (`ToolbarTabs`), Undo, Redo
and Search commands, then the design's name, version history, save state, settings,
help and theme — and `shell/Toolbar.tsx` the selected tab's groups below it (the tab is
`useToolbarTab(mode)` in `AppShell`). **The File menu is gone**: its items are the
**Home** tab's tiles (Design, Versions, **Import** — Import .extrudo, Import Model,
Import Drawing, Canvas — and **Export** — Export .extrudo, Export as Script, Export
Model, Save to Linked Folder — since R3-09, in that order since 2026-10-18, Parameters with Customizer); **Plugins…
is in the app menu** and Ctrl+K (R3-12; on macOS the app menu, beside
Settings…: `APP_MENU_IDS` in `apps/desktop/src/main/menuTemplate.ts`); the tabs are
**Home, Solid (Create, Primitives, Features, Pattern, Program, Component), Modify
(Modify, Transform), Construct (Planes, Axes, Points, Inspect — Measure and Section
Analysis, R3-10: there is no Inspect tab), Make** in the model and **Home,
Sketch** in a sketch (Make, called 3D Print until 2026-10-24, went in the owner's UI review 3, R3-11; `visibleTabs`, `defaultTab`, `tabOfTool` in `shell/tools.ts`); there is no
Insert tab. **Home's file actions are commands, not tools**: `TOOLS` lists them (category
`file`, token `--x-cat-file`, nine new icons) and `FILE_COMMANDS` names the
`FileActions` method each runs (`AppShell.run` for a tile, `fileCommand` in
`buildCommands`), with the old command IDs; an absent method hides the tile and the
command. Command groups follow the tabs ("Home › Import", "Construct › Inspect"), and the **desktop menu maps
Home to its File menu** (`menuModel`'s `topMenu`). **Toolbars fit the window**: the pure
`fitToolbar` (`shell/toolbarFit.ts`) moves the last tile of the fullest group (ties: the
earlier group) into its ▾ until the row fits, never below one tile; the toolbar measures
tile widths once per set of tiles and refits on resize (`data-toolbar-fit`). **A group's
▾ lists only what isn't a tile** (moved tiles, `more`, plugin features). The tutorial
points at a tool's tab when its tile isn't shown (`toolOrTabSelector`). e2e:
**`pickTool(page, name)` finds a tool anywhere** (a tile by accessible name or its
`data-label` — the tool's full name —, another tab's tile, a group menu's item),
`fileAction(page, label)` runs a Home command, `selectTab(page, name)` selects a tab;
`e2e/topbar.spec.ts` measures the baselines and the fit.
**Round 2 (2026-10-08)**: the default theme is `system` (`DEFAULT_THEME`;
`playwright.config.ts` sets `colorScheme: 'dark'` because Playwright reports a light
system theme and the baselines are dark), the gear is a **Settings menu**
(`SettingsMenu` in `AppBar.tsx`: General — Auto-project body edges / face outline on the
viewport store, **Radial right-click menu** (a checkbox on the same state as the `Right-Click Menu: Use a List / Use the Ring` command, `markingStyle`; 2026-10-09), Customize Marking Menu… — and Theme; the bar's theme button is gone,
`ThemeMenu` remains on the home screen), the cluster is **Undo, Redo** (R3-05: one search, no Toolbox button; owner
2026-10-24: Search moved to the right side, just left of Menu, and its dialog drops
right-aligned under the button, `onSearch(at)` with the button's bottom-right corner), the right
side is Search and Menu (ADR-0090), and the name and the save badge, which is also the
Version history button (owner 2026-10-24: a button under the dot, the word and a history
glyph, so `role=status` stays its own; `HISTORY_WIDTH` in `titleFit.ts`) are one
`TitleGroup` centred between the cluster and Search; the pure `titleFit`
(`shell/titleFit.ts`) drops the save word first (`data-title-fit="dot"`), then truncates
the name (`truncate`, `title` = full name). The separator after the cluster is gone.
**Round 5 (2026-10-14, the owner's recording)**: the gear is the **app menu**
(`shell/AppMenu.tsx`, button "Menu", four squares), shared by the design's bar and the home
screen's: Settings…, Plugins…, then submenus **Behaviour ▸** (the auto-project
checkboxes, Radial right-click menu, Customize Marking Menu… where a design is open),
**Mouse controls ▸**, **Theme ▸**, and last **Quit** (Ctrl+Q, desktop only, `platform.menus`)
or **Close design** (the web, in a design: back to Home; a page can't close its tab). It reads
and writes the display settings through `DisplayAccess` (`storeAccess` in a design,
`preferencesAccess` on Home). `ThemeMenu` is gone. (ADR-0090 replaced the dropdown and
the Help menu with one panel; see its paragraph.) Help ends with **Source on GitHub**. The
home bar is a design's (h-10, logo 20, wordmark 16 px) with Docs and GitHub as tab-styled
links that open through the platform (`Platform.openSite`, `openDocs`): the desktop sends
only the name over `site:open` and main holds the URLs (`SITE_URLS` in `main/docs.ts`), as
for the docs; the web's address takes `VITE_REPO_URL` for a fork. **ADR-0085's amendment**
made the bar's About a button that opens the About dialog (not the landing site) and
dropped `about` from `SiteLink`/`SITE_URLS`, so `openSite` keeps only `repo`; there is no
Help menu on the home screen (the macOS About Extrudo still runs the dialog through the
home screen's `menu:run` listener). **Tiles first**: Home's file groups have no fixed `more` (Import: Import Design, Import Model — `importBody`, full label "Import STEP, mesh, OpenSCAD or .f3d…" —, Import Drawing, Canvas; Export: Export Design, Export Model, Export as Script, Save to Linked Folder; one Files group until R3-09), Construct › Planes shows all seven planes as tiles, and a tile is a fixed 64 px wide, its label the tool's full name wrapped onto up to two 11 px lines when it fits, its short name otherwise (ADR-0079 round 3).

ADR-0080 (P6-06, slice S1) made the docs site one site: `apps/site/src/docs.ts`'s
`COLLECTIONS` map `docs/guide` → `/docs/`, `guide/tutorials` → `/docs/tutorials/`,
`guide/tools` → `/docs/tools/` and `docs/api` → `/docs/api/` (a file goes to the deepest
match; `index.md` or `README.md` is a folder's page), with one sidebar (Guide, Tutorials,
Tools, Examples, API; empty sections hidden; front matter `section` picks a guide page's
section, in the API it is still the sub-group). A relative image or `<video>` is emitted once
as a hashed asset and a missing file fails the build (`docs/guide/x.md: missing image …`);
`demo:<toolId>` is `apps/web/public/demos/<id>.webm`; **the only raw HTML is `<video>`** with
a fixed attribute list; `{{APP_URL}}`/`{{SITE_URL}}`/`{{EDGE_URL}}` come from `addresses.ts`.
Tools, examples and tutorials are later slices (the ADR lists S1–S10). **Slice
S2** added the generated tool reference: `pnpm docs:generate`
(`scripts/generate-docs.mjs` → `apps/web/src/shell/toolDocs.ts`) writes
`docs/guide/tools/<id>.md` and the index from `TOOLS`/`TABS`/`keysFor`/
`DEMO_TOOLS`, **notes between the `<!-- notes -->` markers survive
regeneration**, and `toolDocs.test.ts` fails with "run pnpm docs:generate" when
the pages are stale. **Slice S9** put the links in the app: the Help menu's
(the Menu panel's Learn column since ADR-0090) four docs items and the `help` command (**F1**, the hovered or focused
toolbar tile's tool page, else the guide) go through **`Platform.openDocs`
**(required; `shell/docsLinks.ts` builds the `docsPath` results, `VITE_DOCS_URL`
overridable at build time), and on the desktop over the channel `docs:open`,
where **main builds its own URL** from a whitelist and opens it through injected
`shell.openExternal` — never a URL from the renderer; a tile's tooltip carries
a muted "F1 for more" line (`Tooltip`'s `footer`, plain text). **Slice S10**
(the review's fixes, P6-06 closed 2026-10-09): the docs build refuses a link
whose scheme isn't relative, `#`, https, http or mailto (a `link` renderer in
`docs.ts`; `<file>: link scheme not allowed: <href>`), the `.md`-link and
no-script tests walk every collection and hostile fixtures, a malformed `%`
in `#/p/…` or `#/example/…` is `not-found`, **F1 is `inFields`** (the `help`
command's `AppCommand.inFields`), a tile that unmounts while hovered released
`toolUnderPointer` (`releaseTool`; both gone since ADR-0090's review: F1 reads `lastHoveredTool()`), the Help menu's **Help for This Tool** carries
F1 (User Guide has no key), the guide's pictures are recorded by `pnpm demos
-g guide` (`e2e/guide-shots.spec.ts`, like `-g tutorials`) and the tutorials are
numbered 1 first-part, 2 storage-box, 3 name-tag, 4 bottle-cap.

ADR-0082 (2026-10-10) added **the Settings screen** (`apps/web/src/settings/`, no
kernel, schema or file-format change): the dialog "Settings" (`SettingsDialog`;
app menu › Settings…, **Ctrl+,** `openSettings` in `commands/keymap.ts`, the Ctrl+K command,
the home screen's app menu) with sections General (Appearance since ADR-0090), View and navigation, Sketch, 3D
printing, Export, Desktop and Agents (MCP) (`desktop` and `agents` shown only where
`platform.desktop` exists; remembered in `settings.section`). Rules a change must keep: **every
preference key lives in one section of `settings/inventory.ts` or in
`NOT_IN_SETTINGS` with a reason** (`inventory.test.ts` scans the source for keys,
`viewport` expanding to its `DEFAULT_SETTINGS` fields, and fails on one that is in
neither), **the dialog edits the same state as the quick controls** (the project's
viewport store through `storeAccess`, the preference itself on the home screen
through `preferencesAccess`; `print.material` through `print/materialStore.ts`,
one store per `Preferences` that Print Info and the dialog share, so never keep a
copy of it in component state), and **a preset material's density is an
override**: `print.material.densities` holds only what a person changed
(`withDensity`/`withoutDensity`, writing the built-in number removes the entry),
so an untouched material follows `MATERIALS`; `density` stays the Custom
material's own (default `1.24`). Print Info's Density field shows for every
material. Slicer paths are the desktop preference `slicers.paths` main reads per
call; there is no auto-update switch (the updater has none) and no zoom setting. Its
2026-10-18 amendment added **Settings › Keyboard** (`settings/KeyboardPage.tsx`): the
`keymap.overrides` preference holds **only changed commands** (an empty list = no key;
writing the default back removes the entry, `cleanOverrides`), and **`keysFor` is the one
reader** (override, else `DEFAULT_KEYMAP`); `defaultKeysFor` is for what must not follow a
browser (the generated tool pages). `commands/keymapStore.ts` is one store per
`Preferences`, created in `App` before anything shows a key; `AppShell`'s command,
dialog-command and Settings command lists take `useKeymap`'s value as a dependency, so a
new list built from `keysFor` is how a change reaches the toolbar, menus, search and the
native menu (whose `toItem` skips keys Electron can't take, such as chords).
`conflictsFor` blocks a key, or a chord's first key, that another command uses in a mode
both are offered in, and only notes a cross-mode share; `isReserved` refuses Escape, Tab,
Enter and the browser's own Ctrl+W/T/N/Tab.

ADR-0081 (P6-05, 2026-10-10 to 11) added **components and as-built joints**: a
component is a named set of bodies (`doc.components[]`: ID, name, display; **no
transform**: placement stays the timeline's, so Move/Copy/Place Component are
the Move and Place on Bed features, Place on Bed's `carry` input taking the
others along), membership is `BodyMeta.component` plus `Feature.component` (the
stamp of the active component) with `componentOfBody` (stored metadata, else the
body a piece broke off through the kernel's `origins`, else the stamp) as the one
rule; **components never enter a reference**. Session state: `activeComponent`
and `isolatedComponent`, followed by `followComponentSession`; every app insert
goes through `withActiveComponent` (a source-reading test lists the sites).
Export: 3MF `<components>` and STEP assemblies behind "Keep components
together"; Print Info's rows per component (`PrintInfo.components`, split by
`BodyEntry.component`). **Joints** (`doc.joints[]`: rigid, revolute, slider; side
`a` moves, `b` stays; frames are ordinary `GeomRef`s) are resolved at the marker
after the walk (`ModelState.joints`, uncached); **the pose is view state**
(`viewport.jointPose`, reset by any tool, posed bodies unpickable) and the
clearance check is `KernelApi.checkJoint` on existing kernel calls
(`packages/kernel/src/joints/`, ADR-0081's Results). The API has `d.component` and
`d.joint` (a suppressed joint stored only as `true`), the emitter writes them
and the CLI has `check --joints`. Guide: `docs/guide/components.md`. **Amendment
2026-10-21 (#74):** the Solid tab's group is **Assemble** (tiles, IDs and keys unchanged; Ctrl+K
group "Solid › Assemble"; search finds them by "assembly" through `TOOL_KEYWORDS`), and the Bodies
folder ends with the **assembly hint** (`[data-assembly-hint]`) while `offersAssembly` holds (two or
more non-pending bodies, no component), model mode only, closed for good through the preference
`browser.assemblyHint` (in `NOT_IN_SETTINGS`).

ADR-0083 (the owner, 2026-10-10) added **`.f3d` import**, `packages/f3d`
(`@extrudo/f3d`, pure TS; deps `@extrudo/api`, core, sketch, `fflate`,
`fzstd`; kernel test-only). `readF3d` decodes the archive into plain data
(parameters, timeline, sketches, extrudes with their profile regions,
fillet/chamfer edges as tagged ASM faces), `f3dToDesign` writes it through the
API and returns a report (imported, skipped with why, notes); the format is in
`packages/f3d/FORMAT.md`. Home › Import › **Import Model** takes an `.f3d` too
(`importF3dFile` in `project/actions.ts`, its own lazy chunk) and makes a new
design of it (no separate tile, 2026-10-11). The home screen's one **Import…** card
(Start row; `importAnyFile`) takes `.extrudo`, `.f3d` and model files; a model file makes a
new design that opens with the Import dialog on it (`requestModelImport`). No sample files in the repo: `F3D_SAMPLES=<dir>` runs
`corpus.test.ts` (`F3D_REPORT=<file>` writes what each file left out, with the technical
detail). A skipped feature's `reason` is plain words for people (at most `MAX_REASON`, 120
characters, never a list in braces: `skippedFeature`, R3-18) and `detail` the technical text. **Amendments of 2026-10-11 and 2026-10-12** closed most of the original gaps: components (each a component of the design, ADR-0081), mirrors, rectangular and path patterns, sweeps, splits, modeled threads, naming a copied face, sketch constraints and dimensions, elliptical arcs as exact conics, fillet and chamfer edges read where the file has them, `skipLostEdges` on every round and chamfer (ADR-0038's and ADR-0043's amendments) and reading the segment under the `[Active]` folder (`activeDesignSegment` in `model.ts`). A thread on a hole wider than the thread imports as drawn, at the file's diameters (2026-11-03: Extrudo's fill, ADR-0056's addendum, does what the file's resize of the hole did; the old skip is gone). What still does not come across is in the ADR's Consequences (for example faces given as an extrude's profile that cannot be named).
**Amendment of 2026-10-14 (skipped features):** an edge recipe whose first face has a negative token runs between its second face and the single one after it (`edgeFaces`, `decode/edges.ts`); a fillet/chamfer none of whose edges passes the weak-edge rule gets one second try (`loose`) by its two faces' names alone, no fingerprint, relying on `skipLostEdges`; a profile region nothing finds is left out with a note only while the operand's other regions are found (else the extrude is skipped as before); a hole without centre points takes them from its own cylinders' axes (`centresFromCylinders`, at most `MAX_FOUND_CENTRES`, never a pattern's copies), and a hole on a body face takes its placement's point and normal only when the recipe's B-rep plane agrees (`readHolePlacement`, `planeThrough`); an extrude head is also looked for at offset 57, after every other offset.
Parameter value records are read in class versions 5–7 and 9 (2026-10-20, #93). A decode problem must never be silent: `F3dDesign.problems` reach `ImportReport.problems` and one `importNotices` line, and a through-all fallback for a missing distance (`throughAll` in `map.ts`) adds a note when `unreadParameters > 0`.

**Amendment of 2026-10-15 (hostile files, round 2):** every reader stays linear in its input. `readAsm` shares one-byte values and small ints (frozen objects: never mutate an `AsmValue`), needs a class per record and caps values (1 per 4 bytes, 16 M), records (1 per 16 bytes); `asmFaceTags` returns a per-stream shared array (don't mutate it) and, like `asmFaces`' loop walk, spends a per-stream budget; `asm-body` reads each surface, curve and edge record once per stream (`Walk.surfaces/curves/edges`), `asm-spline` each B-spline block once (WeakMap by values array), and `brep-step` writes a B-spline once per body (`shared`, keyed by the spline object; analytic geometry per use) within `MAX_STEP_BYTES`. `archive.ts` inflates streaming into the declared size and must fill it, refuses a declared size over `MAX_RATIO` × compressed + 4 kB before allocating, and walks a Zstandard frame's headers first (one frame, no dictionary, window ≤ `MAX_ZSTD_WINDOW`). `readSegment`: `readOperationTable` spends one budget per segment; timeline items and type-table ids are deduplicated; `scopeOf` memoises `readScope`; `madeBy` is indexed; `refsOf` frames a record under `tryDecode`. Numbers from the file go through `finite` (`bytes.ts`) at decode. Core's expression parser refuses nesting past `MAX_DEPTH` = 256 (parser depth and node height). A new reader keeps to this: no per-byte objects, no walk repeated per referrer, a budget where a search tries every offset. **Amendment of 2026-11-10 (hostile files, round 3):** `regions.ts` spends one budget per sketch's pieces (`MAX_PIECE_WORK`, `SketchPieces.budget`, shared by `sketchPieces`, `regionPieces`, `listedPieces` and the mapping's probes through `chargeProbes`); past it `overBudget` is set and `selectProfiles` returns `TOO_MANY_CROSSINGS` — new work on a sketch's pieces charges the budget too. Polyline crossings go through `nearPairs` (a grid, pairs in the old loop's order, so the same crossings); spans and segments are found by halving; never spread a file-sized array. `edgeTreatment` leaves out a round of more than `MAX_ROUND_EDGES` (2,000) edges. `readAsm` shares a frozen value per string or class name of at most two characters and stores each record's values exact-size (`values.slice()`). **Amendment of 2026-11-15:** every real the B-rep writer prints goes through `stepReal` (`brep-step.ts`): nine significant digits, an exponent form gets a decimal point and `E` (`1.E-7`; the kernel's reader takes an unsigned `1e-7` as 0), integers stay integers (multiplicities and entity numbers use it too), and a number that is not finite throws `UnsupportedGeometry` (the body is refused, never written with a 0). Component parents (`setParents`) and unique component names (`uniqueName` with its per-name counter map) stay linear: no scan of every component per occurrence, no probe from 2 per name. **Amendment of 2026-11-15 (each referenced record decoded once):** `readScope` dedupes a reference table; in `readSegment` an edge/face recipe is decoded once per import (`recipeOf`), an operand group's recipes once (`recipesOf`), a face operand's face once per recipe (`firstFace`), a profile/text operand once (`profileOf`, `textOf`) — shared objects: never mutate an `F3dFace` or `ProfileOperand` (recipes and operands through `once`, which memoises a failure too); a hole's points once; `participantsOf` reads through `insideOnce`. One `KEEP_BUDGET` (1,000,000; corpus max 19,729) counts each decoded recipe's tags + design references, each face a feature keeps and each hole centre: `keep(n)` throws `LeftOut`, which `readSegment` turns into an `other` feature with `leftOut` (map: skipped with that reason, `OVER_BUDGET`); `tryDecode` rethrows `LeftOut`. A hole of more than `MAX_HOLE_CENTRES` (1,000, kept above the kernel's `MAX_HOLES`) is left out. `readOperationTable` charges the lists form's records; the tail search spends one budget per segment (`SEGMENT_CANDIDATES` + 16 per record); `asmFaces` reads a shared surface record once. New decoding that a file can repeat goes through these memos and charges `keep`. **Amendment of 2026-11-15 (one budget per design):** `budget.ts` `ImportBudget` (`IMPORT_WORK` = 1,000 = `MAX_PATTERN_INSTANCES`; corpus max 192): `f3dToDesign` charges, in a `finally` per file feature, what it added (`d.doc.features.slice(from)`), from the inputs as the kernel reads them (`inputValue`: a literal, else `evaluateParameters`; unevaluated = the most) — pattern/mirror (copies × units of what it repeats, at least 1), hole 1/centre, thread `THREAD_UNITS` × turns × faces (full: `F3dThread.lengths` / pitch, unknown `FULL_THREAD_TURNS` = kernel `MAX_TURNS`, a test keeps them equal), text `TEXT_UNITS`/character, a `movedSketch` copy 1 per `ENTITIES_PER_UNIT` (25) entities; past it every added feature but construction planes is suppressed (`d.suppress`, `budget.suppressed`) with `overBudgetNote`; once spent, nothing is evaluated. `hideUnusedSketches` (after the loop): a sketch no `ref` input names is charged its entities, then `detectProfiles` once (not for a sketch with text) and its edges; past the budget hidden (`setFeatureVisibility`, one `hiddenSketchesNote`); a used sketch is never hidden. More than `MAX_IMPORT_ENTITIES` (100,000) sketch entities throws `TOO_MANY_ENTITIES` (`F3dFormatError`). New per-feature work an import makes (copies, generated geometry) charges the budget. `brep-step.ts`: `MAX_STEP_BYTES` = storage `MAX_ATTACHMENT_BYTES`; `bodiesStep` writes through `stepWithin(MAX_ATTACHMENTS_BYTES)`. `readAsm(bytes, budget?)`: one `asmBudget()` (16 M values) per pass (`brepFaces`, `bodiesStep`, `baseBodiesStep`) — a new pass over streams takes its own. `Segment`: distinct type-table ids and each index at most `bulk.length / 19`. User parameters go in one `addParameters` (core; `parameterNameProblem`), IDs from the `CounterIds` passed to `Design.create`. `readEdgeSets` memoises `faceOf` per tag list and `knownBetween` per key pair. **Amendment of 2026-11-15 (small checks):** a sketch text's numbers go through `finite` and its height must be in (0, `MAX_TEXT_HEIGHT` = 10⁶ cm] (else the record is refused); a thread's major must be finite; a non-finite path start is left out; `readNurbs` needs poles ≥ degree + 1. A profile operand without regions (record missing, wrong type, other back-reference) leaves its feature out (`PROFILE_REGIONS_UNREAD`), never every profile of the sketch. Lookups keyed by a file or document string use own keys or a `Map` (`fontFor`, `fontUrls` in the app, `faceMisses`, which `f3dToDesign` clears per import). A start-offset sketch copy is charged before it is made (`sketchUnits`): past the budget it is not made and its extrude comes in on its own sketch, suppressed, with `overBudgetNote` + `offsetDroppedNote`, so `MAX_IMPORT_ENTITIES` counts only sketches the document holds. In `packages/api`, `storedIds` never spreads a sketch's keys, and every lookup by a string goes through `byNameThenId` (`lookup.ts`): name first (parameters exact case; components, sheets, views any case, exact case first), then ID; a handle by its ID. **Amendment of 2026-11-20 (bodies hashed once):** `importF3d` gives each written `BodyStep` its `bytes` and `sha256` (`withStepFiles`, in the worker), and `f3dWorker.ts` transfers those buffers and the design's own files (`replyTransfer`); the probe, `fileBodies`, `applyBodyPlan` and `bodyFiles` take a body's bytes and hash only through `stepFile` (which encodes and hashes a step without them once, remembered per step object): code after the worker never encodes or hashes a written body itself. Storage's `writeAttachment` check stays. **Amendment of 2026-11-23 (no spreads):** a thread's longest face is found with a loop (`largest` in `map.ts`), a sweep's path references are pushed one by one (`map-more.ts`): never spread a list whose length a file sets into a call, even one under `MAX_IMPORT_ENTITIES`. **Amendment of 2026-11-23 (round copies):** `roundCopies` (`copyOf`/`edgeCopy`, for `copyRounds`) follows rounds on repeated rounds at most `MAX_NAME_DEPTH` = 64 deep; deeper is not copied (left out with the usual note). A base body's per-tag face lists (`keepBase`) are pushed to, never copied per face.

**Amendment of 2026-10-16 (import in a worker):** the app never calls `importF3d` on the UI thread: `importF3dFile` takes an `ImportRunner` (`project/f3dImport.ts`; tests pass one that runs inline), and the default starts `f3dWorker.ts` per import, transfers the bytes, gets `{ result }` with the design as its document (rebuilt with `Design.from`) or `{ error }`, and terminates the worker on answer, `error` event or `F3D_IMPORT_TIMEOUT_MS` (30 s, about 6× the corpus's slowest import). Anything added to `ImportResult` must stay structured-cloneable, or be converted at that boundary. A JS-heap OOM in a worker crashes the renderer without an error event (measured): only the time budget stops it.

**Amendment of 2026-10-14 (torus, sweep faces, further records):** a torus primitive's matrix is in its plane's frame (`decode/torus.ts`: centre = matrix origin, axis = matrix Z, through the geometry operand's model plane); `readTorus` refuses it when the B-rep keeps a torus the feature made elsewhere; it maps only onto the origin plane square to its axis. Sweep faces are told by geometry, never by token (`sweep-faces.ts`): only for a path that chains, is flat and crosses the profile's plane square to it, at most `MAX_PATH_PIECES` pieces; along a spline only a plane at one height; `cap:start` is the cap at the path end nearer the profile. A feature's further records in other components (`decode/feature-records.ts`, `12D00AC0…`) map faces to the timeline feature only through that list (`timelineFeature`), never by a shared name; their bodies are added to a join/cut that names bodies (`allParticipants`), and a feature naming none keeps none.

**Amendment of 2026-10-16 (target bodies, extrude extents):** a body of a feature that made several maps to `<feature>:k` only through `bodyOrder` (`map.ts`): a new-body extrude of one region operand, the file's body i (by index) = region group i, k = the rank of that group's outline-box centre (x, y, z, as `newBodies`; a tie is ≤ 1e-6 mm, the kernel's `ORDER_TOLERANCE`, and passes to the next axis except for spline/ellipse outlines; a deciding gap under `ORDER_SLACK` 0.01 mm is unknown; neighbours checked after sorting, centres must be finite); anything uncertain (another feature kind, several operands, a region not found, a taper, a to-object extent, a file body count other than the group count) drops the whole target list as before, with a note. After a join naming several bodies their IDs are unknown (`splitSolids`): later features naming one get no list, none of them is hidden, put in another component (a Body to Component moving one gets a note) or hinted; the join itself names them in Extrudo's default order. A start face's `ProfileOffset` runs along the face's normal, a start plane's (`startPlane` in `model.ts`, read only with no face operand and no up-to face, never degenerate) along the sketch normal; a slanted start is handled for a cut from a body face only (sketch copy moved past the face, `to-object` the face's plane plus the distance, that plane made only with the extrude); an up-to-face offset of a one-sided extrude from a start face is negated (two-sided: the file's sign); up to a parallel face stays a distance (the named face measured worse).

**Amendment of 2026-10-21 (text in fonts that fit the file's):** `fontFor` (`map.ts`) draws a family that has a stand-in in it (`STAND_INS`: Arial → Arimo, Arial Narrow → Archivo Narrow, regular and bold; DIN Condensed → Sofia Sans Extra Condensed Bold), anything else as before (Inter, or the serif, mono, stencil face). A stand-in is drawn at the file's font size: Extrudo's height (the capitals') is the size × the stand-in's own cap height over its em (`TextFont.cap`, from its OS/2 `sCapHeight`; an older text's height is Arial's capitals, so its font size is that / `CAP_HEIGHT`); without a stand-in the capitals are the size × `CAP_HEIGHT` (Arial's 0.716). A newer text record's byte after the angle is its bold flag, an older record's weight ≥ 700 is bold (`decode/text.ts`, `SketchText.bold`). Newer texts stay centred in the file's box (the box is the ink's width; centring lands closer than the box corner). A new stand-in needs the width measurement of the ADR's amendment and must be a bundled font (ADR-0058 §3: unmodified, its own ID).

**Amendment of 2026-10-23 (face deletions decoded):** the timeline record `29EF07D3…` is the source app's face deletion (its scope `kind` is `DeleteFace`), decoded as `DeleteFaces`/`delete-faces` but mapped by phase 2 (`map.ts` `deleteFaces` makes a `removeFaces` step; left out when a face is copied by a pattern/mirror or not all faces can be named; on the bumper 20 of 28 import but none takes effect in the replay, their fillets fail first). Its layout is Offset faces' (`D087EFE5…`) without the distance: an operand group (`2CA5A1CD…`) of face operands (`5662F619…`), each recipe naming its face first; twelve zero bytes and a `u32 1` sit where Offset faces writes its distance reference and a `u32 1`. `model.ts` reads the faces through a shared `faceOperands` helper (Offset faces uses it too), each recipe with `tryDecode`. Phase 2 maps it once `removeFaces` (ADR-0099) lands; of the corpus's 28 such records (all in the issue's second file, one face each), 20 name every face through `faceName`.

**Amendment of 2026-10-23 (round faces and moved faces):** a round's face (`faceName` → `nearestEdge`, `map.ts`) goes to the round's edge whose points (ends and midpoint, or eight around a whole circle) lie nearest the face's own surface (`surfaceGap`: cylinder, cone, sphere, torus; planes and splines keep the hint rule); ties within `GAP_TIE` go to the edge nearest the hint, then the token; **every edge with a shape takes part, named or not**, so a face of an unnamed edge is a miss, never a neighbour's name. A face's tags in a recipe are the operations it had when picked (making id, then negative ids of later changes); `model.ts` `statesOf` takes the stored state (`.smb` and `.smbh`) whose tags differ least from the recipe's (states with a known surface first, ties to the solved body) as `surface`, keeps the others, distinct, in `F3dFace.states` and the solved one in `F3dFace.solved` where it differs; `faceName` retries the states when `surface` names nothing — **except `offsetFaces`**, which names by `solved ?? surface` with no states, exactly as before (offsets newly named that way hung Offset Face for 15+ minutes on one design and broke a thread on another). Kernel: `faceRelation` (`topo-id.ts`) relates two stems `head(x)`/`head(y)` with the same head whose nested names relate (`nestedRelated`), so the round of an edge resolves to the round of a piece of it. On the bumper all 28 deletions import, 5 take effect; the rest fail on kernel limits (Offset Face's `sharp-chain` guard and "too far", Remove Faces on one face of a round loop).

**Amendment of 2026-10-23 (failed face deletions leave the timeline):** after the probe's recompute, `failedDeletions(design, features)` (`body-check.ts`) lists the `removeFaces` steps that ended in error; `checkF3dBodies` puts them in `BodyPlan.dropped`, `applyBodyPlan` removes them first and `saveF3dImport` moves them from `imported` to `skipped` (kind `DeleteFace`, reason `Extrudo couldn't remove its faces: <kernel message, first sentence>`). Only face deletions; no geometry changes, so the plan must stay identical with and without (test). No written body, no check, deletions stay.

**Amendment of 2026-11-06 (base features):** a base feature (`D7015B81…`, `decode/base.ts`) names two body records told apart by their property block: `BASEFEAT_PM_BODY_REF` (kept: hidden, its own container and stream = the body as the base feature left it) and `BASEFEAT_DM_BODY_REF` (made: the design body). `model.ts`: `F3dBaseFeature` (type `base`) on the timeline, `F3dDesign.bases` (every one that keeps a body, with its ops), `F3dBodyMove.base`. `baseBodiesStep` (`brep-step.ts`) writes the kept solid (`keptSolidIndex`: carries the base op, no strict-subset earlier state, most faces; ≤ `MAX_BASE_CANDIDATES`, each STEP ≤ 25 MB, all ≤ 100 MB, each body and stream read once) with each face's `token@op` tags in STEP order. `f3dToDesign({ bases })` (`importF3d` sets it) makes one `import` named after the base feature at its place (`replayable` → the made body's `bodyOf`); a body move falls back to that only when its own mapping fails (`components.unalias`), never instead of it. Faces of the import are `import:<id>:face:<n>` by the reference's first tag (`keptFaceName`; ambiguous tag → no name). `ImportResult.files` (attachment → bytes) must reach storage before the first document (`saveF3dImport`), the probe (`probeDocument(…, own)`) and `bodyFiles(…, own)`; the base body is a replayed body for the check. `TIMELINE_GROUP` (`A917FE80…`) imports as nothing. Never import the final body at a base feature's place (later features would change it twice).

**Amendment of 2026-11-06 (profile regions from stale records):** a region record is never rewritten when its sketch is edited later, so pieces that don't rebuild mean a stale record, not a bad file. Order in `selectProfiles` (`map.ts`): `exactRegions` (pieces, even-odd; probe by `clearProbeOf`, moved inward only when within `PROBE_CLEARANCE` 0.05 mm of an edge — always using the margin hangs on long spline outlines), then `overlapRegion` (the one region maximising F·G over `listedPieces`, sampled every 0.5 mm, `OVERLAP_TOLERANCE` 0.05 mm, `OVERLAP_MIN_SHARE` 0.3, accepted at `OVERLAP_SCORE` 0.5), then `matchRegions`/`staleRegion` (which counts a listed line an outline edge overlaps collinearly: `onLine`). `regions.ts`: arcs on one circle touch at their ends, a closed one's seam touch counts first in the turn (`Hit.seam`; never for other cuts at the start — that harmed six designs); line–circle roots < 10·TOL apart are one touch (not the discriminant slack: it also swallows a 64 µm chord). `textsInside`: a text whose box middle a pieces-found region encloses is added as a `sketchEntity` profile (the file's regions never hole a text). Gate: replay 168/44/22/4 (from 163/48/25/2), bodies 241/115/26 (from 232/124/26), no match or body lost.

**Amendment of 2026-11-10 (small fixes):** a mirror's or pattern's copied features go to the kernel in the import's order (`copiedFeatures` over `made`, timeline order), never the file's list order. `copyRounds` repeats a copied fillet/chamfer as `<round> (<copy>)` after the copying feature only when every edge face is a copied feature's face (renamed `<op>:<copy>:<label>:from:(<face>)`) or a face of a round repeated already; no fingerprint on the copies; a `face<n>` input only for one copy; at most `MAX_REPEATED_ROUND_REFS` (10 000) refs and `MAX_ROUND_EDGES` edges per repeat (copies × refs, deduped with a `Set`; the repeat does not go through `edgeTreatment`), else left out; the "left out" note (`leftOut`) counts after the repeats. A thread with a length whose faces are cylinders off the crest (file minor inside, major outside) gets an Offset Face `<thread> face` first (`crestOffset`, outward-normal sign); a full-length thread doesn't (the kernel's fill covers the face). An offset of faces by 0 imports as nothing with a note.

ADR-0084 (the owner, 2026-10-14) **checks each body an `.f3d` import rebuilt against the
file's own B-rep body** and brings the file's shape in where the replay misses. Pure parts in
`packages/f3d/src/body-check.ts` (`probeDocument`, `measureProbe`, `fileBodies`, `planBodies`,
`applyBodyPlan`, `bodyFiles`, `bodyOutcomes`), shared with the private corpus tooling; the
app's runner is `checkF3dBodies` (`apps/web/src/project/f3dCheck.ts`, lazy with the importer)
and the wiring `saveF3dImport` in `project/actions.ts`. Rules: pair **by geometry only**
(volume within 0.5 %, tight box within 0.05 mm; the creator hint only picks what to take out);
the check runs **before the first save** in a throwaway worker that is always disposed, never
writes the model cache, starts no kernel when no body was written and gives up after
`CHECK_TIMEOUT_MS` (a failure keeps today's import plus one notice); a body with an
inward-signed sphere/torus face was left unchecked until 2026-10-14, when the writer's
loop-winding fix (ADR-0083's amendment of the same day) lifted that rule (the `inward`
field, `hasInwardFace` and `INWARD_REASON` are gone); mismatches are taken out with **one Remove
"Remove rebuilt bodies"** (never hide, suppress or delete) and brought in as **one `import
"Import Body<n>"` per body** with its own attachment and component stamp; save order is replay
doc, then STEP attachments, then the final doc; a STEP over 25 MB or past 100 MB in total
stays unchecked; missing bodies are counted, never named. No schema change.

ADR-0085 (the owner, 2026-10-14) **gives every build a version and an About dialog**
(`apps/web/pwa/build-info.ts`, `src/version.ts`, `src/shell/AboutDialog.tsx`,
`systemInfo.ts`, `aboutLinks.ts`, `AppMenu.tsx` (was `HelpMenu.tsx`), `apps/desktop/src/main/links.ts`).
Rules: the version is `git describe` from the last `v*` tag: plain `0.6.1` at the
tag or on stable, `+edge.N` / `+dev.N` build metadata otherwise (never a
pre-release suffix); `EXTRUDO_CHANNEL` (`edge` | `stable`, else `dev`) is set by the
workflows, whose app builds check out with `fetch-depth: 0`; `BUILD.version` is for
display only, **documents keep `APP_VERSION`** (the package version, `meta.appVersion`);
**every About link is in `aboutLinks.ts`**, and an address that is new must also be in
main's allow-list (a test fails otherwise); **links on the desktop go only through
`Platform.openLink`** (`link:open`, main checks https, no credentials or port, host
and path prefix); the dialog adds no cross-origin load and no string evaluation; the
Help menu was `HelpMenu` with optional handlers (since ADR-0090 the Menu panel's About
Extrudo item); macOS's About runs the `about` command in the renderer. **Amendment
(2026-10-14, merged with ADR-0079 round 5): the home bar's About is a button
that opens the dialog (the `TopLink` look, `TopLinkButton`), there is no Help
menu on the home screen (its `menu:run` listener stays for the macOS About),
and both link mechanisms stay — `openSite(name)` for the fixed named pages
(only `repo` now) and `openLink(url)` for the dialog's URLs that carry a
hash; folding them into one was rejected for now.** No schema change.

ADR-0086 (the owner, 2026-10-15) **makes the Parameters dialog a list and an inspector,
puts groups on parameters and keeps slider ranges as formulas** (format **2**, the first
bump). Files: core `schema.ts` (`Parameter.group`, `CustomizerSchema` of strings, no
min/max check), `customizer.ts` (`evaluateRange`, `setParameterGroup`, `moveParameter`,
`RANGE_FIELDS`; `customizerRows(doc, evaluation)` takes the whole evaluation),
`document-commands.ts` (`parameterUsers`, `refuseIfUsed` built on it, renames reach
ranges), `migrations.ts` (`v1ToV2`), `format.ts`; the app's `parameters/ParametersDialog.tsx`
(list, drag), `ParameterInspector.tsx`, `list.ts` (`listSections`, `dropIndex`,
`stepIndex`, `labelOfUse`, `starCommand`). Rules: **`min`/`max`/`step` are expressions
in the parameter's unit, stored as typed**; a range may use other parameters but **never
the parameter or one of its dependents** (`evaluateRange` refuses; `customizerRows`
leaves out an end that stopped evaluating, and both ends when min > max, so no slider
rather than a wrong one); **the group is the parameter's** (`parameter.group`, 1–40
characters, also for unexposed parameters) and the panel and the dialog group by it
(no group first, "General" in the dialog, then groups by first appearance; flat list
while no parameter has a group); **`doc.parameters` order is the dialog's and the
panel's order** (`moveParameter` = one undo step, a group change included; order never
changes a value; the macro emitter keeps dependency order); **"Used by" and the delete
refusal come from the same `parameterUsers`** (ranges count as users); a formula
parameter has no range fields. A migration from format 1 spells out the base unit
(`25.4` → `25.4 mm`, `30` → `30 deg`) and moves `customizer.group`. e2e: rows are
`[data-parameter-row="<name>"]` (`aria-current` when selected), sections
`[data-parameter-section]`; select a row before its fields exist (`selectParameter`,
`parameterExpression`, `addUserParameter` in `e2e/helpers.ts`). Amendment 2026-11-07:
**a refusal shows where the action was taken**, never in a line above the inspector
(`run(command, spot)` → `Refusal { spot: 'name' | 'actions', text }`, rendered by
`Refused`): `name` under the name field (rename, add; the field is `aria-invalid`
and keeps the typed name, typing or Esc clears it), `actions` (the default) in place
of the footer hint beside Delete, or under a model parameter's buttons. A row menu's
Delete selects the row first. The dialog has no `role="alert"` until something is
refused, so specs check `toHaveCount(0)`, not empty text. The footer is sticky at the
pane's bottom.

ADR-0087 (P6-08, 2026-10-15) added **the desktop MCP server and its skill** (no
schema or file-format change). **Main** hosts it (`apps/desktop/src/main/mcp/`):
`server.ts`'s `createMcpServer` (Node `http` bound to the literal `127.0.0.1`,
default port 7474, path `/mcp`, the SDK's `StreamableHTTPServerTransport` in front
of a low-level `Server` per session, at most 16), `admit.ts`'s pure `admit` (in
this order: **403** for a `Host` other than `127.0.0.1:<port>`/`localhost:<port>`
or an `Origin` other than `http://127.0.0.1[:port]`/`http://localhost[:port]`,
**413** over 1 MB, **401** `{"error":"Unauthorized."}` without the bearer token,
compared in constant time), `token.ts` (`userData/mcp-token`, 64 hex, mode 0600,
read on every request so Regenerate applies at once), `service.ts` (the
preferences `mcp.enabled` (true) and `mcp.port` (7474, 1024–65535) read by main
itself; a `prefs:write` of an `mcp.*` key reconfigures: **off closes the port**;
one change at a time; a bind error is the status's `error`), `exports.ts`
(`userData/agent-exports/<stem>-<n>.<ext>`, never overwriting, 20 MB cap) and
`skill.ts`/`skillFiles.ts` (the skill bundled with `import.meta.glob` `?raw`).
**Main never touches the document and knows no tool**: the renderer sends the
tool list (`extrudo:mcp:tools`), each call is `extrudo:mcp:request` → renderer →
`extrudo:mcp:respond` (checked by `shared/mcp.ts`'s `isToolDefinitionList`/
`isToolResponse`; text and PNG image content only; 60 s timeout; "Extrudo's window
isn't open." while no page has said `app:ready` since its last full navigation —
a hash route keeps it), status goes out over `extrudo:mcp:status` (`{ enabled,
port, url, listening, clients, error? }`, `clients` = sessions with a stream open
or a request in the last 30 s), `status-read`, `config` and `regenerate-token` are
invokes; the one exception is `get_skill`, answered by main from the skill it
serves. **Settings › Agents (MCP)** (its own section since the amendment of 2026-10-18;
`agent/clientSetup.ts`'s pure `agentSetups({ url, token })` gives the text per agent:
Claude Code, Codex CLI, opencode, the `mcpServers` JSON, a sentence for the agent;
add a new agent there with a test, never in the dialog) shows them in a read-only
textbox with Copy and Regenerate token, and a Skill row with **Install skill / Update
skill** (`main/mcp/skillInstall.ts`: `skillsHome` per agent, `skillState` by sha256 of every
file, `installSkill` under `<dir>/extrudo`; **always through the folder dialog**
`createFolderPicker`, preset to the agent's folder, never a path written unasked) or
**Save skill to…** for agents without a known folder. **Main allows the renderer one permission,
`clipboard-sanitized-write`** (`main/permissions.ts`; every Copy button needs it) and
denies every other. **Only `apps/desktop/src/main` and `apps/desktop/scripts` may import the
SDK** (`check-boundaries.mjs`); it is a devDependency bundled into `out/main`,
and `check-licenses.mjs`'s `BUNDLED_DEV` walks its dependency tree (NOTICE §4).
**The tools are the web app's** (`apps/web/src/agent/`): `schemas.ts` (one zod
schema per tool through core's `z`; `toolDefinitions()` via `z.toJSONSchema`),
`tools.ts`'s `runTool` over an `AgentContext` and the open design's `AgentHost`
(`host.ts`; `AppShell` registers it with `useAgentHost` while mounted, desktop
only; `useAgentBridge` in `App` answers calls and sends the list), so
`list_designs`, `new_design`, `open_design` work from the home screen. Rules a
change must keep: **every change is one undo transaction `Agent: <what>`**
(refused with `BUSY` while a transaction is open or a sketch is being edited, so
it never joins the person's), **parameter writes go through the shell's
`apply`**, **features come from `@extrudo/api`** run on `Design.from(document)`
and go in at the marker after `remintFeatures` and `withActiveComponent`, through
`apply` (`insertFromApi`; a name the agent asked for is kept when free), a bad
input answers `ApiError`'s `path: message` and changes nothing, a change waits for
the recompute (`settled`) and answers the features in error or warning
(`problems`), with no design open a design tool answers "No design is open: call
open_design first." as `isError`, never a throw; screenshots are paced to one a
second and exports to one per 2 s (`createPacer`); the renderer never names a
path (an export's bytes go to main). `add_sketch` draws shapes (dimensioned
rectangles, circles with a diameter dimension, lines, polylines, arcs, slots) and
answers the profiles; **`run_command` runs outside any agent transaction** (a
command that opens a dialog or a sketch answers `{ command, opened }` and change
tools wait for it), refuses `undo`/`redo`, and **`AGENT_DENIED_COMMANDS`** (quit,
native dialogs and pickers, outside pages, app settings; plus `openRecent*`) is
left out of `list_commands` and answers "Not available to agents."; `{ edgeBetween: [face, face] }` is the one input shorthand
(`expandShorthands`, the API's `edgeName`). The top bar's `AgentIndicator`
("Agent connected", `data-agent-clients`) shows while `clients > 0`; Settings ›
Desktop › Agents has the switch, a plain numeric port field (an app setting, not
a model value), the state line ("Listening on …", "Off.", the bind error), Copy
client config (`clientConfig`) and Regenerate token. **The skill** is
`apps/desktop/skill/extrudo/` (`SKILL.md` with `name: extrudo`; `references/api.md`
from `pnpm api:generate`'s `skillPages()` and `references/tools.md` from
`apps/web/src/agent/toolsPage.ts`, both stale-checked; `examples.md` hand-written,
its JSON calls parsed, checked against the schemas and run through the tools by
`skill.test.ts`), served per **SEP-2640 (Final)**: `capabilities.extensions
["io.modelcontextprotocol/skills"] = { directoryRead: true }`, `skills/list`,
`skills/get`, `skill://extrudo/<path>` resources and `resources/directory/read` as
custom handlers, `instructions` "Read skill://extrudo/SKILL.md before modelling.".
`desktop.yml`'s Linux job zips it as `extrudo-skill-<version>.zip` (attached to a
tag's draft release). `apps/desktop/scripts/mcp-client.mjs --launch` (under
`xvfb-run -a`; Chromium's headless Ozone crashes Electron's main) is the
acceptance client, `--examples` runs the worked examples in the real kernel.

ADR-0087's amendment of 2026-10-19 (#83–#89): **body references are
`<feature id>:<n>`** (the API's `handle.body()` is `<feature>:0`); the tools'
`resolveBodyRefs` checks every body reference in `add_feature`/`edit_feature`
inputs against the computed bodies (a bare feature id for its one body, an
unknown or ambiguous one refused with its input path, unchecked only while
the model isn't computed). New tools: `set_body_appearance` (one
`updateBody` step) and `check_interference` (kernel `interferences()`,
`KernelService.interference`, `AgentHost.interference`; touching pairs aren't
listed). `add_sketch`/`get_feature` answer `regions` in `profiles`' order and
the sketch's `frame`; curves carry their `sketchEntity` ref. `screenshot`
options go through `SnapshotOptions` (`viewport/snapshotView.ts`): own camera
and render target, body groups named `body:<id>`, sketches and construction
inside `snapshot-overlay` groups (keep new overlays there), a section is a
renderer clipping plane with faces double-sided for the shot; with no options
the snapshot path is the thumbnail's, unchanged. Tests:
`agent/tools.kernel.test.ts` runs the tools on the real kernel
(`agent/kernelTesting.ts`); add a case there for anything that depends on
body ids, profiles or frames. A join's picked bodies that the tool doesn't
touch stay separate with a warning (`operate`, #87).

ADR-0087's amendment of 2026-10-22 (#103–#105): **`add_sketch` coordinates
(and a slot's `width`) take expressions**; `shapeDrawer` in `agent/tools.ts`
evaluates them (`evaluateParameters`) to draw, then dimensions each
non-plain coordinate horizontally or vertically from one fixed point at the
sketch origin (`-(<expr>)` when negative; dimensions are unsigned). Plain
numbers stay undimensioned; an arc's `through` only places it; a closed
polyline gets a closing coincident. **The API's `arc(start, end, through)`
runs on `through`'s side** (stored reversed when that is clockwise). New tool
`rename_design` (one step, then `save`). `kernelTesting.ts`'s `apply`
re-solves sketches as the shell's does (`settleSketches`), so a kernel test
can change a parameter and see the geometry follow. ADR-0143's S6 agent tools (2026-11-11) add the
sheet tools (`agent/sheetTools.ts`) over the same `change` (now in `agent/change.ts`); main's export
writer takes `pdf` too (`AGENT_EXPORT_FORMATS`); and **a model screenshot ends drawing mode first**.

ADR-0088 (P6-09, slice 1 2026-10-15) added **the OpenSCAD export**:
`packages/kernel/src/scad-export/` (`ir.ts`, `print.ts`, `context.ts`,
`versions.ts`, `mesh.ts`, `file.ts`, `number.ts`), `RecomputeEngine.exportScad`
over `AtMarker.steps`, `exportScad` on `KernelService`/`KernelApi`/`Recomputer`,
and `extrudo export --format scad`. Rules a change must keep: **the recompute
only records** (`steps` holds references to each write feature's inputs,
values and body maps, on the recompute channel); hooks and meshing run at
export time only. **A feature's `csg(ctx)` hook** returns a node per body of
`ctx.changed` built from `ctx.body(id)` (earlier versions) and numbers or
`ctx.scalar(name)`, or `null`/`ctx.unsupported(reason)`; it changes nothing,
releases what it makes and decides bodies from `before`/`after`, not the
inputs. **Fallback to a polyhedron** (a mesh version, listed in the header
with its reason): no hook, `null`, a body left out, a body broken into pieces
(`origins` from a body that existed before: source and pieces), or a
`KernelError` from the hook; later features build on it with CSG again. Only
versions the exported bodies reach are written and meshed; a tool used twice
or more is a `<Feature>_tool` module. **Deterministic**: every number through
`scadNumber`, polyhedron points rounded to 1e-4 mm in first-use order with
faces clockwise from outside, module names from body/feature names in
timeline order (`<Body>_v<n>`), no date. Scalars are `number | { expr, value,
refs }` (slice 4b): the engine passes `liveScalar` (a named model input's
variable, else `translateExpression`, else the value) and `scadParameters` as
`ScadSource.scalar`/`parameters`; `writeScad` writes `parameterBlock` after
`$fa`/`$fs` from the refs in the written nodes (`used`) and `parameterUse`'s
`fixed`. **A hook reads every live scalar through `ctx.scalar(name)`** and
builds on it only with the IR helpers (`half`, `negate`, `absolute`, `sum`:
they keep `refs` and brackets); an expression input it doesn't read that way,
every input of a mesh version's feature, and the expressions of body-less
features they build on (sketch dimensions, construction planes) count as
held fixed and get the Customizer note. **Document text that lands in a comment goes through `commentText`
(print.ts); group headers through `groupName` (params.ts).** A script's features write values.
Slice 3 added hooks for the primitives,
Move, Mirror, Scale and the rectangular and circular patterns of bodies.
**A solid feature's hook builds its tool in place and hands it to
`operationCsg(ctx, operation, tool)`** (`scad-export/operation.ts`, read from
`changed`/`removed`). **Hooks reuse the evaluators' placement math, never a
copy of it:** `lineOf`/`planeOf`/`pointOf` take a `GeometryReader`,
`centreOf`/`existing` a `Pick` of `EvalContext` that `CsgContext` also
satisfies (it has `bodies` and `bodyId`), and Move's `moveMotion`, Scale's
`scaleCentre`, the patterns' `rectangularRows`/`circularTurns` plus
`splitSkip`, and `torusFrame` serve both; a primitive's frame comes from its
output. Placements are numbers (`placed`, `frameMatrix`, `about` in `ir.ts`),
sizes, distances, angles and factors `ctx.scalar` (through `half`, `negate`,
`absolute`); pattern instances are unrolled. Slice 4a added hooks for Extrude
and Revolve. **A profile becomes 2D nodes from the sketch's own
`detectProfiles`** (`scad-export/profile.ts`, `SketchOutputData.sketch`): a
`polygon(points, paths)` per region (outer loop and holes), a whole-circle
loop a `circle`, lines two points, arcs sampled with
**`CsgContext.fragments(radius)`** (OpenSCAD's `$fa`/`$fs` circle count,
`writeScad` builds it into `ScadSource.fragments`), other curves the detected
polyline. Extrude is a `linear_extrude` per side placed by the sketch frame,
its distances `ctx.scalar` signed with `absolute`/`negate`/`half` and a
`translate`; `through-all` (cut/intersect) reaches past `ctx.bounds()`.
Revolve is a `rotate_extrude` in (radius, axis) with the axis as OpenSCAD's
Z; `flip` reverses the axis; the shared `axisOf` takes a `GeometryReader`. Ranges come from core's `customizerRows` (evaluated, base units; none when a range doesn't evaluate or min > max) and the section from `parameter.group` (ADR-0086). Accepted 2026-10-16; the acceptance tests live in `scad-export/acceptance.test.ts` and the CLI's "AC 5" test (`packages/cli/src/headless.test.ts`). Amendment 2026-10-18: **Export Design as Script…** is a dialog (`export/ExportScriptDialog.tsx`, `ExportScriptForm` for the unit test), TypeScript or OpenSCAD. Rules a change must keep: **the preview text is the exported text** (up to 400 lines in a scrolling box; none while OpenSCAD can't be written; written once, 120 ms after a choice, a superseded result dropped; Export downloads that file, Copy copies all of it, both disabled without one); OpenSCAD writes only while the model is current; the dialog remembers `export.script` (`{ language, resolution, deviation, angle }`, an unknown language is TypeScript); **the shared fields live in `export/exportFields.tsx`** (`BodiesField`, `ResolutionField`, `useBodyRows`, `useChosenBodies`, `useResolutionEvaluate`, `useTessellation`), used by Export Model and Export as script: change a field there, not in a dialog.

ADR-0089 (2026-10-16) added **changelog fragments**: a change describes itself
in its own one-line file under **`docs/changelog.d/`** instead of a line in
`docs/CHANGELOG.md`, so concurrent pull requests never conflict there (they used
to, every PR touching the top of `## Unreleased`). **`scripts/changelog-collect.mjs`**
(`pnpm changelog`, release step) folds the fragments above the lines already
under `## Unreleased` (newest first by the date in the line, ties by file name)
and deletes them; it creates the section above the first `## v` heading when a
release renamed it. **`scripts/check-changelog.mjs`** runs in `pnpm lint` and
CI's first unit-test shard (`--base "origin/<base_ref>"` on pull requests; that
shard's checkout is `fetch-depth: 0` so the three-dot diff has the merge base).
**Rules a change must keep:** a fragment is `YYYY-MM-DD-<slug>.md` (the date the
change was finished, a kebab-case slug; `README.md` in the folder is the
permanent explainer and is never collected) and its content is exactly one line
matching `- \d{4}-\d{2}-\d{2} · **[^*]+**…` — no heading, no blank lines, no
second paragraph; **a pull request never edits `docs/CHANGELOG.md`** (CI refuses
it; the release commit's rename (`docs/release-checklist.md`) is the one
edit, made after `pnpm changelog`), and a fragment whose line is already in the
changelog is refused, so a folded-in line is not duplicated by re-adding it.

ADR-0090 (P6-10, the owner, 2026-10-17, amended the same day) made **one app menu**:
`apps/web/src/shell/AppMenu.tsx` (the Radix Popover `dialog` "Menu" behind the
four-squares `IconButton` "Menu"; `MenuPanel` is the content, rendered alone by
`AppMenu.test.tsx`), `shell/mouseIcons.tsx` (the preset and ring glyphs), used by
`AppBar.tsx` and `home/HomeScreen.tsx`; `HelpMenu.tsx` is gone and the bar has no Help
button. **Rules a change must keep:** one panel, as wide as its rail (`w-max`, capped at
the window minus 16 px; the columns and the strip are `w-0 min-w-full` so they never
widen it); three bands: the **rail** (`inline-flex gap-3`: the `radiogroup` "Mouse
controls" in the order **Crank, Spindle, Glide, Blender, Slicer, Trackpad** — its own
order, not `NAV_PRESETS`'; Spindle stays the default —, a divider, the three toggles
Auto-project body edges / face outline / Radial right-click menu with `aria-pressed`, a
second divider, the `radiogroup` "Theme"), every rail control with a `Tooltip` (label
"Mouse controls: Crank", hint the preset's `summary` or the toggle's state and Settings
hint); **Slicer** (ADR-0090's amendment of 2026-10-31) is a `NavPreset` like the others:
`dragAction` pans on the right or middle button and leaves the left one to the pointer
input, where `freeDragAction` turns a left drag nobody takes into an orbit — only where a
selection box would be drawn (`onBox`) or nobody listens to the drag (no `onDragEnd`:
plane picking), never with Shift/Ctrl/⌘ (the box) and never a drawing tool's or a gizmo's
drag; `attachPointerInput` runs that orbit itself (`camera.orbit`, `ORBIT_RATE`) and
reports it through `onNavDrag` for the cursor; **two columns always**, `menu`s "App"
(Search… where commands exist, Settings…, About Extrudo, then Close design on the web /
Quit on the desktop) and "Learn" (**Help for \<tool\>** first, from
`lastHoveredTool()` in `Toolbar.tsx` — the last tile hovered or focused, kept after the
pointer leaves; **F1 (the `help` command) reads the same**, so both name one tool and the
guide opens only before any tile was hovered — and the command label, absent when no
tile was hovered; then User Guide, Tutorial, **Online Tutorials** (the `docsTutorials`
label everywhere), Examples, Tool Reference); the **strip** `[data-update-strip]`
(`data-update-word`: "Update ready: <v>" / "Checking…" / "Up to date" / nothing, from
`UpdateState.waiting` and the new `UpdateState.check` the desktop's `desktopUpdates`
sets; a dot colour plus the word, never colour alone), the version, **Restart** /
**Reload** (`updates.action`; only while `waiting`, first in the group, accent; closes the
panel and runs `applyUpdate`, the toast's save-then-apply path, so a failed save applies
nothing), **Check now** (desktop only, stays open) and **GitHub**. Rail controls change preferences through
`display.set`, `onThemeChange` and the marking toggle and leave the panel open; an item
closes it and keeps the focus where it went (`onCloseAutoFocus`); Escape returns it to
the Menu button. On open the panel itself takes the focus (no tooltip opens); arrows
move within a group (`rove`, `data-rove`), Tab between groups. The home screen's panel
has no Search…, Close design or Help for \<tool\>. **§2:** Settings gained the sections
**Plugins** (`PluginsSection`; Ctrl+K "Plugins…" and macOS's Plugins… open it,
`SettingsDialog`'s `section` prop) and **Marking menu** (the Radial switch above
`MarkingMenuEditor`; Ctrl+K "Customize Marking Menu…" opens it; on the home screen the
editor is replaced by a line, there are no commands); `PluginsDialog` and the
`CustomizeMarkingMenu` dialog are gone, and General (id `general`, labelled
**Appearance**, summary "Theme.") keeps the theme alone.

ADR-0091 (P6-11, the owner, 2026-10-18) made **a Docker image of the app**, published to
`ghcr.io/<owner>/extrudo`. Files: `Dockerfile` (nginx alpine, `COPY` only, **no `RUN`**),
`.dockerignore`, `docker/nginx/` (`default.conf` by hand; `maps.conf`, `headers.conf`
generated), `docker/compose.yml`, `scripts/nginx-headers.mjs` (+ its test, `pnpm docker:headers`),
`scripts/docker-smoke.sh`, the `docker` jobs in `ci.yml` and `deploy.yml`. **Rules:**
`apps/web/public/_headers` is the only source of the response headers: after changing it run
`pnpm docker:headers` and commit `docker/nginx/` (the test fails otherwise). **No `add_header`
inside a `location`** (it replaces the server-level ones, dropping the security headers): path
rules are `map $uri` entries sent by one `add_header … always`. The Dockerfile has no `RUN`, so
the second architecture needs no emulation; the app is built outside (`pnpm build`), the image
is **the app only**, not the landing page. CI's job builds and smoke-tests, pushes nothing;
deploy's job publishes (`edge`; `X.Y.Z`, `X.Y`, `latest` from `git describe`) and is **not gated
on the Cloudflare secrets**. Pin nginx to a minor, bump by hand.

ADR-0092 (issue #76, 2026-10-18) made **handle drags live**. Files:
`packages/kernel/src/recomputer.ts` (`preview`, `#runPreview`), `apps/web/src/features/dialog.ts`
(`requestPreview`, `shownSequence`, `previewInputs`/`previewOf`, `withGhost`),
`useFeatureDialogs.ts` (`shellParts`, `DialogShell`, `useViewPreview`), `ghost.ts`,
`viewport/Preview.tsx`, `shell/AppShell.tsx` (`DialogViewport`). **Rules:** the `Recomputer`
runs **one preview at a time** and keeps only the newest waiting draft (no trailing debounce;
`previewDelayMs` only while idle); a running preview still answers, `endPreview` drops it. The
dialog **shows an older draft's answer as `pending`** but never one older than it shows; a
dialog with `previewDelay` shows only its current draft's. The shell subscribes to
**`shellParts` (no expressions)**, the view to `previewInputs`; `shown` rules get
**`ShownValues`** (no `exprs`). A handle declares how the ghost follows it: distance arrows
`ghost: 'stretch'` (from the plane at `origin` across `direction`, new ÷ shown, never through
zero) or `'move'`, angle arcs `'turn'`; the dialog keeps the hints of the draft each preview
came from and `ghostMatrix` moves the shown shapes by the change since, **none while invalid or
refused**. Marked: one-side and symmetric extrude distance, box length/width/height/rotation,
cylinder height, primitive X/Y/Offset, Move's free arrows and rotate-mode angle. Not marked
(wrong as a rigid change): two-sided extrude, diameters, Move's free rings. Coarse meshing
while dragging was rejected (saves 4–8 ms of ~34).

ADR-0092 (P6-12, the owner, 2026-10-19) added **Help › Report a Bug…** (command `reportBug`,
before About; the app menu's App column has "Report a bug" before About Extrudo (owner, 2026-10-19); the About
footer's "Report a bug" button (when `onReportBug` is given) closes About and opens the same
dialog): the opener (`AppShell`, `HomeScreen`) captures the screenshot **before** opening, so
the dialog is not in it (the viewport's `snapshot(1600)`; on the desktop
`desktop.capturePage()`, the whole window, falling back to the viewport; the home screen has
only the desktop capture). **Retake** closes the dialog, waits two animation frames, captures
and reopens; the field state lives in `BugReportDialog` (always mounted) and resets only when
the dialog reports closed. `BugReportDialog.tsx` gathers
`systemInfo()`'s "Running on" rows, `BUILD` and the shell's error ring buffer, and drafts the
report. **Rules:** the pure parts (`bugReport.ts`: `buildReport`, `issueFields`, `issueUrl`,
the error buffer, `timelineSummary`) stay DOM-free and tested. **No backend, no token, no
GitHub API call:** "Open GitHub draft" copies the PNG to the clipboard and opens
`ISSUES_URL?template=bug_report.yml&title=…&what=…&steps=…&version=…&browser=…&os=…&console=…`
through `platform.openLink`; the person pastes the image and submits. `issueUrl` keeps the URL
under 8,000 characters by cutting `console`, then `steps`, then `what` (never the others), each
cut ending "… (cut: see the copied report)"; "Copy report" carries the full Markdown. The
report carries the "Running on" rows (not "Memory and storage"), the last 10 error **messages**
(feature errors and uncaught `error`/`unhandledrejection`; **no stack traces**, which name
`file://` paths on the desktop) and, only with the "Include the timeline" box ticked (off by
default), feature names and types. Never file paths, the design's name, parameter values or
the document. The issue form's field ids are an interface: `bugReport.test.ts` reads
`.github/ISSUE_TEMPLATE/bug_report.yml` and checks the ids it uses exist. The prefilled URL is
on the desktop allow-list by its path (`links.test.ts` has a case with a query string).

ADR-0094 (the owner's test, 2026-10-19): **aligned edges infer Collinear**. `AnchorEntities.along`
(`packages/sketch/src/inference/constraints.ts`) names the new lines leaving a placed point along
each axis; `alignmentConstraints(alignments, point, anchor, sketch)` makes an alignment with a
sketch point **Collinear between the new line and the line the source point ends** when both run
along the guide's axis (`lineAlong`: geometry within 1e-6 relative, the source's coincident points
count), and `place` (`packages/sketch/src/build/inference.ts`) then **drops the new line's own
Horizontal/Vertical from the edit** (the Collinear implies it; both would be redundant). Point
pairs stay for a circle centre, a lone point, an arc end, a slanted line's end, or no new
axis-parallel line. **Rules:** only the Rectangle tool's axis-aligned modes pass `along` (edges 0
and 2 horizontal, 1 and 3 vertical at each corner; never the 3-point mode); `alignmentConstraints`
stays pure and the host's test-solve (`SketchSolver.check`) stays. A Horizontal/Vertical **between
two points** (`b` set) shows **one glyph halfway between them** (a point-style anchor, `entity` its
`a`) with the icons `horizontal-points`/`vertical-points` and the label "Horizontal (points)" /
"Vertical (points)"; `glyphFace(c)` in `apps/web/src/sketch/tools/glyphs.ts` is the only place
that picks a glyph's icon and label (`ConstraintGlyphs.tsx` draws `PlacedGlyph.icon`/`label`).
Amendment 2026-10-20: a pair anchor carries a `normal` (up for level, right for plumb) and `pair: true`;
`layoutGlyphs(anchors, project, curves)` takes the normal's side unless a curve from `glyphCurves(sketch)`
(non-point entities, construction lines in, datum axes out) is closer than `GLYPH_SIZE / 2 + 2` px and the
other side is clearer; a pair has its own row key `m:<midpoint>`; other glyphs place as before.
Amendment 2026-10-24: when exactly one end is fixed (`projectedEntities`, or a Fix on the point or its
curve), the pair anchors **at the free point** as a plain point anchor (no `normal`, no `pair`).
ADR-0093 (issue #61, 2026-10-19) lets **the dimension and constraint tools pick the origin and
axes**. Files: `packages/core/src/sketch/projection.ts` (`PROJECTABLE`, `DATUM_SPAN`,
`isDatumRef`, `syncProjections`' construction flag), `sketch/schema.ts` (`PROJECTABLE`,
`POINT_SOURCES`), `packages/kernel/src/features/sketch.ts` (`projectSource`, `SOURCE_NOUN`),
`features/projection.ts` (`projectAxis`), `apps/web/src/sketch/datums.ts` (`datumSnapsAt`),
`sketch/tools/host.ts` (`pickModel`, `datumsAt`, `pickSketch`, `PlanePointer.frame`),
`tools/tool.ts` (`modelStandIn`), `tools/dimension.ts` (`#pickAt`),
`@extrudo/sketch/inference` (`ModelSnapKind`, `isPointSnap`). **Rules:** a projection's `ref` may
be kind `axis` or `point` in `project` mode only (never `intersect`); the kernel projects a point
to key `point`, an axis to a **`DATUM_SPAN` (100 mm) line keyed `axis` centred on the projection
of the axis's origin**, or to key `point` when it runs along the normal (|cos| ≥ `PARALLEL`); the
web stand-in must match that line exactly. Curves of `axis`/`point` projections are added
**construction** (never split a profile); edge/face curves stay as before. A `ModelSnap`'s
`kind` is also its projection's curve key (`vertex`, `edge`, `point`, `axis`), so the host
looks curves up by `kind`, and point kinds (`isPointSnap`) make `coincident`, the others
`pointOnCurve`. `pickModel` order: the sketch's own geometry, datum points, **body vertices**,
datum axes, body edges (a vertex on an axis stays a vertex: this refines the ADR's "datums
before body geometry"); datums come with auto-project off too, never when the browser's eye
hides them (`viewport.origin`), and are measured against the infinite axis. A projected axis's
line **gives way to a datum point** under the pointer (`pickSketch`), so the origin stays
pickable after an axis was projected. Datums reach only the picking tools (`pickModel`), not
the drawing tools' inference. In Dimension, after a sketch line a datum point or a **parallel** datum
axis is the second pick (projected or not); an axis **across** the line, body edges and vertices
there still place the length (a centred line's label lands on the other axis: this narrows the
ADR's §4, which also took a crossing axis for an angle; pick the axis first for that). The frame comes from the
pointer (`PlanePointer.frame`, set by the view), falling back to the origin plane's
(`planeFrame`) in tests. Slice 2 adds construction axes and points (`lineOf`/`pointOf` already
resolve them in the kernel): the host takes a `constructionDatums` getter (`DatumSource`s, read
from current state at every pick), and `constructionDatumSources` in `datums.ts` offers only the
features **before the active sketch in the timeline**, before the marker, not suppressed and
shown, whose report is an axis or a point — a later one would make the sketch depend on a later
feature. A datum distance takes a **placement click like every other dimension** (the 2026-10-19
second-pick commit was reversed on 2026-11-06), its live preview following the cursor.
`sketchSegments` skips the entities of datum projections (and their points) unless `datums`
(`curveSegments`, the hover/selection overlay, passes it). In the constraint tools
(`tools/constrain.ts`), an axis has no length or middle: **Equal, Midpoint and
Horizontal/Vertical refuse a datum axis line** — a fresh `kind: 'axis'` model pick or a sketch
line that is a datum projection's curve (`isDatumLine`, `NO_DATUM_LINE`), on all three `#pickAt`
paths — with the message "An axis has no length or middle; pick a sketch line." through the
`SketchEdit.error` path; the origin point is still accepted by all of them, and Collinear,
Perpendicular, Symmetric and Tangent take an axis line.
A line's distance to an axis hangs on the line: `distanceEnds` runs from the sketch line's middle to its foot on the axis whichever was picked first (an axis's middle is arbitrary). The Dimension tool keeps the hovered pick visible: with a line picked, `preview()` hides the length dimension while a second pick is under the cursor (`tools/dimension.ts`). A fresh axis pick counts as a datum in the tool's view: `DimensionTool.#view` adds a stand-in projection (`view:<pick id>` → `{ ref, curves: { axis } }`) for a synthetic line pick whose model is a datum, so its stand-in line is treated like the stored axis (anchor, measure) and the label placed for it stays put once the axis is stored; the host's pending-dimension re-measure keeps `projections` in its view for the same reason (`tools/host.ts` `resolveEdit`). A stored datum axis line is never drawn as a segment, even highlighted: `EntityHighlight` skips `isDatumLine(sketch, id)` (core, `dimensions.ts`) and `curveSegments` hides datum lines; Dimension and Constraint tools show the fresh-axis marker instead (`storedDatumMarker` in `tools/tool.ts`, `Pick.marker` → `modelHover`/`modelPicked`); the origin keeps its point highlight. The dimension being placed is drawn in the view it was measured in: with a pick not projected yet (a body edge, an earlier sketch's curve, a fresh datum), `DimensionTool.preview()` sets `dimensionSketch` to its `#view`, and `SketchOverlay` draws `preview.dimension` in that sketch, the stored one only when it is absent; the stand-ins exist nowhere else (2026-11-05).

ADR-0095 (2026-10-20) keeps **hidden and ghost bodies out of an extrude's or revolve's
automatic join, cut and intersect** without teaching the kernel about visibility.
`operate()` (`packages/kernel/src/features/operation.ts`) **always reports**
`OperationReport.touching` (the bodies the tool touches; `[]` for a new body, and for
picked bodies cut or intersected, which skips the distance query); extrude and revolve
pass it as `FeatureOutput.report`, `PreviewResult.operation` carries it, and
`dialog.ts` keeps it in `DialogPreview.operation` and gives it to `propose`/`validate` as
`DialogContext.draftOperation`; a preview whose report differs re-runs `refresh` once.
`apps/web/src/features/operationBodies.ts` (`proposeBodies`, `proposeWithBodies`,
`allHidden`) is shared by extrude and revolve. **Rules:** the kernel stays visibility-blind
(an eye toggle never changes a recompute); the proposal never overrides a chosen pick
(`chosen('operation')` decides which operation it reads; an edited feature that stores
picks proposes nothing); with a hidden body among `touching` and at least one shown, it
proposes the shown ones; otherwise it proposes "automatic" (`bodies: []`) **only when the
current pick is non-empty**, else `undefined` (`changedFields` compares by JSON, and
`undefined` against `[]` would count as a change, marking an edited feature's empty pick
as chosen); an empty `touching` proposes nothing; `validate` refuses (field `bodies`)
when the operation isn't a new body, the pick is empty and every touching body is hidden.
A ghost is stored with `visible: false`, so it counts as hidden.

ADR-0096 (2026-10-20, #77) adds **parameter name completion to `<ExpressionInput>`**.
`ExpressionNamesProvider` (`apps/web/src/parameters/expressionNames.tsx`) wraps `AppShell`
and provides a getter of the document's parameters (name, `formatQuantity` value),
cached per document; `completion.ts` has `wordAt` (the identifier around the caret, none
inside a number or in a unit's place after one) and `matching` (contains, ignoring case:
exact, then prefix, then the rest, in document order). **Rules:** a field filters names by
**its own `evaluate`**: offered unless `evaluate(name)` fails with `ExprError.code`
`'unknown-name'` or `'cycle'` (a unit mismatch stays in scope), cached per name per focus;
keep those codes on the evaluator's "Unknown name" and the graph's "refers to itself"
errors; no call site passes names. No list opens by typing when its only entry is the
word itself (it would cover the dialog's OK button; B5's `2 * py`). Enter without an arrow pick commits as before; Tab
inserts the pick or the first name (not when nothing is picked and the word is already the
first name); Esc closes the list before it reverts the field, and is stopped there;
Ctrl+Space opens the list on an empty word. The list is a Radix Popover (portalled,
`role="listbox"` named `Parameters for <label>`, options `role="option"` with
`aria-selected`, `onEscapeKeyDown` prevented, no auto focus); the field keeps the
`textbox` role with `aria-autocomplete`, `aria-controls`, `aria-activedescendant`, and
`data-keep-escape` while the list is open.
**Amendment (2026-10-31):** functions and `pi` follow the parameters (`BUILTINS` from core's
`FUNCTION_ARITIES`/`CONSTANTS`, prefix match only, no scope probe; a function inserts `name()`
with the caret inside, `insertName`). A field passing `newParameter(name)` (only the sketch
dimension editor: its value is `d.expr`) offers to create an unknown name that is the whole
field (`newName`; `evaluate` fails `'unknown-name'` and `evaluate("name = value")` succeeds):
a last option "+ New parameter …" (Enter when it is the only row) and a "+ Create …" button
under the message, only while the list is closed (the list covers it; Ctrl/Cmd+Enter
always works); both set the draft to `name = value` with the value
selected. Keep `newParameter` off fields whose `evaluate`/`onCommit` don't take `name = value`.
With `renames` (ADR-0142) the row and the button read "Rename to …" instead.

ADR-0097 (P4-13, issue #95) adds **Mesh to Solid**: feature `meshToSolid`
(`packages/kernel/src/features/mesh-to-solid.ts`, core `meshToSolidFeature`)
with `body` (one mesh body), `method` `prismatic` | `faceted` and
`tolerance` (mm), `bodyAccess: 'write'`; the result **replaces the mesh body
under its own `BodyId`** and its faces are named `toSolid:<feature>:face:<n>`
in the result's face order (edges and vertices derived, no history into the
mesh). `Kernel.meshToSolid(shape, options)` takes a mesh handle only, feeds
the facade through its `meshNodes`/`meshTriangles` buffers written in place
(read the pointer, write at once: memory growth moves the heap), and returns
`{ shape, report }`; the facade's `meshToSolid(method, tolerance)` does
`BRepBuilderAPI_MakeShapeOnMesh` → shell → `MakeSolid` + `ShapeFix_Solid` →
`UnifySameDomain` (1e-3) → `ShapeFix_Shape` only when invalid, for `faceted`,
and segmentation + plane/cylinder/cone/sphere/torus fits + `BOPAlgo_MakerVolume` +
verification for `prismatic`. **Rules:** never fall back from one method to
the other (the user's choice runs or is refused); refuse faceted above
`FACETED_FACE_CAP` (2,000 faces after unify, counted before the heavy fix)
and prismatic's exact rebuild above `PRISMATIC_SURFACE_CAP` (500) or with
unfit regions over 2 % of the surface (slice C; since slice D1 these skip to
the hybrid rebuild instead of refusing),
each message naming the count and the way out (the other method, a higher
tolerance, the slicer); `MAX_MESH_TRIANGLES` stays the input cap; the report
(`kind: 'meshToSolid'`: faces, planes, cylinders, cones, spheres, tori, unfit
regions/triangles/fraction, suggestedTolerance) goes out unchanged through
the feature status and MCP; the preview colours regions by kind through
`Kernel.meshRegions` without building a solid. A converted body is a plain
solid: STEP export includes it, Remove Faces works on it. **Prismatic as
built** (2026-10-21 amendment, `prismaticFromMesh`/`rebuildPrismatic` in the
facade): planar regions grow against the seed's plane (corners within the
tolerance, normal within 1°) and take the area-weighted plane; smooth
clusters (normals under 30°) fit whole as one plane or cylinder, else their
regions of 4 × the median area or more become planes and the rest is
refitted (the fine-tessellation rule; fewer than 4 leftover regions stay
planes); a smooth cluster fits in the order **plane → cylinder → cone →
sphere → torus** (`bestFit`; kinds 0/1/2/3/4; the cone before the sphere,
since a two-ring frustum's nodes also lie on a sphere; `fitMeshTorus` finds
the spine from the normals) and the peel groups the
large regions into smooth components too (a dome's coarser cylinder next to a
finer sphere isn't taken as 64 planes). **The split** (slice 4a2,
`splitComponent`): an unfit component of ≥ 4 regions is grown into pieces
from its largest region (a large one, 4 × the median area, is a plane; else
a patch by longest shared border to 16 nodes, never fitted below 16 nodes
unless that is all there is; growth by rounds of neighbours whose every node
is within the tolerance, refitting the same kind), border regions then go to
the nearer piece; a leftover unfit piece under 4 regions is planes, and one
of 4 or more drops the split (the component stays one unfit region: the
ellipsoid must stay refused). A plane's fit is the largest region's own plane
first (near-tangent fillet facets tilt any other); after the clusters each
curved surface is refitted without the stray nodes a neighbour explains
(fillet networks must come out exactly tangent). Cylinders are **snapped** to tangent
and square planes, adjacent cylinders/spheres/tori with radii (a torus's
tube) within the tolerance first share one radius, a sphere goes to the
cylinders it shares a radius with (the point on their axes), a cone to its
cylinder's or end plane's axis, and a torus to its cylinder's axis
(`R = r_cyl ∓ r` when within 10 × tolerance) or a square plane's normal, its
spine plane exactly r from a plane it touches, before
the faces are made (MakerVolume fails on nearly tangent faces without it; no
sewing path); faces grow by 10 × tolerance + twice the largest chord error,
and a curved face covers only its nodes' angular range past their largest
gap (cylinder u, sphere latitude/longitude, torus v; the full turn when the
gap is under twice the margin plus twice the facet angle: full spheres and
tubes meet their neighbours along whole tangent circles);
MakerVolume with `SetAvoidInternalShapes`; cells kept by inside/outside
sample points; shared faces dropped, then `UnifySameDomain`; verified by
validity, sampled nodes within the tolerance (all five kinds alike, a face's
angles moved into its own range) and the volume within
max(1 %, 2 × Σ area × chord error + tolerance × area) (the sagitta sum is
doubled: an inscribed mesh's deficit is up to ~1.5 × it). The dialog legend says
**Curved** for every non-planar kind (kinds 1–4 draw in one colour). Measure a
change with `bash spikes/stl-to-solid/run.sh prismatic` (the facade natively,
float32 nodes) before a CI build. The one-step import path is done (2026-10-21): the
Import dialog's `solid` toggle ("As solid", mesh files only, create mode
only) appends the `meshToSolid` feature (Prismatic, default tolerance, at
the import's index + 1) to the dialog's `commitWith` commands, so one undo
step holds the attachment record, the `import` and the conversion; the
toggle is a dialog value, never an input of `import` (its `toInputs` builds
the inputs by hand and must keep no `solid` key).
**Preview and report** (2026-10-21 amendment):
the segmentation is one private `segmentMesh` shared by `prismaticFromMesh`
and `meshRegions` (change it in one place; the preview and the conversion
must agree), whose per-triangle surface index and per-surface kind (0 plane,
1 cylinder, 2–4 cone/sphere/torus, −1 unfit; core's `MESH_REGION_KIND`) map
onto the view's `BodyMesh.indices` / 3 (both come from `Manifold.getMesh()`;
stage through `Kernel.#stageMesh`, never another order). The report sits on
`FeatureStatus.meshToSolid` (without `kind`; `sameStatuses` compares it) and
in `Preview.meshToSolid` / `DialogContext.draftMeshToSolid`; the chip's
tooltip and `get_feature` show it. The dialog's region preview is the
generic `FeatureDialogSpec.regions` hook (no feature code in `dialog.ts`):
asked before the preview, late answers dropped, cleared for faceted and on
close, edit mode waits for the base. While regions exist the view draws the
body's de-indexed coloured copy (`regionGeometry`) **in place of** its faces
and of the drawing, coloured from the tokens (`--x-cat-create` planes,
`--x-cat-sketch` curved, `--x-error` unfit), never literals. **Hardening
slice A** (its amendment): every region is on exactly one surface
after `segmentMesh` (`splitComponent` refits any piece that lost or gained a
region; the rebuild refuses a region on none rather than index with -1);
the rebuild after `segmentMesh` has `PRISMATIC_REBUILD_BUDGET_MS` (30 s)
through `MeshDeadline` (a `Message_ProgressIndicator`; pass its `Start()` to
every OCCT algorithm in the rebuild that takes a range, and `check()` the
deadline in every new loop) and refuses past it with "Mesh to Solid gave up
after 30 s: this mesh has too many surfaces to rebuild exactly. Use
Faceted, or simplify the mesh in your slicer." (never a trap); same
surfaces are merged before the snaps, a snap that leaves a surface's own
nodes outside the tolerance is undone, a decided cell (16 votes, 90 %) is
skipped by later samples, and a face's margin uses its own and its
neighbours' chord error. Test real files with
`packages/kernel/src/mesh-to-solid-files.test.ts`: the owner's public
fixtures in `fixtures/imports/mesh-to-solid/` (own designs only; downloaded
models never go into the repository) and, with `STL_DIR=<folder>` (`TOL`,
`FILE`, `MESH_OUT`), every STL of a folder, where only a trap fails;
`pnpm check` doesn't need `STL_DIR`. Harness: `f`/`F` cases, `SAN=1`
(AddressSanitizer), `TIMES=1` (spike README). **Hardening slice C**
(its amendment): unfit regions covering at most
`PRISMATIC_UNFIT_ALLOWED` (0.02) of the surface area in total **don't
refuse**: they stay kind −1 surfaces with no face (skip them in every
rebuild loop: merge, snap check, faces, samples; their nodes are skipped by
the node check, the volume check keeps its allowance), each neighbour's face
grows by the gap the region leaves (per node, the distance to the second
nearest neighbour's nearest node), and the report's `unfit` keeps what was
left out; when that rebuild fails the user gets the **unfit** refusal (with a
tolerance that converted, if the retry found one), over 2 % it refuses as
before. A failed rebuild (not past the budget) retries segmentation and
rebuild at 2 T and 5 T within the same `MeshDeadline`; the first that
converts is named ("couldn't rebuild … within T mm. Raise the tolerance to X
mm, or use Faceted."), its result released, the report and stage times kept
from T. Unify that breaks a valid cells' solid is undone (the split faces
stay) when healing fails. The segmentation is unchanged (two rules tried and
rejected are in the amendment). The feature
lives on branch `claude/stl-import-native-solid-e60e8c` until one pull
request.

**Faceted hardening** (hardening slice B amendment, `facetedFromMesh` in the
facade): a private `facetedMeshCounts()` runs **before** any build, over the
triangle buffers, estimating the unified face count (edge-adjacent triangles
whose unit normals agree within 1e-3 rad and planes within 1e-3 mm are one
face, with a union-find; a zero-area triangle joins a neighbour). Over
`FACETED_FACE_CAP * FACETED_ESTIMATE_MARGIN` (`FACETED_ESTIMATE_MARGIN` = 1.5;
2026-10-22 slice D — the estimate over-counts by up to about 40 % on real
meshes, so the pre-count refuses only this far over the cap, and between 2,000
and 3,000 estimated faces the build runs, the exact count deciding) it refuses
at once with "Faceted would give
**about** N faces; …" (the "about" marks the estimate; the after-unify count
stays a backstop and its message has no "about"). The faces are grouped by
shared edge and **each connected shell becomes its own solid** (one shell
keeps the plain solid, several give a compound that `splitSolids` splits), so
a multi-part STL converts instead of failing with `BRepCheck_NotConnected`.
**Rules:** the estimate precedes the build; a refusal **names the reason**
(edges shared by more than two triangles / edges used by one / vertices
joining shells that only touch at a point, in the house style); single-shell
meshes keep the same face counts, validity and volume.
**The hybrid rebuild** (2026-10-23 amendment, slice D1; `prismaticFromMesh`,
`hybridRegions`/`meshLoops`/`MeshChart`, `rebuildHybrid` in the facade):
prismatic is two stages. The exact rebuild (`rebuildPrismatic`, unchanged)
runs unless the segmentation rules it out (unfit share over
`PRISMATIC_UNFIT_ALLOWED`, surfaces over `PRISMATIC_SURFACE_CAP`); when it is
skipped or refuses (its refusal, an exception, its budget), the hybrid builds
the solid **from the mesh itself**, on the surfaces **as fitted** (the exact
stage snaps them in place: keep the copy), with a fresh `MeshDeadline` of
`HYBRID_BUDGET_MS` (90 s). **Rules:** a hybrid region is a connected piece of
one surface's triangles (or of the unfit ones); a cylinder, cone, sphere or
torus region spanning more than 3/4 of a turn (u; a torus's v too) is split
by triangle-centroid angle, and every piece's periodic parameters are taken
within half a turn of its own centre (no pcurve wraps); a sphere's frame puts
its poles away from the nodes. Loops are the boundary mesh edges walked with
the region on the left, the outer first by parameter-space area, signs
checked; a node two boundary edges leave explodes the region. **One
`TopoDS_Vertex` per mesh node, one `TopoDS_Edge` per mesh edge** (a line from
the lower node to the higher, shared by both faces: never sew); a pcurve per
(edge, face), the straight (u,v) segment on the edge's own range (a degree-1
B-spline); the edge tolerance is the sampled distance between its image and
the chord (× 1.1, at least `HYBRID_EDGE_TOLERANCE_MIN` = 2e-3 mm), its
vertices raised with it. Each recognised region is one face (its own
`Geom_Surface`, reversed when the chart's normal disagrees with its
triangles'), checked alone with `BRepCheck_Analyzer` **right after it is
built** (an invalid one takes its pcurves off the shared edges); an edge
tolerance over `HYBRID_EDGE_TOLERANCE_MAX` (1 mm), an invalid face or a throw
explodes the region; unfit and exploded triangles are planar facets on the
same edges. Then a solid per mesh shell (a shell of negative mesh volume is a cavity:
an inner shell of the solid that holds its node, never a solid of its own),
`UnifySameDomain(true, true, true)`
at 1e-3 (coplanar facets merge, split pieces merge back), `ShapeFix_Shape`
only when that is invalid; a face still invalid explodes its regions (unify's
history), and so does a mesh node no face covers: up to three builds. The
checks are the exact stage's (validity, every n-th node within the
tolerance), the volume within max(1 %, 2 Σ area·sag + tolerance × area) over
the recognised regions. Facets (result faces that only facets made, by
unify's history) over `HYBRID_FACET_CAP` (4,000 in slice D1; 5,000 since slice
D2, see the paragraph below; pre-estimated with
faceted's coplanar rule and refused at once past 1.5 ×) refuse with the share
rebuilt exactly and the facet count; past its budget it "gave up after 90 s";
any other hybrid refusal gives the rebuild message (it wins over the unfit
one; an exception keeps the unfit one), and the 2 T / 5 T retries (exact
only) run only then. `meshReport_` is 12 doubles, the last two `rebuild` (0
exact, 1 hybrid, −1 none) and `facets`; core's `MeshToSolidReport` has
`rebuild?: 'exact' | 'hybrid'` and `facets` (0 for faceted and exact),
`Kernel.meshRegions` drops both; a hybrid result's summary is "12 planes,
4 cylinders · 3 unfit regions kept as 318 facets" (kinds count recognised
faces only), and the dialog's Result line shows a hybrid draft's report in
place of the region counts. Not the rejected silent faceted fallback: the
recognised faces are real surfaces and the line says what stayed facets.
Harness: `FACES=1`, `TIMES=1`, `HYBRID_BUDGET`; tests read the loops through
the facade's `meshLoopsDebug` (never on `Kernel`). The outside converters'
benchmark (stl2step, mesh2cad) and its STEP checker
(`spikes/stl-to-solid/bench/`): `docs/plans/mesh-to-solid-bench-2026-10-22.md`.

**ADR-0097 slice D2 (2026-10-23): Auto tolerance, the facet cap at 5,000,
cavities in Faceted.** A tolerance of 0 or less means **Auto** in
`meshToSolid`/`meshRegions` (faceted ignores it): `meshAutoTolerance`
segments at each of `MESH_AUTO_LADDER` (0.01, 0.02, 0.05, 0.1 mm) and stops
at the first whose `unfitFraction` ≤ `PRISMATIC_UNFIT_ALLOWED` (2 %), reusing
that step's `MeshSegmentation` (else the smallest share, ties: the smaller);
each step costs a segmentation. `prismaticFromMesh` runs the exact stage first
at the chosen tolerance, skips the 2 T / 5 T retries when Auto, and its
"raise the tolerance" clauses become "Use Faceted, or simplify the mesh in
your slicer." `meshReport_` is 13 doubles (the 13th the tolerance used in mm;
−1 for faceted); `MeshToSolidReport` gains `tolerance?: number` and
`auto?: boolean` (the kernel sets `auto` from ≤ 0), and
`meshSurfaceSummary`/`meshToSolidSummary` append " · auto 0.05 mm"
(`formatTolerance`, no trailing zeros). `Kernel.meshToSolid`/`meshRegions`
document ≤ 0 as Auto; `MeshToSolidSettings` gains `tolerance: number | 'auto'`
(absent input = Auto; `MESH_TO_SOLID_DEFAULT_TOLERANCE` is gone; the schema
is unchanged). The dialog gets a `toleranceMode` choice (Auto default, Custom)
with the `tolerance` expression ("Custom tolerance") shown only for Custom,
mapping inputs itself (`toInputs`/`fromInputs`: Auto writes no `tolerance`
input); its regions request passes −1 for Auto. `HYBRID_FACET_CAP` is 5,000.
`facetedFromMesh` shares the hybrid's cavity rule through
`solidsWithCavities(shells, insidePoints, meshVolume, …)`: a shell whose solid
volume is below −1e-6 × max(1, |mesh volume|) is an inner shell of the solid
that holds one of its nodes, never a solid of its own (none holds it:
faceted's "a hollow lies in no solid."). Harness: `TOL=auto` (or `AUTO=1` in
the kernel sweep); `TIMES=1` prints the ladder's `auto <tol>: unfit <share> %`.

**ADR-0097 slice D3 (2026-10-23): the hybrid's boundary chains collapsed.**
`rebuildHybrid` builds `meshChains` once after `hybridRegions`: runs of
boundary mesh edges with the same two regions, in the left region's loop
order, ending at **break nodes** (three or more regions around, an unfit or
exploded region counting as one, or other than two boundary edges:
stl2step's I8); a loop with none is one closed chain. Per build, a chain
between two built recognised regions collapses into one `TopoDS_Edge` on the
two surfaces' own curve (`surfaceCurves`, `IntAna_QuadQuadGeo` at 1° and the
tolerance, cached per surface pair; curved|curved pairs only when coaxial
within 1° and the tolerance, the second moved onto the first's axis;
coaxial cylinders: the circle through the nodes' mean height, other cylinder pairs IntAna's lines or ellipses; parabola,
hyperbola, off-axis and more than two curves: none) when **every node is
within 1.5 × the tolerance** of it, the parameters run strictly one way, a
circle's or ellipse's span is under a turn (closed: one), and no replaced
chord's straight pcurve strays past `HYBRID_EDGE_TOLERANCE_MAX` (D1's limit,
so such regions still explode). Never collapsed: facet islands, two pieces of
one surface (the split's seam), a chain touching a sphere whose surface is in
pieces (unify won't merge the pieces across arcs). The edge joins the
existing end vertices (they never move; inner nodes get none), trimmed to the
end nodes' parameters; tolerance 1.1 × max(node distances, both pcurves'
11-point sampled distance), floor `HYBRID_EDGE_TOLERANCE_MIN`, vertices
raised to it; no `BRepLib::SameParameter`. **Pcurves end exactly at the end
nodes' chart parameters** (where the face's other pcurves end: an open
domain skews `BRepGProp`'s volume, +1.8 % measured): a straight degree-1
B-spline when its image stays within 1.5 × the tolerance of the curve, else
an interpolating B-spline through samples of the curve's chart parameters
(continuous across periods, the end offsets blended in), same check; else
no collapse. `makeFace(…, region)` walks
each loop from a break node and adds a collapsed chain's edge once, forward
for the left region. Fallbacks: a face that fails is rebuilt with its chains
as polylines (built neighbours across them stripped and rebuilt) before its
region explodes; after unify and in the node check, failing regions with
collapsed chains get them undone in an extra build (≤ 2) before D1's
explode; the node check skips collapsed chains' nodes. `hybridChains_` /
`hybridChainsKept_` and `TIMES=1`'s "hybrid chains: N collapsed (lines,
circles, ellipses), M polylines"; `FACES=1` a line per chain;
`meshLoopsDebug` appends the chains (count, then left, right, closed, mesh
edges, curve type: 0 line, 1 circle, 2 ellipse, −1 none, −2 not a
candidate). The report is unchanged.

**ADR-0097 slice D4 (2026-10-23): the exact stage only where it can win, Faceted's cap at 5,000, browser timings.**
`prismaticFromMesh` skips the exact rebuild whenever the segmentation has
**any unfit region** (`unfitRegions > 0`; slice C's up-to-2 % share that left
them out is gone) or more than `PRISMATIC_SURFACE_CAP` (500) surfaces;
`PRISMATIC_UNFIT_ALLOWED` (0.02) stays `rebuildPrismatic`'s own leaving-out
rule and the Auto ladder's stopping rule, and a skipped exact stage means the
hybrid (D1–D3) builds the unfit regions as facets. `PRISMATIC_REBUILD_BUDGET_MS`
is 12,000 (was 30,000) and the "gave up after N s" message takes N from it
(`thousands` not needed: seconds). `FACETED_FACE_CAP` is 5,000 (was 2,000) and
**both** faceted cap messages take the number from it through `thousands()`;
`FACETED_ESTIMATE_MARGIN` stays 1.5. A browser timing script
(`e2e/mesh-to-solid-timing.spec.ts`, `MESH_TIMING=1`, run by
`spikes/stl-to-solid/browser-timing.sh`; skipped in CI) times the Convert to
Solid confirm → body done span and pairs it with the kernel sweep's time. The
unfit-region rule changes outcomes only on files the exact stage converted by
leaving unfit regions out: drill-block (exact with 3 unfit left out → hybrid,
388 faces, at Auto and 0.01 mm) and track-straight-100mm at 0.05 mm (→ hybrid
219 faces); whiteboard-tray-v5 stays refused but slower (44.8 s at Auto, the
hybrid alone). The before/after sweep tables (Auto total 377.9 → 187.8 s) and
the browser/node ratio (median 3.5×, the fixed per-conversion overhead and a
cold kernel, not the kernel call) are in the amendment.

**ADR-0097 amendment (2026-10-24): Offset Face on a converted body.** A gear
(17,472 triangles, prismatic Auto) converts to a valid 204-face hybrid body
(rebuild hybrid), yet `offsetFaces` fails on it at every distance after
52–58 s. Two things changed. (1) **The fast failure** (`largestThatWorks`,
facade): probe `failing / 128` (the smallest value the seven-step bisection
ever tests) first; a failure there returns 0 at once under the loop's own
monotonicity assumption, a success leaves the bisection unchanged, so every
caller's result is the same and a body that can't be offset/shelled/filleted
at all costs one build. This applies to **every** `largestThatWorks` caller
(offset, shell, fillet, chamfer, draft, shellFaces). (2) **Harness-only
diagnosis hooks** (raw facade in tests and the spike harness, as
`meshLoopsDebug` is; **the app never calls them**): `shapeDiagnose(shape)` —
max vertex/edge/face tolerance, sub-shape counts, not-SameParameter edges,
faces sharing one analytic surface, free edges (one face: a seam counts),
over-shared edges, invalid faces/edges;
`offsetProbe(shape, face, distance)` — one plain `BRepOffset_MakeOffset`
build: `IsDone`, `Error()`, the raw shape's kind, shell count and closed-shell
count, and which of `offsetIsGood`'s checks the result fails; and
`meshRefusalDebug()` — the last call's exact and hybrid refusals. Its
"5 dangling edges" on the gear were **wrong** (see 2026-10-25 below: the
one-argument `BRep_Tool::IsClosed(edge)` counted seams). **The fix is open.** The
local `MESH_FILE` test (`mesh-to-solid-files.test.ts`, skipped without the env
var) converts a private .3mf/.stl prismatic Auto and runs Offset Face (2.6,
0.5, −0.5 mm), Fillet, Shell and Press Pull on the top face.

**ADR-0097 amendment (2026-10-25): the causes measured.** (1) **A seam is a
seam of its face only with the two-argument `BRep_Tool::IsClosed(edge, face)`**;
the one-argument form asks whether the edge is a closed loop. Use the
two-argument form for any free/dangling-edge count. The gear's shell is
closed (0 dangling); its 5 "dangling" edges were the seams of the full-turn
faces unify made. (2) **Unify can keep a slanted seam**: the split edge it
keeps as a merged periodic face's seam follows a mesh edge, a diagonal on a
short band (gear: 2.0° and 1.0°). BRepCheck accepts it; **`BRepOffset_MakeOffset`
returns an empty skin for any face of a body with a seam that is not an
isoline** (synthetic cylinder: slant 0.001 rad already fails, the facade's
seam retry too; Shell is unaffected). **Fix: `straightenSeams` (facade)
runs after unify in the hybrid (its `BRepTools_History` merged into unify's,
so the region/facet map follows) and the exact rebuild**: a face with one
seam, no degenerated edge and a slanted seam is rebuilt on a **copy** of its
surface (shared edges' old pcurves must not change) with the seam on the
isoline through the old seam's first vertex, the far rim edge it crosses
split in **both** faces (`EmptyCopied` + `ShapeBuild_ReShape` edge → wire of
two pieces), other pcurves moved by whole periods; kept only if valid, same
shape type and same volume (1e-6), else the unified solid stays. Test: the
staircase-under-a-twisted-disc mesh in `mesh-to-solid.test.ts`.
(3) **Offset Face refuses native bodies with a partial cylinder meeting a
plane at a sharp edge** (a box with a D bore: all 8 faces; a D pin; a convex
half-cylinder bump), while round/square bores, a concave notch and rounded
edges work. The gear has a D bore through its hub, so its Offset Face is
blocked by (3) whatever the conversion does; fixing (3) is an Offset Face
(ADR-0051) change for all bodies. (4) Shell 1 mm on the gear is refused as on
a native box with r 0.4 rounds (thickness over the round's radius); 0.3 and
0.2 mm fail too, cause not isolated. (5) `bossWithBump`'s hybrid result is a
compound of 47 solids (46 zero-volume two-face shells). Measurements:
the spike harness (the `MESH_FILE` test's `MESH_OUT=<dir>` writes the staged
mesh as `<dir>/staged.mesh` for it); never commit the private file or
anything derived from it.

**ADR-0097 amendment (2026-10-25b): the mesh's own degenerate components, and a
flat face on a faceted body.** `mesh-to-solid.test.ts`'s `bossWithBump` (a box
with a cylinder r 5 standing **coplanar** on its top, refined and warped) is,
per `manifold-3d`, **47 connected mesh components**: the body (4,934 triangles)
and **46 flat zero-volume components of 10 triangles** at z = 10 (the coplanar
union's flaps), each 1e-32–5e-16 mm³. The hybrid and faceted build **one solid
per component**, so the result is 47 solids (the body, 1,608 faces, 9,548.60
mm³) and 46 two-face zero-volume shells; `isValid` and the ±1 % volume check
pass, but `offsetFaces` refuses ("the solid has an inner void", status 4).
**Rule: `dropDegenerateComponents()` runs at the top of `meshToSolid` (facade)
and removes the staged triangles of every **closed** connected component (by
shared edge; every edge of it shared by exactly two of its triangles) with
|signed volume| ≤ 1e-6 × max(1, |mesh volume|), compacting nodes and
triangles, so no path makes a degenerate solid/shell/facet and the hybrid's node
check never sees a dropped component's nodes.** Keep a positive-volume (part),
a negative-volume (cavity) and an **open** component (a boundary or a
non-manifold edge: the path refuses it). Drop at the **mesh**, not the shells:
dropping only the shells leaves their triangles staged, the node check marks
their nodes off the (now smaller) result and the build refuses ("a node off its
face"). The `meshRegions`/`meshLoopsDebug` preview still segments as staged (its
per-triangle array must match the view mesh), so a flap still shows there.
Second rule: with the inner void gone, `offsetFaces` on a converted body hits
the **smooth-chain guard** (status 6, "rounded edges meet at a sharp corner") —
the bump's 1,596 facets and 4 fitted cylinders are one 4°-chain of 115 faces
with creases inside. The guard protects OCCT's offset (a heap trap where **two
fillets meet at a corner**), which the **flat-face prism fallback
`buildPrismOffset` never calls**, so `offsetFaces` now tries the fallback
**before keeping the refusal when the chain's creases are not between two
non-planar faces** (a converted body's chain is plane/plane and plane/a fitted
cylinder; `smoothChains` reports that in its `curvedCrease` out-parameter). A
fillet-corner body (two cylinders at a crease: the `kernel.test.ts` and
`offset-face.test.ts` rounded corners), a non-flat pick or a gate the fallback
can't pass keep the refusal, and **OCCT's offset is never reached for any of
them**. Test: the conversion is one solid and one shell (a `shells` helper
counts the STEP writer's `CLOSED_SHELL`s) and Offset Face moves the box's bottom
by 1 mm for +900 mm³ within 0.5 %. The `mesh-to-solid-files.test.ts` fixtures are
unchanged.

**ADR-0097 slice D5 (2026-10-25c): the tangent line where a plane meets a
fillet's cylinder — tried, not kept.** The D3 sweep's 869 polyline
plane|cylinder chains are a plane tangent to a fillet's cylinder with the
fit a little off. Slice D5 built the cylinder's tangent line in
`surfaceCurves` (condition `|n·A| ≤ sin 1°` and `|d − r| ≤ 2 T`; line through
`O − sign(s)·r·n` along the axis projected into the plane), first replacing
IntAna (regressed puzzle-insert-circle by 8 edges), then as a candidate
`chainCurve` tries only when no IntAna curve passes its node/monotone/span
checks. Over the 37 STLs at Auto exactly **one** file moved (battery-power-
adapter, 3,930 → 3,925 edges, attempt 1: → 3,928), same faces/facets/volume,
no regression; below the review's three-file bar, so the facade is **reverted
to the base** (WASM input hash `occt-e1e731c1fd29` again), no test and no
changelog fragment. A synthetic test cannot reach it: the plane and cylinder
share the chain's seam nodes, so `|d − r| ≤ T` (the tolerance IntAna snaps
at) and a miss over `T` makes a fit unfit; 200 rounded-box perturbations
found no configuration. Details in ADR-0097's 2026-10-25c amendment.

**ADR-0097 amendment (2026-10-25d): whiteboard-tray-v5's slow refusal —
no safe early point.** At Auto (0.02 mm, 3 unfit regions) the file is refused
in 42.8 s with the same message; the hybrid builds three times and the
**`ShapeFix_Shape` heal is 26.6 s of it** (8.2 + 9.8 + 8.5 s; each attempt's
`BRepCheck` fails, then the heal fails), then `refuse("invalid")` with
`cellsValid 0 culprits 0` — the single solid (5,382 faces) never validates.
The brief's early-refusal examples do not apply: the hybrid `facetEstimate()`
is 527–644 (under the 5,000 cap; the early estimate refusal is above 7,500)
and the Auto ladder runs 0.01, 0.02 once each (220 ms). No retry is provably
futile (attempt 0 undoes a collapse, attempt 1 explodes a region — both real
changes), and cutting the heal outright leaves 16.2 s (still over the 15 s
bar) while risking files that rely on it. So **no change**: facade reverted to
the base (hash `occt-e1e731c1fd29`), no test, no changelog. The result is
weld-sensitive (a 1e-6 weld converts in 10.8 s with 7 exploded regions).
Measurements in ADR-0097's 2026-10-25d amendment.

**ADR-0097 amendment (2026-10-25e): the preview drops what the conversion
drops.** `dropDegenerateComponents` (facade) is split into
`degenerateDropMask(keep, dropped)` (the per-triangle mask: 1 for a component
that stays — positive volume a part, negative a cavity, open the path's to
refuse — 0 for a flat closed zero-volume flap) and `compactStagedMesh(keep)`;
`meshToSolid` runs both as before. `meshRegions` and `meshLoopsDebug` now
compute the mask and segment the **compacted** mesh, so the dialog preview and
the debug match the conversion (they previously segmented the flaps too:
`bossWithBump` read 100 plane surfaces where the conversion makes 8).
`meshRegions` builds the compacted copy with `origOf` (each kept triangle's
original index), segments it, restores the staged buffers and maps each
surface back; `meshRegionOf_` keeps the **original triangle count** (the view
mesh lines up), a dropped triangle taking a kept neighbour's surface else -1.
`meshLoopsDebug` compacts in place (region- and chain-level output). Test:
`bossWithBump`'s preview `surfaceOf.length` = the view mesh's triangles,
`unfit.regions` = the conversion's (1) and `planes`/`cylinders` = the
report's (8/4; 100 planes on the base WASM). No schema change.

**ADR-0097 slice D7 (2026-10-30): the STEP round trip checked, sweep
baselines.** A STEP file keeps no tolerances; a reader works them out again
tightly, so a face valid only through a generous edge tolerance comes back
broken. `packages/kernel/src/mesh-to-solid-test-support.ts` (a plain module
the two mesh-to-solid test files import, nothing in `index.ts`) has
`stepRoundTrip(kernel, shape, name)` — write to STEP, read back, release
everything it made, return `{ valid, faces, solids, volumeRatio, bytes }`,
never throwing — and `expectStepRoundTrip`, whose bar is: the read-back body
valid, the same face and solid counts, the volume within 1e-4.
**Rules:** every converted-body test case calls `expectStepRoundTrip` after
its own assertions (a new one must too); a case that misses the bar keeps
those assertions and, under a `tripFails` flag with its numbers in a comment,
pins the failure with `expect(() => expectStepRoundTrip(…)).toThrow()` — a
fix flips it, never loosen or delete. Today's failures (all hybrid):
peg-perego-button 0.01 and Auto, drill-block 0.01 and Auto,
track-straight-100mm 0.1 (numbers in ADR-0097's 2026-10-30 amendment);
fixing the converter is a later slice. The
`STL_DIR` sweep gains `SWEEP_OUT=<file>.jsonl` (one JSON line per file, both
methods' outcome and STEP round trip) and `SWEEP_BASELINE=<file>.jsonl`
(a file fails when it is refused where it converted, exceeds the baseline's
faces by more than 10 % — fewer faces is better — or its read-back was valid
there, kept the face count there and neither now; a comparison prints on the
row and `sweep totals` prints both runs' numbers).

**ADR-0097 slice D7 diagnosis (2026-10-30b): the STEP read-back failures
measured (no fix).** `spikes/stl-to-solid/prismatic.cpp` gains cases `s` (one
corpus file, `STL_DIR`/`FILE`/`TOL`) and `S` (every file, one process, a
Markdown summary row per file at the end): they convert, write the body to
STEP, read it back and print the settings in force, the written body's edges by
class and tolerance buckets, the read-back `shapeDiagnose` and BRepCheck
statuses by name, the invalid edges by class and faces by kind, the summed area
per face kind written vs read back, and a `ShapeFix_Shape` pass at the written
tolerances. No converter change (`facade`, `packages/` untouched). Finding
(41-file corpus, Auto; the spike stages the STL in its own order, so it is not
byte-identical to the sweep): 20 of 30 hybrid conversions miss the D7 bar (the
sweep's 17 plus three the order changes). The read-back failure is **not** an
edge tolerance — no edge or vertex carries a BRepCheck status; the invalid
faces are flat (facet 17, plane 81, other 2) with `BadOrientationOfSubshape`
(67), `UnorientableShape` (25) and wire `SelfIntersectingWire` (25). The
written max edge tolerance and the facet count do not separate pass from fail;
every failure is a hybrid; `ShapeFix_Shape` at the written tolerances fixes 0
of 12. The settings line needs `STEPControl_Controller::Init()` first (else all
seven read 0); the facade's `writeStep()` overwrites the transfer parameters, so
write-side statics are inert through the app. Probes (Q9-Q12): the BREP round
trip passes 20 of 20 (tolerances/pcurves kept, ratio 1 — the STEP reader's
reconstruction is the trigger); healing the written body fixes 18 of 20 but 0
survive the round trip; no pcurves and `2DUse_Preferred` each pass 0; with
Greatest (`write.precision.mode` 1, via a direct `STEPControl_Writer`) 3 of 20
pass (drill-block, micro-sd-keyring-inner, spaghetti-measure); the flagged wires
are mostly line polylines (7 of 25 carry a fitted circle/ellipse) and the 25
flagged wires hold 35 edges shorter than the file's uncertainty, 37 under
0.05 mm. Q13/Q14: lowering `HYBRID_EDGE_TOLERANCE_MAX` from 1.0 to 0.1/0.05/0.02
gives 10/13/14/14 bar passes of 30 hybrids and 2/4/6/9 refusals (more facets
per body) — not the fix; every read-back `other` face is a `SurfaceOfRevolution`
(11, in drill-block, peg-perego-button, gear-bearing-5) from a written torus with
minor radius ≥ major radius. Q15-Q17 (the self-intersections classified):
`ShapeAnalysis_Wire` at the reader precision, and down to 1e-9, finds the same
self-intersection BRepCheck reports on only 7 of the 25 flagged wires (18 return
false), because `BRepCheck_Wire::SelfIntersect` is a separate algorithm (tolint
1e-10, `Geom2dInt_GInter`, an intersection accepted only inside a 3D vertex
tolerance) — so the status cannot be read off ShapeAnalysis; running
`BRepCheck_Wire::SelfIntersect` itself, 15 of the 25 pairs are **2D-only** (the
two non-adjacent edges are 0.0022–0.15 mm apart in 3D, far above the wire's edge
tolerance, and cross only in the face's 2D space), 4 are hairpin (turning angle
≥ 150°), 0 same-edge and 0 3D-close; only 4 of the 25 flagged faces match a
written face by centre/area, and on all 4 the written wire has 0 pairs at 1e-7
and 0 at its edge tolerance, so where it can be measured the written body is
clean and the reader created the crossing.
Numbers in ADR-0097's 2026-10-30b amendment.

**ADR-0097 slice D8 (2026-10-31): chain edges that re-project exactly on
planes, sliver chains, no degenerate tori.** `extrudo_facade.cpp`
(`chainCurve`, `rebuildHybrid`'s chain loop, `fitMeshTorus`, the surface
snaps); probes q18–q23 in `spikes/stl-to-solid/prismatic.cpp`. A STEP reader
drops every planar pcurve and projects the edge's 3D curve. Rules:
- A chain edge next to a plane ends at its nodes' projections: a line through
  its end nodes; a circle square to the plane through the end nodes'
  projections, its plane-side pcurve the exact `Geom2d_Circle` (checked to
  1e-7); an ellipse next to a plane stays a polyline; a circle tilted over 1°
  from the plane's normal stays a polyline.
- A torus fit needs R > r (fit, axial adjustment and radius averaging),
  except in slice D9's retry below.
- A chain stays a polyline when another outline piece joins its end points
  (by coordinates, 1e-6) and one of its regions is a sliver (area below
  tolerance × outline length).
- A chain's curve stays within 1.5 × tolerance of both surfaces (9 samples).
- A circle between a plane and a cone stays a polyline.
- The planar-ends self-check (`hybridEnds_`, misses above 1e-5) must report 0.
Numbers in ADR-0097's 2026-10-31 amendment.

**ADR-0097 slice D9 (2026-10-31b): R ≤ r torus regions.** `extrudo_facade.cpp`
(`fitMeshTorus(…, spindle)`, `segmentMesh`'s `settle`, `MeshChart::surface`,
`revolvedTorus`/`revolvedTorusOf`, the mesh check, the exact rebuild); probe
Q24 in `spikes/stl-to-solid/prismatic.cpp`. Rules:
- A spindle torus (R ≤ r) is fitted only in `splitComponent`'s retry: when a
  split leaves its component whole and unfit, it runs once more with spindles
  allowed and the retry is kept when it explains anything. Never in the first
  split (spindle fits win seeds other primitives explain better).
- The hybrid builds R ≤ r as `Geom_SurfaceOfRevolution` of the meridian circle
  at the torus's own (u, v) (never a `Geom_ToroidalSurface`: the STEP reader
  turns that into a revolution of another curve, wires crossing); R > r stays
  a `Geom_ToroidalSurface`. The mesh check and face counts read it back as its
  torus (`revolvedTorusOf`); the exact rebuild refuses it, the hybrid runs.
Numbers in ADR-0097's 2026-10-31b amendment.

**ADR-0097 slice D10 (2026-10-31c): rolling-ball fillets between two planes — measured, not built.**
The proposal: fit an unfit or "< 4 regions" band that two planes border as the cylinder tangent to both, with a
tolerance of its own. Probe `Q25` (`spikes/stl-to-solid/prismatic.cpp`, `q25.py`), run on the kernel's staged meshes,
rejected it. At Auto, the bands that pass hold 158 triangles: 1.0 % of the 16,083 unfit triangles and 0.9 % of the
17,790 facets, against a 5 % bar. No file's Auto step would move. The corpus's flat–flat fillets are already
cylinders from region growing. The facets come instead from exploded regions (17,742 triangles, 7,609 of them planes
refused as "invalid face") and from networks: blends along curved outlines and between curved faces, 97 % of the
unfit area. Rules:
- Don't add a separate flat–flat fillet pass without new evidence; `Q25` re-measures it.
- The sweep baseline from here on is `baseline-2026-10-31c-auto.jsonl` (D9's, plus the import repair).
Details in ADR-0097's 2026-10-31c amendment.

**ADR-0097 slice D11 (2026-11-01): exploded regions split at the nodes their boundary passes twice, plane fits
square to their facets.** `extrudo_facade.cpp` (`meshLoops`, `meshFanLoops`, `MeshHybridRegion::splitNodes`,
`cutTouchingFace`, `cutTouchingLoops` after `rebuildHybrid`'s validity stage, `fitKind`'s plane case); probes `Q26`
(`Q26PLANES`, `Q26LADDER`, `Q26TOUCH`, `STEP_OUT`, case `H`) in `spikes/stl-to-solid/prismatic.cpp`, `q26.py`,
`noise.py`, `torus_loops.py`. Rules:
- A region whose boundary passes a node twice is one face, not two: `meshFanLoops` pairs each boundary edge with the
  next round the same fan, cuts each walk at the nodes it passes twice into simple loops that share the node's
  vertex; outer loop, sign test, "a loop that doesn't close" and "no boundary" stay as they are, and a region without
  such a node keeps the old walk exactly. The diagnostics line says "split at N nodes".
- No face on a periodic surface leaves the hybrid with a hole that shares a vertex with its outer wire: the STEP
  writer writes such a vertex twice and the reader can find the loops crossing. `cutTouchingLoops` cuts each such face
  in two along a straight (u, v) edge between two existing vertices (no boundary edge split, the neighbours
  untouched), keeps a face no valid cut exists for, and keeps the body only when it checks valid ("touching loops
  cut: N" in the stages). Planes stay whole. Two holes that share a vertex count too (2026-11-03): the cut runs
  from one hole to the other, and the piece it closes off that runs counterclockwise in (u, v) is a face of its own;
  a hole of one closed edge can't be cut (its only vertex is the shared one) and stays. Don't replace it by a cutting plane (it splits shared edges) or
  `BRepFeat_SplitShape` (it makes a slit).
- A plane group's least-squares plane is kept only when its normal agrees with the facets' area-weighted mean normal
  by |cos| ≥ `MESH_PLANE_NORMAL_AGREEMENT` (0.5); a wall strip lower than T is no plane square to it.
- Tests: `mesh-to-solid.test.ts` "splits a top face whose two dimples touch at a node into one face with two inner
  loops (slice D11)", "cuts a boss wall whose dimple touches its rim at a node in two, so it round-trips
  (slice D11)" and "cuts a boss wall whose two dimples touch each other at a node in two, so it round-trips (slice
  D11, 2026-11-03)". The sweep baseline from here on is `baseline-2026-11-01b-auto.jsonl`: `files 41, prismatic converted
  36 refused 5, faceted converted 26 refused 15, prismatic faces 22569, prismatic facets 12565, prismatic ms 264862,
  faceted ms 107397, round trips failed 7` (31c's 7 files).
- Measured, not built (don't redo without new evidence): keeping the last valid hybrid attempt (0 cases), the mesh's
  noise as Auto's starting rung (it measures creases on CAD meshes), refitting degenerate planes within T (none fits).
Numbers in ADR-0097's 2026-11-01 amendment; all tables in `docs/plans/m2s-exploded-q1-2026-11-01.md`.

**ADR-0097 slice D12 (2026-11-03): sliver islands, folded planes.** `extrudo_facade.cpp` (`hybridRegions`,
`meshLoopFolds`, `meshPlaneFaceValid`, `MESH_FOLD_REACH`, `MESH_FOLD_OFF`, `MESH_FOLD_ROUNDS`); probe `D12`/`D12V` in
`spikes/stl-to-solid/prismatic.cpp`. Rules:
- A piece of another label inside one recognised piece (every outline edge borders it), of less area than T times its
  outline, its nodes within T of that surface, joins the piece (no 3-edge wrong-way hole from an inverted sliver).
- A plane region whose loop folds (crosses or touches itself within 8 segments) and whose face, built alone from
  polylines, fails BRepCheck loses its triangles with a node more than 0.1 T off the plane (then 0.01 T, 0.001 T while
  it still folds) to facets, and the regions are made again. A fold that checks valid alone stays. Don't fill the
  notch instead (the outline stands off the plane and the volume came out 2 % low).
- Measured, not built: merging micro-zigzag nodes (the edge is the wall sliver's too), re-centring wrapped charts
  (most don't wrap; the makita cones are fits), keeping spool-screw-v4.1's split faces' edges through unify (still
  invalid after healing).
- Tests: `mesh-to-solid.test.ts` "keeps a plane whole round an inverted sliver of another region inside it (slice
  D12)", "takes the off-plane triangles out of a plane whose outline folds over a low wall (slice D12)". Sweep
  baseline from here on: `baseline-2026-11-03-auto.jsonl` (`prismatic converted 37 refused 4, prismatic faces 24942,
  prismatic facets 14259, prismatic ms 232772, round trips failed 7`). Numbers in ADR-0097's 2026-11-03 amendment.

**ADR-0097 amendment (2026-11-04): a cone's halves meet through its apex.** `extrudo_facade.cpp` (`rebuildHybrid`'s
`makeFace`, `ApexRoute`, `apexRouteOf`, `apexOff`); probe `Q26CONE=all` in `spikes/stl-to-solid/prismatic.cpp`. Rules:
- No edge of a hybrid face passes a cone's apex closer than its own tolerance: a cone region's mesh edge whose straight
  pcurve strays from the chord by more than the edge's distance from the apex, with a region of the same cone across
  it, runs through the apex (a shared leg from each node to one apex vertex, a degenerated edge per face between);
  a region that fails with a route builds again without its routes, and the regions across them too.
- Don't treat the second pcurve 2π away on such an edge as the cause (dropping it was measured: the read-back still
  has the extra apex face), and each hybrid face already has its own surface.
- Test: `mesh-to-solid.test.ts` "routes the edge where a cone’s two halves meet past its tip through the tip, so it
  round-trips (2026-11-04)" (one cone face, two before); the round trip itself is pinned by makita-vacuum-holder in
  the sweep. Sweep baseline from here on: `baseline-2026-11-04-half-cone-auto.jsonl` (`prismatic faces 24941,
  prismatic facets 14259, round trips failed 6`).

**ADR-0097 amendment (2026-11-04b): holes that unify moves a turn away.** `extrudo_facade.cpp` (`rewrapHoles` after
`straightenSeams` in `rebuildHybrid`, `cutTouchingLoops`). Rules:
- After unify, no hole of a face on a periodic surface lies a period away from its outer wire: `rewrapHoles` moves such
  a hole's pcurves back by whole periods (unify moves holes past 2π into [0, 2π) when the outline straddles 2π; the
  healer then leaves `IntersectingWires` and the regions explode). Don't move the validity check later for this: the
  faces are invalid after unify, not checked too early.
- `cutTouchingLoops` cuts in rounds (one rebuild of the body per round, not per cut); a cut must keep leaving every
  other face as it is, or the rounds would change the result.
- Test: `mesh-to-solid.test.ts` "keeps a boss wall’s hole where it is through unify, so the first build stands
  (2026-11-04)". Sweep baseline from here on: `baseline-2026-11-04-second-attempt-auto.jsonl` (`prismatic faces
  24693, prismatic facets 14003, prismatic ms 214077, round trips failed 6`; spool-screw-v4.1 23.9 s).

**ADR-0097 amendment (2026-11-04c): curved faces keep their domain through STEP.** `extrudo_facade.cpp`
(`pcurvesAsRead`, called last in `rebuildHybrid`; `straightenSeams`); probe case `V` (`QVFACE`, `QVFIX`, `QVENDS`,
`QVNEAR`, `QVSTEP`) in `spikes/stl-to-solid/prismatic.cpp`. Rules:
- No pcurve of a hybrid face on a curved surface is one a STEP reader would replace: where it strays from its 3D curve
  by more than min(1, 2p) (p the writer's uncertainty, 1.5 × the average tolerance rounded to 1, 2, 5) and the curve's
  projection strays less, the face gets the projection, moved by whole periods onto the old ends; all of it goes
  back when the body checks invalid.
- A straight seam `straightenSeams` makes is the line through its two vertices (degree-1 B-spline pcurves over its
  length), not the isoline: a reader trims a line where its vertices project.
- Don't loosen the 1e-4 volume rule or swap the integral: every integral agrees on each side. Measured, not built: the
  reader's end rule (a pcurve whose ends lie farther than p from the curve's is re-projected anyway): gear-bearing-5
  0.99988, 1.1 s.
- Test: `mesh-to-solid.test.ts` "gives a sphere’s edges the pcurves a STEP reader gives them, so its volume
  round-trips (2026-11-04c)"; spool-nut-v4.1 pins the seam in the sweep. Sweep baseline from here on:
  `baseline-2026-11-04c-round-trip-auto.jsonl` (`prismatic faces 24693, prismatic facets 14003, round trips failed 1`:
  gear-bearing-5).

**ADR-0097 amendment (2026-11-04d): a mesh edge far from its straight pcurve.** `extrudo_facade.cpp` (`rebuildHybrid`'s
`makeFace`, `chordPcurve`). Rules:
- A curved region's mesh edge whose straight (u, v) pcurve strays from its chord by more than 1.5 T gets the chart's
  image of the chord (ending at its nodes' chart parameters) when that strays less; the tolerance follows it. Don't
  use the orthogonal projection there (its ends miss the chart parameters the face's other pcurves end at). The image
  goes through three points (ends and midpoint): with 17, unify, healing and the mesh check took 1.6 s longer on
  gardena-end's 594 such edges for the same body; a k T threshold or a facet-across rule loses gear-bearing-5's round
  trip.
- Measured, not built: makita-vacuum-holder's facets are mostly one unfit fillet network (3,106 triangles, about 2,090
  facets; no rolling-ball band fits) and 18 cone fits on fillet patches whose chords lie 1.2–3.4 mm off the cone
  (built: 2026-11-04f).
- Test: `mesh-to-solid.test.ts` "gives a mesh edge that strays far from its straight pcurve the chord’s own image, so a
  coarse ball round-trips (2026-11-04d)". Sweep baseline from here on:
  `baseline-2026-11-04e-chord-three-points-auto.jsonl` (`prismatic faces 24650, prismatic facets 13958, prismatic ms
  221048, round trips failed 0`). Spike case `D` measures a body's distance from its mesh.

**ADR-0097 amendment (2026-11-04f): a fillet ring's torus, found over its network.** `extrudo_facade.cpp`
(`segmentMesh`'s `networks`, `splitComponent`, `fitMeshTorus`'s `gate` and `refine`, `meshAutoTolerance`). Rules:
- Rule 1: a smooth component of `MESH_TORUS_TRIM_MIN_REGIONS` (16) regions or more first gets a dominant torus by a
  trimmed fit (gate `MESH_TORUS_TRIM_FLATNESS`, no Gauss–Newton, the larger of T and the 60th-percentile region
  distance, at most `MESH_TORUS_TRIM_ROUNDS`); its regions within T, in their largest smooth piece, are the split's
  first piece when they hold `MESH_DOMINANT_SHARE` of the area.
- The centroid condition is required: every triangle centroid of the dominant torus's regions (and of what it takes)
  within T. Nodes alone gave track-straight-100mm a torus 0.61 mm off its triangles.
- Rule 2: a split with a piece of `MESH_DOMINANT_SHARE` of the area and leftovers of at most `MESH_LEFTOVER_SHARE`
  stands, its leftovers unfit pieces of their own; without such a piece, "the split explains too little" still holds.
- Rule 3: a split with the dominant torus that leaves the component whole and unfit is split again without it (and the
  spindle retry runs without it too).
- Rule 4: only a dominant torus takes neighbours, never a plane: after the clusters settle, it takes the neighbouring
  non-plane surfaces whose every node and triangle centroid lie within T. Every torus or every kind blew up
  hole-filler-35mm and peg-perego-button.
- Rule 5: the Auto ladder runs without the network rules (`segmentMesh(step, seg, false)`); the chosen step is
  segmented once more with them. With them at every step Auto stops at finer steps where the hybrid explodes more.
- Test: `mesh-to-solid.test.ts` "finds a fillet ring's torus over the network it borders, so the rim is one torus
  (2026-11-04f)". Sweep baseline from here on: `baseline-2026-11-04f-torus-rings-auto.jsonl` (`prismatic faces 21426,
  prismatic facets 11132, prismatic ms 228569, round trips failed 0`).

**ADR-0097 amendment (2026-12-13): no dangling edges at inside corners.** `extrudo_facade.cpp` (`rebuildPrismatic`,
between the cells' merge and unify). A face's margin (10 × the tolerance) past an inside corner scores the face
next to it, and `BOPAlgo_MakerVolume` keeps that cut as an INTERNAL edge of the face; fillets and chamfers then
refuse every edge of that face at any size, and unify leaves the edges it ends on split. Rules:
- **The exact rebuild's solid has no INTERNAL sub-shapes**: `BRepTools::RemoveInternals` (not forced) runs on the
  merged cells' solid **before** `ShapeUpgrade_UnifySameDomain`. Keep that order: after unify the split edges and the
  faces they kept apart stay.
- A converted body's edges each lie between two faces, apart from a closed face's seam and a degenerate edge
  (a sphere's poles): an edge of one face that is neither is a bug.
- Test: `mesh-to-solid.test.ts` "26: leaves no dangling edges at a rectangular window’s corners, so its rim takes a
  chamfer". Fixture: track-straight-100mm at Auto is 75 faces, 175 edges, 8 circles (one face per region; 101, 282
  and 18 before). Corpus numbers in the amendment.

**ADR-0097 amendment (2026-12-13b): a plane that touches a cone.** `extrudo_facade.cpp` (`rebuildPrismatic`, after
the cone's axis snap, before the tori). A chamfer round a rounded corner is a cone that touches two flat chamfers
along lines; fitted apart they miss by microns and cross up to 0.15 mm from the line (√(2 r δ)), leaving curved
slivers no chamfer or fillet gets past. Rules:
- **A plane within 1° of tangent to a neighbouring cone becomes the cone's tangent plane nearest to its fit**
  (through the apex), when its nodes stay within the tolerance. Its contact direction is the normal of the plane
  the cone's coaxial cylinder touches, when within 1° of it (four surfaces, one point).
- **A settled plane does not move**: one square to a neighbouring cylinder's, cone's or torus's axis, one a
  cylinder is tangent to, or one an earlier cone set. The cone moves instead: apex along its axis onto the plane,
  half-angle to the plane's. **Never move the cone's axis** for a plane: it is its cylinder's.
- A cone meets a flat neighbour it touches along a **line**: an ellipse or hyperbola arc there is a bug.
- Open: a loop of cones and planes with differing axes (the last plane is exact to one cone only), and facets
  under about 2° (the walls take the corner cylinder's first facets and its face ends short: hybrid).
- Test: `mesh-to-solid.test.ts` "27: a chamfer round a rounded corner meets its flat neighbours along straight
  lines" (`chamferedRoundedBoxMesh`: 18 faces, 40 edges, none under 0.01 mm, its rim chamfered by 0.2 mm).

ADR-0099 (2026-10-23, #78, P4-13) adds **Remove Faces** (`removeFaces`,
`packages/core/src/remove-faces.ts`, evaluator `packages/kernel/src/features/remove-faces.ts`,
facade `removeFaces` with `BRepAlgoAPI_Defeaturing`). Rules: **all or nothing** (any
"unable to remove" warning refuses the step; never a partial removal); the result is one valid
solid that differs from the input; **no `UnifySameDomain`** after it (it renames faces);
removed faces' names are gone (a later reference is a `LostReferenceError`), **extended
neighbours keep their names** (history `modified`); a pick of every face is refused before OCCT
runs. Picks (`removeFacesPick`, TypeScript over the shape description, `threadFace` and
`coneFace`; no facade query): a hole wall takes the coaxial faces within the hole's radius
(bottom, counterbore, countersink, drill point; **the amendment, 2026-10-23: two passes**, the
faces on the axis connected to the wall, then the radius from every inside cylinder or cone among
them, so a click on a counterbore's narrow wall takes the step and the wide wall; pure function
`removeFacesPick(starts, description, surface, chain)`, tested without WASM), a round takes its smooth chain through
non-planar faces only, anything else is itself; the feature stores the faces it got. Delete on
a selection of only solid-body faces makes the feature in one step (`Remove Faces N`). The
refusal names how many faces to add (unpicked faces of the failed faces' chains or holes).
`.f3d` face deletions map to it (ADR-0083's amendment; `map.ts` `deleteFaces`, all faces named or the deletion is skipped; a deletion the kernel refuses stays in the timeline as an errored feature). Facade `removeFaces(shape)` takes the faces
by `pushArg`, works on a copy and on refusal lists the failed features' faces (0-based) in the
lookup buffer (`RemoveFacesError.failed`); the evaluator refuses an empty pick and a pick of
every face before OCCT runs. The engine's `removeFacesPick(body, faces, base)` goes through the
service, `KernelApi` and `Recomputer` like `smoothFaces`. The dialog is
`apps/web/src/features/remove-faces.ts` (Solid › Modify, after Offset Face; the tile in
`apps/web/src/shell/tools.ts` with search words "defeature", "delete face", "remove fillet",
"remove hole", "simplify"): one multi-pick face field whose **`pick: 'removeFaces'` option**
(`apps/web/src/features/spec.ts`) routes its picks through `removeFacesPick` the way
`keepRounds` routes through `smoothFaces` — a field's value is the union, without duplicates,
and its info line counts what the pick holds. Delete's face path is `createFaceActions` in
`apps/web/src/shell/bodies.ts` beside `createBodyActions` (sketch mode refuses like deleting a
body; the removed faces leave the selection and the hover); mesh bodies' faces never apply. The
tooltip clip's scene starts from `fixtures/demos/removeFaces.extrudo`
(`packages/cli/src/demo-designs.test.ts`).

ADR-0100 (P6-13, the owner, 2026-10-23) set **performance budgets for the main
thread and the guardrails that keep them**. `e2e/perf.spec.ts` drives the
pcb-enclosure (B5) and knurled-knob (B7) examples through opening, orbiting, a
parameter edit and its undo, and the first hover and click, with a
`PerformanceObserver` (`longtask`; `event` with `durationThreshold: 16`) and a
`requestAnimationFrame` counter installed by `page.addInitScript`, and asserts
ADR-0100's budgets, attaching the raw numbers (and the WebGL renderer string)
to the report as `perf.json`; an edit's round trip is one `MutationObserver`
over both `[data-model-status]` and `[data-bodies]`, armed **before** the edit
(the expression field applies while typing). §4 (2026-10-23, after CI's SwiftShader run measured the rasteriser, not the
app — a CPU profile shows a SwiftShader frame's long task is 97 %+ native
GPU-process wait) moved the budgets onto the **app's own main-thread time**:
`RenderMeterProbe` (`apps/web/src/viewport/Viewport.tsx`) pushes every render
call's `{ start, ms }` into `window.__extrudoRenderLog` when that array
exists — the spec's init script sets it, a normal visit never does — and
`e2e/perf.spec.ts` computes per long task the **JS time inside it**: the
merged union of the `long-animation-frame` observer's script durations (the
frame's JS: module evaluation, worker message handlers, rAF callbacks,
timers), the render log and the event handlers' own spans
(`processingStart…processingEnd`), budgeted as `appMax`/`appTotal`
(`longMax`/`longTotal` and the window's `renderTotal`/`jsTotal` kept for the
record); the round trips subtract their window's JS total (`roundTripAppMs`);
the worst input event is the one with the largest handler time, budgeted
instead of the paint-inflated duration; the fps floor (≥ 20) only holds with
a GPU — on a renderer string containing `SwiftShader` or `llvmpipe` the spec
records the fps and skips it with a `software rendering` annotation. The spec
no longer runs serially (both examples report even when one fails).
Development builds count long tasks:
`apps/web/src/debug/longTasks.ts` (`startLongTaskObserver`), the viewport
store's `longTaskCount`/`noteLongTask`/`resetLongTasks`, `formatLongTasks` in
`viewport/renderMeter.ts` shown by `RenderRate` (`shell/Timeline.tsx`,
`· n long`), started and reset in `project/ProjectPage.tsx`.
`scripts/measure-startup.mjs` opens the folded template gallery and writes
`--json`; the release checklist runs it (step 4). Files also:
`e2e/timings.json`, `docs/release-checklist.md`.
**Rules:** the budgets live in `e2e/perf.spec.ts` and are widened only with a
measurement in the commit message, and they bind the app's own main-thread
time (ADR-0100 §4): the JS inside each long task (LoAF scripts ∪ render log ∪
event-handler spans, merged), an input event's handler time instead of its
duration — sizes: open appMax < 400 and appTotal < 1200, orbit appMax < 100,
**edit appMax < 150** (widened to 500 against the measured 248–499 ms
grooves-edit kernel-message/autosave handlers, back to 150 since ADR-0102 §1
took the thumbnail off the edit's path), undo appMax < 150, hover and
click worst handler time < 250; `__extrudoRenderLog` must be set only by the spec's init script — a
normal visit never logs renders; the fps floor is skipped only when the
renderer string says software (the annotation names it). The long-task
observer never ships in
production — dev builds only (`import.meta.env.DEV`), and `grep -c longtask
apps/web/dist/assets/*.js` after `pnpm build` must sum to 0 — and the status
bar's `· n long` is dev builds only; `measure-startup.mjs` runs per release
and is compared with the ADR's baseline: a jump is a release blocker to
investigate, a drift is noted in the release notes. §5 (2026-10-25) adds
two ceilings: `packages/kernel/src/benchmarks.test.ts`'s `recompute` asserts
every benchmark recompute against `BUDGET_MS` (about 3× the laptop, at least
1 s: B1–B6 and B10 1 s, B8 1.5 s, B7 3 s, B9 30 s; `BENCH=1` prints the
times), and `scripts/measure-startup.mjs --budget` fails when app JS (every
chunk, lazy ones too) passes 2.5 MB (2 MB until 2026-11-14, 2.25 MB until 2026-12-12) or the precache 10 MB brotli, run by CI's Docker job
after its build. **Rules:** a new benchmark document needs a `BUDGET_MS`
entry (the helper throws without one); both sets of budgets are widened only
with a measurement in the commit message. Amendment 2026-12-11:
`measure-startup.mjs` compresses every file before a browser starts, reads
both times on the page's clock (an init script's marks, not the time
Playwright's `waitFor` returns at) and reports the median and range of
`--runs` rounds (default 5), each in its own browser. **Rules:** startup
times from before that day (ADR-0100's first baseline, ADR-0037, ADR-0052,
ADR-0102 §8) included the script's own work and are not compared with later
ones: compare with the amendment's baseline; `--json`'s `visits` keep
`label`, `homeMs` and `kernelMs`; the script's server never compresses
during a visit.

ADR-0102 (P6-14, the owner, 2026-10-23) took **UI-thread work off the
interaction paths**, measured with ADR-0100's `e2e/perf.spec.ts`. §1: the
autosave's thumbnail (`project/autosave.ts`, `createThumbnailer`) is taken in
idle time (`src/idle.ts`, `whenIdle`: `requestIdleCallback` with a 2 s
timeout, `setTimeout` 200 without), waits while `thumbnailReady` says no (a
recompute `computing`/`idle`, a pointer button down: `ProjectPage.tsx` tracks
`buttons` on the window), is skipped when `thumbnailKey` (the document, view,
projection, visual style) is identical to the last thumbnail's, and is taken
at once by `flush()`; the readback is `readRenderTargetPixelsAsync`
(`viewport/Viewport.tsx`, `thumbnailFromBox`). §2: `selection/highlight.ts`'s
`createHighlightMemo`/`highlightKeys` give `Bodies` one `BodyHighlight` per
body while its mesh, the items naming it and its colliding faces stay the
same; `selection/pick.ts`'s `warmPickIndex` builds the BVH one mesh per idle
callback when the model's bodies change (`useModelInput`); `viewport/
pointer.ts` (`attachPointerInput`) reports the pointer once per animation
frame and flushes a pending report on pointerdown, pointerup, pointercancel
and pointerleave. §3/§5: the React Compiler runs through plugin-react's
native `compiler` option (`oxc-transform-react` 0.145; the Babel plugin was
7× the build time); `Shell` does not subscribe to `session.hover` —
`DialogViewport` does and adds it to the sketches (`shell/hoverDrawings.ts`),
the ghosts (`ghostsFor`) and the view; `PlanePicker` has no `hover` (the view
derives it). §6: the open's largest JS of ours was ADR-0076's WebGL probe in
the view's first render; the home screen now runs it right after its first
paint (`afterPaint` in `src/idle.ts`, `home/HomeScreen.tsx`), B5's open
`appMax` 252–267 → 115–135 ms. §7: `e2e/perf.spec.ts` arms the edit's
round-trip observer once the Parameters field is visible (before, it also
timed opening the dialog, which failed B5's budget on CI). **Rules:** no thumbnail work on the edit path (never synchronous
after `projects.save`, never a synchronous pixel readback); picking at most
once per frame, with a flush before anything that acts on the hover (a press,
a release, a leave); a body's highlight object changes only when something
naming that body changes; `Shell` must not read `session.hover` (read it in
the leaf that shows it); a component that reads state through a method, a
getter, `getState()` or a module variable while drawing takes that state
through a hook (`useSyncExternalStore`: a key label in render comes from
`useKeysFor()`, never a bare `keysFor(id)`) or as props, or starts
with `'use no memo'` (the compiler memoises on props and would serve stale
output — it did for `NotificationHistory` and `JointDialog`); upgrading
`oxc-transform-react` or `@vitejs/plugin-react` re-runs §5's gate (build ≤
1.5×, app JS ≤ +5 %, check and the full e2e suite); `react()`'s `exclude`
keeps `packages/` and every `*Worker.ts`/`*worker.ts` entry out of the
compiler and Fast Refresh (only the app has React; the dev server's refresh
wrapper in worker code kills the kernel worker with `$RefreshReg$ is not
defined`, which no CI run sees: e2e uses production builds, so check
`pnpm dev` after touching the plugin's options); nothing that makes a
WebGL context runs in the view's first render when it can run earlier.
§8: the kernel starts on the home screen — `spawnKernel.ts`'s
`createKernelPool`/`prewarmProjectKernel` keep at most one spare project
kernel, which `home/HomeScreen.tsx` starts in `whenIdle` (after the WebGL
probe) together with a dynamic import of `../viewport/Viewport`; **Rules:**
only `spawnProjectKernel` hands out project kernels, at most one spare, and
the home screen is where it starts (`whenIdle`, never earlier — the probe
goes first); the spare's `onFatal` terminates and drops it only while it is
a spare, `prewarm()`'s `init()` rejection is swallowed (the client reports
it), a project's worker dies with its `Recomputer` (no reuse across
designs), and a direct link spawns cold; `e2e/kernel-prewarm.spec.ts` holds
one worker from home through a template open.
§9: each body mesh's bounds are worked out once — `viewport/meshBounds.ts` keeps `meshBox`
(`Box3.setFromArray`'s box) and `meshSize` (`data-bodies`' size text) in `WeakMap`s by the
mesh's `positions` array; `boundsOf` unions the kept boxes, `bodiesSummary` writes the kept size
(same numbers and text, bit for bit); not through it: `posedBox` (through a pose) and
`placeModel` (once per app-render picture). **Rules:** a walk over a mesh's nodes for its box or
size goes through `meshBox`/`meshSize`; **nothing writes into a `BodyMesh`'s `positions`** once
the mesh exists (moved or scaled nodes go into a new array; never transform a geometry built on
a mesh's array in place); `meshBox`'s box is shared, read it only; `meshBounds.test.ts`.
§10: a body that mounts again takes what it built from its mesh — `viewport/bodyBuilt.ts` keeps
`keptEdgeSegments` (shared edge array) and `paintAll` (the last whole face painting: key, states
copy, colours copy) in `WeakMap`s by the mesh; geometries stay per mount and are disposed on
unmount. **Rules:** keep only what is a pure function of the mesh (and of the key it is stored
with); never write a kept array (the colours are copied into a geometry, never handed out); no
geometry kept across mounts without an owner that disposes it; `bodyBuilt.test.ts`,
`Bodies.remount.test.tsx`.

ADR-0101 (P6-15, proposed 2026-10-23) adds **Render Picture with Blender** (desktop only).
`apps/desktop/src/main/blender.ts` is pure over an injected environment like `slicers.ts`:
`findBlender` (the `blender.path` preference wins; then PATH, Flatpak `org.blender.Blender`,
Snap, Steam, Windows `Blender Foundation` folders newest first, `/Applications/Blender.app`),
`blenderVersion` (**4.2 or newer**), `renderInBlender` (writes `model.obj`, `model.mtl`,
`job.json` and the bundled `render.py` under `<temp>/extrudo-render-<8 hex>`, a direct child of
temp, runs `blender -b --factory-startup -noaudio --python render.py [-f 1] -- job.json out.png`
(`-f 1` for Standard and High: a script-started render prints no progress in Blender 5.x, so the
script only builds the scene and Blender's own render follows, saving `out1.png`; Draft renders in
the script, keeping its EEVEE → Cycles fallback; a draft whose Blender crashed without the script's `EXTRUDO ERROR` line, the Windows crash handler's `Thread : …` lines included, runs once more with `"eevee": false` in job.json, so a machine without a usable GPU still gets its draft from Cycles), parses progress from stdout (its own `EXTRUDO
<phase>` lines, `Sample n/m`, `Finished`/`Saved:`), reads the PNG back, removes the folder; one
render at a time; Cancel kills the process). The automatic camera fits the model's box corners to
the frame along the home direction; every floor is far bigger than the frame reaches. `blenderService.ts` validates every job field before anything is written;
channels `extrudo:render:status`/`extrudo:render:start`/`extrudo:render:cancel`/`extrudo:render:progress`. **Rules:** the
scenes (`studio`, `table`, `workbench`, `outdoor`) and finishes (`matte`, `glossy`,
`translucent`, `resin`, `metal`, `wood`) are **built by `render.py` in Python**, no `.blend`
or texture files in the repository; the base colour is always the body's colour; the enums
are `packages/core/src/render.ts`'s (`RENDER_PRESETS`, `RENDER_FINISHES`, `RENDER_QUALITIES`)
and the schema, the dialog and main's validation all import them. The renderer builds the OBJ
itself with `@extrudo/io`'s `writeObj` (one `o` per body, MTL `Kd` from the colour,
millimetres, Z up; the script imports at `global_scale=0.001`) and never sees a path. The
settings are the document's optional `render` section (`RenderSettingsSchema`: `preset`,
`finishes` only for bodies changed from `matte`, `camera` `{kind: 'auto' | 'current'}` (default `current`) or
`{kind: 'view', id}`, `width`/`height` 256–8192, `quality`), written by the `render.set`
command only when they changed; the picture is never stored. `Platform.render?`
(`apps/web/src/platform/render.ts`) is absent on the web, where the `render` tile shows its
"needs the desktop app" hint like `slicer`.

ADR-0101, slice 3 (the UI, 2026-10-23): `apps/web/src/render/renderJob.ts` holds the pure
helpers (`currentRenderSettings`, `finishOf`, `withFinish`, `settingsChanged`, `jobCamera`,
`buildRenderJob`, `renderFileName`); `RenderDialog.tsx` is the dialog (`RenderForm` is its body,
tested in jsdom with Testing Library over a fake `BlenderRenderer`). **Rules:** (superseded by §6
below: the tool is ready and the dialog mounted everywhere) Render dispatches `setRenderSettings` only when `settingsChanged` (one undo step),
meshes every **shown** body at `RESOLUTIONS.medium`, builds the job with `writeObj` and hands it
to `platform.render.render`; closing is refused while meshing or rendering (Esc and overlay
included), Cancel stops it and unmounting the form cancels a running render. The picture is an
object URL revoked on Render again and on close; Save uses `files.download`. The Blender path
is the string preference `blender.path` (Settings › Desktop; empty means search). The blender.org
link goes through `platform.openLink`, so the desktop allow-list (`apps/desktop/src/main/links.ts`)
must contain `www.blender.org`.

ADR-0101 §6 (P6-16, slices 1–3, 2026-10-24): **the in-app renderer and the engine choice.** The
engine lives in `apps/web/src/render/app/`: `appRenderer.ts` (`createAppRenderer()`, a
`PictureRenderer` with `dispose()`; `makeRenderer`/`draw` injectable for tests), `scenes.ts`
(`placeModel` = `place_model`, `buildScene` with the four presets, `sweepGeometry`,
`bodyGeometry`), `finishes.ts` (`finishMaterial`, `woodTexture`, `worktopTexture`), `camera.ts`
(`fitDistance` = `fit_distance`, `viewToThreeCamera`). Types in `platform/render.ts`:
`PictureRenderer<Job>`, `BlenderRenderer extends PictureRenderer<RenderJob>`, `AppRenderJob`
(the export meshes, `ExportMesh`: no normals, so `bodyGeometry` creases them at 30°).
`renderJob.ts` adds `engineOf`, `withEngine`, `buildAppJob`. **Rules:** the Render Picture tile
is ready everywhere (`tools.ts` has no `comesWith`/`unavailable`; `AppShell` mounts the dialog
always with `appRender`, `render` only where `platform.render` exists). The "Render with" row
exists only with `render`; its Blender radio is enabled only when `status()` says `found`, and
`engineOf` picks Blender only when stored **and** found, else the app. `engine` is stored only
as `blender` (`withEngine(…, 'app')` removes the key, `settingsChanged` reads absent as `app`), so
a design that never chose stays unchanged; a stored `blender` is kept when the app renders it
elsewhere. Render's scene is code: **no texture or image files** (wood and worktop are
`CanvasTexture`s drawn at runtime; environments are `RoomEnvironment` through `PMREMGenerator`
and three's `Sky` baked to a cube map). The render scene is millimetres, **Z up only inside
it** (cameras get `up` (0, 0, 1); the Y-up environments are turned with
`environmentRotation`/`backgroundRotation`); `Object3D.DEFAULT_UP` and the viewport are never
touched. The engine draws on its **own hidden canvas** and `WebGLRenderer`, made on the first
render and freed by `dispose()` when `AppShell` unmounts; **every render disposes** its targets,
geometries, materials, textures, shadow maps and environment (`BuiltScene.dispose`). Draft =
one frame into a 4× MSAA HalfFloat target, then `OutputPass` (ACES, sRGB) into an 8-bit target
(three tone-maps only when drawing to the canvas), `readRenderTargetPixelsAsync`, flipped,
PNG via a 2D canvas. Sizes above `capabilities.maxTextureSize` are refused naming the limit;
a second render while one runs is refused. Numbers follow `render.py` (sizes ×s, light
positions, `fit_distance`); light watts × `WATTS_TO_THREE`. `pathTrace.ts` holds the trace loop and
its pure parts: `chooseTiles` (2×2 up to 1080p, 3×3 up to 4K, 4×4 above), `adaptTiles` (each axis
× √(ms / budget), at least +1, when a tile's GPU time goes over `FRAME_BUDGET_MS` = 40 ms, at most
16×16; changing tiles does not reset samples), `traceFraction` (`samples / target` onto 0.1–0.95),
and `tracePicture` (one `renderSample()` per frame until `samples >= target` or `cancelled()`,
reporting progress every frame, `frame`/`now`/`fence` injectable). **A tile's time is GPU time,
from a fence:** `renderSample()` only queues commands, so timing the call measures nothing;
`appRenderer.ts`'s `webglFence` (`fenceSync` + flush, polled with `clientWaitSync(…, 0)`) is placed
after each frame's batch of tiles, and the next batch waits until it passes. **Batches, not one tile
a frame:** a batch that passed by the next frame doubles (up to 64), one over the budget halves, and
only at one tile do the tiles grow; one tile a frame made Standard 7× slower on a fast GPU (137 s
against 20 s on a GTX 1050 Ti, 2026-10-24). Without it, tiles piled up into GPU work
that froze the desktop's cursor and made Electron's driver reset the context on integrated
graphics (owner, 2026-10-24). **Rules:** Standard and High path-trace the same scene with
`three-gpu-pathtracer` (`WebGLPathTracer`; MIT, in the allow-list and NOTICE) on the same hidden
`WebGLRenderer`: **one tracer per renderer**, made on the first traced render and freed in
`dispose()` (its deprecation warning prints once), `renderToCanvas = false`, then the tracer's
linear HDR target through the same `OutputPass` and read-back as Draft. Samples 128 (Standard) /
512 (High), 5 bounces, `transmissiveBounces = 10`, `filterGlossyFactor = 0.5`. `buildScene` takes a
`mode` (`raster`/`trace`): trace mode turns each script area light into a `RectAreaLight` at the
script's position with `size × s` and `watts × WATTS_TO_AREA`, looks it at the model, skips the
shadow maps, and keeps the outdoor sun a `DirectionalLight`; raster mode is unchanged. Both modes
bake the environment into a `WebGLCubeRenderTarget` (256, HalfFloat) with a `CubeCamera`
(`RoomEnvironment` or three's `Sky`): raster runs `PMREMGenerator.fromCubemap` (a PMREM texture is
not supported by the tracer), trace assigns the cube texture directly to `environment` (and to
`background` for the sky); rotations stay. The traced path sets `renderer.setPixelRatio(1)` and
`setSize(width, height, false)` before `setScene` (the tracer sizes its target from the drawing
buffer), and restores `setSize(1, 1, false)` in `finally`.
Slice 3: the guide page `docs/guide/rendering.md` (two engines, quality per engine, the size
refusal, the app-engine troubleshooting) and the tile's clip (`e2e/record-assets.spec.ts`, test
`'demo: render'`: opens the dialog, picks Wooden table and Draft, renders; the clip frames the
dialog's top, 400 × 250). Keep both in step with the engine's rules above.
Denoise: Standard and High only, **after** the output pass: `DenoiseMaterial` (a `FullScreenQuad`, `toneMapped = false`) reads the 8-bit `out` target (ACES + sRGB already applied, no colour space on either target, so nothing applies twice) into a second 8-bit target, which is what is read back; `DENOISE` in `pathTrace.ts` (sigma 5, kSigma 1, threshold 0.12, one set for both; the library's default 0.03 is below Standard's grain and leaves it). Draft never. Quad, material and target are disposed in the same `finally`. NOTICE credits glslSmartDeNoise.

ADR-0101 §6.5 (2026-10-24): **the workbench's cutting mat.** `apps/web/src/render/app/mat.ts`
(`matLayout`, `gridStep`, `matCanvas`, `cuttingMat`) and `render.py`'s `mat_layout`, `mat_material`,
`mat_numbers`, `cutting_mat`: the same layout in both engines, design millimetres. **Rules:** the grid
is on the design's coordinates (scene = design + placement offset), so a line runs through the
origin; the mat's top is z = 0 and the worktop sits `MAT_THICKNESS` (2 mm) lower; margin
max(15, 0.25 · size) snapped out to the step; step 10/50/100/500 mm by `MAT_MAX_CELLS` (60);
numbers every step up to 30 cells, else every major (5 · step), in the border along −y and +x
(the edges facing the automatic camera), text 0.38 · label or 0.5 · border, a real minus sign
(U+2212; Blender's built-in font has the glyph). Keep the two layouts and `MAT_COLORS` in step.
Blender: bpy only, no image files and no numpy (shader maths for the grid, FONT objects for the
numbers).

ADR-0101 §6.6 (2026-10-24): **a camera below the ground.** `scenes.ts`'s `cameraBelowGround(camera,
placement)` (`camera.position[2] + placement.offset.z < 0`; the automatic camera never) makes
`buildScene` drop the preset's ground meshes (disposed, not added) and the workbench's mat;
`render.py`'s `camera_below_ground` removes every non-light object the preset added (matched by
"added by the preset", never by name: a body may be called "Table"). Lights, environment and
background stay. `RenderDialog`'s `viewFromBelow(camera, ground)` shows the warning under Camera
(`data-render-below`) against the shell's `groundLevel` (the viewport's `bounds.box.min[2]`).
Also: `tracePicture` rejects when a frame throws (the renderer turns it into a message) instead of
leaving the bar at "Rendering… n %".

ADR-0105 (P6-17, the owner, 2026-10-24) makes **every kernel wait visible and a long recompute
determinate**. The `Recomputer` (`packages/kernel/src/recomputer.ts`) runs every worker call
except `recompute`/`preview` through one private `#wait(label, options, work)`: it lists
`{ id, label, since, quiet }` in `waits` (an external store, `get()` returning the same array
until one changes) while the promise runs and drops it when it settles either way. Each method
has a default label and a trailing `{ label?, quiet? }`; the `ModelExporter` interface
(`packages/kernel/src/model-export.ts`) carries it on `exportMeshes`/`exportStep`/`exportScad`.
The recompute turns the engine's `onFeature` into `ModelState.progress`
(`packages/core/src/stores.ts`, `setProgress`; `computing()` resets it, a result or failure
clears it): the active features (`activeFeatures` in `packages/core/src/timeline.ts`, shared with
the app's `activeFeatureCount`) are the steps, the reported feature's position is `done`,
throttled to one call per `requestAnimationFrame` (a 16 ms timer in Node).
`apps/web/src/viewport/progressRules.ts` adds `WAITING_AFTER_MS` (300) and the `waiting` mode
(a recompute's `preparing`/`updating` wins), plus `progressBar`; `ModelProgress.tsx` shows the
label, "and n more", the determinate bar and subscribes through `useKernelWaits`
(`useSyncExternalStore`); `shell/AppShell.tsx` sets `data-kernel-busy` (the busy cursor, rules in
`design-system/theme.css`), `shell/kernelText.ts` reads "computing 4/7" and the timeline chip of
the computed feature pulses. **Rules:** a new kernel call on the `Recomputer` goes through
`#wait` and gets a plain-words label; `{ quiet: true }` only where the caller's own panel already
shows the wait (Measure, the clearance check, the export dialog, the OpenSCAD list); progress is
throttled to a frame and never survives a result or a failure; the wait notice shows only after
300 ms, the recompute notice wins over it, and a quiet wait shows neither notice nor cursor; the
notice keeps `pointer-events: none` and `aria-live="polite"`. e2e:
`e2e/kernel-waits.spec.ts`.
**Its amendment (2026-11-19), the opening notice names the running feature:** the bar and
its line ("Rectangular Pattern1 · 5 of 9") show in `preparing` too once a feature is reported
(`showsBar`); core's `ModelProgress.since` is when the `Recomputer` first saw that feature (a
feature reported twice keeps its first time); from `SECONDS_FROM` (3 s) the line adds "· 13 s"
in both modes. **Rules:** the count is `FeatureSeconds` (`ModelProgress.tsx`), its own timer
waking once per change (`nextTickIn`) and redrawing only its span, mounted only while the bar
shows (no timer without a notice); a render reads no clock (the timer stores the time); the
count is `aria-hidden` so the polite live region never reads a second out; name and position
are separate spans, the line `max-w-64`, the name `min-w-0 truncate`, position and count never
shrink. e2e: `e2e/model-progress.spec.ts`'s last test.

ADR-0101 §6.2 (2026-10-24, later): **the trace loop runs on a frame or a timer.** `pathTrace.ts`'s
`nextFrame` runs the next step on the next animation frame or after `FRAME_FALLBACK_MS` (20 ms),
whichever comes first (once; the other is cancelled). A covered or off-screen window gets no
animation frames although `visibilityState` is "visible", so a frame-only loop crawled; timers keep
running there. A hidden tab throttles both, and the render nearly stops until the tab is shown
(the guide says so). Measured the same day: Standard 128/5 against 64/5, 64/3, 32/5 on a GTX
1050 Ti; time scales with samples, 3 bounces saves 5–18 %, and below 128 samples the grain is
above the denoise threshold (a sandy face), so Standard stays 128 samples, 5 bounces. On a
laptop's integrated Radeon, Standard is 29 s (wooden table) to 84 s (studio) at 1280×720.

ADR-0111 (the owner, 2026-10-25): **Cancel on a long update undoes the edits behind it.**
`packages/core/src/history.ts` (`UndoHistory.canRevertTo`/`revertTo`: undo or redo top-level steps
until a step is the latest; `undefined` is "before any step"), `packages/core/src/stores.ts`
(`DocumentState.canRevertTo`/`revertTo`, one `set`), `packages/kernel/src/recomputer.ts` (`#shown`:
the `lastStepId()` captured in `#send` when no transaction is open, moved only by a finished
recompute; `canRevertToShown`/`revertToShown`), `apps/web/src/viewport/progressRules.ts`
(`showsCancel`), `ModelProgress.tsx` (the `cancel` prop, `[data-model-cancel]`) and
`shell/AppShell.tsx` (the toast). **Rules:** Cancel never terminates the kernel worker and never
leaves the model out of step with the document: it changes the document, through the history; one
`revertTo` is one document change (one `set`), so one recompute follows; no Cancel while a design
first opens (`preparing`), for a kernel wait (`waiting`), or inside a transaction (sketch mode, a
feature dialog); no Escape shortcut (Escape must never undo edits; Ctrl+Z is Cancel during a long
update since ADR-0161); the notice stays
`pointer-events: none`, only the button takes the pointer. e2e: `e2e/kernel-cancel.spec.ts`.

ADR-0155 (the owner, 2026-11-19): **Stop while a design opens skips the running feature for
now.** `packages/kernel/src/recomputer.ts` (`stop`, `retry`, `isStopped`, the `stops` external
store `{ stopped, opening, stoppable, stopping }`, `#stopped` with `#stillStopped`,
`#stoppedSequence`, `#inFlight`, `#opening`/`#finishedDoc`), `recompute/types.ts`
(`RecomputeRequest.stopped`, `STOPPED_MESSAGE`; `ProgressListener` also hears `undefined` once
the walk is past its features), `recompute/engine.ts` (fails a stopped feature like a crashed
one, reports the end), `apps/web/src/viewport/progressRules.ts` (`showsStop`, `progressMode`'s
`opening`), `ModelProgress.tsx` (`StopButton`, `[data-model-stop]`, `useKernelStops`),
`shell/stopFeature.ts` (`stopAndTell`, the toast with Try again), `featureActions.ts`/
`FeatureMenu.tsx` (Try Again while stopped), `shell/AppShell.tsx` (wiring). **Rules:** Stop
replaces the worker through `KernelClient.restart` and never changes the document (no command,
no undo step, nothing saved or stored); only while opening (until a recompute finishes, and for
the recompute Try again or a Stop starts until the document changes): `showsStop` in
`preparing`, `showsCancel` in `updating`, never both; a stopped call is no crash (its sequence's
rejection is dropped, no budget, no `#crashed`), a real crash during Try again is one; `stop()`
does nothing unless a feature was reported by a call still with the kernel (`#current`, cleared
when that call settles via `#currentSequence`: a newer send doesn't end it, so Stop stays
offered), lets the worker's delivered messages land first and gives up when the feature
finished; it records the feature against the document as it is then (an edited one in its new
version; one no longer reached is not recorded, but the worker is still replaced); the toast
only tells of a stop still there; a stop applies while the marker reaches the feature and its
value key matches (since the amendment of 2026-11-23: a hash of the canonical JSON of the feature,
the features before it, the parameters and the settings, with the last matching objects as a fast
path that computes no key); a stop that doesn't match is left out, not forgotten, so undo, redo,
Cancel or rolling forward to the same values brings it back; a feature keeps up to
`MAX_STOPS_PER_FEATURE` (8) value keys, the oldest dropped first; only Try again (on a stop that
applies now; it forgets the current values' key, not the others) and `dispose` forget one; the
last objects that matched no key are kept (`miss`), so the same values hash once; `isStopped`,
`stops.stopped` and the toast read the applying stops (`#active`);
previews skip it too, its own dialog while the draft's inputs equal the stopped ones
(`sameValue`, `STOPPED_DRAFT_MESSAGE`);
when the focused button goes, the focus moves to the stopped feature's chip. Callers in flight
during the restart get the recycle's answer (list in the ADR). e2e: `e2e/open-stop.spec.ts`.
**Its amendment (2026-11-19), a feature that takes long and the model's last step:** after
`LONG_FEATURE_MS` (30 s) in one feature, counted from `ModelProgress.since`, the notice adds
`LONG_FEATURE_TEXT`; nothing happens by itself. (Stop was made filled then; **the amendment of
2026-11-23 withdrew that: Stop is quiet, in Cancel's style, in every state**; `[data-model-stop]`
says which Stop it is, `"open"`, `"update"`, `"cancel"` or `"edit"` (ADR-0161); the bar is `w-full min-w-40`; one chip message `STOPPED_MESSAGE`
"Stopped: this feature took too long. Try again to build it." and the own dialog's
`STOPPED_DRAFT_MESSAGE` "Stopped because it took too long, …", neither naming the opening;
`LONG_FEATURE_MS` is the kernel's constant, re-exported by `progressRules.ts`.)
Past the last feature the recomputer reports `building: true` and the line says `BUILDING_TEXT`
with the bar full, no Stop, in both notices. **Rules:** one timer (`useLongFeature`) and only
while Stop is offered; the sentence is plain text in the polite region (read once), the seconds
stay hidden; the threshold's comment keeps the margin against B9's thread (21.5 s on a slow
runner); `window.__extrudoLongFeatureMs` may only lower it (`longFeatureMs`), never set by the
app; a recompute with nothing computed reports no `building`.

ADR-0161 (the owner, 2026-11-23): **Stop during a long update after an edit.** Option 3 of the
plan, without Cancel replacing the worker. Files: `packages/kernel/src/recomputer.ts` (`stop()`'s
gate `#mayStop`: opening, or the running feature has run `longFeatureMs`, a `RecomputerOptions`
value with an injectable `now`; `stoppable` = a feature running and no Stop under way; an
update's Stop doesn't set `opening`), `apps/web/src/viewport/progressRules.ts`
(`showsStop(mode, { stoppable, long })`), `ModelProgress.tsx` (Stop before Cancel in one quiet
group, `stopLabel`, `run(during)`), `shell/stopFeature.ts` (the update toast),
`project/useRecompute.ts` (passes the notice's `longFeatureMs`). **Rules:** quick updates show
Cancel alone; once the running feature has run `LONG_FEATURE_MS`, counted from its start, the
update notice shows Stop before Cancel in the same quiet style with `LONG_FEATURE_TEXT`; an
update's Stop records the feature against the edited document, keeps the edit and the history,
and the rebuild keeps the update's notice (Cancel still applies); the toast says the change is
kept; the notice and `stop()` use the same time (the app passes it). **Stop while Cancel waits:**
`revertToShown` that changes the document while a feature runs sets `#cancel` (that call's
sequence and the reverted document); `StopState.cancelling` holds while that call is still with
the kernel and the document is unchanged since; the notice then shows `CANCELLING_TITLE`,
"Computing n features", `CANCELLING_TEXT` (`[data-cancelling-text]`), `[data-model-cancelling]`,
and Stop alone at once (`showsStop`'s `cancelling`, `[data-model-stop="cancel"]`, "Stop: end the
running feature now"), no Cancel, no bar; that Stop replaces the worker, records nothing (also
when long), leaves `opening` alone and has no toast (`stopAndTell` with `'cancel'`); Cancel itself
never replaces the worker; when Cancel had the focus, the waiting Stop takes it. **A superseded
call's long feature:** `StopState.since` (the running feature's start, also for a call an edit
superseded) and `superseded`; the notice counts the long rule from `progress.since ?? stops.since`,
so after an edit the sentence and Stop stay (no bar; `[data-model-stop="edit"]`, "Stop: end the
running feature now"); that Stop records nothing (`stop()`: not opening and `#currentSequence !==
#sequence`) and has no toast. **Ctrl+Z:** `shell/undoRouting.ts`'s `undoRoute` decides for the key
and the top bar's Undo only (`AppShell`'s `undoKey`, `commandShortcuts(commands, { undo })`):
Cancel while the notice offers it (`cancel.notice`) and `Recomputer.revertToShownUndoes()` (the
shown step is on the undo stack; after an undo whose update runs long, Cancel would redo, so it
stays an undo); nothing while Cancel waits; the plain undo otherwise and always while a dialog,
sketch or transaction is open. The `undo` command (search, marking menu, agent) is the plain
undo. Ctrl+Z as Cancel undoes every step since the shown model. Try again shows as opening
("Preparing…"): Stop from the start, and Cancel would have nothing to undo. An update's Stop
rebuilds every other feature in the new worker. e2e: `e2e/update-stop.spec.ts`.

ADR-0112 (the owner, 2026-10-28): **distance dimensions to a circle's or an arc's edge.**
`packages/core/src/sketch/schema.ts` (`distance` takes a circle or an arc as `a`/`b` with a
second entity; `sideA`/`sideB: 'near' | 'far'`, only on a round; a round with a line may be
horizontal or vertical, a point or line with a line stays aligned), `core/src/sketch/dimensions.ts`
(`roundEdgePoint`, `lineMeet`, `roundEnds` inside `distanceEnds`: ends in `a`, `b` order; an arc
counts as its whole circle), `packages/sketch/src/solver/mapping.ts` (`roundDistancePrims`),
`solver.ts` (`setValues` resets a dimension's helper points; `equationCount` leaves them out of the
redundancy count), `apps/web/src/sketch/tools/dimension.ts` (a round first waits for a second pick;
`Pick.at`, `roundDistance`, `sideOf`), the API's `DistanceOptions` and emitter. **Rules:**
`measureDimension` and the solver mapping agree for every pair, side and orientation (test the solved
value against `measureDimension`); planegcs's `p2cdistance`/`c2ldistance`/`c2cdistance` only for
aligned near edges and only while their equation is our measurement (c2l: center at least `r` from
the line; c2c: circles apart); otherwise solver-only helper points `<id>#qa`/`#qb`/`#m` (never
entities, so never in `uses`, `free` or the solution); a horizontal or vertical helper is the
quadrant point on a fixed side (`difference` = the round's `radius`), an aligned one starts on the
stored side and relies on `gradual.ts`'s bounded steps; the tool's side is the clicked half (facing
the other entity's reference point → `near`, left out of the stored dimension); after a round first,
body edges stay free for the diameter's label, while datum axes and model points are taken as the second pick (a click on an axis is its distance, not the diameter's label). e2e:
`e2e/sketch-dimensions.spec.ts` (the last test).

ADR-0113 (the owner, 2026-10-28): **Imperial units** (P6-18). `packages/core/src/expr/spell-unit.ts`
(`isBareNumber`: literals and arithmetic of literals, no unit, no parameter; `spellOutUnit`: `10` →
`10 mm`, `10 / 2` → `(10 / 2) * 1 mm`), `document-commands.ts` (`updateSettings`'s `keepLengths`),
`apps/web/src/shell/BrowserPanel.tsx` (`DocumentSettings`: the `Units` and `Precision` selects,
`[data-setting]`), `apps/web/src/home/HomeScreen.tsx` (the New design card's unit select, preference
`newDesignUnits`; every blank new design reads it through `newDesignUnits`/`createBlankProject` in
`apps/web/src/project/actions.ts`, the Home tab's New Design tile included; the tutorial stays mm), and
`packages/cli/src/cli.ts` (`info`'s text shows parameter values in the document unit, `--json` keeps mm
and degrees). **Rules:** a unit change goes through `document.settings` and never resizes the
model: the command spells the **old** unit out on every plain length number first (user parameters of
unit `length` and their slider `min`/`max`/`step`, configuration values of those parameters, feature
`expr` inputs of unit `length`, non-angle sketch dimensions; angles and unitless numbers untouched), in
the same undo step; the same unit again or precision alone rewrites nothing; tests that want an inch
document set `settings.units` directly instead of dispatching the command. S2 (inch grid: levels
1/16 … 1 in, 6 in, 1 ft, 10 ft; metric designs unchanged; the shader takes both spacings) and S3
(parser: `3/8 in`, `1 1/2"`, `5' 6"` as one number, no change to `10 / 2`; `settings.fractions`
optional, display denominator `2^(precision + 2)` capped at 64, inch designs only) follow the ADR's
§2 and §3. Tools never write a literal `mm` into a design: a dialog field's mm `default` goes through `features/default-unit.ts` (`defaultInUnit`: an inch table, 10 mm → 3/8 in; cm and m exact) in `defaultValues(spec, unit)`, and a length a tool computes (a clicked point, a face centre, a canvas width) through core's `lengthExpr(mm, unit)`. S2 is in: `apps/web/src/viewport/grid.ts` (`gridLevels` with `METRIC_LEVELS`/`INCH_LEVELS`,
`gridStep`'s unit), the viewport store's `lengthUnit` (`AppShell` sets it from `doc.settings.units`;
`sketch/tools/host.ts` passes it to `gridStep`; not a preference) and `GridPlane.tsx`'s `uLevels`
uniform table with the per-fragment scan. e2e: `e2e/document-units.spec.ts`, `e2e/inch-grid.spec.ts`. S3 (done 2026-10-28) is in `packages/core/src/expr/parser.ts` (fractions, mixed numbers,
the `'`/`"` marks via `UNIT_ALIASES`, feet-inches), `packages/core/src/expr/format.ts`
(`formatQuantity`/`formatLength` fractions, `fractionDenominator`), `packages/core/src/schema.ts`
(`settings.fractions`), `apps/web/src/shell/BrowserPanel.tsx` (the `Fractions` row and the
fraction Precision labels) and renders through `formatQuantity`; e2e: `e2e/inch-fractions.spec.ts`.

ADR-0114 (the owner, 2026-10-30): **3D mice over WebHID** (P6-20). `apps/web/src/viewport/spaceMouse.ts`
(`readReport`: report 1 translation, 12 bytes with rotation on newer models; 2 rotation; 3 buttons;
`spaceMotion`: device x right / y towards the user / z down, object mode, twist = world-Z orbit;
`createSpaceMouse(hid, frame)` and the app's `spaceMouse`), `useSpaceMouse` in `viewport/Viewport.tsx`
(left button `home()`, right `fit()`), Settings' `SpaceMouseRows` (Connect…, the speed slider,
`[data-space-mouse]`, `[data-space-mouse-speed]`), `apps/desktop/src/main/permissions.ts`
(`isSpaceMouse`) and its use in `main/index.ts` (`select-hid-device`, `setDevicePermissionHandler`). **Rules:** motion is applied per
animation frame from the last report, never per report, with `dt` capped; the input is reset on window
blur and on disconnect; camera changes go through `setView` like a mouse drag (view state, never a
command); the speed is the display preference `viewport.spaceMouseSpeed` (a log-scale slider, 0.25…4,
a multiplier, not an `<ExpressionInput>`); no cross-origin SDK; the desktop grants HID only to `isSpaceMouse` devices, and
the web filter (`SPACE_MOUSE_FILTERS`) and `isSpaceMouse` ask for the same devices: change both together.
**Amendment 2026-10-31** (3DxWare's wheel turns, gamepads): `createSpaceMouse(hid, env)` takes `{frame, now,
gamepads, interval}`; `recentlyMoving(now?)` is true while the cap moves and `WHEEL_QUIET_MS` (150 ms)
after, stamped on every moving frame and on the reading that brings the cap to rest; the viewport's
`onWheel` returns after `preventDefault` while it is true (the vendor driver turns cap motion into wheel
turns, so a wheel turn while the cap moves is never the user's). `padKind` / `padName` / `readPad` /
`choosePad` read the 3D mouse the browser lists as a gamepad (polled every 50 ms at rest, then per frame);
**an open HID device wins** over the gamepad (never both); `supported` = WebHID or gamepads, `connectable`
= WebHID (Settings shows Connect… only then, `[data-space-mouse="waiting"]` otherwise).
**Amendment 2026-11-01:** env gains `target` (where `blur` and `wheel` are listened for; the window by
default, none in Node). `recentlyMoving()` polls the gamepad first unless a frame is pending. The wheel
guard is one capture-phase, non-passive `wheel` listener on the window (`preventDefault` +
`stopPropagation` while `recentlyMoving()`), not the viewport's `onWheel`: keep it app-wide (the driver's
turns go to whatever is under the pointer). **A HID device wins only after its first report** (the `live`
set; the input resets to `IDLE` then); an open but silent device leaves the gamepad in charge, and
`devices()` names one device once.

ADR-0115 (the owner, 2026-10-30): **Other CAD files through a bundled cadmpeg** (P6-19).
`apps/desktop/cadmpeg.json` (the pin: version, repository, per-target archive name and SHA-256 from the
release's `sha256.sum`), `apps/desktop/scripts/fetch-cadmpeg.mjs` (+ `fetch-cadmpeg.test.mjs`;
`--target`, `--pin`, `--force`; `.version` and `.source` mark a finished fetch),
`apps/desktop/vendor/cadmpeg/` (gitignored), `electron-builder.yml`'s `extraResources`, the `cadmpeg`
and `package*` scripts in `apps/desktop/package.json`, `.github/workflows/desktop.yml` ("Fetch
cadmpeg"; the mac verify step's `codesign` and `--version` of the bundled binary, "Check the
AppImage's cadmpeg", both Windows smoke steps), `NOTICE` §4, `docs/desktop.md` ("Other CAD files").
**Rules:** the binary comes only through `fetch-cadmpeg.mjs`, and only after the archive's SHA-256
matched `cadmpeg.json` (no flag skips the check; a mismatch leaves no binary); `vendor/` is never
committed; the packaged path is `resources/cadmpeg/cadmpeg[.exe]` with its `LICENSE` beside it; every
`package*` script and the desktop workflow's package jobs fetch before building, and the workflow
fails unless the packaged binary prints the pinned version; updating cadmpeg is the release
checklist's step (version and the five hashes, nothing else); the formats are named by extension only
(`.sldprt .ipt .iam .catpart .sat .smt .smb .sab .igs .iges .pvz`), never by vendor or product. **FreeCAD's
`.fcstd` left the route on 2026-11-11** (ADR-0115's amendment): ADR-0144's own importer reads it; never add it back to
`CAD_CONVERT_EXTENSIONS`.
Main looks the binary up in this order: the preference `cadmpeg.path` → `process.resourcesPath/cadmpeg/`
→ the dev checkout's `apps/desktop/vendor/cadmpeg/` → `PATH`. A conversion runs without a shell in
`<temp>/extrudo-cadmpeg/<uuid>/` (mode 0700, removed afterwards), 120 s timeout, stdout/stderr capped
at 64 KiB, input and output at most 100 MiB, no `--allow-errors`; the design stores only the STEP (no
schema change).
S2 (the import flow): `apps/web/src/platform/cad.ts` (a leaf: `CAD_CONVERT_EXTENSIONS`/`_ACCEPT`,
`isConvertibleCad`, `stepNameFor`, `CadFile`, `CadConvertResult`, `ConvertCad`, `CadmpegStatus`;
exported as `@extrudo/web/platform/cad`), `Platform.convertCad?`, `features/import.ts`
(`importAccept`, `importRefused`, `pickImportFile`'s `convertCad`), `project/actions.ts`
(`importAnyFile`), `AppShell.tsx` (passes `platform.convertCad`), `apps/desktop/src/main/cadmpeg.ts`
(pure over `CadmpegEnv`: `findCadmpeg`, `cadmpegStatus`, `safeInputName`, `stepHasSolid`,
`noSolidMessage`, `convertWithCadmpeg`,
`cleanupCadmpegFiles`, `nodeCadmpegEnv`; reuses `blender.ts`'s `wrap`), `cadmpegService.ts`
(`isCadFile`, `cadmpegOverride`), the `cadStatus`/`cadConvert` channels (`extrudo:cad:*`) in
`shared/ipc.ts`, `shared/bridge.ts` and `main/ipc.ts` (through `guarded`), `main/index.ts` (the dev
vendor folder is `out/main/../../vendor/cadmpeg`; `cad.cleanup()` on `will-quit`),
`renderer/platform.ts`'s `desktopCad`. **Rules:** the conversion happens inside `pickImportFile`
after the f3d branch and before `modelKind`, so everything after it is the STEP path and the design
holds only the STEP (`<base>.step`, `model/step`, the STEP's hash); the seam is optional and the web
leaves it undefined (its picker doesn't offer the formats and its refusal points at the desktop
app; `importAnyFile` counts a convertible file as a model only where the seam exists); main
validates the payload (`isCadFile`, else throw) and checks the extension and the input size itself;
the file name is sanitised (`safeInputName`: `[A-Za-z0-9._-]`, no leading `-`/`.`) before it
touches the disk, the parent `extrudo-cadmpeg/` and each job directory must be plain directories
owned by the user; the converter's message is the last non-empty stderr line (capped at 300
characters). Exit 0 counts only with a STEP that holds a solid (`stepHasSolid`: `MANIFOLD_SOLID_BREP`,
`BREP_WITH_VOIDS` or `FACETED_BREP`); without one the answer is `noSolidMessage` (the geometry couldn't
be read, export STEP from the program it was made in), never the kernel's "surfaces" (amendment
2026-11-04: cadmpeg exits 0 with an empty STEP or an open shell when it can't read a part's B-rep).
With a solid, the `SHELL_BASED_SURFACE_MODEL`s beside it are pieces the import leaves out
(amendment 2026-11-05): `stepSurfaceModels` counts them into the result's `leftOut` (absent when 0),
and `pickImportFile`'s notice is `convertedMessage(name, leftOut)`, which says they were left out
and to export STEP from the program it was made in; the import still goes on.

ADR-0116 (the owner, 2026-11-01): **Live widgets and drawn figures in the docs** (P6-22;
amends ADR-0080's "only raw HTML is `<video>`, no script" and ADR-0057's policy use). Files:
`apps/site/src/docs.ts` (the `widget` block, `.figure.svg` inlining, heading ids),
`apps/site/src/widgets/` (`index.ts` the fixed list, `enhance.ts` the scripts by the same
names, `svg.ts`/`controls.ts` the shared markup; per widget `<name>-model.ts` pure, the
renderer, `<name>.ts` `enhance`), `apps/site/src/docs-widgets.ts` (the one entry, emitted by
`docs-plugin.ts` as a chunk only when a page has a widget), `apps/site/src/figure-svg.ts` (the
strict parser and allow-list: XML declaration and comments dropped, the five XML entities,
no DOCTYPE/CDATA/PI; a figure must be a paragraph of its own),
`apps/site/src/docs.css` (the `sk-*` classes), `apps/web/src/shell/docsLinks.ts`,
`apps/web/src/shell/helpTarget.ts` (the remembered target and `anchorFor`;
`sketch/mode.ts` clears it as a sketch opens or closes, `sketch/panels.tsx`
sets it from the palette's rows),
`apps/web/src/shell/docsAnchors.json`, `apps/desktop/src/main/docs.ts`. Rules: a page names
a widget only with a fenced block ```` ```widget <name> ```` (body = caption); an unknown name
fails the build; the build writes the starting state into the page (controls `disabled`,
caption a `<figcaption>`), so a widget is a still picture without JavaScript; a page with a
widget holds exactly one `<script type="module">`, the hashed `docs-widgets` asset, and a
page without one holds none; never an inline script, a handler, a `style` attribute or
`<style>`, a `javascript:` URL; widgets are scripted scenes, never the solver, WASM or an
internal package; keyboard for every control (`role="slider"` handles, real checkboxes),
`role="group"` + `aria-label` on the stage SVG (not `img`: it holds focusable handles), results in an `aria-live="polite"` line, nothing
moves by itself under reduced motion. A relative image named `*.figure.svg` is inlined, not
`<img>`, through an element/attribute allow-list (ADR §2; `fill`/`stroke` only `none` or
`currentColor`, `href` only `#id`, ids prefixed with the file's stem) and coloured only by the
`sk-*` classes, which widgets share; a new colour is a new class for both themes. Every `h2`/
`h3` gets an id (lower case, non-`a-z0-9` runs → `-`, repeats `-2`). `DocsPage` has
`{ guide, anchor? }` (`[a-z0-9-]+`); one remembered help target (tiles `{ tool }`, palette rows
`{ guide: 'sketching', anchor }`), F1 falls back to the sketching page while a sketch is open,
opening or closing a sketch clears it, **Help for This Tool** reads only a tool target; every
anchor in `docsAnchors.json` must exist in the built page (site test); the desktop's
`DOCS_PATH` accepts `/<guide>/` and `#<anchor>`. Tool pages stay generated: hand text between
the `<!-- notes -->` markers (Step by step, Options, What it keeps, Messages; messages quoted
from the app). **Amendment 1 (2026-11-04):** every tool of the Sketch tab's ▾ menus but Import
Drawing has a clip (docs pages only: a menu item has no tooltip); `menuScene` in
`record-assets.spec.ts` starts the tool from its menu before the clip, so no menu is in it;
`demos.test.ts` checks the menus and holds all clips under 6 MB.

ADR-0125 (issue #171, 2026-11-03): **project a sketch into another, and auto-project sketches.**
Files: `packages/core/src/sketch/projection.ts` (`PROJECTABLE.project`, `REFUSED.project`,
`ProjectedCurve.construction`), `sketch/schema.ts` (`PROJECTABLE`, `POINT_SOURCES`, the `project`
message), `packages/kernel/src/features/sketch.ts` (`SketchOutputData.construction`/`loose`,
`SOURCE_NOUN`, `projectSketchEntity`, `projectWholeSketch`),
`packages/kernel/src/features/projection.ts` (`projectSketchCurve`, exported `conicEdge`),
`packages/kernel/src/recompute/engine.ts` (`featureDependencies` now walks a sketch's projection
refs too, so an earlier source is computed first), `apps/web/src/sketch/project.ts` (the
`sketchEntity` pick and the `feature` row), `apps/web/src/sketch/autoProject.ts` (`sketchSnapAt`),
`apps/web/src/viewport/store.ts` (`autoProjectSketches`), the palette (`sketch/panels.tsx`),
`apps/web/src/shell/AppMenu.tsx`, `e2e/project.spec.ts`, `e2e/auto-project.spec.ts`. **Rules:** a
projection's `ref` may be kind `sketchEntity` (`<sketch>/<entity>`: one curve or point) or
`feature` (a sketch feature id: the whole sketch), in `project` mode only; the schema's
`sketchIssues` accepts the two kinds (a point is allowed for a `sketchEntity`/`feature`). The
kernel reads the source from `ctx.output(<sketch>).data` (the `pieceOf` pattern); a missing
source or entity is a `LostReferenceError` ("Lost a projected sketch curve/sketch"). A curve
projects by `projectSketchCurve` (a line, arc/circle and ellipse as a conic about the source
normal through `conicEdge`, splines and conics through the source polyline's `projectPolyline`),
key `curve` (or `curve:<n>` in pieces), a point key `point`, a whole sketch keyed by entity id
(`<id>:<n>` in pieces) plus its loose points. `SketchOutputData.construction`/`loose` list the
source's construction curves and the points no curve uses; a `ProjectedCurve` from a construction
source carries `construction: true` and `projectionSync`'s `addCurve` keeps it construction (as it
does a datum's line). Only a sketch **earlier in the timeline** is offered: the Project tool
refuses a later one ("Only a sketch earlier in the timeline can be projected.") and a text ("Text
can't be projected: project its sketch's curves instead."); a sketch's browser row projects the
whole sketch. Auto-project gets a second preference `viewport.autoProjectSketches` (on by
default): while a tool runs, curves and points of the earlier, shown sketches are `ModelSnap`s
(`sketchCurve`, `sketchPoint`) whose point is the nearest point of the curve's display polyline
carried into the open sketch; the nearer of a body snap and a sketch snap to the cursor wins (a
tie to the body), the rest is ADR-0074's path: `Snap.modelKind` carries the
sketch kind so `place`'s `ModelAttachment.kind` is `sketchPoint`/`sketchCurve`,
and the host resolves through `projectionCurve(projection, kind)` (the kernel
key is `point`/`curve`, not the kind). The palette's "View & project" becomes "View" and
"Auto-project" (a Bodies | Sketches row and the Face outline switch); the app menu's toggle is
"Auto-project sketch curves". Intersect and the f3d importer are unchanged. **Amendment 1**
(2026-11-04): while a drawing tool runs (`sketchInput.modelSnap`) and `autoProjectSketches` is on,
`carriedSegments` (`viewport/sketchGeometry.ts`) flattens the earlier sketches' curves onto the
open sketch's plane and `CarriedCurves` (`viewport/Sketches.tsx`) draws them thin, dashed and
faint (no text, no segment already in the plane; `data-carried-curves` is the segment count);
`sketchSnapAt` also offers an earlier entity whose carried copy lies within the snap tolerance of
the cursor, so the faint copy is what the pointer snaps to.

ADR-0126 (the owner, 2026-11-03; S1 2026-11-03): **Annotations** (P6-23), numbered notes
pinned to geometry, a point or a sketch. **Model:** `doc.annotations[]` (`Annotation`: `id`,
`number`, `text` 1–2000, `anchor`, `offset?`, `hidden?: true`, `done?: true`) and
`doc.annotationCounter` (`packages/core/src/schema.ts`; `AnnotationIdSchema` in `ids.ts`);
`AnnotationAnchor` is `model` (`ref` of `ANNOTATION_REF_KINDS`, never `index:`, plus world
`at`), `free` (world `at`) or `sketch` (`sketch` feature, sketch-mm `at`, `entity?`: then `at`
is the offset from `annotationEntityPoint`). **Commands** (`core/src/annotations.ts`):
`addAnnotation` (number = counter + 1, or a given `number` past it; the counter moves in the
same recipe), `updateAnnotation`, `moveAnnotation`, `removeAnnotation` (drops the key when
empty, keeps the counter). Cascades: `removeFeature` of a sketch removes its `sketch` notes;
`removeFromSketch`, `modifySketch`'s removals, `removeProjection` and `syncProjections` call
`detachAnnotationEntities` **before** deleting entities; `remintAnnotations` (`remint.ts`);
`restoreVersion` copies components, joints and annotations and never lowers the counter;
`raiseAnnotationCounter` only raises it (`emitScript` writes `design.annotationCounter(n)`).
The truncated documents a script and a plugin command see drop `annotations` and
`annotationCounter` (like `groups`).
**Kernel:** `RecomputeEngine`'s annotation pass after the joint pass (`#annotation`,
`annotations/resolve.ts`), `model` anchors only, in no cache key; `AnnotationReport`
(a note whose resolution throws is `detached`, never a failed recompute;
`core/src/stores.ts`: `status` ok/moved/detached, `at`, `normal` of a flat face or plane,
`resolved { ref with fingerprint, body? }`) on `RecomputeResult.annotations` and
`ModelState.annotations`; `resolveAnnotation` on the engine, service, worker API, browser
client and `Recomputer`, and `AgentHost.resolveAnnotation`. **Agents** (`apps/web/src/agent/`):
`list_annotations`, `add_annotation`, `edit_annotation`, `remove_annotation`; `get_design`'s
`annotations`. **API:** `d.annotate(text, anchor, options)` → `AnnotationHandle`,
`d.annotations()`, `d.annotation(n)`; ID prefix `n`; `emitScript` writes them (whole design).
**CLI:** `info` lists them. Rules a change must keep: **a number is never given twice** (only
`addAnnotation` moves the counter, upward; nothing lowers it); annotations are **in no feature's
cache key** and the recompute never reads them for geometry; **a `model` anchor's ref is a
persistent name with the kernel's fingerprint** whenever the app or an agent makes it (the
agent tools resolve the name with `resolveAnnotation` first and refuse an unresolved one with
its input path before any change); every agent change is one `Agent: …` step through
`change()`; a sketch entity's removal clears `entity` while the entity still exists; scripts
refuse `annotate`, `annotation` and `annotations`. The sketch glyph and label right-click menu
is `sketch/tools/glyphMenu.tsx` (`useGlyphMenu`), renamed from `annotationMenu.tsx` so
"annotation" means only these notes. S2–S4 (the overlay, the Annotate tool, sketch mode,
polish) are open.
**S2 (the 3D view, 2026-11-04):** `apps/web/src/annotations/` — `AnnotationsOverlay.tsx` (a
child of the viewport next to `MeasureOverlay`, z-[4], model mode only), `anchor.ts`
(`fingerprintedAnchor`, the one path that stores a new anchor's ref with the kernel's
fingerprint, used by the tool and the agent tools; `placeAnnotations`, the world point per
note), `layout.ts` (`calloutBox`, `boxOffset`, `leaderEnd`), `tool.ts` (`ANNOTATE_TOOL`,
`createAnnotateSelect`), `ui.ts` (the editing note or the tool's draft: view state), `actions.ts`
(the browser rows). Rules a change must keep: **positions follow the camera imperatively** (a
`viewport.subscribe` writing `style.transform`, never a React render per frame); **the ghost
check runs after the camera settles (150 ms) and after a recompute** (the view sets
`ViewportState.occluded`, `pick.ts`'s `occludedPoints`, anew per scene), never per frame; a
selected, hovered (view or browser row) or edited note is always full; **`offset` runs from the
anchor to the callout's bottom-left corner** (a default one mirrors to fit, a dragged one stays);
**the tool adds nothing until the text is committed** (a draft in `ui.ts`; Esc or an empty text
leaves no step); `SelectionItem.kind` `'annotation'` (`PICKED`, `NOUNS`, `itemLabel` with
`LabelContext.annotation`, `pruneAnnotations` on document changes); Delete on a selection of only
notes is `removeAnnotation`; `ModelSelect.onClick`'s third argument is the click's world point
(the hit's depth, else the grid plane z = 0). **A new `ViewportSettings` key goes in four places**
(the interface, `DEFAULT_SETTINGS`, both lists of the persisting subscribe) and in the settings
inventory: `annotations` (the folder's eye, App menu › Toggles, `toggleAnnotations`),
`annotationsBehind` (`ghost|show`), `annotationText` (`always|numbers`).
**S3 (sketch mode, 2026-11-04):** the overlay also runs in an open sketch (`openSketch` prop:
the open sketch's id and the tool host's plane); `placeAnnotations(doc, reports, sketches, open)`
draws the open sketch's notes through that frame shown or not, **from the document**, which is
the live source during a drag (as `DimensionLabels` reads it), so an entity note follows its
point before the drag ends. `createSketchAnnotateInput` (`annotations/tool.ts`) is the
`SketchInput` while Annotate runs in a sketch: `pickEntity` (`@extrudo/sketch/inference`, points
first, projected curves too) gives `entity` and `at` as the offset from `annotationEntityPoint`;
it shares `mayStartDraft` and the draft/editor with the 3D tool. Rules: **constraint glyphs and
dimension labels are not interactive while Annotate runs** (a corner's coincident glyph would
take the click); Delete in a sketch with notes and sketch items selected is **one transaction**
(`removeAnnotation` then `deleteSelection`, "Delete annotation(s) and sketch geometry"); the
palette's Notes switch is `ViewportSettings.annotations`; the tool sits in the Sketch tab's
Inspect group, `N` in both modes.
**S4 (polish, 2026-11-04):** **re-anchoring by the dot** (`annotations/reanchor.ts`
`createReanchor`) goes through the tool's own picks and anchor builders (`ViewportState.pickAt`,
set by the view's `useModelInput` with the same pick context; `modelAnchorFor`,
`sketchAnchorFor` in `tool.ts`) — never a second path; the drop is one transaction
("Move annotation #n": `moveAnnotation` + an `offset` that keeps the box where it was); only
a selected note's dot drags; a drop off the view cancels, and every way a drag can end
(`pointercancel`, lost capture, unmount) removes its Esc listener. **The
screenshot's badges** (`screenshot { annotations }`, `SnapshotOptions.marks`,
`annotations/marks.ts`) are projected through **the snapshot's own camera** in
`thumbnailFromBox`, after the picture is read back, so `view`/`bodies` framing holds; hidden
notes are left out, the global eye doesn't apply, no ghosting, no text. The detached line is
`AnnotationHint` in the status bar. "Delete all done" is one transaction. The example
`fixtures/benchmarks/annotated-plate.extrudo` is written by `packages/cli/src/
example-annotations.test.ts` (`WRITE_FIXTURES=1`, deterministic UUID-shaped IDs, the kernel's
fingerprints). S3 review: the browser rows and Look At place notes with the open sketch
(`placedNow`); the ghost check is keyed on what hides things (bodies, clip, pose, style) and
runs debounced, never per drag step.
Owner review: the callout is one card, a number tab (`Tab`, `data-annotation-badge`) on the
left of the text body; with no text shown the tab alone, rounded all round; digits trimmed to
cap height (`text-box`). A note behind the part keeps a dotted leader to a hollow dot; the
editor is the body itself, one line growing (`field-sizing: content`).

ADR-0127 (the owner, 2026-11-05): **the recent-actions log**, a ring buffer of the last 500
events for bugs where nothing throws. Files: `packages/core/src/history.ts` (`HistoryEvent`;
`record`/`commit` return the step id, `labelOf`, `undoStepId`, `redoStepId`,
`transactionLabel`), `stores.ts` (`DocumentState.subscribeHistory`),
`apps/web/src/shell/actionLog.ts` (`createActionLog`, `actionLog`, `historyEntry`,
`redactLabel`, `watchActions`, `actionLines`, `persistsActions`), `shell/startActionLog.ts`,
`platform/actionLogStorage.ts`, `sketch/tools/host.ts` (`clickPicks`, `logClick`,
`writePending`'s `what`), `SketchOverlay.tsx`, `bugReport.ts` (`IssueFields.actions`,
`consoleText`), `BugReportDialog.tsx`, `recomputeErrors.ts` (`failed`). **Rules:** core only
emits (`subscribeHistory` after each history change, with the command's type and label and
the step made or joined; a listener that throws is ignored; no DOM, no buffer in core); the
buffer stays pure and tested (`actionLog.test.ts`). **Privacy is ADR-0092's**: command types,
labels through `redactLabel` (add a label prefix that carries a user's name to
`NAMED_LABELS`), step/feature ids, tool ids, entity types and pick kinds — never values,
expressions, feature or design names, paths, coordinates or document content; errors are
logged by feature id and type or error name, the message stays in the report's error list.
Clicks are logged once per click (`Click (<tool>): …`, what `pick`/`pickModel` returned
during it), never pointer moves or hovers. A silent no-op gets one `actionLog.warn('sketch',
…)` where it happens (an empty commit, a dropped pending, an unanchored dimension preview),
not a sweep. A repeat of the newest entry is counted (`repeat`, by `key` for a drag's
steps). **Releases (`stable`) keep it in memory only; edge and dev persist** it under the
localStorage key `extrudo.recentActions` (never `Preferences`; listed in the settings inventory's `NOT_IN_SETTINGS`), newest 500, one write per
500 ms burst, flushed on `pagehide`; `startActionLog()` runs first in both entries. Report a
Bug's **"Include recent actions"** is off by default (home screen too); `issueUrl` **cuts the
actions first**, oldest whole lines, before `console`, `steps`, `what`; "Copy report" has
them all. The read-only handle is `window.__extrudoRecentActions()` (the report's lines); a
desktop MCP tool for it is deferred.

ADR-0129 (the owner, 2026-11-06): **`midpointOnLine` `{ a, b }`**, line `a`'s middle on line
`b` taken as endless (an axis's projected line, a body edge, another sketch line). Files:
`packages/core/src/sketch/schema.ts` (the type, `CONSTRAINT_LABELS`, the kind check),
`packages/sketch/src/solver/mapping.ts` (planegcs `midpoint_on_line_ll`, `l1` = `a`),
`apps/web/src/sketch/tools/constrain.ts` (the Midpoint rule, `Pick.datum`,
`ConstraintTool.#refusesDatum`), `tools/glyphs.ts`, `packages/sketch/src/modify/split.ts`,
`corner.ts`, `packages/api/src/sketch.ts` (`midpointOnLine`), `api/src/emit/sketch.ts`.
**Rules:** a separate type, never `midpoint` with a line in `point` (code reads
`midpoint.point` as a point). The Midpoint tool makes it from a sketch line then a line or
an axis, or an axis then a sketch line; the axis is always `b`. Midpoint refuses an axis
after a point, an arc or another axis (`DATUM_LINE_HINT`); Equal and Horizontal/Vertical
still refuse axes outright (`NO_DATUM_LINE`). The glyph sits on `a`. Cutting `a` drops it;
cutting `b` keeps it on the piece that keeps `b`'s ID; a fillet or chamfer drops it when `a`
is a corner's line.

ADR-0133 (the owner, 2026-11-06): **What's new after an update.** `apps/web/pwa/release-notes.ts`
(Vite plugin, `virtual:release-notes`, declared in `src/release-notes.d.ts`) builds in the package
version's `docs/release-highlights/X.Y.Z.md` bullets and CHANGELOG `## vX.Y.Z` bullets (date
prefix stripped); no highlights file → `null` → the app says nothing. `src/shell/whatsNew.ts`:
`checkWhatsNew` keeps `whatsNew.lastVersion` (base X.Y.Z), announces only a newer version, or
with no stored version only when `returning` (a stored design or the tour answered, read by
`useWhatsNew` at the first page's mount, before a click can create a design); edge never announces or records; dev behaves as stable. The toast is info "Updated to
Extrudo X.Y.Z." with the What's new button; `whatsNewStore` opens `WhatsNewDialog`, which the
home screen and `AppShell` mount and About's footer button opens. `useWhatsNew` runs once per
session. Notes render `**bold**` and `` `code` `` only. Keep: a release commit adds the
highlights file; the preference stays in `NOT_IN_SETTINGS`; `apps/desktop/electron.vite.config.ts`'s
renderer has `releaseNotesPlugin` too (its own Vite config; `src/renderer/config.test.ts`). Amendment 2026-11-06: `virtual:release-history`
(`releaseHistory`: every `## ` section but Unreleased and this version, with highlights where a
file exists) is a separate lazy chunk behind the dialog's "Earlier versions"; the Menu's App
column has What's new above About, and the `whatsNew` command (Help) is agent-denied.

ADR-0141 (#79, 2026-11-07, pilot): **Simplify for Print** (`simplifyForPrint`,
`packages/core/src/simplify-for-print.ts`, evaluator and detection
`packages/kernel/src/features/simplify-for-print.ts`, dialog
`apps/web/src/features/simplify-for-print.ts`, tool in Make › Prepare). Rules: the feature
**stores bodies and limits, never faces** (`bodies`, `rounds` + `maxRoundRadius`, `chamfers` +
`maxChamferSize`, `holes` + `maxHoleDiameter`; a kind is on while its limit is given and its toggle isn't false,
`simplifyKinds`); detection runs in the kernel on every recompute with **existing facade queries
only** (`surfaceGeometry`, `threadFace`; no new WASM; **not `tangentFaces`**: ~340 ms a call on
a Mesh to Solid body); faces meet smoothly when their normals at the edge midpoint are within ~2°
(`smoothAcross`/`normalAt`). `findSimplifyGroups` is
pure: holes = an inside cylinder all the way round, or a closed **ring** of coaxial inside
pieces of one radius (shared edges ≥ pieces), or a **tapered wall** (an inside whole cone
steeper than 45°, Δheight > Δradius: `coneOf(...).tapered`; sized by its wider end, never a
chamfer; a countersink isn't one), with `removeFacesPick`'s hole faces and its mouth
torus (coaxial, next to a wall: `withMouth`, whatever the round limit); size = twice
the widest inside cylinder's radius, over the limit the whole hole stays; a closed ring of
**outside** pieces (a pin split at its seam) is no round, like a whole outside cylinder; rounds = cylinders
not all the way round, tori (minor radius), spheres, ≤ the limit, not in a hole, meeting a
neighbour smoothly, joined across smooth edges; cones never; chamfers
(`bevelOf`) = a plane strip between two parallel straight edges on two non-parallel flat
neighbours (normal cosines 0.05–0.99985, every vertex inside the strip), size = the **longer
leg** to the neighbours' meeting line, or a cone with circles at two levels meeting no neighbour smoothly
(legs Δradius, Δheight); a face between two bevels is none when one of them is a bevel ≤ its
size; touching chamfers are one group with **corner patches** (chamfers on more than half
its sides, two at least, vertices within 2× their size of the centroid; **any surface type**:
unequal chamfers meet in a B-spline patch that also touches a flat face, and one left behind is
stretched along the edges); no face in two groups; holes found first (a
countersink is the hole's), then rounds (**a round's faces go into `taken`**: never a chamfer's corner patch); output rounds, chamfers, holes; a group of every face is skipped. Removal per body: **all groups in
one `removeFaces` first; on `RemoveFacesError` all but the groups `error.failed` names in one,
then those alone; if that fails too, each group alone**, on the shape the earlier ones
left, its faces found again **by name**; a failure leaves the shape and goes on (other errors
propagate); keep shapes only after the last throwing call. Report `{ kind: 'simplifyForPrint',
groups, sizes }` (`SimplifyGroup`: kind, body, size, faces, removed; `sizes`: every size per kind
whatever its own limit, **per face** via `findSimplifyGroups`'s `seen` (which hears only groups
found, never one skipped for being every face) with that kind's limit at infinity and **the
others' limits as set** (a hole's countersink or mouth that goes with it is no chamfer or round stop), `distinctSizes` to 0.001 mm never rounded below) goes to `FeatureStatus.simplify`
and `Preview.simplify` → `DialogContext.draftSimplify`; nothing found and failures are
**warnings**, not errors. Preview: one `cut` preview tool, the compound of the removed faces of
the input. The dialog is Bodies plus **a card per kind** (`ExpressionField.card`: title, icon,
badge "N go" / "Keep", the **slider** at `ExpressionField.stops` beside the limit's field, notes:
sizes that go and stay, then what couldn't be removed, ≤ 3; "None on these bodies" when the
kind has no sizes), inputs named "Round radius" / "Chamfer size" / "Hole diameter"
(`ExpressionField.inputName`). **No toggles and no Found list**: the slider's first stop is
**Keep** (`ExpressionField.empty`, an empty limit makes **no input**, an absent input reads back
empty; a stored toggle that is off reads back as Keep via the spec's `fromInputs`); all three
kept is a `validate` issue. The slider shows the stop while dragging and **sets it on release**
(pointer capture, keyup, blur: one preview per drag); a typed value is kept, the slider at the
stop at or under it, a value under every size at Keep (`stopSlider`, `stopIndex`,
`stopExpression` in `FeatureDialog.tsx`; `useStops` asks the controller nothing for a field
without `stops`); `ExpressionInput.allowEmpty` lets a blank field (spaces too) commit as `''`
with no error shown. File format: `docs/file-format.md` §6.36. Tooltip
clip `demo: simplifyForPrint` (frames the model, not the dialog). Tests: `simplify-for-print.test.ts` in kernel (OCCT: small
fillets, through and blind holes, a stadium's ends that can't be removed, on another body and
on the same body, chamfers by longer leg and the octagon rule, every edge chamfered with corner
patches, a countersink as chamfer or hole, a rounded hole mouth) and web.
ADR-0142 (issue #203, 2026-11-07) **renames model parameters**. Core `renameModelParameter({ name, newName })`
(`document-commands.ts`) sets `paramName` on the dimension or feature input and rewrites every user via
`rewriteReferences` (shared with `updateParameter`: parameters, ranges, inputs, dimensions, joint limits, view
sections), one undo step. Rules: **new names go through `checkParameterName`** (identifier, not reserved, not any
parameter's name); a driven dimension has no name; **`name = value` in a driving dimension's editor
(`DimensionLabels.tsx` `commit`) renames its own parameter and sets the value** (no second user parameter; a
dimension without a name keeps the user-parameter path), and for such a dimension the editor passes
`ExpressionInput`'s `renames`, so the offer for a bare name reads "Rename to …" in the list and the link (keep
`renames` in step with `commit`'s rename condition); the Parameters dialog's `ModelInspector` has a Name field
(`Name of <name>`, a refusal under the field, row stays selected under the new name), and a double-click on any
list row focuses it (`focusName`). **Make user parameter** (`makeUserParameter({ name, id })`): the user parameter
takes the name and expression, the holder's expr becomes `name` and its `paramName` a fresh `dN`; one-way (undo only).
**Reset name** (`resetModelParameterName`): lowest free `dN` via `lowestFreeModelParameterName`, not stored, so it may
differ from the original; shown only for non-`dN` names. **A model parameter that only follows a user parameter is
hidden from the dialog's list** (`followerNames` in `parameters/list.ts`: expression is a user parameter's name
alone, and `parameterUsers` of it is empty, answered for all rows by core's `usedParameterNames`, one pass over the
document's expressions with `mentionedNames`, the same rules as `usesOf`/`mentions`; amendment 2026-11-19: **never
one `parameterUsers` per row**, and the list's rows look up parameters and feature names in maps made once per
document, Move up / Move down disabled by the row's index in its section, not `stepIndex` per row) behind "Show N that follow(s) a user parameter" / "Hide those that follow a
user parameter"; shown, such a row has `FollowsMark` (link icon, title "Follows <name>") instead of `FormulaMark`;
the selected row stays shown; **display only, `paramName` stays**. The e2e `selectParameter` helper
clicks the Show line when a row is hidden. No schema change.

ADR-0143 (the owner, 2026-11-10; **accepted; done: S0, S1a and S1 to S6**): **Drawings** (P6-24, FR-DR-01 to -08), 2D sheets
made from the model. The detailed spec is `docs/plans/drawings-2026-11-10.md` (mock-ups: `docs/plans/drawings-mock-*.html`);
each slice (S0 spikes, S1a modes, S1 sheets, S2 views, S3 dimensions, S4 notes, S5 lists, S6 outside) amends the ADR and
adds its files and rules to this paragraph. Rules already fixed: **words:** the interface says "Drawing" (mode, tab) and
"sheet" (page); **code says `sheet` only** (`doc.sheets`, `SheetSchema`, mode `'sheet'`, `apps/web/src/sheets/`,
`@extrudo/sheets`), never a new `drawing` identifier (io's `Drawing` type and AppShell's `drawing` flag exist); Import
Drawing becomes "Import SVG/DXF" with S1. **Shell:** a mode like sketch (tabs HOME + DRAWING, the sheet in place of the 3D
view, sheet tabs in place of the timeline, Finish Drawing); S1a generalises `'model' | 'sketch'` to an `EditMode` type and a
per-mode table **with no behaviour change** before any drawing code; the sheet is SVG and must work without WebGL.
**Document:** one optional top-level `sheets` list (no `formatVersion` bump); **nothing derived is stored** (no projected
lines, no measured values, no cache); anchors are `GeomRef`s with a fingerprint, never `index:`, resolved like annotations
(`ok`/`moved`/`detached`), and a lost anchor never fails a recompute or refuses a delete; layout numbers are stored
evaluated; the author's name is written only when typed. **Undo:** every sheet edit is its own command and undo step, no
open transaction, Finish is not a step. **Geometry:** views show the bodies at the marker; hidden-line spans come from a
new facade method (flat arrays, ADR-0001), the evaluator lives in `packages/kernel/src/sheets/` and runs in Node;
**dimensions are measured, never driving**. **Output:** one display list drives screen, PDF and SVG; `writePdf` is our own
writer in `@extrudo/io` (MIT: no GPL import, no PDF library), text as glyph outlines of the bundled Inter; `@extrudo/sheets`
(no DOM, Node) goes into `scripts/check-boundaries.mjs`. **Defaults:** paper white in both themes, first angle per sheet,
hidden + tangent + centre lines on, title block "Simple", zone border off, sticky notes not printed. **S0 (plan §13):** HLR cost
follows overlapping curved edges, not size (B7's side views about 3.4 s each, B9 along its axis 3.8 s, a 209-face
assembly 0.25 s for six views), and one view is one uninterruptible call: views compute one at a time with progress,
cancel acts between views, the per-direction cache is required. Views come from **`Kernel.hlrSpans`** (our own walk of
`HLRBRep_Algo`'s data: edge index, kind, an outline's face, range, visible and hidden spans in the edge's 3D parameter),
**never `HLRBRep_HLRToShape`** (no faster, and its edges lose the model edge's name). Rules in the walk: HLR's status
intervals are already 3D parameters (never convert them with `Parameter3d`); split edges map back through the
outliner's `NewSOldS`; a smooth edge or seam a face turns away at is an outline that keeps its edge. `hlrPolySpans`
(`HLRBRep_PolyAlgo`, milliseconds) may draw a view first, but only the exact result feeds dimensions and snapping.
`writePdf(pages)` (`packages/io/src/pdf.ts`) takes paths and `text` items that carry the caller's glyph outlines **and**
the string: outlines filled, the string invisible (`3 Tr`) in non-embedded Courier (monospaced: no width table; decided 2026-11-11, Courier stays: Adobe's Helvetica widths
are rejected, third-party data needing a NOTICE entry for slightly better selection boxes), WinAnsi, stretched with `Tz` to the outline width; keep it dependency-free beyond fflate, deterministic, and keep text selectable (check readers with the
sample: `PDF_OUT=<file> pnpm vitest run packages/sketch/src/text/pdf-sample`). Gated tools: `HLR_BENCH=1` (+
`HLR_METHODS=1`) `pnpm vitest run packages/kernel/src/hlr-bench` re-times HLR; `HLR_PDF=<file>` (+ `HLR_POLY=1`) `pnpm
vitest run packages/kernel/src/hlr-views` draws views from the spans to look at.
**S2 kernel views (package 1):** the frame in `core/src/sheet-frame.ts` (`SheetViewFrame`, `sheetBaseFrame`,
`sheetProjectedFrame`, `sheetViewFrame`, `toSheetView`, `SHEET_STANDARD_VIEWS`, `sheetStandardFrom`; view coordinates
are mm at model scale, x right, y up, world origin at 0, 0; third angle shows the side a view is placed on, first the
opposite; **isometric sides are the same in both angles**), the evaluator in `kernel/src/sheets/` (`exactView` from
`hlrSpans`, `quickView` from `hlrPolySpans`; `ViewGeometry` with curves `visible`/`hidden`/`outline`/`tangent`, pieces
`line`/`arc`/`ellipse`/`polyline`, `edge`/`face` topological names, `partial` with `skipped` for mesh and missing
bodies), `RecomputeEngine.sheetView` (cache of 64 by body versions, skipped bodies, direction, up, exact/quick) and
`KernelApi.sheetViews(requests, onView)` / `cancelSheetViews()`. Rules a change must keep: **raw edge and face indices
never leave `sheets/evaluate.ts`** (the compound's indices map back through `Kernel.locate`); **every kind of curve
comes back** and style and tangent edges are the app's filters (`shownCurves`), never in the key; scale and position
are never in the key; **a quick view never names a curve** (`exact: false`; nothing anchors, measures or snaps to it);
**before `hlrPolySpans` a body gets its display mesh** if this engine never meshed it (`#meshed`), since the
polygonal run would leave a mesh of its own that the display mesher keeps; views run one at a time with a yield
between them, and only `onView`'s `false` or `cancelSheetViews()` stops a run (not a newer call, not a recompute: a
later view draws the new bodies and its `versions` say so). Goldens: `pnpm vitest run
packages/kernel/src/sheets/golden --update` (`-u` before the path takes the path as its value and runs every test).
**S3 dimensions (package 1, no UI):** the `dimension` item and `SheetAnchor` (`{ ref, at? }`, `{ ref, silhouette: 1 |
-1 }`, `{ free }`) in `core/src/sheet-schema.ts` with `dimensionProblems` (the anchors fit the type; `direction` only on
`linear`), refs reminted by `remintSheets`; report types and `sheetSilhouetteSide`, `keepLastAnchors` in
`core/src/sheet-anchors.ts`; `kernel/src/sheets/anchors.ts` (`resolveSheetAnchor`), `RecomputeEngine.resolveSheet`,
`KernelApi.resolveSheet(sheet)` and `Recomputer.resolveSheet`; measuring and layout in `sheets/src/dimensions.ts`
(`measureSheetDimension`, `layoutSheetDimension`, `sheetDimensionText`, `SHEET_DIMENSION`; `layoutSheet` takes
`context.anchors` and `context.units`). Rules a change must keep: **no value is stored** (a dimension's text is measured
each time; `at` and free anchors are view mm, so they move and scale with the view); **every anchor ref has a fingerprint
and is never `index:`**; an anchor resolves through `#references` like an annotation (rolled back or not found:
`detached`; related name or fingerprint: `moved`) **except that an anchor naming a deleted or suppressed feature is
`detached` with a `message` before any related-name or fingerprint search** (`lostFeature`, the features read from the
name by `featuresOfName`; the owner, 2026-11-11: a missing number beats a wrong one; annotations still take the closest
match), **a lost anchor never throws, never fails a recompute and never
refuses a delete**; a resolved anchor whose geometry can't give what is asked (a line's centre, a flat face's radius)
is `ok`/`moved` with a `message` and no `geometry`, which layout draws as `invalid`; **linear and angle values are
measured in the view's plane, radius and diameter on the circle itself**; the text follows the anchors by the mean
move of their fingerprint points; display items carry `state` (`moved`, `detached`, `invalid`) for the screen, **never
a screen colour**; a detached dimension draws from the geometry the caller kept (`keepLastAnchors`), else its text alone
at `at` with `?` for the value. The silhouette side is `sheetSilhouetteSide` (axis with canonical sign × view direction).
`@extrudo/sheets` has the kernel as a devDependency only (`dimensions.kernel.test.ts`; `SHEETS_OUT=<dir>` writes a sample
PDF). With every named feature there and active the fingerprint can still find another edge (B2's pocket made a
through cut: the floor edge's dimension `moved` to the pocket's bottom edge); tests that need a plain `detached` anchor to
geometry with no near match.
**S4 notes (package 1, no UI):** items `leader` (`view`, one `anchor`, `at` in view mm, `text`), `sticky` (`at`,
`size` in sheet mm, `text`, `color` from `SHEET_STICKY_COLORS`, absent yellow; `print` only `true`), `centreMark` and
`centreLine` (`view`, `anchors`) in `core/src/sheet-schema.ts`, their rules in `sheetItemProblems` (leader: any one
anchor; centre mark: one whole edge or a cylinder's face; centre line: two whole edges or outlines, or one face);
`sheets/src/anchored.ts` (what every anchored item shares, out of `dimensions.ts`) and `sheets/src/notes.ts`
(`layoutSheetLeader`, `layoutSheetCentre`, `layoutSheetSticky`, `sheetItemStatus`, `sheetItemShown`,
`sheetStickiesLeftOut`, `SHEET_NOTE`, `SHEET_STICKY`). Rules a change must keep: **`sheetItemAnchors(item)` is the one
place that says which items have anchors** (the kernel resolves them, `remintSheets` rewrites them through
`mapSheetItemAnchors`, layout reads reports by that index); every anchored item gets S3's resolve and its
deleted/suppressed rule, the message in its own words (`lostFeature(ref, features, kind)`); **a whole face stands
for what the kind takes** (`faceAs`: circle for dimension and centre mark, `axis` geometry for a centre line, the
centroid point for a leader); **a sticky note without `print` never reaches an export** (`output: 'export'`, the
default of `sheetsToPdf`/`sheetToSvg`; `layoutSheet` defaults to `screen`, which marks it "On screen only"); a view's
`centreLines: false` hides its centre marks and lines; centre lines are dash-dot **built as segments** with a long
dash at each end; a lost or invalid centre mark or line draws nothing (the browser row says why), a lost leader its
text alone at `at`; **nothing is generated for a view by itself** (no automatic centre marks).
**S5 lists (package 1, no UI):** items `partsList` (`view`, `at` sheet mm, `columns` from `SHEET_PARTS_COLUMNS` shown in
the order listed, `rows` = only what was typed over a row, by body ID: `name`, `material` free text), `balloon` (`view`,
one `anchor` never `free`, `at` view mm, `list` = a parts list of the same sheet) and `table` (`at`, column widths,
`rows` with one cell per column) in `core/src/sheet-schema.ts`; `core/src/sheet-fields.ts` (`fillSheetFields`,
`mapSheetFieldTexts`, `renameSheetFieldReferences`); `KernelApi.sheetParts` (`RecomputeEngine.sheetParts`,
`sheetListBodies` in `kernel/src/sheets/views.ts`: per list its view's bodies, base view's `bodies` as listed else shown
bodies in timeline order, with volume and tight box from `Kernel.properties`, Print Info's) and `sheets/src/parts.ts`
(`sheetPartBodies`, `sheetPartsRows`, `sheetPartsCells`, `sheetBalloonStatus`, `layoutSheetPartsList`,
`layoutSheetTable`, `layoutSheetBalloon`). Rules a change must keep: **a parts list's rows, quantities, sizes, masses
and a balloon's number are computed each time, never stored**; rows merge on equal volume and box (sides sorted) **and**
the same component name or name stem (`sheetNameStem`), typed values never split a row; a balloon's number comes from
`SheetAnchorReport.body` (set by `resolveSheetAnchor`, kept by `keepLastAnchors`); **deleting a parts list (or its view)
deletes its balloons** in the same step; mass needs `context.density` (an app preference, never in the document);
**`mapSheetFieldTexts` is the one place that says which texts take fields** (text items, leader notes, table cells,
typed title-block fields): layout fills them through it and `rewriteReferences` renames `{= …}` through it; a field
without a value, an unknown one and a failing expression stay as typed; `{date}`/`{version}`/`{= …}` values come
through the layout context (`date`, `version`, `evaluate`); parts list cells are one fitted line, table cells wrap.
**S1a (modes, done, no
behaviour change):** `EditMode` (`packages/core/src/stores.ts`) is the only spelling of the mode union (`KeymapMode` and
`MarkingMode` alias it); `MODES` in `apps/web/src/shell/modes.ts` is one row per mode (`label`, `tabs`, `defaultTab`,
`markingSlots`, `repeatSample`, `finish`), read by `visibleTabs`/`defaultTab` (`tools.ts`), the Finish tile (`Toolbar.tsx`),
`viewMenu.tsx`, `MarkingMenuEditor.tsx`, `settings/KeyboardPage.tsx` and AppShell's marking listing (`EDIT_MODES`,
`perMode`); the session's `enterMode(mode, fields)`/`exitMode()` are the only way in and out (`enterSketch`/`exitSketch`
call them). **To add a mode:** extend `EditMode`, add its `MODES` row and its `ModeFields`, enter it through
`enterMode`; never branch on the mode for tabs, Finish, keymap or marking slots; `mode !== 'model'` covers a new mode,
`mode === 'sketch'` stays about sketching. **S1 document (done):** `doc.sheets` (`core/src/sheet-schema.ts`: `SheetSchema`,
`SheetViewSchema` with `from` `base`/`projected`, `SheetItemSchema` union with `text` only, `sheetProblems`,
`sheetPaperSize`, `projectedFrom`, `sheetItemView`, `isUnknownSheetItem`; IDs `SheetId`/`SheetViewId`/`SheetItemId`)
and commands in `core/src/sheets.ts` (`addSheet`, `updateSheet`, `removeSheet`, `moveSheet`, `addSheetView`,
`updateSheetView`, `removeSheetView`, `addSheetItem`, `updateSheetItem`, `removeSheetItems`; `changes` with `null`
deleting); file format §4.11. Rules a change must keep: **every sheet command ends by validating the sheets it
leaves** (`settle`: the schema plus `sheetProblems`), and a new rule goes into `sheetProblems` so the loader and the
commands agree; sheet, view and item IDs are **unique in the whole design**; a new item kind is one schema added to
`SheetItemSchema`'s union, and one tied to a view names it in a field called `view` (so `sheetItemView` and the
`removeSheetView` cascade find it); **an unknown item `kind` is dropped on load** (`parseLeniently`, listed in
`dropped`), never fails the design; deleting a feature or body never touches or refuses on a sheet (an unknown
`bodies` entry is skipped when drawn); `restoreVersion` copies `sheets`, `remintSheets` renames copied bodies, and
the script and plugin-command documents leave `sheets` out (`recompute/engine.ts`, `recomputer.ts`). **S1 layout and
output (done, no UI):** the display list is io's `DisplayList` (`packages/io/src/display.ts`: `DisplayPath`,
`DisplayText`, sheet mm, **origin top-left, y down**); `@extrudo/sheets` (`packages/sheets/`, GPL, no DOM, Node;
`core, sketch, io, fonts`) has `layoutSheet(sheet, { name?, sheets?, views? })`, `sheetsToPdf`, `sheetToSvg`, the title
block templates (`title-block.ts`: `SHEET_TITLE_BLOCKS`, `sheetTitleFields`) and text (`text.ts`). Rules a change must
keep: **the screen, the SVG and the PDF draw the same list** (the screen through `displayPathData`, `displayPaint`,
`displayTextLayer`, never its own layout); **`displayPdfPage` is the only y flip** into `writePdf`; a view's lines come
in through `context.views` as `SheetViewLines` (io contours in the view's frame, mm at 1:1, y up, origin at the view's
`at`) and layout alone scales, flips and places them; derived title-block cells (`scale`, `sheet`, `projection`)
never read `fields`; sizes are cap heights; text only through `@extrudo/sketch/text` (`shapeText`, `measureText`) in
`SHEET_FONTS` (Inter Regular and Bold), which the caller loads; every item carries a `SheetDisplayKey` (`paper`,
`border`, `title-block`, `title-block:<field>`, `view:<id>`, `item:<id>`); layout is pure and deterministic (golden
`packages/sheets/src/golden/small-sheet.svg`, `UPDATE_GOLDEN=1`). Sample: `SHEETS_OUT=<dir> pnpm vitest run
packages/sheets/src/sample` writes `sheets.pdf` and one SVG per sheet. **S1 the mode (done):** `EditMode` `'sheet'` with
`activeSheetId`; `apps/web/src/sheets/` holds `mode.ts` (`openSheet`, `openSheets`, `finishDrawing`, `leaveSketch`,
`keepSheetOpen`, `createSheet`, `addNewSheet`, `duplicateSheet`, `deleteSheet`, `renameSheet`, `moveSheetTo`, `stepSheet`,
`changeSheet`), `selection.ts` (targets by display key), `exportSheets.ts` and the lazy `SheetWorkspace` (`SheetCanvas`,
`SheetSetup`, `SheetTabs`, `SheetsTree`, `NewSheetsDialog`, `SheetExportDialog`); UI spec §4a. Rules a change must keep:
**`sheet` in code, except the tool `finishDrawing`**; every sheet command calls `leaveSketch` before its first dispatch
and is one undo step with its own label, Finish Drawing none; undo in the mode is a plain undo (never `reopenSketch`);
the screen draws `layoutSheet`'s list and nothing of its own, and moves the paper through the DOM, not React state;
**selection is by display key** (`item:<id>`, `view:<id>`, `title-block`; session item `{ kind: 'sheet', id }`), never by
item kind, and a multi-target move or delete is one undo step (`runAsOneStep`); an item tied to a view moves in the
view's frame (scaled, y flipped) and not again with its view; `@extrudo/sheets` loads lazily only
(`SheetWorkspace`, `exportSheets`); the model's browser folders stay mounted (hidden `Activity`) in the mode; a tool
that enters or leaves the mode or only opens a dialog is in `NOT_REPEATABLE`; a new model-only Home tool joins
`MODEL_ONLY_TOOLS`; S2 to S5 put their tools on the Drawing tab, in `SHEET_SLOTS` and in AppShell's `run()` beside
`newSheet`. e2e: `e2e/sheets.spec.ts`. **S2 the view tools (package 2):** `apps/web/src/sheets/viewLines.ts`
(`sheetViewWants`, `sheetViewWant`, `sheetViewLines`, `pieceContour`, `linesAreCurrent`, `sheetViewNotice`),
`viewRunner.ts` (`SheetViewRunner`, `sheetViewRunner(kernel)`: `want`, `cancel`, `retry`, `peek`, `exact`), `views.ts`
(`LOOKING_FROM`, `lookingFromChoices`, `placedAt`, `rescaledAt`, `placeBaseView`, `changeSheetView`), `SheetViewCard.tsx`;
`SheetViewLines.bounds`/`.state` in `@extrudo/sheets`; `Recomputer.bodyVersions()`. Rules a change must keep: **a view's `at`
is where the world origin lands on the sheet** (aligned views share a coordinate; placing stores the origin that puts the
quick lines' middle under the pointer; a new scale moves `at` to keep that middle); a request always names its bodies
(base view's or every shown body) and its key is direction, up and bodies only; **lines are current only when every drawn
body's version equals `bodyVersions()`**, otherwise shown with `state: 'stale'` (dimmed on screen, ignored by the writers);
one run at a time, quick first for views with nothing current, exact after, `quiet` with the workspace's own notice (300 ms,
Cancel between views, Draw after a cancel); the runner never re-runs the same remaining work by itself; **an export computes
every view exactly first** (`exact`) and never writes quick lines; notices under views are on screen only, never in the
display list; layout's per-view items and the selection's per-item boxes must stay keyed by object identity (a new lines
object per result, the same one while unchanged). **Part 2:** `useProjectedView.ts`, `standardViews.ts` (lazy),
`views.ts` (`projectedSide`, `projectedAt`, `projectedName`, `placeProjectedView`, `rescaleSheetView`, `fitScale`),
`selection.ts` (`viewDeltas`). Rules: **a projected view beside its parent stores the parent's `at.y`, one above or below its
`at.x`, exactly** (in the document, not only on screen); a drag keeps that line unless Alt or the parent moves too, and a
moved or rescaled view carries the views projected from it in the same undo step; **layout of new views (Standard views, a
dropped body, Projected View's place) uses exact bounds**, never the quick ones (stray pieces); Standard views are one base
view and three projected from it; the view label is centred under the lines' bounds; template goldens fix the template's
IDs (edge names, and so the curves' order and direction, follow them). e2e: `e2e/sheet-views.spec.ts`. **S3 dimensions in the app (package 2):**
`apps/web/src/sheets/sheetAnchors.ts` (`useSheetAnchors`, `drawnItems`, `detachedDimensions`, `exportAnchors`,
`sheetItemsStore`), `SheetCanvas.screenPaint`, the Dimensions folder in `SheetsTree.tsx`, `SheetTabs.itemReason`; in the
kernel, `AtMarker.failed` and `lostFeature`'s `failed`. Rules a change must keep: the open sheet's anchors are resolved
(`resolveSheet`, `quiet`) on a new sheet object and after every finished recompute, never while the model computes, the
newest request winning, and kept with `keepLastAnchors`; **an anchored item the kernel has not been asked about is left out
of the layout** (never drawn detached while it answers; without a kernel, or after a failed first answer, all are drawn);
nothing of it is stored (memory only; `sheetItemsStore.kept` per sheet is for the screen); **the export resolves again
before it writes and keeps no geometry** (`exportAnchorsOf`: a lost dimension is "?" on paper, never the screen's last
value; the export fails when the kernel can't answer) **and passes the design's `units`**; detached is the paper's red (`PAPER_ERROR`) with dashed
lines and invalid red, on screen only (the writers ignore `state`); a detached dimension's message is the kernel's when it
gives one (`measureSheetDimension`), notes keep their own words; **an anchor on a feature whose status was an error in the
last recompute is detached** ("…, has an error. Fix it to show the dimension again."), after deleted and suppressed, before
any search. **Part 2, the Dimension tool** (`sheetDimension`, `D`): `dimensionTool.ts`, `useDimensionTool.ts`,
`SheetDimensionCard.tsx`, `RepickHandles.tsx`, `SheetCanvas`'s `pointer`/`overlay`, the kernel's `reference` by name.
Rules: **only exact, current view lines are pickable** (geometry `exact` and the view not `pending`), never quick
ones; a pick's ref comes from `reference(body, kind, name)` with its fingerprint; a vertex is an edge's `start`/`end`
and an outline's side is read back with one probe `resolveSheet`, never guessed in the app; the preview is
`layoutSheetDimension` of the real item with its resolved anchors; placing, every card change and picking again are each
one undo step; "Show the unit" and arrows inside/outside are not offered until the schema has fields. e2e:
`e2e/sheet-dimensions.spec.ts` (B2 with stored refs: if the naming changes, stored dimensions stop resolving and it
fails; the wall bracket template for the tool). **S4 notes in the app (package 2):** `usePickTool.ts` (`usePickTool`,
`PickToolSpec`, `pickOf`, `PickKernel`), `noteTools.ts` (`noteAccepts`, `noteWhole`, `noteItem`, `noteStep`, `noteRepick`,
`repickAccepts`, `repickWhole`), `faceHit.ts`, `SheetTextEditor.tsx`, `SheetNoteCard.tsx`, `snap.ts` (`snapMove`,
`snapPoint`, `dimensionRows`, `ROW_STEP`), `RepickHandles.itemRepick`, `withEveryStickyNote` (now `@extrudo/sheets`'),
`controls.CommitArea`, `selection/pick.faceAlong`; tools `sheetText` (`T`), `sheetLeader` (`N`), `sheetSticky`,
`sheetCentreMark`, `sheetCentreLine`. Rules a change must keep: **every tool that anchors an item picks through
`usePickTool` with its own spec** (S5's balloon too), never a copy of the hook; **a candidate whose resolved anchors make
it `invalid` or `detached` is not placed**; only what the kind's rule takes is hovered; a face is picked by a ray along
the view's direction into the display meshes, among the view's drawn bodies, its ref by name from the kernel; **a typed
item is added only when its text is finished and not blank** (one undo step), and the same keys hold for every text kind
and the cards' Text (Enter finishes, Shift+Enter a new line, Esc leaves it); the press that ends typing starts nothing;
a lost note's reason is the kernel's when it gives one (this replaces "notes keep their own words"); the export's Sticky
notes switch writes a copy with every note printed, never a document change; **snapping is how the pointer is read, never
stored**: box edges and middles and dimension rows `ROW_STEP` (10 mm) apart, within the pick tolerance, guides on screen
only, off with Snap; arrow keys never snap. e2e: `e2e/sheet-notes.spec.ts`. **S5 list tools in the app (package 2):**
`sheetParts.ts` (`useSheetParts`, `partsAskKey`, `mergeParts`, `exportPartsOf`, `sheetFieldContext`,
`useSheetFieldContext`, `sheetDensity`), `listTools.ts` (`partsListItem`, `withColumnShown`, `withRowText`,
`balloonAccepts`, `balloonItem`, `balloonListOf`, `newTable`, `tableCellAt`, `withCell`, `withRowAdded` and kin),
`SheetListCard.tsx` (`ListToolPanel`, `PartsListCard`, `BalloonCard`, `TableCard`), `controls.FieldInsert` and
`sheetFieldChoices`, `print/material.chosenDensity`, `@extrudo/sheets`' `sheetTableGrid`; tools `sheetPartsList`,
`sheetBalloon` (`B`), `sheetTable`; the browser's Tables folder; `SheetCanvas.onOpen` gets the sheet point. Rules a
change must keep: **a parts list's rows are asked of the kernel (`Recomputer.sheetParts`) the way anchors are** (quiet,
when the lists, their views or the model change, never while the model computes, older answers dropped) **and never
stored**; the export asks again (`exportPartsOf`) and fills the fields as of now (today's date, the newest version read
again, Print Info's density), never from what the screen kept; a parts list's `at` is sheet mm though it names a view
(moves are never scaled by the view); what is typed over a row goes under the row's first body and going back to the
model's removes it under every body of the row; a balloon picks through `usePickTool` with its own spec, only on a body
its view's list shows, numbered by **the first list of that view in the sheet's order**; a cell may be committed empty
(other typed items may not); `{version}` is `V<n>` of the newest saved version. e2e: `e2e/sheet-lists.spec.ts`. **S6 the API, the script and the CLI
(package 1):** `packages/api/src/sheets.ts` (`d.addSheet`/`sheets`/`sheet`, `SheetHandle`, `SheetViewHandle`,
`SheetItemHandle`, `sheetAnchorOf`; IDs `sh`/`sv`/`si`), `emit/sheets.ts` (`sheetStatements`), `sheet-docs.ts`
(`docs/api/sheets.md`, generated), the kernel's `sheets/lines.ts` (`sheetViewWants`, `sheetViewWant`, `baseViewOf`,
`pieceContour`, `sheetViewLines`, `ViewLines`: moved from the app's `viewLines.ts`, which re-exports them) and
`sheets/now.ts` (`sheetModelNow`, `SheetModelKernel`, `exportAnchorsOf`, `exportPartsOf`, `isAnchored`, `EXPORT_UNMEASURED`,
`EXPORT_UNLISTED`: moved from the app's `sheetAnchors.ts` and `sheetParts.ts`, which re-export them), `@extrudo/sheets`' `export.ts` (`sheetFiles`, `sheetFileContext`, `withEveryStickyNote`,
`chosenSheets`), the CLI's `DesignJob.exportSheets`/`checkSheets`, `ComputeResult.sheets`, `sheet-fixture.ts` and
`fixtures/sheets/plate.extrudo`, `scripts/check-sheet-pdf.mjs` (CI). Rules a change must keep: **every API sheet call is
one core command** (one undo step), and an anchor's ref is stored with its fingerprint or refused (the API never invents
one); the API writes no date or author by itself and places standard views on a paper grid (it has no kernel); **scripts
refuse `addSheet`, `sheet`, `sheets`**; Export as Script writes sheets for a whole design only, every setup field the API
would not default (title-block fields always), views and items in stored order; **a sheet's outputs outside the app go
through `sheetModelNow` then `sheetFiles`**, never a copy of the app's export: the kernel half asks the model (exact views,
anchors and parts lists now, never kept), the sheets half is pure and kernel-free (`ViewLines` matches `SheetViewLines`
structurally; neither package imports the other); the CLI's `{date}` defaults to the design's `meta.modified` day,
`{version}` to the newest version in the file, Mass to none (`--date`, `--version-name`, `--density` change them), so a
file and its flags always write the same bytes; `check --sheets` fails on a detached anchor only. The fixture is built
through the API with fingerprints from a real recompute (`UPDATE_FIXTURE=1 pnpm vitest run packages/cli/src/sheets`). **S6 the agent tools (package 2):** `apps/web/src/agent/sheetTools.ts` (`SHEET_HANDLERS`: `list_sheets`,
`add_sheet`, `add_view`, `add_dimension`, `add_note`, `export_sheet`), `agent/change.ts` (`change`, the replies, `liveBodies`,
`resolveBodyRefs`, moved from `tools.ts`, which re-exports what tests use), `AgentHost.sheetKernel`/`sheetFields`/
`finishDrawing`/`sheetPng` (`AgentSheetKernel`: `SheetModelKernel` and `SheetViewsKernel` with `reference` by name),
`sheets/snapshot.sheetSvgSnapshot`, `kernelTesting`'s engine-backed sheet kernel, `sheetTools.kernel.test.ts`; the app's
`exportSheets` now writes through `sheetFiles` (its views still from the project's runner). Rules a change must keep:
**a sheet tool builds its change with the API on `Design.from(doc, { ids: newId })` and dispatches the same core command**
inside `change` (one `Agent: …` step); **an anchor's fingerprint comes from `reference(body, kind, name)` over the view's
bodies** (its base view's, else the shown ones), never an index or a guess, and a name in none of them is refused with its
input path; **a dimension or leader note is measured on the scratch sheet before it goes in** and refused when `detached`
or `invalid`; `add_sheet`'s standard start is `planSheetStart` (the app's fit) passed to the API as `scale` and `at`; the
sheet tools never change the mode, **`screenshot` finishes an open drawing first** (and says so); `export_sheet` is
`sheetModelNow` then `sheetFiles` with the app export's fields (today, the newest version, the filament), a PDF goes to
main as a file (`format: 'pdf'`), a PNG is the SVG drawn through a `blob:` image (no new dependency, CSP unchanged);
`@extrudo/sheets` and `standardViews` load lazily in the agent code, as in the shell.

ADR-0144 (the owner, 2026-11-11): **FreeCAD file import (`.FCStd`), with history** (P6-25; slices S1–S13 in the ADR,
background in `docs/plans/freecad-import-2026-11-10.md`). `packages/fcstd` (`@extrudo/fcstd`, pure TS; kernel test-only)
reads the file and maps it onto a design through `@extrudo/api`; everything that needs geometry goes through an interface
the caller supplies (a throwaway kernel worker in the app, a kernel in Node for tests and the CLI). **Rules:** every mapped
feature is rebuilt and compared with the shape the file stores for it, and **the stored shape wins** where they differ; a
reference (`EdgeN`/`FaceN`) is the N-th element of the referenced object's **stored** shape, matched by geometry on the
rebuilt body and written as a persistent reference, never an index, and never guessed when none or several match; stored
shapes enter a design only as STEP attachments on `import` features (ADR-0084's pattern, no schema change); **B-rep text is
read only by the import's throwaway kernel**, never by the project's kernel and never stored; `Kernel.readBrep` heals
nothing and keeps the text's sub-shape order (the references depend on it); readers stay linear in their input (ADR-0083's
hostile-file amendments), the XML reader has no DTD or entities; **no library file, file name or content in the
repository** (`FCSTD_SAMPLES=<dir>` runs the private corpus, authored files only in tests).

**ADR-0144, S1 (kernel):** `Kernel.readBrep` (`packages/kernel/src/kernel.ts`) refuses with a `KernelError`, before
the text reaches the WASM heap: over **`MAX_BREP_BYTES`** (32 MB of UTF-8, exported), a table count (`Locations` …
`TShapes`) that isn't 0…10 digits or exceeds half the text, a word of 200+ characters, `nan`/`inf` or an exponent over
308; it keeps the short-form rule for 18+-digit integer parts exactly (never digits after a point). The facade's
`readBrep` reads through **`CheckedShapeSet`** (a `BRepTools_ShapeSet` whose `ReadGeometry` overrides peek ahead with
`tellg`/`seekg`): the `TShapes` count, and per shape its flags and sub-shape list, which must end in `*`, every
reference naming a shape already read, nesting at most `MAX_DEPTH` (256); the root reference the same; the stream
**throws on failure** (`exceptions(failbit | badbit)`); after the read **`missingGeometry`** refuses an edge without a 3D
curve (a degenerate edge's null one is allowed), a null pcurve or surface record, a face with neither surface nor
triangulation. Refusals are plain words (`std::runtime_error` text; any other failure "the text is damaged or cut
short."). **Not stopped (a second parser would be needed):** a B-spline record's pole count of 10^9 or -1 (OCCT sizes
the array first and writes past it) — the import's throwaway kernel and time budget bound them;
`read-brep-hostile.test.ts` keeps them as `it.skip`. Every hostile case there must end in a shape or a `KernelError`
under 5 s with `liveShapes` unchanged and the good box readable next. A new check must keep all of the library's
stored shapes reading (S1: all of them, see the amendment).

**ADR-0144, S2 (reader):** `packages/fcstd` (`@extrudo/fcstd`, deps `fflate` only so far; registered in
`scripts/check-boundaries.mjs`) reads an `.FCStd` into plain data and knows nothing of Extrudo's document, API or
kernel; the format is `packages/fcstd/FORMAT.md` (update it with anything newly read). `archive.ts` `unzipFcstd` walks
the central directory itself and checks every entry before inflating any (`MAX_ENTRIES` 20,000, `MAX_ENTRY_BYTES`
128 MB, `MAX_TOTAL_BYTES` 512 MB declared, `MAX_RATIO` 500 + 4 kB; stored/deflate only; ZIP64, encryption, several
disks, shared local headers refused); entries inflate **only on `get`**, streaming into the declared size, which they
must fill, CRC-32 checked; names are keys only (a non-plain name or a second entry of a name is left out with a
problem). `xml.ts` is our own reader: no DTD, no entity but the five predefined and numeric references, limits
`MAX_DEPTH` 256, `MAX_ATTRIBUTES` 256, `MAX_NODES` 4 M, a tree in one forward pass, null-prototype attribute records
(keep them so: names come from the file). `model.ts` `readFcstd` decodes a property **by its value element, never its
declared type**; numbers through `finite` (a bad number drops that property with a problem, never the file); an unknown
element is kept raw (`kind: 'unknown'`) and counted in `unknownTypes`, never an error; sketch geometry and constraints
stay raw records (S4 interprets them); a Python proxy's value is never decoded. Stored shapes: follow the property's
`file` attribute (`storedShapeEntry`), never derive an entry name; `storedShapeText` never parses B-rep text (only the
import's kernel does) and gives `undefined` plus a problem for empty, missing, binary or non-B-rep entries.
`finalShapes` (decision 7, rule in FORMAT.md) is O(objects + links) with indexes built once, ends on container loops
and link cycles (`MAX_LINK_HOPS` 32) with a problem, and must keep the library's count (383 objects, the same per
file as the investigation's; change the rule only with the corpus run's new numbers). Everything left out goes to
`FcDocument.problems`. `corpus.test.ts` runs with `FCSTD_SAMPLES` (`FCSTD_REPORT`, `FCSTD_CENSUS` optional).

**ADR-0144, S3 (shapes-only import):** `packages/kernel/src/stored-shape.ts` `storedShapeToStep(text, chain,
options?)` (on `KernelApi`, `worker-api.ts`, `browser.ts`) reads, places (outermost first), writes STEP and reads it back
in one call, releasing every shape, and returns both measures; no solid gives `step: ''`; the STEP header's time stamp is
fixed (same shape → same bytes → one attachment). **It refuses with a `KernelError` unless the service was started with
`KernelServiceOptions.importKernel`**, set in the app only by `kernelWorker.ts` when its worker's name is
`IMPORT_KERNEL_WORKER_NAME` (`kernelNames.ts`), a name only `importKernel.ts` spawns with: never give that name in
`spawnProjectKernel` (`extrudo-kernel`), never set the option in the kernel's own or the debug worker, and don't add a
second kernel entry for the import (a second copy of the kernel JS breaks ADR-0100 §5's app-JS budget);
`stored-shape.test.ts` proves a normal kernel refuses, `importKernel.test.ts` that only the import uses the name.
`packages/fcstd`: `import-kernel.ts` (`ImportKernel`: `storedShapeToStep`, `restart`; extend it, never import the kernel
outside tests), `shapes.ts` `importShapes` (one `import` feature per final shape in document order, `Import <label>`,
bodies `<feature>:<n>` named "Label", "Label 2" … through **`Design.setBody`** (new API method: name, colour, opacity,
visibility), FreeCAD's default `#cccccc` taken as no colour, transparency → opacity ≥ 0.1), `import.ts` `importFcstd(bytes,
name, options)` → `{ design, files, report }` (`FcstdImportReport`: `shapes`, `leftOut` with a `LeftOutReason`,
`finalShapes`, `problems`, `linkArrays`, `restarts`; plain data, the app words it). **Rules:** a shape comes in only when
the STEP read back has the stored shape's solids, volume within `VOLUME_TOLERANCE` (1e-3) and box within
`BOX_TOLERANCE` (1e-4 of the diagonal + 1e-6 mm) — change them only with the library's new drift numbers; a call that
throws or times out (`SHAPE_TIMEOUT_MS` 60 s, within `IMPORT_TIMEOUT_MS` 10 min) leaves its shape out and **restarts the
kernel before the next shape** (at most `MAX_RESTARTS` 3, then the rest are left out); nothing a failed kernel returned is
used, and **a reply is used only when `saneReply` passes** (string `step`, integer solids 0…`MAX_SOLIDS_PER_SHAPE`,
finite measures; else `kernel` / "the kernel's answer makes no sense" and a restart) — the read-back check runs in the
same import kernel, so it catches wrong conversions, not a hostile kernel: the isolation (throwaway instance in its own
worker, only STEP and numbers out, the project's kernel reading that STEP like any user STEP) is what protects the
project; ADR-0066's 25 MB / 100 MB limits **applied as each shape passes** (its STEP text dropped once encoded; the bytes
held never pass the design limit by more than one shape); labels only through `cleanName` (control characters, white
space, 120 characters, fallback the internal name) and file names through `stepFileName` (the export's
`safeFileName` rule); details and the worker's error `clip`ped to 300; the reader's problem wording only through
`binaryFormProblem` / `linkArrayProblem`, never a copied sentence or a regex; attachments named by SHA-256 (copies share); no name or colour in the STEP (the
body metadata carries them). App: `fcstdImport.ts` (client, 11 min), `fcstdWorker.ts` (reader and mapper), whose kernel
is a **nested worker** (`importKernel.ts`), so terminating the import's worker ends it; `actions.ts`
`importFcstdFile`/`saveFcstdImport`/`fcstdNotices`, `FCSTD_ACCEPT`, `isFcstd`, `MAX_FCSTD_BYTES` (100 MB before reading);
STEP bytes are written before the document. Import Model hands an `.FCStd` to the same new-design import as an `.f3d`.
`corpus-shapes.test.ts` runs with `FCSTD_SAMPLES` (`FCSTD_REPORT`, `FCSTD_GT` and `FCSTD_GT_PREFIX` optional; numbers
in the amendment).

**ADR-0144, S4 (sketches):** `packages/fcstd` now depends on `@extrudo/api`, core and sketch (types only from
sketch's main entry; `tangentReversed` from `@extrudo/sketch/inference`). `sketch-decode.ts` `decodeSketch` reads a
sketch's `Geometry`/`Constraints` records: numbers through `finite`, an unreadable record becomes `undefined` **in its
slot** (constraints name geometry by index, expressions name constraints by index: never compact the lists), limits
`MAX_SKETCH_GEOMETRY` 10,000, `MAX_SKETCH_CONSTRAINTS` 20,000, `MAX_BSPLINE_POLES` 1,000 (a sketch over one is refused
whole, one empty slot per constraint); the construction flag is the `SketchGeometryExtension`'s bit 1 when there is
one, else the legacy `<Construction>`. `sketch-place.ts`: the frame is the stored `Placement` times the geo-group
containers' (same list as `final-shapes.ts`), world coordinates; the plane is an origin plane (mirrored when the normal
is against it), offset along its normal, or a `planeAtAngle` about an origin axis (and offset), planes shared per
design; anything else is **no plane** (`NO_PLANE`), never a guess; a frame that is not a finite position and a unit rotation is refused first (`frameIsSound`, `BAD_FRAME`). `sketch-map.ts` `mapSketch`: imported geometry
never moves (decision 8, f3d's rule): a constraint goes in only when the drawn geometry satisfies it, then the solver
vets (redundant/conflicting out one per component and round, latest first; moving: the suspects on what moved tried
alone, the one without which it moves least goes; `MAX_CANDIDATES` 1,000, `MAX_VET_ROUNDS` 64, 256 trial solves);
without a solver nothing goes in (`unchecked`). Every FreeCAD constraint has **exactly one outcome**, `mapped` or a
`LeftOut` of the closed set; one FreeCAD constraint may be several Extrudo items, in and out together. H/V and X/Y
follow the map's `axes` (swap swaps them; `rotated`: level lines become `parallel` to the drawn axis, the rest
`unsupported`). Origin and axes are importer-drawn fixed construction, removed again when no kept constraint uses
them. A dimension's value is the stored number (15 digits); expression bindings come back for S10, never evaluated
here. `addSketch` never throws for file content and returns plain outcome data; IDs come from the caller's `Design`.
Fixtures go in `sketch-fixtures.ts`. `sketch-corpus.test.ts` (`FCSTD_SAMPLES`, `FCSTD_REPORT`, `FCSTD_GT`) must keep
219 of 221 placed, nothing kept moving, and the mapped count (2,744 of 2,984) unless a change explains the new one.

**ADR-0144, S5 (Pad, Pocket, Revolution, Groove):** `packages/fcstd`: `features.ts` `decodeFeature` (typed data or a
`FeatureRefusal` from a closed set; reads a property only by its value element, refuses when one it reads is missing,
of the wrong kind, not finite or listed in `FcObject.unreadable`, never takes a default for those), `bodies.ts`
`bodyChain` (from `Tip` back through `BaseFeature`, once; ends at the body's own `BaseFeature`) and `importBodies`
(the walk), `check.ts` (`historyDisagreement`, `drift`, `combined`), `budget.ts` `KernelBudget` (S3's per-call time,
import time and restart cap, **one budget for the walk and `importShapes`**; `importShapes` takes it as `budget`).
`packages/kernel`: `measureStoredShape` (import kernel only, refused like `storedShapeToStep`) and `measureBodies` on
`KernelApi` (`worker-api.ts`, `browser.ts`, fakes in tests), both through `measureShape` in `stored-shape.ts` —
**the one measuring code for both sides of the check**; `importRebuilder` (`import-rebuild.ts`, exported from the
kernel's index and `node.ts`) is the only rebuild implementation (app `importKernel.ts`, `nodeImportKernel`): a file
once per kernel, `have` from the last recompute, a new one after a restart. `ImportKernel.rebuild(doc, files, skip?)`
measures every body but `skip`. **Rules:** each feature's additions (sketch, plane, feature) are one transaction,
cancelled when it doesn't hold, then `forgetRemovedPlanes`; join and cut name their participants (the FreeCAD body's
own Extrudo bodies), never automatic; a history stops in **one place** (`stop` in `importBodies`; S8 changes that
place only) with a `HistoryStop`; a feature stays only when the rebuilt bodies of its FreeCAD body, added up, have the
stored shape's solids, volume and area within **1e-6** and the box within 1e-4 of the diagonal + 1e-6 mm (change only
with the library's numbers, `history-corpus.test.ts`); every kernel reply through `saneMeasure` / `saneRebuild`, a
failure restarts the kernel and stops that body's history; a body that stopped after a kept feature gets `Remove
<label>` before the imports and its final shape the S3 way, a body whose first feature stops comes in exactly as in
S3, a body with its whole history has no `import`; nothing else changes for shapes that aren't PartDesign bodies
(`history-corpus.test.ts` asserts the 348 others are as S3 brings them; `corpus-shapes.test.ts` runs with
`maxFileFeatures: 0` to keep S3's numbers). Limits `MAX_BODY_FEATURES` 500, `MAX_FILE_FEATURES` 2,000,
`MAX_PROFILE_REGIONS` 1,000, `MAX_FEATURE_LENGTH` 10 km. A revolve's sketch axis is drawn by `addSketch`'s `axes`
option (never by editing the sketch afterwards); `AddSketchResult` gives `lines` (per geometry index) and `axes`.
Mapped features record `sources` (Extrudo input → FreeCAD property) for S10. Fixtures: `history-fixtures.ts` (stored
shapes from the kernel's `boxBrep`/`cylinderBrep`); the app words `HistoryStop` in `actions.ts` (`HISTORY_STOP`). **Hardening:** never index a plain object by a kernel string: body IDs only `<feature of the document
sent>:<n>`, ≤ `MAX_BODY_ID_LENGTH` 200, measures by own key into a `Map` (`saneRebuild`); `KernelBudget.call` turns a
synchronous throw into a kernel failure, and a throw from a feature's own work stops only that body (`failed`); the budget
is checked before a feature's work and before an S3 shape is decoded; one FreeCAD feature or sketch belongs to one body
per file (`chain` for another), each sketch decoded once (`AddSketchOptions.decoded`); stored text over
`MAX_STORED_BREP_BYTES` (= the kernel's `MAX_BREP_BYTES`, kept equal by a test) is refused by its archive size, never
decoded; `MAX_FEATURE_EXPRESSIONS` 64 (`expressionsDropped`); `MAX_PROFILE_CURVES` 500 drawn curves (worst cases measured under 3 s; past it the grid case
is the region detection, to bound in `@extrudo/sketch`) before regions are detected, and `profileRefs` stays linear per region (its own scan-line point, box prefilter; never `interiorPoint`
there). Known limit: the document is sent per feature (cost features × design size, bounded by the caps and the time).

**ADR-0144, S6 (Fillet, Chamfer):** **the check has the centre of mass** (`measureShape` returns `centre`,
`saneMeasure` requires it, `historyDisagreement` refuses past `HISTORY_CENTRE_TOLERANCE` 1e-7 of the stored diagonal +
1e-9 mm, `combined` weights by volume): it is what tells a chamfer from its flipped twin; every fake measure needs a
`centre`. `packages/fcstd`: `features.ts` decodes `PartDesign::Fillet`/`Chamfer` (`DecodedDressUp`: `base`, `elements`
as 0-based `EdgeN`/`FaceN`, radius or mode/sizes/angle/flip; `Base` must be **the feature before it in the chain**,
`FeatureContext.previous`; at most `MAX_DRESSUP_ELEMENTS` 1,000 names checked before any is read; a pre-1.0 file's
`FlipDirection` is toggled for the two non-equal modes; `UseAllEdges` refused, `option`); `dressups.ts` `addDressUp`
(describe the base's **stored** shape — `EdgeN` is the base's, not the dress-up's — take each edge between exactly two
faces, a face's edges likewise, at most `MAX_DRESSUP_EDGES` 1,000; describe the FreeCAD body's bodies of the last
rebuild with detail `near` those edges; look each up; `references`; then `filletInputs`/`chamferInputs`, a chamfer's
non-equal sets **with an explicit `face`**: FreeCAD's first face is the lower `FaceN` round the edge, the second with
the flip, matched on the rebuilt body and required to bound the matched edge, one set per face); `match.ts`
(`ElementIndex`: a grid of `cellFor(stored points)` cells, 27 per lookup, **exactly one** candidate within
`MATCH_TOLERANCE` 1e-6 mm + `MATCH_RELATIVE` 1e-9 of the coordinate, faces' area to 1e-6, **never the nearest of
several**: none or several stops with `reference`; `saneElements`/`saneBodies`/`saneReference`: known keys only,
indices in range, finite numbers, every asked stored edge present and detailed, exactly the bodies asked;
`checkReference`: the asked kind, an ID that reads as the kernel's builders write names and `featuresOfName` reads them
(`checkName`: roles with colons, parenthesised sources that may or may not be names, **one that is not a name only without a
colon outside brackets and not an `e[`/`v[` name**, so the features read are exactly `featuresOfName`'s; `#n` read from the end by hand,
only a name's characters), every feature in the document sent and one among the FreeCAD body's mapped features; the
fingerprint's `adj` cut to `MAX_FINGERPRINT_ADJ` 64, entries that aren't names of the document dropped).
**A limit of ours is a clean stop, never a kernel failure:** a reply at a kernel cap (`over` + `limit`: `edges`,
`faces`, `detail`, `adjacent`) stops with `edges` (stored side) or `limit` (bodies), a well-formed reference over 4,000
characters or nested past 32 with `reference`; no restart. Only a malformed reply is nonsense. The walk (`bodies.ts`) runs a dress-up
through the same `hold` as S5's features (transaction, measure, rebuild, check, one stop point) and refuses (`kernel`)
when the kernel was replaced since the last held feature. New `HistoryStop`s `base`, `element`, `edges`, `reference`,
worded in the app's `HISTORY_STOP`; `MappedFeature.sketch` is optional, `references` (`ReferenceTally`) is on mapped
dress-ups and on their stops. `packages/kernel`: `describeElements` (stored-shape.ts) is the one describing code:
`Kernel.describe` for every element plus `edgeGeometry` ends/centre/radius **only in detail** (asked stored edges, or
rebuilt edges `near` given points) — never detail every edge (each call remaps the shape: quadratic);
`describeShapes` **counts before describing and shares the caps across the shapes of one call**: `MAX_DESCRIBED_EDGES`
20,000 and `MAX_DESCRIBED_FACES` 20,000 in all (= fcstd's, a test keeps the edges equal), `MAX_DETAILED_EDGES` 2,000 in
detail in all, `MAX_ADJACENT` 20,000 round one element; past one every shape gets its counts, `over` and `limit`
(worst at the caps 7.7 s, ADR-0144's S6 amendment). A batched detail call would need the facade. `KernelApi.describeStoredShape` is import-kernel only (like
`measureStoredShape`), `describeBodies(bodies, near?)` reads the last recompute; `importReferences` (`KernelApi.reference`,
the app's pick call) is shared by the app's `importKernel.ts` and the Node test kernel. Fixtures: `dressup-fixtures.ts`
(FreeCAD 1.1.4's own stored shapes of ten parts, `dressUpSpec`; `dressup-limits.test.ts` the clean stops and the
real-body name forms against `featuresOfName`; made by `packages/fcstd/scripts/make-dressup-fixtures.py`,
ours); a new shape needs the owner's FreeCAD run. `history-corpus.test.ts` reports references, near misses (test-only
all-pairs) and describe sizes; keep 100 references found, none missing or several, unless a change explains it.

**ADR-0144, S7 (patterns, Mirrored, MultiTransform, Hole):** `features.ts` decodes `PartDesign::LinearPattern`,
`PolarPattern`, `Mirrored`, `MultiTransform` and `Hole` (`DecodedTransform` with `DecodedReference`s as the file names
them, `DecodedHole`); `transforms.ts` `TransformMapper` resolves each direction, axis or plane **in world coordinates from
the file, then as the Extrudo reference that is that line or plane, in this order: a coinciding origin axis or plane, the
sketch's own drawn line or plane (H/V drawn by `addSketch`'s `axes`, asked for up front by `axesWanted`; a line's plane
is a `planeAtAngle` 90° from the sketch's plane), a matched `EdgeN`/`FaceN` (S6's `ElementIndex`: exactly one, never
the nearest, only when `restartsAtHold` holds), else construction points with `axisThroughPoints`/`planeThroughPoints`**
in the same transaction; datum lines and planes are refused (`transform-reference`, S9). **Senses:** FreeCAD steps along
the line's own direction (an edge's curve, read from the stored edge's ends in curve order, never its orientation) and
turns right-handed, `Reversed` the other way; Extrudo along its reference's (sketch line start → end, origin axis, an
edge's canonical direction): disagreeing, the distance or angle is negated, so no sense needs a second attempt. Originals
→ `objects: 'features'` `{kind: 'feature', id}` of this body's mapped pad/pocket/revolution/groove/hole (else
`original`); when they are every feature so far, the first (`new-body`) included, the body itself is repeated (`objects:
'bodies'`, `join`). MultiTransform: its steps are outside the chain and owned by it (one object once per file); one step =
that transform, linear∘linear = one `rectangularPattern` with two directions, **mirror∘mirror at right angles = a mirror in
each plane and a `circularPattern` of 2 × 180° about the line where they meet** (a mirror of a mirror replays only its
first tool: wrong for two originals), everything else `multi-transform`. Hole: centres = the sketch's drawn circles/arcs
(and points per `BaseProfileType`) as the sketch's points (`AddSketchResult.centres`, `.plane`), drilled against the sketch
normal (`flip` = `Reversed` xor `mirrored`), sizes as stored (never a table), depth from the plane to the full diameter
(`DrillForDepth` takes the point off), `HoleCutType` by name, bare 0/1/2 by index, a later index or a standard's name =
counterbore then countersink. **Second attempts** (`holdAll`): at most two whole transactions, the second only after
`differs` and never after a `final` failure; only for that hole cut; counted in `BodyHistory.secondAttempts`. **A replay or
a hole touches every body in its way**, so after one the rebuild measures the other FreeCAD bodies too and each must be as
last held (`lastMeasures`), else `differs` (`final`). New stops `original`, `transform-reference`, `multi-transform`;
`limit` is also a refusal. Caps (clean `limit` stops before any kernel call): `MAX_ORIGINALS` 100, `MAX_TRANSFORM_STEPS`
16, `MAX_TRANSFORM_INSTANCES` 500 (instances × originals; 1,000 overlapping pockets round a turn took 55 s against the
60 s call budget, 500 take 21 s), `MAX_HOLE_CENTRES` = Extrudo's `MAX_HOLES` 200 (a test keeps them equal). Gaps of their
own (read only in Spacing mode, as FreeCAD does: a `Spacings` entry other than −1 or `Offset`, 0 included, or a
`SpacingPattern` of 2+ entries), positions left out, "Whole shape" are `option`; float lists are read from
their own entry (`floatList`, little-endian count + doubles, bounded by the archive size). Fixtures: `pattern-fixtures.ts`
(38 FreeCAD 1.1.4 parts, `make-pattern-fixtures.py`, ours; each distinct B-rep once, spaces collapsed), written into files
by `pattern-parts.ts` (`partFile(name, change, options)`); tests `pattern.test.ts`, `pattern-hostile.test.ts`,
`pattern-limits.test.ts` (`BENCH=1`). `history-corpus.test.ts` keeps 17 bodies with their whole history, 274 imports, 101
references found, none missing or several, unless a change explains it.
**S7 review round:** a stored element is the one whose index was asked (a reply without it is nonsense); a line or
plane must be a finite point within `MAX_FEATURE_LENGTH` and a finite unit direction (an edge of no length, a face of no
direction refused) and every tolerance comparison fails on NaN; a hole original counts `HOLE_CENTRE_WEIGHT` (2) × its
centres in `MAX_TRANSFORM_INSTANCES` (500 overlapping hole cuts 49.9 s, 250 18.7 s); `axesWanted` is bounded by the body
cap and one sub; construction features only through `#construct` and range-checked points; a row's extent past
`MAX_FEATURE_LENGTH` is `value`; a Spacing-mode step past 360° maps as it is (FreeCAD keeps turning); a hole's cut is
checked on Extrudo's own conditions in the decode (`value`) and `DecodedHole.cuts` lists only the buildable ones; the
other-bodies check compares solids, faces and edges exactly (`ShapeMeasure.faces`/`edges` from `measureShape`) and the
measures within `UNTOUCHED_TOLERANCE` 1e-12 (`untouchedDisagreement`; measured drift 0 on 37 fixture and 2 library
checks). Extrudo's `operate` itself ignores a cut under 1e-6 of a body's volume, so no smaller sliver can reach another body.

**ADR-0144, S8 (the stored-shape step):** in `bodies.ts` **`stop` no longer ends a body**: a feature that doesn't hold
joins a **run** (`Run`), and only when the next feature has decoded and is about to be tried does `ensureBase` →
`applyStep` bring the run's **last** stored shape in: one transaction with `Remove <body>` of the body's bodies so far
(none when it has none) and `Import <feature>` of that shape, converted by **`convertStored`** (`shapes.ts`, the one
conversion of a stored shape, shared with `importShapes`: S3's checks and 25 MB / 100 MB), rebuilt with the step's file
(the walk's `files`, returned through `BodyWalkOptions.files` and merged into the import's files), checked by the same
`check` as a feature with **the history tolerances** against the shape as read, and the other FreeCAD bodies untouched.
Rules: **never convert a run's shape before a feature after it is tried** (a run's earlier shapes never are); a feature
that fails on a step moves the step forward (its import and attachment replaced, the attachment removed when no import
uses it, `importFiles`; `usedAttachments` sees only fonts); a shape that can't come in lets the next feature join the run
untried; **a run that reaches the tip (or the body's end) takes its step back** (`undoStep`) so the body ends exactly as
before S8, through the shapes import (`stop` = the run's first, `stop.run` its later features); `chain`, the feature caps,
`restarts`, `import-time` and S8's caps end the body (`ENDS_BODY`, `end`); `no-base` and a feature's own `limit` are
steps. After a step a reference must name the last step's import or a feature held after it (`own()`), never a superseded
step's; a pattern of a feature from before a step replays onto the import (holds equal on the fixture); a pattern of the
body's first feature after a step is `original` (`bodyMaker` only before any step). A step's commit updates `known`,
`mine`, `lastMeasures`, `restartsAtHold` like a feature's; `undoStep` restores `mine`/`known` and clears
`restartsAtHold`. Caps: **`MAX_BODY_STEPS` 8**, **`MAX_STEP_TEXT_BYTES` 256 MB** of stored text converted by steps per
import (a run of tried features converts once per feature). **Review round:** a step that moves forward leaves its
old file out of the 100 MB count only when its own import is the file's one user (`maxAttachmentsBytes` is the test
option); once a step's shape doesn't fit the design (`designFull`), no later step of the import converts (its run just
extends); the feature guard runs before `add()` and the commit sets the walk's state before `held` (which never
throws); `undoStep` is guarded (a throw rolls its transaction back: the step stays, the body ends `failed`, the shapes
import removes its bodies); a cap or budget that ends a run keeps it in `stop.run`, the first feature included.
Report: `BodyHistory.steps` (`HistoryStep`: the run's
`FeatureNamed`s with each tried one's reason, the first's reason, `shape`, `feature`, `remove`, `after`),
`heldAfterLastStep`; the app's `fcstdNotices` counts bodies with steps and `outcome` `history` apart ("with part of its
history") so the first notice adds up, and gives them the "Rebuilt on the file's own shape part way through" line, or
"Starts from the file's own shape" when every step listed is first in its body.
Fixtures `step-fixtures.ts` (ten FreeCAD 1.1.4 parts, `make-step-fixtures.py`, `STEP_FIXTURES` in `step-parts.ts` for
`pattern-parts.ts`); tests `step.test.ts`, `step-bodies.test.ts`, `step-hostile.test.ts`. `history-corpus.test.ts`
keeps 21 bodies with history (17 whole), 270 imports, 118 references found, 6 steps, 12 features held after a step,
unless a change explains it.

**ADR-0144, S9 (references):** files `upto.ts` (`candidatesOf`, `upToTargets`, `MAX_UP_TO_TRIES` 4), `attach.ts`
(`MAP_MODES` by stored index, `mapModeOf`, `supportsOf`), `transforms.ts` (`TransformMapper.face`, `.datum`,
`.sketchPlane`, `.externals`; `MAX_DATUMS` 200, `MAX_EXTERNAL_PER_SKETCH` 64, `MAX_EXTERNAL_PER_FILE` 1,000),
`features.ts` (`DecodedSide.extent: 'up-to'` with `DecodedUpTo`, `DecodedAxis.kind: 'reference'`, `DecodedReference`
`datum`; `isDatum` is **exactly** `PartDesign::Line` / `PartDesign::Plane`, never a `startsWith`, which also matches
`LinearPattern`; a datum may be named with no sub-element or its own `Line` / `Plane`), `sketch-decode.ts`
(`DecodedSketch.external`, `externalLinkOf`: 1.0+ by the stored projection's `ref`, before 1.0 link k is curve −3 − k),
`sketch-map.ts` (`ExternalPlan`, `ProjectedEntity`, projections drawn construction and held fixed while vetting),
`sketch-place.ts` (`fitsOriginPlane`, `GivenPlane`, `PlaneKind` `datum` / `points`), `bodies.ts` (`walkUpTo`,
`walkAxis`, `sketchExtras`, `projectionVerdict`, `datumDisagreement`, the new reason **`datum`**), and kernel
`import-rebuild.ts` (`rebuild(…, reports)` returns the asked features' reports, at most 64). Rules: **an up-to face is
matched on the rebuilt body (S6) and becomes `to-object`, `Offset` → `offset` with the same sign**; "first" and "last"
are faces the importer picks (flat faces the line from the profile's centre meets, one per plane, nearest/farthest
first; a pad's "first" tries `to-object` on the body first), each a whole try, **references for all targets asked
before the first try**; a target Extrudo refuses moves to the next (`holdAll`'s `refusedToo`). **A datum's geometry is
its stored placement** (line along local Z, plane normal local Z); the map mode only picks the construction (origin
axis/plane; `offsetPlane` on an origin plane moved along its normal; `axisAlongEdge` on a matched edge or a drawn sketch
line; else fixed points and `axisThroughPoints` / `planeThroughPoints`), **once per datum per import** (the walk's
`datums` map, forgotten when its transaction is cancelled), and **its construction's report must be the file's line or
plane** (1e-9 sine, 1e-7 mm + 1e-9 · |p|) or the user stops with `datum`. A revolve's sense: FreeCAD's line direction
(edge curve order, datum local Z) against Extrudo's reference's (canonical edge direction, construction axis order):
`flip` turns where they disagree (not for symmetric). **A tilted sketch** (no S4 plane) sits on its datum plane's
construction or a `planeThroughPoints` of its own frame, its frame `faceSketchFrame(point, normal)`; a sketch on a face
sits on a plane, never the face. **Projections:** only external curves a constraint names; an edge of a walked feature
(matcher, `own()`) or a line of a sketch of this body; the curve drawn where FreeCAD stored it (else projected from the
stored edge), construction, registered by `addProjection` + `syncProjections` after `design.sketch` (the builder keeps
no projections); **the sketch's report must put each curve where it is drawn** (1e-6 mm), a line reported the other way
is redrawn its way (turned back once if the next report disagrees, then out), anything else stays out, at most three
tries more (`MAX_PROJECTION_REPEATS`): a projection never costs a sketch. **Fix round:** everything a feature's tries
find on the body (stored descriptions, matches, references) is found once, before its first try, and reused by every
later try (`TransformContext.found`, the walk's `featureFound`, reset per feature): a failed try's rebuild is the
kernel's last recompute and still holds the cancelled feature, and `restartsAtHold` can't see that. **Each try has its
own `TransformMapper`** (constructions, checks, tally); whatever adds to the design (a datum's construction, a named
up-to target) is made inside the try's transaction; "first"/"last" targets are found before the tries. A sketch goes on
its datum plane only when its own frame lies in it (the datum tolerances), else, and for any refusal of the datum that
isn't a kernel call's, on the plane through its own frame. An offset plane is "kept" only on an origin plane of the
feature's own body (`ownOriginFeature`). Counters: `externalBudget.used` counts projections kept, `upToTries` counts
tries with another target (not projection repeats); an up-to datum reports `target: 'datum'`; `SketchOutcome.external.out`
counts why named curves stayed out (`ExternalCause`). The notice says "the plane of a tilted sketch". Report: `BodyHistory.upToTries`, `MappedFeature.upTo` / `.datums`, `SketchOutcome.plane` and
`.external`; the app's new sentence for fixed datums and sketch planes. Fixtures `reference-fixtures.ts` (28 FreeCAD
1.1.4 parts, `make-reference-fixtures.py`, `REF_FIXTURES` in `reference-parts.ts`; the writer now writes a placement's
angle and axis, which a reader takes first); tests `reference.test.ts`, `reference-hostile.test.ts`,
`reference-limits.test.ts` (`BENCH=1`). `history-corpus.test.ts` keeps 25 bodies with history, 266 imports, 126
references found, all 6 up-to features in, 5 steps, unless a change explains it (the fix round's run: see the
amendment).

**ADR-0144, S9 arcs (projected arcs):** `transforms.ts` (`externals()`, `arcThrough`), `sketch-map.ts` (the external
arc drawn, `ProjectedEntity.kind: 'arc'`), `bodies.ts` (`projectionVerdict`). Rules: **an arc of a circle comes in as a
projection** like a line: 1.0+ from its stored `GeomArcOfCircle`; before 1.0 from the matched stored edge (a circle
whose axis is the sketch's normal, either sense) projected along the normal, **which of the two arcs from the edge's
`midpoint`, never from the ends' order** (`arcThrough`; ends/middle off the circle, ends together, middle on an end, a
radius of zero, not finite or past `MAX_FEATURE_LENGTH` → `kind`). Drawn as S4 draws an arc, construction, **point
positions FreeCAD's (1 = whichever drawn end is at FreeCAD's start)**, so a turned arc keeps its ends' names. The check:
the report's arc has the drawn centre, both ends on the drawn radius, the drawn start and end (S9's tolerance); the ends
swapped (in Extrudo the other arc of the circle, since arcs run counter-clockwise) is redrawn the kernel's way by the
line's `projectionTry` rule; anything else stays out. `ExternalCause` has no `arc` any more. Fixtures
`external_arc_*` (5); library: 5 of 5 arcs in, 16 constraints through projections, 131 references found.

**ADR-0144, S10 (parameters and expressions):** files `fc-expr.ts` (`parseFcExpression`, FreeCAD's grammar: `^`
left-assoc and looser than unary minus, a unit only after a number, `;`/`,` arguments, `1,5`; unit and constant tokens
are never names; `MAX_EXPRESSION_LENGTH` 4,096, `_TOKENS` 1,024, `_DEPTH` 64; `cellAddress` upper case only), `fc-emit.ts`
(`emitExtrudo(node, resolver, target)`: each piece keeps its FreeCAD `fc` and Extrudo `ex` dimension and is shifted by
`* 1 mm` / `* 1 deg` where they must agree; reasons `EXPRESSION_REASONS`, a closed set), `params.ts`
(`prepareParameters`: sources, every `ExpressionEngine` entry parsed once, votes and kinds, names, cell formulas, the
parameters added in one transaction before the first sketch; `Names.fit`, `ObjectIndex`), `bind.ts` (`Binder`: called in
`bodies.ts`'s `hold` around `add()`, inside the feature's transaction; `namingFor(design)` gives `addSketch` the
constraint names and `dN`s), `parameters-report.ts`; `sketch-map.ts` returns `transforms` (`same`/`neg`/`half`) and takes
`names`/`freeName`; `sketch-place.ts` `releasePlane`. Rules: **an expression comes in only when `evaluateParameters` of
the design with it written gives the stored value** (`|got − want| ≤ 1e-9 · max(1, |want|)`, mm or degrees; a count the
stored integer exactly), else the importer's literal goes back with the reason; the shape check then runs with the
expressions in; **never a second evaluator**: text to text, core evaluates. Every expression is written from what it
reads (sources and model values by key), never by renaming text. Names: aliases, variable-set properties, named driving
constraints of sketches in PartDesign bodies, then made-up names (`<label>_<address>`, `dN`); `Names.fit` keeps a name
Extrudo takes, else `_` for bad characters, cut to 64, `_1`, `_2` … (1,000 tries). FreeCAD's names and labels only in
`Map`s and null-prototype records. A cell formula that can't come in is a number only when a property bound to exactly
that cell proves it. Feature inputs bind "as written or negated" by value; a polar pattern written as its step, a hole's
depth with `DrillForDepth`, MultiTransform steps don't. A sketch's `AttachmentOffset.Base.z` binds only to an offset
plane made for it alone (then released from sharing); a datum's only where S9 kept `offsetPlane`. Limits: 256
expressions per object, 10,000 per import, 1,000 parameters (measured: 1.9 s to import, 3.8 ms to evaluate), 10,000
cells per sheet, 64 rule rounds per feature. Report `FcstdImportReport.parameters`; the app's `parameterNotices`.
Fixtures `parameter-fixtures.ts` (11 FreeCAD parts, each object's own XML, tokenised), `parameter-parts.ts`. **Fix round (2026-11-15):** every rewrite is exact for every value, not only the stored one
(`sweep.test.ts` over `sweep-fixtures.ts`, FreeCAD's values of 69 expressions at 13 values of `n`): `mod()` is C's `fmod`
(`a - b * trunc(a / b)`), `%` floors, `trunc(q)` = `max(floor(q), 0) + min(ceil(q), 0)`, `round(x)` (half away from zero)
= `max(floor(x + 0.5), 0) + min(ceil(x - 0.5), 0)`, `cbrt(x)` = `max(x, 0) ^ (1/3) - max(-x, 0) ^ (1/3)`; rounding only of a
plain number. A translated formula with proofs that Extrudo computes otherwise takes the proven number; proofs only from
constraints, plane offsets and Length/Distance/Angle/Float properties (never counts, `…Constraint`, `Percent`). A stored 0
is never bound where the sense is read off the numbers (`sameOrNeg` → `zero`, `ZERO`). The `Binder` snapshots `Names` and
its rounds in `begin`, restores in `discard` (the walk calls it when a try fails; the next `begin` and `finish` too).
Constraint names are fitted after the parameters' evaluation (names of sources that went out released), unaliased cells'
after them. Groups cut by UTF-16 units (`cutUnits`). `ExpressionOutcome.number`: what it sets is a number of the design;
only those count as "plain numbers" in the notice; notice names cut to 40 characters. Core's errors by code (`cycle`,
`limit`); only a dependent's error by its pinned words (`CORE_DEPENDENT`).

**ADR-0144, S11 (Part trees):** files `part-tree.ts` (`partTrees`, `classify`, `isTreeTop`: the trees from the file
alone, iterative depth-first, operands base first; `usesOf`), `part-import.ts` (`importTrees`, `primitivePlan`,
`eulerXYZ`, `followText`), `part-read.ts` (`readPartDressUpEdges`: count, then per edge int32 index and two doubles,
the entry exactly 4 + 20 per edge, at most 1,000); `bind.ts` `bindPart`, `mark` and the `double` transform; `params.ts`
takes a Part object's single-name properties and `Placement.Base.x|y|z` as `input` targets (`partValue`); `model.ts`
marks a placement whose rotation is no rotation (`degenerate`). Rules: **every node that comes in as a feature is checked
against its own stored shape** (S5's check, its own transaction); one that can't or doesn't hold is a **stored leaf**
(S8's `convertStored` + `import`, placed in its top's frame) and the tree carries on above it; **nothing of its operands
stays**: trees that share an object are one unit inside one outer transaction, and a pass with waste (a failed node with
built operands, a failed top) is cancelled and built again with what it learnt, at most `MAX_TREE_PASSES` (4); a top that
can't come in this way is S3's final shape (`outcome: 'shape'`, with the reason); a pass builds the stored leaves first and
stops building what no live top needs; a fuse whose stored shape is its operands side by side is tried `apart` first. Mapped: whole upright `Part::Box`,
`Cylinder`, `Sphere`, `Torus` (sizes as diameters: `double`), `Cut`/`Common` (one combine per base body, `keepTools` on all
but the last), `Fuse`/`MultiFuse` (one join; shapes that don't touch: no feature, `apart`), `MultiCommon` (a chain of
intersects: Extrudo's intersect with several tools is the target with their union), `Fillet`/`Chamfer` (S6's `addDressUp`,
one radius / one pair of sizes for all edges), a compound as a cut's tool or a fuse's member (its members), a
`PartDesign::Body` operand (walked then, `BodyWalkOptions.known`). **Placement:** a primitive's own inputs on the origin
plane along its turned Z, else one free `move` after it (`t + R·c − c`, `c` the box centre measured by a rebuild in the
transaction); a boolean's own placement one move of its result; one move of the top for its containers. A shared operand:
a `move` copy before each use but the last. A box's `x`/`y` follow a bound length or width (`followText`), kept only where core evaluates them to the file's number. Tops of one unit must be placed alike by their containers, else `container` (as today); a pass that loses its first top is
waste and runs again. What a node adds is counted before anything is added (`MAX_TREE_FEATURES`), an operand brings at most
`MAX_OPERAND_BODIES` (256) bodies. All walks of an import share `WalkShared`, given back with a cancelled pass
(`markWalkShared`, `forgetRemovedPlanes`). A compound uses nothing up: what uses it uses its members (`effectiveOperands`). Limits:
`MAX_TREE_NODES` 500, `MAX_IMPORT_TREE_NODES` 2,000, `MAX_MULTI_OPERANDS` 64, `MAX_TREE_FEATURES` 4,000. Report
`FcstdImportReport.trees`; the app's `TREE_REASON` and the "Built on the file's own shape…" notice. Fixtures
`part-fixtures.ts` (22 FreeCAD documents, the B-rep texts deflated), `part-parts.ts`; tests `part.test.ts`,
`part-hostile.test.ts`. S3's library test runs with `maxImportTreeNodes: 0`.

**ADR-0144, S12a (loose chains):** files `loose-chains.ts` (`loosePlanner`, `looseChains`: from the file alone, iterative,
each feature's base read once), `chain-parts.ts` (test support: `chainFile`, `asOldFile`), `transforms.ts` `sketchFace`,
`sketch-place.ts` (`GivenPlane` kind `face`). Rules: a **loose feature** is a PartDesign feature (not a body, datum or
binder) in no body; a **loose chain** is a tip and the loose features reached through each one's base: `BaseFeature`, a
dress-up's `Base`, of a pattern's originals the one no other builds on (else the first), the object its sketch is attached
to when it stores a solid, in that order. Only tips that are loose are planned; a tip of a type the walk doesn't map is as today, unwalked.
**One walk serves bodies and chains** (`importBodies`, `BodyWalkOptions.loose`): never a second walk. Every feature is
checked against its stored shape; one that doesn't hold is S8's step; a chain that can't come in is S3's final shape
(`stop` with the reason), never a lost shape. A root on a shape outside the chain starts with a step of that shape
(`foreign-base`), which stays the reason only until a feature of the chain fails. Each tip of a branch walks **its own
copy** of what it shares, and **a loose chain never claims from or is refused by `WalkShared.owner`**: it takes nothing from a
body. A loose chain's sketch **stays on the flat face its support names** on every path that adds a sketch (`withFace`) when
S6's matcher finds that face and the stored frame lies in its plane, else on the fixed plane. A try that found no face isn't made
twice, and none is made again after a kernel call failed or restarted the kernel; `faceFallbacks` counts fixed-plane tries that
held after their face try didn't; a body's
sketches stay on S9's planes (their standing numbers must not move). A loose feature of a mapped type a Part boolean uses is a
tree node of kind `loose`, walked through `walkBody`. Limits: `MAX_BODY_FEATURES` a chain; `MAX_LOOSE_CHAINS` (256) and
`MAX_FILE_FEATURES` planned for the chains at the top, a refused chain giving back what it counted, with one planner budget for
all visits (`PLAN_VISITS_PER_FEATURE` × `MAX_FILE_FEATURES`) and one for links among originals (`MAX_ORIGINAL_LINKS`); a chain under a tree plans
on its own count (500 a call) and is bounded by the walk's shared `MAX_FILE_FEATURES`; a stored shape is scanned once per entry,
never past `MAX_STORED_BREP_BYTES`. Report: `BodyHistory.loose`; the library's bodies' numbers count real bodies only (`!b.loose`).

**ADR-0144, S12b (structure):** files `mesh-read.ts` (`readMeshKernel`, `meshFacts`: pure, the `.bms` entry), `meshes.ts`
(`importMeshes`), `structure-build.ts` (`StructureBuild`: one transaction an attempt, a rebuild measuring only new or moved
bodies, cancelled unless the check holds), `compounds.ts` (`planCompounds`, `placeCompound`), `links.ts` (`planLink`,
`copyLink`, `readPlacementList`), `components.ts` (`componentGroups`, `makeComponents`), `structure.ts`
(`placeStructure`: meshes, then compounds, then links); `@extrudo/io` is a dependency (`writeStl`; io must stay
dependency-free); the kernel's `importRebuilder` enables mesh bodies once for a mesh attachment. Rules: **nothing comes in
unproven** (each mesh, compound and link in a transaction of its own, checked, else as before); **no shape that came in
before is lost or changed** (the count of final shapes is unchanged; the shapes import converts every link and compound
that may come in another way with the rest and keeps the bytes, `ShapeImportOptions.defer`, and one whose attempt doesn't
hold is added from them by `DeferredShapes.add` with no kernel call, so no new attempt's cost can lose it); the one
exception is a **scaled link**, left out (`scaled`) because S3 baked it unscaled. The deferred bytes stay **held**
(`DeferredShapes.held`/`release`) until each shape is settled; the meshes and a compound's members are judged against the
design plus what is held, so the fallbacks' add never passes 100 MB. A compound's member walk reports no progress and its
planning notes no problem. Order after the shapes import: each
compound's members (walked inside one transaction with their move and check, cancelled whole if it doesn't hold: binder,
walk counters, planes and attachment bytes go back), then meshes, then links, then the fallbacks' imports.
A mesh entry is exactly 296 + 12 p + 24 f bytes, little-endian, version `0x00010000` only, every count checked against the
length before allocating, at most `MAX_MESH_FACETS` (500,000: the STL stays under 25 MiB) and `MAX_IMPORT_MESHES` (512);
a mesh is a `Mesh::Feature` (a link to a mesh is a copy); each entry is read once, more points than three a facet is
refused, `MAX_IMPORT_MESH_FACETS` (2,000,000) bounds an import's meshes together, and the first kernel failure ends the
meshes; its points are in the object's own frame (placement and containers applied, rounded to single precision once, measured from
those numbers); pieces by shared edges; open edges leave it out (`not-closed`). The check compares pieces, volume, area and
box (S5's tolerances). Components: one per `App::Part` that brought a body, a body in its **innermost** part's, none for an
outer part without bodies of its own, a compound's members (two bodies or more) and a link to a part's copies their own;
names by `uniqueComponentName` (cleaned, cut to 90, " (n)" ignoring case); membership on the bodies (their metadata wins)
and on every feature whose live bodies are all in one component; placement and visibility untouched;
`MAX_IMPORT_COMPONENTS` (1,000). A link is one `move` with `copy` an instance, placed by C · F⁻¹ (C S3's chain for the
instance, F the target's containers) about the target bodies' box centre, checked against the target's stored shape under C
(S3's tolerances plus the centre of mass); arrays expand by `App::LinkElement`s when shown, else the placement list
(`uint32`, seven `float64` each; `float32` when single precision), each element on top of the array's `LinkPlacement`;
`MAX_ARRAY_ELEMENTS` (1,000), `MAX_LINK_COPIES` (2,000, **one count for the import**, each plan given what is left before
it expands); **scale is judged first** along the whole way (`scaledOnTheWay`); links to parts are settled in dependency
order (a count of unsettled links per part, built once; never a wait loop), the budget checked at each link's turn; a
link to a part's copies keep their sources' names; a stored shape is decoded once for all checks (64 MB cache), a mesh
target measured once and placed; a cycle is a part on the way from the link (a part reached twice is not one); `MAX_PART_MEMBERS` (10,000, one count for
the import of shapes the checks visit) and `MAX_OPERAND_BODIES` (256 bodies a copy) bound the walk; a part holding a
link back to itself ends `cycle`. A compound at the top hands its members (through nested compounds, iteratively, at most
`MAX_COMPOUND_OBJECTS`) to the body walk, the trees and the shapes import as final shapes of their own, then one `move` per
distinct placement beyond their own (F · P · F⁻¹) and one check of all their bodies against the compound's stored shape
(solids, volume, box); if it fails, the members' transaction is cancelled and the compound comes in as before. The shared check stops at the
first outside user; the solid test is by entry (`storedSolid`, shared with S12a, never past `MAX_STORED_BREP_BYTES`). A member
used by another object, a member twice, a compound in itself, a link member, members in other containers: as before, with
the reason. Report: `FcstdImportReport.meshes`, `links`, `compounds`, `components`; `linkArrays` only the arrays not
expanded. `fcstdNotices`: a compound counts once and a copy with what it copies.

**ADR-0144, S13 (the second hostile-file pass, the guide):** new `mutate.ts`/`mutate.test.ts`
(seeded hostile files from every slice's fixtures: the reader on every mutant, the whole import on
a tenth, consecutive seeds so every base is imported, every fifth twice for the same design and
report; each a design that passes `loadDocument`, whose expressions parse, whose files are exactly
its attachments, that rebuilds with no failed feature, whose current kernel holds no shape after
`dispose`, or a `FcstdFormatError`; `FCSTD_MUTATE_STEPS`, `FCSTD_MUTATE_SEED`), `lists.ts`,
`hostile-s13.test.ts`, `kernel-refusals.test.ts`, `heap.test.ts` (`BENCH_HEAP`), and in the app
`fcstd-notice-reports.ts` and `fcstd-guide.test.ts`: the guide page `docs/guide/freecad.md` quotes
every notice sentence whole (`**"…"**`, the file's text in italics), and the test fails when a
notice `fcstdNotices` makes isn't made of those quotes, when a quote matches no notice, when a
reason word or a limit is missing, or when `fcstdNotices` gains an `out.push` the reports don't
reach: **a new notice needs a report that reaches it and its quote on the page**. Rules: **a
kernel's own refusal is an answer** (`KernelBudget`: an error named in `KERNEL_REFUSALS`, the
`KernelError` family; every class extending `KernelError` at any depth must be in it or in
`KERNEL_FAILURES`, a test) and costs no restart; **its words decide nothing** (they can quote
the file): only the kernel's heap top (`ImportKernel.heap`) past `IMPORT_HEAP_RECYCLE_BYTES`
(1 GiB, equal to the project kernel's `HEAP_RECYCLE_BYTES`) replaces it; refused calls get at most
`MAX_REFUSED_SHARE` (a quarter) of the import's time, each counted past `REFUSAL_ALLOWANCE_MS`
(1 s), then every call is `import-time`. **A list whose length the opened file sets
is never spread into a call** (`append`/`prepend` in `lists.ts`). **Every name and detail that
leaves the importer goes through `cleanName` or `clip`** (`plainText`: bidirectional controls,
marks, zero widths, U+180E, U+FEFF, U+FFF9–U+FFFB and tag characters removed, C0/C1 controls and
line separators as spaces, lone surrogates as U+FFFD); an attachment's `fileName` has no path
separator and no leading dot or space; the XML reader reads the characters XML forbids as U+FFFD;
`MAX_NODES` is 1,000,000. **Never inflate a whole entry to read its head** (`entries.head`);
archive entries may not overlap; `importFcstd` checks `MAX_FCSTD_BYTES` itself. Parameters: no
regular expression that can backtrack on file text; `MAX_IMPORT_CELLS` (20,000) over all sheets
and sets; constraint records made and indexed by name once per sketch. Structure: links to parts
are measured once per (part, turn) (`partMemo`, `turned`), a mesh member from its facts
(`expectedOf`), so `MAX_PART_MEMBERS` counts distinct parts and turns; `MAX_COPIED_BODIES`
(20,000); **a scaled link is left out from the file alone before anything else** (`leftOutScaled`,
and the shapes import never converts it); a compound has no early refusal and S5's tolerance (both
measured and dropped). Meshes: a facet that names a point twice is dropped; a placed point past
`MAX_MESH_COORDINATE` (10 km) leaves the mesh out. Round two: a `Part::Extrusion` of a sketch with
`DirMode` Normal, `Solid` on and no taper (`extrusionPlan`) is a tree node `extrude` (the sketch
by `addSketch`, one Extrude, checked as every node; lengths bound, `Part::Extrusion` in
`PART_INPUTS`); anything else stays a stored leaf, and an extrusion at the top is a tree only
where it is rebuilt, planned after every other tree (`MAX_IMPORT_TREE_NODES` goes first to what
came in before), and a node counts against `MAX_TREE_FEATURES` as its leaf did
(`MAX_TREE_EXTRUSIONS` 1,000 bounds the rest); it is built in its unit's frame (its sketch by its
own placement, `addSketch` `local`, when in the extrusion's containers; else, or placed, a leaf).
A cancelled node or structure attempt calls `forgetRemovedPlanes`. A body's sketch
attached to a face is tried on that face first, as a loose chain's (`withFace` no longer limited
to chains). A profile's inside point tries several heights in a scan band (`BAND_HEIGHTS`). The
amendment's **Known limits** is the list of what the import doesn't do.

ADR-0154 (2026-11-19): **profiles of sketches that aren't open are found in a worker.** `sketch/regionsWorker.ts` (module worker, not the kernel's) runs `regionsJob.ts` (`detectProfilesWork`, which never remembers, `flattenRegions`, `profileFill`) one sketch at a time and answers with `FlatRegions` and the fill's arrays **as transfers**; nothing is kept between jobs but fonts and the text shaper's layout cache. `sketch/regionsClient.ts` (one per shell): `want(jobs)` in timeline order, newly shown first, `prefer(featureId)` on hover, a job no longer wanted dropped (worker restarted after 250 ms), an answer to another job ignored, `PROFILES_DEADLINE_MS` (10 s) → terminate, new worker with the fonts, entry `stopped`; three deaths → idle slices on the UI thread within `MAX_FILL_WORK`/`MAX_DESIGN_FILL_WORK`; entries by **the exact `SketchData` object** (and fonts' version when `hasText`); **`want` must never bump the store's `version`** (only results do), or the shell's memo asks again forever. **No `Profile` of a closed sketch on the UI thread:** `SketchDrawing` has `regions` (flat, closed sketches only; `regionAt` must keep `profileAt`'s answers, box test rows exact, sideways by a margin), `fill` (the worker's), `unshaded`; **the open sketch's regions never go into a drawing** (`SketchFill` and the viewport look them up by data: `sketchProfiles`, `sketchRegions`), and the shell's effects capture only `jobs`/`granted`, because callbacks of old renders keep those renders' values alive; `pick.ts` and `regionOutlines` read the flat arrays. **One budget:** `MAX_REGION_BYTES` (256 MB; flat regions `regionsBytes`, fills `FILL_BYTES_PER_VERTEX` 16 a vertex) shared by `regionVerdicts` (open sketch first, then timeline order; shaded / pickable / none; `held` = what the open sketch was granted when opened, so the others never switch during a drag); the shell's `keep` lets go of what isn't granted and asks again when it fits. **The open sketch stays synchronous** (`pinOpenSketch` names it while it is open, profiles shown or not, `openSketchProfiles` finds it; its result stays outside the budget, found once per version of its data whatever its size, and goes to the budget only when it closes or is replaced: call `closeOpenSketch` only when no sketch is open), and so do Export Sketch (one lookup per version of the data while the dialog is open: `sketchProfilesFound`), templates, the assistant's tools and the emitter; **a caller that runs per render or per pointer move must not ask for profiles it doesn't use** (`ProfileReadout` asks only for a selected profile); **feature dialogs' handles keep only region centres** (`regionCentroid`, `inkCentroids`). **Everything the UI thread keeps of detection** (the app's caches and the package's `remembered`) goes through `KeptResults`: one budget, `MAX_KEPT_PROFILE_BYTES` 64 MB and 256 results, least recently used first, counted by `keptBytes` (must stay an upper bound); never add a detection cache outside it; `KeptResults.set` keeps nothing larger than the whole budget and then lets go of nothing else. Region IDs and texts cross as a string table (`toWire`/`fromWire`) and count at 2 bytes a character (`regionsBytes`, `flatBytesOf`); fills count 68 bytes a region; **the shell passes every shown sketch with an entry to `keep`, whatever its state** (`closedSketchShows`' `keep`): a shown sketch's entry is never spare, the client keeps at most 64 spare results and takes what it accepted since the last `want` off later allowances; `fromWire` refuses a string place outside the table (the entry fails); on the UI thread a sketch asked again doesn't count its own earlier fill against `MAX_DESIGN_FILL_WORK`; the shell makes its client in an effect. Fonts reach the worker (`uiFontBytes`, `addFont`) before the jobs; the worker starts with the client. Status bar: `FindingProfiles` ("· Finding profiles 12 of 30…", only after 400 ms) and `UnshadedSketches` ("· 3 sketches not shaded, 1 can't be picked"). The viewport's `data-sketch-fills` ("shaded=3 unshaded=1 waiting=2") is for e2e. Test hooks may only lower or slow: `__extrudoRegionBudget`, `__extrudoProfilesDeadline`, `__extrudoProfilesDelay`, `__extrudoNoProfilesWorker`.

ADR-0156 (2026-11-19): **work repeated for every shown sketch is done once per sketch version.** `sketchFacts` (`packages/core/src/sketch/facts.ts`: a non-construction text, texts and fonts in entity order, line count) is kept in a `WeakMap` by the data object **only when `data`, `data.entities` and every entity are frozen**; it reads only entities' own fields (a new fact that reads more needs the deep check). `hasText`, `usedFonts`, `textBoundsSummary` and the tutorial's rectangle step read it; **a per-render check over every sketch reads `sketchFacts`, never walks `data.entities`**; `useTutorial` memoises `currentStep` by its facts (the compiler doesn't memoise a call that returns a number). **§2, curves sampled once:** each `Viewport` keeps a `SketchCurves` (`sketch/curveLines.ts`: **one `Float64Array` per sketch** with an offset and a box per kept curve; **nothing kept for a line, a point, a text or a polyline under `MIN_KEPT_POINTS` (8)**, so what it keeps stays within **twice the drawing's segment bytes** for any mix (`keptBytes`, tested; no per-curve typed arrays or objects); **only data frozen all the way through**; `retain` with the shown sketches after each change so the undo history never keeps samples); `sketchSegments(…, linesOf)` (drawing, `sketchBoundsOf`) and model picking (`PickScene.curves`: `nearestEntity`, `curveDistance`, `pickBox` curves) read it; **per-pick/per-render code takes polylines from it, never `entityPolylines` per call**; `nearestEntity` must pick what `pickEntity` picks (same arithmetic and order, `flatPolylineDistance` bit for bit, box skip only beyond reach + 1e-9 margin; `pickCurves.test.ts`); never a samples cache keyed by data without `retain`. **§3:** `nextSelection` is one pass (key `kind`\0`id`; `Set` for replace, insertion-ordered `Map` for add/toggle, the old scan only when the current selection holds an item twice); **selection changes stay linear in the items picked** (`stores-select.test.ts` counts reads). **Amendment (2026-11-19), results render what shows them:** the shell builds `ShownSketchBase` from the document only; `ShownSketchesProvider` (`shell/shownSketches.tsx`, around the shell's tree, `'use no memo'`) subscribes to the profile client and `unbuiltFills`, adds results (`withResults`, the old rules, **the open sketch's claim checked again for a failed fill** (`fillFailed(openSketchProfiles(data))`: `noteUnbuiltFill` renders the provider, not the shell; the base keeps no profiles); **never writes into the base's drawings or jobs**) and serves `useShownDrawings` (DialogViewport) and `useSketchShading` (the timeline's `UnshadedSketches`); **nothing in `Shell` subscribes to the profile client or reads a drawing's regions/fill/unshaded** (the compiler didn't compile `Shell` then: a render of it rendered everything; it does since ADR-0159's amendment of 2026-11-24, and the rule stands); a drawing whose results didn't change stays the same object and `Sketches` memoises items (`ShownSketch`, `ShownFill`); the timeline's chip is `memo(TimelineChip)` with stable `select`/`live`/`moving` and one `featureProblem` object per status object; render counts are tested (`shownSketches.test.tsx` with stand-ins, `Sketches.renders.test.tsx` with the real `Sketches`, `Timeline.renders.test.tsx` with the real `Timeline`; no test renders `Shell`).

ADR-0159 (the owner, 2026-11-23): **what the shell hands down stays the same while it doesn't change.** §1: `apps/web/src/compiler.test.ts` runs `oxc-transform-react` (target 19, lint mode, the build's settings) over `apps/web/src` (no tests, `.d.ts` or workers), names each skipped component or hook by its top-level declaration and compares with `apps/web/compiler-skips.json` (73 since `Shell` compiles, 2026-11-24; `DialogViewport` among them); **a component that compiles must keep compiling** (a newly skipped one fails; add it to the list only on purpose, said in the PR) and **a listed one that compiles now must come off the list** (the list only shrinks); `EXTRUDO_UPDATE_COMPILER_SKIPS=1` rewrites it (then `pnpm format`). The list tracks components, not reasons (a new diagnostic in a listed component passes); 60 s timeout. A compiled child re-renders with an uncompiled parent but reuses its memoised parts while its props stay the same objects: keep props that fan out (tiles, chips, sketch drawings) stable. **Amendment (2026-11-23), §2 sketch drawings kept:** `ShownSketchesProvider` runs the shell's base through `keepDrawings` (`shell/shownSketches.tsx`) before `withResults`: **a drawing that draws the same as the last one for its sketch ID is that object** (`data` and `status` by identity, every other field by value, `drawsTheSame`), so a document change draws only the sketches it changed; it **never writes into the base** (replaced items are copies) and keeps only the current drawings; no new effect in the provider, the shell's `sketchBase` memo untouched; a new large or identity-meaningful `SketchDrawing` field goes into the identity list; **"draws the same" covers only the drawing: an outside input read in render resets the kept drawings — a new fonts version keeps nothing** (the open sketch's fill reads the profile cache by data and fonts version; the kept map carries its version); tested in `shownSketches.test.tsx` and `Sketches.renders.test.tsx` (an edit in 1 of 30 sketches renders 1). **Amendment (2026-11-23), §3 chip order:** the timeline's `order` is memoised on the features' IDs (one joined key), not on `doc.features`, so an edit inside a feature renders only its chip; **props the chips share depend on the IDs, never on the feature objects**; tested in `Timeline.renders.test.tsx` (10 edits in 1 of 30 render 10 chips; a swap renders 30). **Amendment (2026-11-23), §4 stable callbacks:** `useLatest(fn)` (`shell/latest.ts`: the same function, calling the latest `fn`, taken in `useInsertionEffect`) gives the toolbar `onRun` and the app bar `onTutorial`/`helpTool`; **a callback the shell hands to the toolbar or the app bar is never inline or made in its render**; call `useLatest`'s result from events and effects only; the existing render-time refs (`runRef`…) were left as they were (superseded by §6: none is written in render now); tile reuse rests on `Toolbar` staying compiled (§1); `latest.test.tsx`. **Vitest runs the React Compiler on jsdom-environment tests** (they get the app's code as built; node-environment tests get it uncompiled; corrected 2026-11-24). **Amendment (2026-11-24), §5 bodies keep their props:** `useBodyProps` (`viewport/bodyProps.ts`) gives `Scene` the accent and the analyses' objects, each kept while its parts are; `Body` is `memo`; `Bodies` hands it the **shared** section and thickness objects (no object per body per render) and planes from `planesOf` (a `WeakMap` by the immutable clips array: **the compiler drops `Bodies`' `useMemo(clipPlanes)`**, so never rely on that memo); marks not memoised (no gain); a body reads nothing outside its props in render (camera, pixel ratio, line resolution per frame; colours, flags in layout effects); **a new outside input must come in as a prop or be read per frame/in an effect**; `Bodies.renders.test.tsx`, `bodyProps.test.tsx`. **Amendment (2026-11-24), §6 `Shell` compiles:** `Shell` is on `compiler.test.ts`'s must-compile list with a forward-reference check (`forwardReferences` on Vite's `parseAst`); **no ref written in its render** (the 16 refs get their value in insertion effects; values read through functions called in render — the action creators' getters, the file commands, the Ctrl+Z route's update notice — are `Later` boxes, `useLater`/`useLaterValue` in `shell/latest.ts`); **never read a ref or a `Later` during a render** (a child's render would see the last commit's value: the recompute error's Edit asks `canEditFeature(…, hasFeatureDialog(dialogs, type))` from `featureActions.ts` because the notification history asks it while rendering); **no name used in a closure before its declaration** (the compiler then rebuilds that value with the closure); `import()`s come from module-level loaders; complete dependency lists, and a memo whose list the compiler and Biome read differently (a state setter) is left to the compiler; `sketchBase` stays a manual memo (pins the open sketch inside the guard; the compiler moves `closeOpenSketch()` out, so it runs every render while none is open; both idempotent); **every value `Shell` hands down comes from a memo guard** (`unguardedValues` in `compiler.test.ts`; a closure reading a ref, e.g. `runRef` in the dialogs' commands, left the commands and shortcuts unmemoised until boxed; `dialogCommands` and `commands` stay hand-memoised); **a command's keys come from `useKeysFor()` handed to `buildCommands` as `keysFor`**, never the module `keysFor` in render; the debug dialog route has a Suspense boundary above `AppShell` (it only waits for the lazy `DialogDebug`); moved blocks carry no layout or passive effect; readers of every moved ref listed in the ADR (all events, passive effects, subscriptions or async; no transitions, no Suspense above `Shell`). **Amendment (2026-11-24), §7 browser rows:** `SketchLeaf` is `memo` (takes `index`/`marker`/`count` numbers, the browser's `onPickFeature`, `iconCategory`/`rowAttribute` strings; builds `position`, the pick closure and the icon itself); `BodyLeaf = memo(BodyRow, …)` compares the entry with `sameBodyEntry` (`shell/bodies.ts`: fields by identity, `meta` field by field; **a new `BodyEntry` field holding an object `bodyEntries` makes anew needs its own comparison there**); a body row gets `selected` and reads the selection through `selection()`, the browser's `useLatest(() => selectedBodies)` (**call it from handlers only**); `Shell` hands the browser `pickBody`/`hoverBody` from `useLatest` and the assembly hint `runLatest`; **no object, closure or element made per row in the browser's render**; exceptions: `AppearancePanel` gets the entry (mounted only while its popover is open), the Project tool's `onPickFeature` is made in `Shell`'s render, a marker move, a feature added/deleted/moved or a new `featureActions` renders every sketch row, a new `doc.components` every body row, an open row menu renders with its row only; `BrowserPanel.renders.test.tsx` (real `BrowserPanel`, devtools-hook counter that skips a comparator memo's wrapper fiber, tag 14), `bodies.test.ts`.

ADR-0170 (2026-12-10): **one editing tab per design; any other tab of the browser is read-only.** Files: `apps/web/src/project/editingTab.ts` (`createEditingTabs`, the seat `claim`/`editHere`/`takeOver`/`back`/`onTakeOver`/`handOver`/`close`, its request lifecycle (`begin`, `ask`, `resume`, `gaveUp`) and `honour`, `EditingTabs.ifFree`/`leave(first)`, `ALWAYS_EDITING`, `webEditingTabs` (test hook `window.__extrudoTakeOverMs`, may only shorten), `TAKE_OVER_REFUSED`, `TAKE_OVER_ANSWER_MS`, `OPEN_ANSWER_MS`, `HAND_OVER_WAIT_MS`; test doubles in `editingTabTesting.ts`: Web Locks' "grantable", grants, messages and query answers held back and let go in any order, and a frozen tab whose granted callbacks wait for `thaw`), `leaving.ts` (`watchLeaving`, `beforeLeaving`, `pageWrites`), `handOver.ts` (`storeThenHandOver`), `readToEdit.ts` (`readProject`, `readToEdit`), `readOnly.ts` (`READ_ONLY_TEXT`, `ReadOnlyError`, `readOnlyProjects`, `readOnlyPlatform`, `readOnlyAutosaver`), `EditingNotice.tsx` (live region, `takeNoticeFocus`, `noticeFocusAfterEdit`), `ProjectPage.tsx` (claim before anything is read; the editor keyed by a generation; `useEditingRole`; `Loaded.unsaved`/`from`), `platform/rescue.ts` (`recoverRescue`, `readRescue`, `recoverRescued(…, under)`, `webRescue(…, writes)`), `platform/folders.ts` (the linked write stops with `pageWrites`), storage `createBrowserProjectStore({ writes })`, `fencedFiles`, `fencedIndex`, `opfsFiles(root, writes)`, `WritesStoppedError`, core `createDocumentStore`'s `readOnly`, `Platform.editingTabs` (web only), `allStored(id)`, `storingOutside`, `commands.tsx` (`READ_ONLY_TOOLS`, `runsReadOnly`, `readOnlyCommands`), `readOnly` props on `AppShell`, `AppBar` (the pill `data-read-only-pill`, focusable, `#read-only-hint`), `Toolbar` (tiles and plugin features), `Timeline` (the chips' `<ol>` inert), `BrowserPanel` (`BrowserReadOnly`, `BrowserRefuse`/`onRefuse`, `useChangeKeys`, `BrowserMenu`, `useRenaming`, `EyeToggle view`, `Folder view` for Origin and Analysis, no body drag), `FeatureDialogActions.readOnly`, `AppShellProps.viewNotice`. **Rules:** the truth is the Web Lock `extrudo-editing:<id>`, never stolen; `BroadcastChannel` messages are hints (a lost one may refuse or delay, never make two editing tabs), each request has a `req` id and an answer only counts for its own request; **a request lives from its ask to its end (granted, "can't save", no answer in `TAKE_OVER_ANSWER_MS`, or no lock within `HAND_OVER_WAIT_MS` after "handing over") and nothing of it outlives the end**, but for a late "handing over" to a take-over that ended with no answer, which within `HAND_OVER_WAIT_MS` has the asker wait again for what is left; busy is bounded by both; **every ask is answered as the role is, and again after every change of role (`honour`)**, so an ask landing while a grant is decided is not lost; an ask answered by any tab is dropped from `heard` (a waiting asker holds the ask lock); **the tab holds the lock, not the page**: same-tab reopen and StrictMode reuse it, and it is let go only once no page edits and the `tails` (`allStored(id)` + `linkedEnded(id)`, of that design only, the rescue copy's store before an edit included) have ended, with no bound; a handed-over hold is `promised` and never reused by its tab; a waiting tab granted the lock while `extrudo-editing-ask:<id>` is held (or a request was heard) lets it go and queues again; **a tab holding the lock without editing (B) lets it go at once to any ask**, so an opening or reloading tab edits without a click (`OPEN_ANSWER_MS` bounds the wait when nobody answers); B never switches by itself. **A rescue copy goes into storage only under the design's lock and before the design is read to edit it** (`readToEdit`; start-up recovery through `ifFree`); **a copy that can't be stored opens as unsaved changes** (autosave `store()` at once; copy kept until a save succeeds). **A read-only page changes nothing, enforced in two places, not by the greyed controls:** the document store's `readOnly` (every mutating method a silent no-op) and `readOnlyPlatform` (no write of the design: refused, or skipped in silence for thumbnail, model cache, attachment tidying; no rescue copy; no `folders`/`externalFiles`, so no linked project); no autosaver, no first thumbnail. **A new command or tool is unavailable in a read-only tab unless added to `runsReadOnly`'s lists**; a row or renameable folder key that would change the design says why instead of doing nothing; view-state folders and eyes pass `view`. **The hand-over never freezes the document:** it checks saving works, then (in time) answers and turns read-only like leaving the page, the read-only page showing the closing store's document as rendered; "can't save" only for a failed save; a refusal touches nothing. A failed "Edit here"/take-over load goes back to B (`seat.back()`); a failed first load holds no lock. **Back/forward cache: on `pagehide` with `persisted` (Chrome fires it before `visibilitychange`) a page holding or waiting for a lock puts its rescue copies (rescuers return whether the copy was put); only if every copy was put does it stop writing (`pageWrites()` false) and let go (`leave(first)`: queued ask-lock request withdrawn, a later grant let go at once), else it keeps writing, keeps its locks and does not reload; `pageshow` with `persisted` or turning visible reloads a page that let go, once.** The stop reaches writes that check `pageWrites()` afterwards: store file and index calls that start then, an OPFS write checked before creating its handles (no file made) and before `close` (aborted), the linked write likewise (before the handle, before `createWritable`, before `close`), the rescue store, the autosave flush on leaving (not started). It does not reach a write already inside `close()`, nor an IndexedDB `put` already issued. An opener answered "handing over" waits for the lock up to `HAND_OVER_WAIT_MS`. A refused take-over's toast is dismissed, and focus goes to the name, if a late answer makes the tab edit. Any new write path of the design must honour `pageWrites`. Desktop, in-memory platform and no Web Locks: `ALWAYS_EDITING`. Tests: `editingTab.test.ts` (fake timers), `leaving.test.ts`, `handOver.test.ts`, `readToEdit.test.ts`, `readOnly.test.ts`, `platform/rescue.test.ts`, storage `files.test.ts` (the write fence), core `stores.test.ts`, `autosave.test.ts`, `BrowserPanel.renders.test.tsx`, e2e `e2e/two-tabs.spec.ts` and `e2e/two-tabs-bfcache.spec.ts`.

ADR-0171 (P6-27 S1, 2026-12-13): **agent tools, round two** (parameters, timeline, answers that say more; no schema or core-command change). Files: `apps/web/src/agent/schemas.ts` (the new inputs and descriptions), `tools.ts` (`parameterCommands`, `parameterAnswer`, `positionIndex`, `rolledBack`, `insertFromApi(…, index)`, `curvesOf`, `screenshot(ctx, …)`, the handlers `set_parameters`, `remove_parameter`, `rename_parameter`, `move_feature`, `move_marker`, and `runTool`'s note), `revision.ts` (`revisionOf`, `noteChanges`, `markSeen`), `change.ts` (`revision` in the answer; `AgentContext.drawWaitMs`/`drawRetryMs`), `host.ts` (`exportModel(format, bodies?)`, `exportedEntries`), `useAgentHost.ts`, `testing.ts`/`kernelTesting.ts` (`recomputes()`, latest-wins as the app's recomputer), the skill (`SKILL.md`, `references/examples.md`, generated `tools.md`), `apps/desktop/scripts/mcp-client.mjs`. **Rules a change must keep:** every change is still one `change` (undo step `Agent: <what>`); a refusal changes nothing. **Parameters:** `set_parameter` takes `comment` and `group` (`''` clears either) and needs `expression` only for a new parameter; `set_parameters` is **one `host.apply`**: new parameters first (`addParameter` with `inferUnit`, then `setParameterGroup`), then the changes (`updateParameter`, `setParameterGroup`), each command run first on a scratch `createDocumentStore(doc)` so a refusal reads `parameters.<i>.<key>: …` and nothing was applied; a name listed twice is refused; `remove_parameter` is `removeParameter` on a user parameter only (the refusal already names the users); `rename_parameter` is `updateParameter` for a user parameter, else `renameModelParameter`; all through `host.apply`. A path that is a prefix of an input path is built with `join` so the settings inventory never reads it as a preference key. **Timeline:** `positionIndex(doc, { after, before })` (both: "Give after or before, not both."; unknown: "There is no feature …"); `add_feature`/`add_sketch` insert at it (several features at index, index+1, …; `checkNewReferences` over each feature's `storedRefs` refuses a position before a feature it uses); an index past the marker gives `rolledBack: true`; `move_feature` computes `moveFeature`'s index (where it ends up) from the timeline without the moved feature and answers `moveProblem`'s sentence; `move_marker` answers `{ marker, rolledBack }`. **`check_interference`** answers `{ checked, hidden?, interferences }` and is an error for fewer than two bodies, naming them and the hidden ones (never `[]`). **Revision:** `revisionOf(store)` counts changes of `state.doc` since the store was first asked (a `WeakMap`, one subscription); `runTool`, for every tool with a host, reads `noteChanges` before the tool runs (the document is compared with the one the last call left, by identity; nothing before the first call), calls `markSeen` after it ends (also after a failure; on the host open then, as `open_design` changes it) and, when there was a note and the host is the same, appends a second text block "Changed in the app since your last call: <json>. Read get_design before you rely on what you knew."; `revision` is in `get_design`, every change's answer and `undo`/`redo`. **`export`** takes `bodies` (resolved with `resolveBodyRefs`, hidden ones included; no `path`: main still writes only to `agent-exports`) and names the bodies written; `exportedEntries` is the one rule for which bodies go (given, else shown, else all) for the host and the answer. **`screenshot`** tries again every 200 ms for up to 5 s while the snapshot is null (delays injectable on `AgentContext`), bodies that are all hidden are refused at once without asking the view. **Curves:** `curvesOf` gives `from`/`to`, `center`/`radius`, `construction` and (for `add_sketch`) `shape`, from the same per-shape curve lists `regions[].shapes` uses; a rectangle's lines always run `from → (to.x, from.y) → to → (from.x, to.y) → from` (a centred one from its bottom-left corner, then two construction diagonals). Tests: `tools.test.ts` (the ADR-0171 `describe`s), `revision.test.ts`, `tools.kernel.test.ts` (curves, `before` a fillet, `set_parameters` in one recompute), `skill.test.ts` (the new worked example). **Slice 2 (measuring by name; amendment of 2026-12-13).** Files: kernel half `packages/kernel/src/inspect.ts` (`NamedTarget`, `BodyTopology`, `bodyTopology`, `TOPOLOGY_LIMIT`), `service.ts` (`inspectNamed`, `topology`), `recompute/engine.ts` (`namedBody`, `indexOfName`), `features/blamed-edges.ts` (`blamedEdges`), core's `FeatureStatus.edges`/`BlamedEdge`; agent half `agent/tools.ts` (`measure`, `get_topology`, `measureTarget`, `bodyId`), `change.ts` (`timeline`'s `edges`, `edgeBetweenOf`, `round3`/`roundDeep`), `host.ts` (`AgentHost.measure`/`topology`), `useAgentHost.ts` (calls the `Recomputer`'s `inspectNamed`/`topology`; "The geometry kernel isn't ready yet." when missing), `testing.ts`/`kernelTesting.ts`. **Rules a change must keep:** targets are **persistent names, never indices** (`edgeBetween: [f, f]` becomes `edgeName(...)`; an edge's `edgeBetween` is given only when `edgeName(faces)` equals its name, since an edge with `@n` on it can't be said that way, else `faces`); `measure` takes one or two items (`{ body, face | edge | edgeBetween | vertex }`, at most one key, none = the body), no free point; a feature id stands for the body it made (`resolveBodyRefs`, refusal `items.<i>.body: …`); both tools are **read tools**: not in `CHANGE_TOOLS`, no undo step, no `revision` bump, they wait for the recompute and answer "The model isn't computed: …" without one; the answer is the kernel's `Inspection` with its field names, each item prefixed with its `body` and the name given, every number rounded to 3 decimals (`roundDeep`); a kernel refusal "<body> has no <kind> named <name>." is found by retrying the items one at a time and comes back as `items.<i>.<key>: <message> get_topology lists a body's face and edge names.`; `get_topology` answers `{ body, counts, faces, edges? }` or, past `TOPOLOGY_LIMIT` (2000 faces plus the edges asked for), `{ body, counts, over: true, limit }`. **`FeatureStatus.edges` is store state, not the document** (nothing in the file format changes): the evaluators fill it from the diagnosis they already make (`FilletError`, `ChamferError`, a warning's left-out chains), the **message text for a person is unchanged** ("Edge 13 …" counts as the app's selection list does), and `timeline(host)` adds `edges: [{ body, edge, edgeBetween?, at }]` to an entry whose shown status is `error` or `warning`, so `get_design`, `get_feature` and every change's `problems` carry them. Tests: `tools.test.ts` ("measuring"), `tools.kernel.test.ts` ("measuring by name"), `inspect-named.test.ts`, the fillet and chamfer tests of the kernel, `skill.test.ts` (the `jsonc` example is checked for valid input, not run), `apps/desktop/scripts/mcp-client.mjs` (`measuring`). **Slice 3 (2026-12-13), editing a sketch:** `AgentHost.solveSketch(feature, data?)` (`agent/sketchSolve.ts`'s `solveSketchWith`; the shell's from the sketch tools' host, `ToolHost.solveSketch`, the kernel test host's from its own solver, the fake's a stub) **solves and stores nothing**, and **`solveSketch` never runs on the shared solver while a sketch is open** (`ToolHost.solveSketch` answers undefined in sketch mode: `solve` ends a drag and swaps the solver's systems; `get_feature` then has no `freedom`); `freedomOf` reads its `status` (`free`: curves whose own or a point's status is free; `over`), left out while the solver isn't in, read after the step is stored for `add_sketch`/`edit_sketch`; `dimensionsOf` lists `{ id, parameter?, expression, value, driven?, on }` (a point stands for its curve, the fixed origin point is left out). **`edit_sketch` is one `change` (`Agent: Edit <name>`)**, parts in the order remove → set → dimensions → add, **each through `h.apply`** and each reading the document the part before left; refused when the sketch is open in the app (`openSketch`). **`set` solves itself because the settle rule (`'changed'`) never solves a geometry-only move**: points moved with their `coincident` group (not when a member is fixed or projected), one `solveSketch` of the moved copy, one `setSketchGeometry`; refused when it fails (or `collapses`) while the stored sketch solves, **never stores unsolved moves** (no solver: "The sketch solver isn't ready: try again."); `unmet` = entries off by > 1e-4 after the whole edit. **Curve ids are kept** by `set`; `remove` is one `removeFromSketch` (curves and dimensions only); `dimensions` checks each expression by `dimensionUnit` (`dimensions.<i>.expression`) before `updateSketchDimension`, the settle's refusal is the answer; `add` draws with `shapeDrawer(k, doc, 'add', sketchOrigin(existing))` into a `SketchBuilder` over `emptyAdd()` with `newId()` ids (the handle `collect`s the sketch plus what is drawn) and one `addToSketch`, new driving dimensions named `d<n>` as the API's `namedDimensions` does. **Ids from an agent are looked up as own keys only** (`own(record, id)`, `Object.hasOwn`; core's `removeFromSketch`, `updateSketchDimension` and `changeSketch` check existence the same way), so `__proto__` or `constructor` get the ordinary refusal and never reach `Object.prototype`. `edit_feature` on a sketch answers "Use edit_sketch to change a sketch.". An arc shape's `radius` is a radius dimension. Tests: `tools.test.ts` (`edit_sketch and freedom`), `tools.kernel.test.ts` (`editing a sketch on the real solver and kernel`).

