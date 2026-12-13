# 04 — User Interface Specification

Reference for concepts: the public help of established desktop CAD tools. Use
it to understand *behaviour* only. Never copy their icons, images, text or
branding.

## 1. Design language

The full visual system (logo, colour tokens, type, radius, motion, icon
brief, voice) is in **`05-brand.md`**. In short:

- **Feel:** fast, precise, friendly. The playfulness comes from motion,
  colour-coded icons and the glowing viewport, not from cartoons.
- **Themes:** **dark "Slate" is the default** (graphite panels, glowing
  blue-grey viewport); light is a full alternative. The viewport always has
  a soft radial glow and a fading grid.
- **Accent:** amber for selection, primary actions and the timeline marker;
  sketch blue for sketch geometry.
- **Colour by tool category** (icons and timeline chips share it): Sketch =
  blue, Create = green, Modify = coral, Construct = violet, Inspect = teal,
  Insert = pink, Export/Make = yellow, the Home tab's file actions = neutral
  grey (`file`, ADR-0079). Status colours always pair with a
  glyph: ✓ ok, ⚠ warning, ✕ error.
- **Icons:** a custom two-tone set (24 px grid, 1.75 px stroke, 22% fill in
  the category colour). Lucide for generic UI icons.
- **Typography:** Instrument Sans (UI) and JetBrains Mono (values). Both are
  OFL and bundled.
- **Shape:** rounded corners (6–16 px by element size), shadows only on
  raised surfaces, generous hit targets (32 px toolbar buttons, 40 px
  primary tools), motion 120–200 ms (off under `prefers-reduced-motion`).

## 2. Layout

```
┌────────────────────────────────────────────────────────────────────────────┐
│ ◆ extrudo. HOME SOLID MODIFY CONSTRUCT 3D PRINT │ ⟲ ⟳ ▦ 🔍   Name • Saved   🕘 ⚙ ? │          Top bar
├────────────────────────────────────────────────────────────────────────────┤
│ CREATE  │ PRIMITIVES │ FEATURES │ PATTERN │ PROGRAM                         │  Tool groups
├───────────────┬──────────────────────────────────────────────┬─────────────┤
│ BROWSER       │                                              │   ┌─────┐   │
│ ▾ ⚙ Document  │                                              │   │VIEW │   │  ViewCube
│ ▸ 👁 Views     │                                              │   │CUBE │   │
│ ▾ 👁 Origin    │                 3D VIEWPORT                   │   └─────┘   │
│ ▾ 👁 Sketches  │                                              │             │
│   Sketch1     │                                              │ ┌─────────┐ │
│ ▾ 👁 Bodies    │                                              │ │ COMMAND │ │  Feature dialog /
│   Body1       │                                              │ │ DIALOG  │ │  Sketch palette
│               │                                              │ └─────────┘ │  (right side)
│               │   ↖ ⟳ ✋ 🔍 │ ⊡ │ ◧ style │ ▦ grid │ ◫ views    │             │  Nav bar (bottom
├───────────────┴──────────────────────────────────────────────┴─────────────┤  center, floating)
│ [✎S1][▮E1][✎S2][▯E2][◠F1]▼[◡C1]                                │ status bar  │  Timeline
└────────────────────────────────────────────────────────────────────────────┘
```

- **Top bar** (ADR-0079, one row of 40 px): the logo (a link to all designs),
  the toolbar's tabs, a separator, then search (the search drops from the button
  over a dimmed page; Ctrl+K; R3-05), undo and redo. The project name and the save
  state (a dot and its word) sit together, centred between redo and the
  right-hand buttons: version history and the **Menu** (four squares; ADR-0090).
  The Menu opens one panel, as wide as its rail, in three bands:
  **the rail**, one row of icon controls with a tooltip each — Mouse controls
  (a segmented control: Crank, Spindle, Glide, Blender, Slicer, Trackpad; the
  tooltip's hint is the preset's bindings, R3-03), a divider, the toggles Auto-project body edges,
  Auto-project sketch curves, Auto-project face outline and Radial right-click menu, a second divider and
  the Theme (System by default, Light, Dark); **two columns**, App (Search…,
  Settings…, About Extrudo, then Close design on the web or Quit on the
  desktop) and Learn (Help for \<tool\>, User Guide, Tutorial, Online
  Tutorials, Examples, Tool Reference); and **the version strip** (a dot and a
  word for the update state, the version, Restart on the desktop or Reload on
  the web while an update is ready, Check now on the desktop and GitHub).
  Rail controls leave the panel open; an item runs and closes it. Arrow keys
  move within a rail group or a column, Tab between them, Escape closes.
  **About Extrudo** (ADR-0085, also Ctrl+K "About Extrudo", the home
  bar's About and the macOS app
  menu) opens a dialog: the logo (click to replay it being sketched and extruded),
  the version and channel, then Build, Running on and Engines, Copy details, links
  and the credits. The tab labels
  sit on the wordmark's baseline. There is no File menu: its items are the Home
  tab (on the desktop app also Open File, Save As and Open Recent, and the Menu's
  strip has Check now); Windows and Linux have no native menu bar either, macOS
  keeps the system one (ADR-0075). Below 1024 px the wordmark goes; when the title group doesn't fit, the save
  word goes first (the dot stays), then the name truncates (ADR-0079, round 2). Tool tiles are a fixed 64 px wide, an icon over a label of up to two 11 px lines that shows the tool's full
  name when it fits and its short name otherwise (ADR-0079, round 3); a tool has a
  tile whenever there is room, and the ▾ menu holds only what the fit rule moved.
- **Versions** (P2-14, ADR-0036): Ctrl+S, Home › Save Version or
  Version History, the clock icon beside the project name, or the
  search open one dialog: a Description field with Save version on top
  (Enter saves V<n> and closes; a toast says so), then the saved
  versions newest first (V<n>, description, when, the name if it has
  changed) with Open copy (a new design, "<name> V<n>") and Restore (one
  undo step, "Restore version"; what was there is kept as a version
  first, "Before restoring V<n>", unless the newest version already
  holds it). Restore ends an open sketch or feature dialog first.
- **No workspace switcher** (removed 2026-09-27): no second workspace is
  planned, and a one-item dropdown did nothing. The Make tab covers the
  printing "mode".
- **Tabs** (ADR-0079): `HOME` (the design as a whole: New Design, All
  Designs; Save Version, Version History; **Import**: Import .extrudo, Import
  Model, Import SVG/DXF, Canvas; **Export**: Export .extrudo, Export as Script,
  Export Model, Save to Linked Folder (two groups since the owner's UI
  review 3, R3-09, where there was one Files group); Parameters, Customizer),
  `SOLID` (default: Create, Primitives, Features, Pattern, Program, Component),
  `MODIFY` (Modify, Transform), `CONSTRUCT` (Planes, Axes, Points, and
  **Inspect**: Measure, Annotate, Section Analysis — there is no Inspect tab since R3-10,
  a tab of two tools took room) and `3D PRINT` (our addition: export,
  orientation, overhang, slicer hand-off, mass/filament). **Plugins…** is an
  item of the app menu and a Ctrl+K command (R3-12), not a tile. `SKETCH` shows only while editing
  a sketch, replacing every tab but HOME: 3D PRINT goes too (the owner's UI
  review 3, R3-11), since its tools work on bodies and SKETCH keeps its own
  Export Sketch. A sketch selects SKETCH whichever tab was selected, and
  finishing it brings the model's tabs back with SOLID selected. Home's
  model-only tools (Import, Canvas, Customizer) say "Finish the sketch to use
  …" in a sketch: in search, by their keys, and as a message when their tile is
  clicked, as the drawing's "Finish the drawing to use …" does.
- **Toolbars fit the window** (ADR-0079 §3): when the selected tab's groups
  are wider than the window, the group with the most visible tiles moves its
  last tile to the front of its ▾ menu, one at a time (equally full: the
  earlier group), until the row fits; a group keeps one tile at least, and
  widening brings them back. A group's ▾ lists only what isn't a tile (moved
  tiles, tools that are never tiles, the Create group's plugin features).
- **Export model** (P2-12, ADR-0034): Make › Export, Home › Export
  Model, or a body's menu (that body). A small dialog: the
  bodies as checkboxes (the selection's bodies, else every shown body),
  the format (3MF first, "for slicers"; STL; STEP), and for meshes
  Coarse / Medium / Fine or Custom (deviation and angle fields). The
  summary line says what the file holds ("1 body, 620 triangles,
  watertight", or which bodies aren't closed) before Export saves it.
  Format and resolution are remembered.
- **Measure** (P2-13, ADR-0035): Construct › Inspect › Measure or Make › Prepare,
  key `I`. A panel where feature dialogs open, pressed like a tool
  (Esc or Close ends it; the selection stays). It measures the model
  selection: a plain click adds until two things are picked, the next
  starts again with itself; Shift toggles. One thing: a body's volume,
  area and centre; a face's type, area, radius and diameter or normal;
  an edge's type, length, radius, sweep, centre; a vertex's position.
  Two: "Between" first (minimum distance with its ΔX, ΔY, ΔZ, the angle
  where both have a direction, the centre distance of holes, circles
  and vertices), with a dashed line and label between the closest
  points in the view. Three or more: totals. Always the bounding box.
  Sketch points and curves (picked in the model), origin and construction
  axes and planes, and construction points measure too (P3-17): a curve's
  length, radius and centre, a plane's origin and normal, an axis's
  direction; between them (or with a vertex or straight edge) the distance,
  and with a face or a curve the angle and centre distance only.
  Values are in the document's unit and precision and can be selected
  to copy.
- **Section Analysis** (P3-09, ADR-0045): Construct › Inspect › Section Analysis, `Shift+S`, the
  context list's "Section Here" on a flat face. A panel in the same
  corner as Measure (Esc or Done closes it; the section stays). A new
  section asks for a plane: click an origin plane, a construction plane
  or a flat face in the view, or a button in the panel (a flat face
  selected beforehand is taken at once). The model is then cut away on
  the side the arrow points to, through the middle of the part, and the
  cut is filled with the body's colour tinted teal and hatched. The panel
  has the plane ("Change"), the Offset (an expression field), Flip and
  "Show section"; the arrow's handle in the view drags the offset, with
  the same snapping as a dialog's arrows. Faces, edges and silhouettes
  are clipped, the grid, origin and sketches aren't; a click passes
  through what is cut away and is stopped by the cap. The section is view
  state, not part of the design: it is not saved, not undone, and stays
  while the model is edited. The browser's Analysis folder lists it (click
  to edit; the eye turns it off and on; the menu removes it). Sketch mode
  draws the model without it.
- **Print aids** (P3-10, ADR-0048), all in Make › Prepare. *Print Info*:
  a panel like Measure's. Material (PLA, PETG, ABS, TPU with their g/cm³, or
  Custom density as an expression field) and filament diameter (1.75 or
  2.85 mm) above, then the print itself — Walls, Line width, Infill and Price
  per kg, every one an expression field, all in the `print.material`
  preference; below, the solid volume, what a print of it takes ("Printed
  (est.)"), its weight, filament length and cost of the selected bodies (a face
  or edge counts for its body) or, with none selected, of every shown body. The
  note "An estimate: walls and infill as set, no supports" says what the number
  is. The choice is remembered. *Overhang Analysis*: a panel with
  an Angle (an expression field, 0–90°, 45° default), Down (-Z the bed, +Z,
  ±Y, ±X) and "Show overhangs", and a line saying how many faces and how much
  area overhang. Faces whose normal points more than the angle below the
  horizontal are shaded red (the error colour, both themes); faces lying on the
  lowest level of the model are not overhangs. It is view state like the
  section: not saved, not undone; closing the panel leaves the shading on;
  the browser's Analysis folder has its row (click to edit, eye, menu with
  Remove). It works with a section on and is off in sketch mode. *Place on
  Bed*: a dialog with one Face field (a flat face selected beforehand is taken
  at once); the preview shows the body turned so the face lies on the bed
  (z = 0); a warning says when part of the body would end up below it. Also
  "Place on Bed" in the context list of a flat face.
- **Components** (P6-05 S3–S5, S9, ADR-0081 §6). Solid › **Assemble** group
  (named Component until #74): New Component (no key; the selected bodies, or
  an empty one, which it activates) and Joint (`J`); search finds both by
  "assembly" too. With two or more bodies and no component, the Bodies folder
  ends with the **assembly hint** (`[data-assembly-hint]`: one line, a New
  Component button and a close button that sets `browser.assemblyHint` to
  false for good; model mode only). In the browser the Bodies folder lists a nested
  row per component first (count badge, eye shown → ghost → hidden, `F2`
  rename, a filled marker while active), its bodies and the joints whose moving
  side it is under it; loose bodies follow at the folder's own level. A click
  selects its bodies; a body row dragged onto it joins it, onto the Bodies
  header leaves. Its menu: Activate/Deactivate, Isolate/Exit Isolation, Move
  Component, Copy Component, Export Component…, Delete Component. The **status
  bar** says "Active: Lid" (menu: Deactivate); the **isolation bar** at the
  top centre of the view says "Showing Lid only" with Exit isolation, next to
  the pose bar (J2). Print Info lists a row per component under its totals,
  "Loose bodies" for the rest.
- **Joint clearance** (P6-05 J3, ADR-0081 §4). A revolute or slider joint's
  row has **Check Clearance** (also Ctrl+K "Check Joint Clearance", on the
  joint being checked or the only joint that moves): it opens the Joint panel
  (the pose) with its Clearance section under the pose and runs the check at
  once. The section has "Minimum gap" (an
  expression field; the design's `tolerance` parameter when it has one, else
  0.2 mm), a "Check clearance" button that reads "Checking 12 of 36…" with
  Cancel while it runs, and the result's lines: "Tightest gap 0.30 mm at
  0°–90°" (a flat minimum is a range), "Tightest gap 0.18 mm at 72°", "Under
  0.3 mm from 64° to 81°", "Collides from 64.2° to 81.0° (3.2 mm³ at 72°)" and
  "No collision from 0° to 90°."; each line has **Show**, which poses the joint
  there. A change to the design after a check
  says "The design changed: check again." The check samples the motion in the
  kernel worker (every other body counts, hidden and ghosts too: a clearance is
  the design's, not the view's). At the pose shown (as built when the joint
  isn't posed), the tightest gap has a leader between its two closest points
  with the gap on it when that is the pose it was found at, and the faces of a
  collision whose range holds that pose are tinted in the error colour. It is
  view state like the wall-thickness check: closing the Joint panel stops a
  running check and keeps the result; the browser's Analysis folder has the row
  "Clearance · Hinge" (click to open the Joint panel on it, eye hides the marks,
  menu Remove). The section checks one joint at a time: opened on another
  joint, it starts a new check there.
- **Tool groups:** each group shows 3–6 most-used tools as buttons plus a
  dropdown with the full list. Users can pin tools to the toolbar.
- **Browser (left):** collapsible tree with an eye toggle per item and
  folder. Right-click menus. Items highlight in the viewport on hover.
  Rename with F2. The collapsed **Document settings** folder at the top
  sets the design's Units (`mm`, `cm`, `m`, `in`), Precision and, in an
  inch design, Fractions, each change one undoable command (ADR-0113). It floats over the view's left edge in frosted glass,
  like the nav bar: the view runs on behind it, so hiding, showing or
  resizing it never moves the model. Hiding it slides it out to the left
  in 200 ms (`--x-normal`, none under reduced motion); a small tab with
  the browser icon at the view's top-left edge brings it back. Fit (F6,
  Home, the ViewCube, opening a sketch) frames the model in the part of
  the view the browser leaves open and centres it there; orbiting still
  turns about the model. Overlays on the view's left and centre (the
  selection panel, the nav bar, the tool prompt) keep clear of it.
- **Toasts** appear in the view's bottom-right corner, newest at the
  bottom; while a sketch is open they sit at the foot of the sketch
  palette's column, so they never cover it. Errors stay until dismissed.
  A toast is at most 420 px wide and shows three lines of a long message,
  with **Show more** / **Show less** for the rest (`aria-expanded`); a toast
  opened that way stays until dismissed, and a word longer than a line breaks
  anywhere instead of widening it (the owner's UI review 3, R3-17).
  **Notification history (P3-16, ADR-0041):** a bell button at
  the status bar's right edge (always there, muted while empty; badge: how many came since
  the list was last opened, red if one is an error). It opens a panel of
  the session's earlier notifications, newest first with errors in a group
  of their own on top, then the rest; repeats show ×n and the time; a long
  message is clamped to three lines with Show more, as in a toast; Clear
  all empties it. An action stays clickable while it still applies (Show
  for a hidden sketch) and shows disabled once it doesn't. Esc closes the
  panel and returns focus to the button; Ctrl+K "Notification History"
  opens it any time. The list is session-only.
- **ViewCube (top-right):** faces, edges and corners are clickable. Home icon.
  Rotate-90° arrows appear when face-on. Drag to orbit.
- **Nav bar (bottom center, floating pill):** the pointer modes first:
  **Select**, orbit, pan, zoom. Exactly one mode is active: Select
  whenever no nav tool and no command (a sketch tool, the plane pick)
  runs. Pressing Select stops the nav tool or the command; starting a
  command ends a nav tool. Each nav tool has its own cursor (an orbit
  arrow, a magnifier, a hand), also during a navigation drag. Then fit
  (F6), ortho/perspective, visual style, grid and named views (the mouse
  controls moved to the app menu, R3-03). The wireframe and hidden-edge styles also draw the silhouettes
  of curved faces (the outline of a hole or a cylinder as seen now), which
  follow the camera; seams are never drawn (P2-08).
- **Named views (ADR-0008's amendment, 2026-10-10):** the nav bar's Named
  views menu lists the saved views by name (a click restores the camera,
  animated; the saved projection comes with it), then Save Current View…,
  which opens a small popover on the button: a Name field prefilled with
  "View1", "View2"… (the lowest number no view uses; a taken name saves as
  "`<name>` 2"), Save and Cancel (Enter/Esc). Ctrl+K has the same "Save
  Current View…" (no key) and one "View: `<name>`" command per view. The
  browser's Named views rows restore on a click; their right-click menu has
  Restore, Update to Current View (overwrites the saved camera with the
  current one), Rename (F2) and Delete. Saving, updating, renaming and
  deleting are document commands (one undo step each); restoring only moves
  the camera and is never undoable. A view holds only the camera: no
  thumbnails, no section or display settings.
- A running tool is highlighted on the toolbar: its tile, or, for a tool
  from a group's menu, the group's label.
- **Command dialog (right, floating):** appears for the active feature and is
  draggable. It holds selection fields, inputs, OK (Enter) and Cancel (Esc).
  A selection field names a single pick ("Y axis", "Line · Sketch1",
  "Profile · Sketch1", a body's name; faces, edges and vertices are counted)
  and counts several; while a field takes axes the origin axes are drawn
  even if the browser hides them (P3-17).
- **Timeline (bottom):** feature chips with category colour and icon, from
  the row's left edge, and a rollback marker (a draggable ▼ handle). There are
  no playback buttons (removed in the owner's UI review 3, R3-01): the marker's
  keys (←/→, Home, End) reach every place they did. The row scrolls only when
  the chips themselves don't fit: what a drag draws (the marker's ghost, a
  chip's drop line) stays inside the chips' own width (R3-02). The chip tooltip
  shows the name, type and status message. The timeline and the status bar
  share the bottom row and are always shown: there is no Hide timeline
  button (removed 2026-10-08; it freed almost no space, the status bar
  staying put).
- **As built (P2-11, ADR-0033):** the marker is a slider: drag it (a ghost
  shows the gap, chips behind it dim, the model rolls when it is let go,
  one undo step), or focus it and use ←/→, Home and End. Drag a chip to
  move it: an accent line shows where it goes, red with the reason when
  the move would put a feature before something it uses (or after
  something that uses it); dropping there says why in a toast, Esc puts
  it back. New features go in at the marker. The chip and browser menus
  add Roll Back (Forward) to Here, Move to End, Redefine Plane… (sketches)
  and, when the kernel lost or guessed a reference, Fix References… and
  Keep Closest Match. Fix References opens the feature's dialog with the
  lost picks taken out, a note above the fields and the field waiting for
  a pick; for a sketch it is Redefine Plane: Create Sketch's plane prompt
  titled "Redefine Plane", picking planes and the faces made before the
  sketch. While a dialog edits a feature, the marker shows dashed after it
  and later chips dim; the marker and chips stay put meanwhile, as while a
  sketch is open. The browser's sketch and construction rows show the same
  ✕/⚠ as the chips, with the message in a tooltip (P3-17). A click picks a
  chip (Ctrl/⌘ adds, Shift a run); dragging a picked chip moves all of them
  as a block, and a drag near the list's ends scrolls it (P3-17).
- **Status bar:** selection summary (e.g. "2 edges"), measure readout (bbox of
  the selection: "40.00 × 20.00 × 0.00 mm", the exact box of what is
  selected in the model, P2-13; asked once the selection has been still for
  150 ms, P3-17), kernel status (spinner while recomputing), units, and the
  viewport's render rate ("58 fps · 1.4 ms": frames drawn in the last
  second and the mean time to draw one; "idle" while the view is still,
  since it only redraws on change).

## 3. Core interactions

### 3.1 Mouse and keyboard navigation (Spindle preset, the default)

| Action | Input |
|---|---|
| Orbit | Middle-drag: turns about the body surface under the cursor where the drag starts; from empty space about what is in the middle of the view, at the part's depth (the target when there are no bodies; also ViewCube drag, about the target) |
| Pan | Right-drag, or Ctrl + middle-drag |
| Zoom | Wheel (zooms toward the cursor: onto the body surface under it, else the target plane; in an open sketch always the target plane) |
| Fit all | F6 or double-click middle |
| Look at selection | Ctrl+K "Look at Selection", or the right-click list (no key; only while something is selected) |

In Spindle, **Shift swaps orbit and pan**: Shift + middle-drag pans and
Shift + right-drag orbits (the owner's UI review 3, R3-04); Shift + a
left-click still adds to the selection. The presets are in the app menu's
(four squares) **Mouse controls ▸** submenu, each with its bindings on a
line under its name, and in the Settings dialog's "Mouse buttons" (the
same preference; R3-03, there is no nav-bar button). After Spindle:
**Crank** (right-drag orbits, middle-drag or Ctrl + right-drag pans; Shift
swaps them), **Glide** (middle-drag pans, Shift + middle-drag orbits),
**Blender** (middle-drag orbits, Shift + middle-drag pans, Ctrl +
middle-drag zooms), **Slicer** (as the slicers do it, ADR-0090's amendment of
2026-10-31: left-drag orbits where a selection box would be drawn (model mode,
sketch selection, plane picking), Shift, Ctrl or ⌘ + left-drag draws the box, a
left click still selects and a long press still lists the stack, a drawing
tool's drag and a gizmo's stay theirs; right-drag or middle-drag pans) and
**Trackpad** (two-finger pan, pinch zoom, Alt + drag
orbits, Alt + Shift + drag pans). No preset is named after another CAD
product (Blender keeps its name by the owner's choice); a value stored
under an old name (`extrudo`, `onshape`, `shift-orbit`) reads as Spindle,
Crank or Glide. Since the right button drags, the right-click marking menu
(§3.3) opens only on a right-click without movement.

### 3.2 Selection

  While the profile worker has been finding the profiles of sketches that aren't open for
  more than 400 ms, the bar says "· Finding profiles 12 of 30…" beside the kernel state
  (ADR-0154). When a sketch's fill is past the design's memory budget, too slow to build or
  stopped (`MAX_REGION_BYTES`, ADR-0154), the bar says "· 3 sketches not shaded"; when even
  some sketches' regions don't fit, it adds ", 1 can't be picked", and its tooltip says why
  and that opening the sketch picks them there.
- Hover → pre-highlight (light category tint). Click → select (strong
  highlight). Shift or Ctrl+click → toggle.
- Drag left-to-right = **window** (fully inside); right-to-left = **crossing**
  (touching). The rectangle style differs (solid vs dashed).
- Long-press (500 ms) → "Select other…", lists the stacked geometry
  under the cursor: vertices, edges and sketch curves near it, then
  profiles and faces front to back (hidden ones marked "(hidden)"), then
  bodies. The pointer or the arrow keys on a row pre-highlight it; a
  click selects it. **Since P3-11 (ADR-0042) a right-click without
  movement opens the marking menu (§3.3)**, whose list style starts its
  entries with "Select other…"; the long press still opens the list
  directly (the only way with the ring, which has no list since R3-08),
  and where the marking menu isn't offered (a feature dialog, Measure) a
  right-click opens it as before.
- **In the model (P2-03, ADR-0026)** the pointer picks body faces, edges
  (within 6 px) and vertices (within 8 px), sketch curves and profiles. A
  vertex near the pointer wins, then an edge or curve, then the front
  profile or face; a body only with faces filtered out, or from "Select
  other…". Hidden items (behind a face) are only offered there. Faces
  tint with the accent (45 % under the pointer, 90 % selected); edges and
  vertices are drawn over the body in the accent, and vertices show as
  dots only while hovered or selected. A click on empty space clears the
  selection unless Shift or Ctrl is held.
- **Boxes in the model** take one kind: the first of bodies, faces,
  edges, vertices, profiles and sketch curves that the filter allows and
  the box finds. A box around a part selects the part; filter bodies out
  to box faces. Boxes see through faces.
- **The selection filter** is a chevron beside the nav bar's Select:
  Bodies, Faces, Edges, Vertices, Sketches, Profiles, Construction
  (construction sketch curves and the origin axes), and "Select
  everything". It lasts for the session; a dot on the chevron shows that
  it filters.
- **Origin axes (P2-07, ADR-0029)** are picked like edges wherever they
  are drawn (X and Y along the grid, Z by the origin, as far as the grid
  reaches; hidden ones not), after vertices, edges, sketch curves,
  profiles and faces (over a body, "Select other…" offers them; a
  dialog's axis field filters faces out), and never by a box. A picked or pre-highlighted axis is drawn over in the
  accent. "Select other…" names them "X axis", "Y axis", "Z axis".
- The status bar sums up the selection ("2 faces", "1 edge, 2 vertices").
- Esc clears the selection, or cancels the active tool (or a drag in
  progress, putting the geometry back), or stops a nav tool.

### 3.3 Commands

- **Toolbar**, **shortcut**, **search** (one dialog with pinned commands over
  the full list: Ctrl+K centred, **S** at the cursor, or the top bar's Search
  button; R3-05), and the **right-click marking menu**
  (radial, 8 slots, or one list; P3-11, ADR-0042).
- **The marking menu (P3-11):** a right-click **without movement** (a
  right-drag navigates) opens a ring of eight wedges round the pointer,
  **alone** (the owner's UI review 3, R3-08: what only its list offered is
  in Ctrl+K, the browser's and timeline's menus and the long press, and a
  wedge can be remapped to any command), inside the window. The **list
  style** (below) is one list instead. A right-click first selects what is under the pointer, unless it
  is selected already. Each wedge is a command, so it has the command's
  keys and availability: one that can't run here, or isn't built yet,
  stays in place, dimmed, with the reason as its tooltip. In the model, clockwise from the top: **Sketch, Extrude, Fillet,
  Move, Press Pull, Undo, Repeat last, Delete**. In a sketch: **Line,
  Rectangle, Circle, Dimension, Trim, Undo, Construction, Finish Sketch**.
  Pick a wedge by clicking it, by aiming (the pointer's direction from the
  centre picks the wedge, so it needn't touch the label) or by a **flick**:
  press the left button in the ring, drag towards a wedge, release. A press
  and release in the ring's middle does nothing; Esc or a click outside
  closes. Keyboard: arrows jump to the wedge in that direction, Tab walks
  the wedges, Enter runs.
  **Repeat last** runs the last tool started through the commands, the
  toolbar or the menu (not Undo, Delete, views or dialogs such as
  Parameters). **The list style** ("Right-Click Menu: Use a List" in
  Ctrl+K, or the app menu's "Radial right-click menu" off) is one list:
  the wedges' commands first, then the entries for what was right-clicked,
  **every row shown with no scroll bar**: under the pointer when all of it
  fits there, else above it, else beside it (moved up or down until it
  fits); it scrolls only in a window shorter than the whole list (R3-08).
  Arrows, Home and End walk it. The **entries** depend on what was right-clicked: for a
  face, edge or vertex, Select other…, Sketch on Face (one flat face),
  Measure, Hide Body, Appearance…, Export…; for a body also Delete; for a
  profile or sketch curve, Edit Sketch and Hide Sketch; for a construction
  plane, axis or point, Edit, Hide and Delete; over empty space,
  Fit, Home View, Orthographic/Perspective, Redo and Show All Bodies when
  some are hidden; in a sketch, Cancel (while a tool runs), Delete
  (named for a constraint or dimension), Look At Sketch, Fit, Redo,
  Repeat.
- **Search (P1-14; one dialog since the owner's UI review 3, R3-05):** the
  dialog "Search", 480 px wide, opens three ways: **Ctrl+K** (and the
  Menu's Search…) at the top centre of the window over a dimmed page, **S** at the
  pointer with the page left clear, and the top bar's **Search** button
  dropped from the button's bottom-left corner over a dimmed page. It is
  the same everywhere: the search field, the **pinned commands** as tiles,
  at most **ten in two rows of five**, then the list. It searches the
  commands offered in the current mode, fuzzy, by label first (word starts
  count most), then by group and hint words. An empty search lists recent
  commands, then all by group. Arrows move, Enter runs, Shift+Enter (or a
  row's pin) pins or unpins, Esc closes. With ten pins showing, a pin is
  refused: the row's pin is dimmed and says "Up to 10 pins: unpin one
  first.", and Shift+Enter says the same in the dialog's status line. The
  pins are one stored list (`toolbox.pins`) for both modes; the tiles are
  the first ten the mode offers, so a longer list pinned before the cap
  keeps the rest stored, and they show as soon as there is room. A row
  never scrolls sideways: its label and reason are cut short instead.
  Tools that aren't built yet are listed dimmed with the task that brings
  them; their keys say so in a toast.
- Pre-selection works: select edges, press F, and the Fillet dialog opens with
  those edges already chosen.
- Tools repeat: after OK, pressing Enter again or right-click → "Repeat
  Fillet".

### 3.4 Feature dialogs and in-canvas editing

- Opening a feature shows a live preview (translucent; cuts in red, joins in
  green-tinted).
- Numeric fields have an in-canvas **manipulator** (arrow for distance, arc for
  angle) and a **heads-up value box** next to it. Typing goes straight into the
  box and accepts expressions.
- Invalid input: the field shows a red underline and the message; the preview
  keeps the last valid result, dimmed.
- **Name completion (ADR-0096), in every expression field:** typing part of
  a name lists the parameters in that field's scope that contain it, ignoring
  case (exact and prefix matches first), each with its value ("cut_height =
  12.00 mm"), in a list under the field (none for a name typed out in full
  with nothing longer). ↑/↓ pick, Tab or Enter inserts (Enter
  without a pick commits as usual), Esc closes the list before it reverts the
  field, Ctrl+Space opens it on an empty field. A parameter that would make a
  cycle (the one being edited, or one that uses it) isn't offered. After the
  parameters come the functions (`sqrt(x)`, `max(a, b, …)`) and `pi` that
  start with the word; a function goes in with its brackets and the caret
  between them.
- **Slider stops (ADR-0141's amendments):** an expression field can have a
  slider whose stops a spec gives (Simplify for Print: the sizes found on the
  bodies), with the first and last stop under its ends. A field whose empty
  value means something (Simplify for Print's **Keep**: that kind stays) has
  that as the first stop and as its placeholder. Dragging shows the stop in
  the field; letting go (or a key: arrows, Home, End) sets it, so the preview
  runs once per drag. A typed value is kept, and the slider sits at the last
  stop at or under it. Fewer than two stops: no slider.
- **Field cards (ADR-0141):** a field can be a card instead of a label and a
  control: its name with an icon, a badge at the right ("1 go"), the slider
  beside the field, and small notes under them ("R1.2 mm goes · R3.6 mm
  stays"; what couldn't be removed in the warning colour). With nothing to
  set (Simplify for Print: none of that kind on the bodies) the card is one
  muted line.
- **New parameter from a dimension (ADR-0096's amendment):** in a sketch
  dimension's editor, an unknown name alone in the field gets a last list row
  "+ New parameter width = 40.00 mm" (the dimension's current value) and,
  under the error, while the list is closed, a link "+ Create `width` =
  40.00 mm  Ctrl+Enter". The row
  (Enter when it is the only row, or picked) and the link both rewrite the
  field to `width = 40` with the value selected; Enter then creates the
  parameter and uses it, in one undo step. A dimension that has its own
  parameter (`d1`, every driving one the app makes) gets "Rename to width =
  40.00 mm" in both places instead: Enter renames `d1` to `width` (ADR-0142).
- OK commits one undoable step and adds (or updates) the timeline chip.
  A new feature that used sketch profiles hides those sketches in the same
  step (as is usual in CAD), so a used profile doesn't float in front of the
  faces made from it and take their clicks. A toast (bottom right, 12 s)
  says so ("Sketch1 is hidden: Extrude1 used its profile.") with a Show
  button; the eye in the browser shows it again too. Editing a feature
  doesn't change visibility.
- Undo (Ctrl+Z or the top bar's button) with a dialog open cancels the
  dialog and nothing else: the draft is the change on screen, so the step
  before it (a sketch's edits, say) stays (issue #176). Redo ends the
  dialog, then redoes.
- **As built (P2-05, ADR-0027):** the dialog floats top-right below the
  ViewCube, non-modal, and moves when dragged by its title. Selection
  fields are buttons: the one taking picks has the accent border ("Pick a
  face", or "2 faces" with a clear ✕); clicking one makes it take the
  picks. While a field takes picks, a click in the view adds or removes an
  item (replaces it for single-pick fields, then the next empty field
  takes over), a box adds, and only what the field accepts pre-highlights
  (the selection filter narrows to it). The view highlights the dialog's
  picks. Opening a dialog fills its first field that accepts the current
  selection; what that field doesn't take goes on to the next fields that
  take it (a profile and an axis selected before Revolve fill both,
  P2-07). Expressions preview while typing; text that doesn't evaluate
  keeps OK disabled and dims the preview. A failing draft's message shows
  above OK, the preview keeps its last good state, dimmed, and OK is
  disabled. Preview ghosts are drawn through the model: new bodies in the
  preview blue, joins green, cuts red, intersections violet. Dragging an
  arrow or arc writes a number with its unit ("12.5 mm", "15 deg"),
  replacing the expression, snapped to a round step for the zoom. The
  heads-up box sits by the active handle; typing a number with no text
  field focused goes into it, Tab too. Enter in a field commits it and
  presses OK; Esc on text that doesn't evaluate puts the last value back,
  otherwise Esc cancels. Editing a feature (double-click its chip, or
  "Edit Feature") shows the model as it was before the feature.
- **Extrude (P2-06, ADR-0028):** E (or the Solid tab's Extrude) opens
  the dialog with the selected profiles or flat faces in **Profiles**.
  Fields, top to bottom: Profiles; Direction (One side, Symmetric, Two
  sides); Extent (Distance, To object, Through all) with Distance (the
  whole length when symmetric) or To object (a flat face or a vertex);
  Taper; for two sides Extent 2, Distance 2 or To object 2, and Taper 2;
  Flip; Operation (New body, Join, Cut, Intersect); and, except for a
  new body, Bodies ("Automatic" until bodies are picked: every body the
  extrude reaches). Hidden fields keep their values while the dialog is
  open. A long dialog scrolls its fields. In the view: a distance arrow
  per side that ends at a distance, from the profiles' centre along the
  plane's normal (flipped by Flip; side 2 the other way; a symmetric
  arrow reaches half the length), and a taper arc at the end of each
  side. **Press-pull:** select a flat face and press E (Q, Press Pull, opens
  Offset Face for a face instead, which moves it like a pad and extends the
  faces around it; ADR-0051); pulled out
  (a positive distance) the dialog proposes Join, pushed in (a negative
  distance, or Flip) Cut, and the preview turns from green to red.
  Profiles propose New body. Once the user picks an operation it stays;
  editing a feature keeps a stored operation the rule wouldn't give.
- **Revolve (P2-07, ADR-0029):** the Solid tab's Revolve (no key) opens
  the dialog with the selected profiles or flat faces in **Profiles** and
  a selected axis in **Axis**. Fields: Profiles; Axis (a sketch line,
  construction or not, a straight edge, or an origin axis; the field
  shows "Y axis" for an origin axis, "1 sketch curve" or "1 edge"
  otherwise, and a picked curve that isn't a line says "Pick a straight
  line for the axis."); Direction (One side, Symmetric, Two sides);
  Angle (360 deg by default: a whole turn, with no end faces; negative
  turns the other way; the whole angle when symmetric); Angle 2 for two
  sides (the other way round); Flip; Operation and Bodies as for
  extrude. Side 1 turns right-handed about the axis (a sketch line runs
  from its start to its end; an edge's direction has a fixed sign), so
  Flip or a negative angle is how to turn the other way. In the view: an
  angle arc about the axis, starting on the profiles' side of it (a
  second one, the other way, for side 2; a symmetric arc shows half the
  angle); dragging goes on round past 180°, up to a whole turn. Profiles
  propose New body, faces of a body Join. The kernel says when the axis
  isn't in the profiles' plane, when a profile crosses the axis or the
  profiles lie on both sides of it, and when the angles are 0, beyond a
  whole turn or cancel out.
- **Script (P5-02, ADR-0070):** Solid › Program › Script (no
  default key; Ctrl+K finds it). A 560 px draggable dialog with a lazily loaded
  CodeMirror editor, Language (TypeScript/JavaScript), Script output and Made N
  features. A new script starts with a working box. Preview waits 500 ms after
  typing; errors underline their line and disable OK. Tab indents, Esc closes
  completion first, Esc then Tab leaves the editor; Cancel closes the dialog.
  Editor undo changes text, OK adds or edits one document undo step. The Script
  stays one timeline chip, with its generated count in the tooltip; bodies are
  ordinary browser entries and may be picked by later features.
- **Plugins (P6-03, ADR-0077):** the app menu's Plugins… (Ctrl+K "Plugins…";
  on macOS the app menu, beside Settings…; R3-12) installs, enables
  and removes `.extrudo-plugin` files and lists a design's plugins that aren't installed
  (Install) or are older than the installed version (Update to <version>, one undo
  step). An enabled plugin's custom features are the items of Solid › Create ▾
  under a "Plugins" label and in Ctrl+K as "Plugins › <name>" (no keys); each opens a
  dialog generated from its manifest (expression, checkbox, dropdown and pick fields, a
  line "Plugin: <name> <version>"), and OK adds the feature and the plugin file together.
  Its chip is the label numbered ("Name plate1"), with the plugin and version in the
  tooltip. Its commands (one-offs) are in Ctrl+K only.
- **Record Macro and Stop Macro (P5-05, ADR-0073):** Solid › Program after Script
  (no keys; Ctrl+K finds them). The group shows Record while idle and Stop while
  recording; the status bar shows a red dot and "Recording macro · N features".
  Stop opens the Macro dialog (code read only, Copy, Replace with a Script, Keep
  both, Close). Home › Export as Script opens a dialog: TypeScript (`<name>.ts`) or OpenSCAD, with a preview and Copy.
- **Primitives (P2-10, ADR-0032):** Solid › Primitives → Box, Cylinder,
  Sphere, Torus (no keys). The dialog opens on the XY plane ("XY plane"
  in **Plane**) with a live preview; while Plane takes picks the origin
  planes show and the nearer of a plane and a flat face under the pointer
  takes a click, as in Create Sketch (the picked plane is highlighted). A
  face selected before the tool fills Plane. Fields: Plane; the sizes (Box:
  Length, Width, Height; Cylinder: Diameter, Height; Sphere: Diameter;
  Torus: Diameter through the tube's middle, Tube diameter); X, Y (the
  centre in the plane's frame, the one a sketch on it gets); Offset (off
  the plane along its normal); Rotation (box, about its centre);
  Operation and Bodies as for extrude. A box and a cylinder stand on the
  plane (a negative height goes into it); a sphere and a torus are centred
  on it. A picked face proposes its centre as X and Y, and Join, or Cut
  for a box or cylinder with a negative height, until the user sets them.
  In the view: arrows for each size (from the centre for lengths, widths
  and diameters, from the base for heights, from the ring for the tube)
  and a box's rotation arc.
- **Hole (P3-04, ADR-0049):** H, or Solid › Features › Hole. The dialog
  opens like a primitive's (XY plane, live cut preview; a face selected
  first fills Plane and proposes its centre), and **a click on a face or
  plane square while Plane takes picks also puts the hole where you
  clicked** (X and Y in the plane's frame; click again to move it). Points
  picks sketch points instead: the view draws the points of the shown
  sketches, each picked one gets a hole dropped onto the plane, and X and
  Y go. Fields: Plane, Points, X, Y, **Preset** (M2 to M8 clearance, heat-set
  inserts M2 to M5: it fills the sizes, which stay editable; the dropdown shows
  the preset the sizes match, else Custom), Type (simple, counterbore,
  countersink), Extent (through all, blind), Diameter, Depth and Drill point
  (blind; 118° default, 0° is flat), the counterbore's diameter and depth or
  the countersink's diameter and angle, and Flip (holes go into a face, down
  from an origin plane). In the view: arrows for the diameter, the blind depth
  and the counterbore or countersink diameter on the first hole.
- **Press Pull and Offset Face (P3-08, ADR-0051):** Q, Modify › Modify ›
  Press Pull, and the marking menu's Press Pull wedge push or pull what is
  selected by opening the dialog that fits it, with the selection in its first
  field: a **face** of a body opens Offset Face, an **edge** Fillet, a
  **sketch profile** Extrude (with several kinds selected a profile wins over
  a face over an edge). With nothing usable selected it says so (a toast:
  select a face, an edge or a profile) and starts nothing. **Offset Face**
  (Modify › Modify) moves faces along their normals: Faces (any face, flat or
  curved; picking one also picks the faces that run smoothly into it, since
  they move together, and unpicking takes them out) and Distance (2 mm by
  default: **positive moves the faces out of the body**, so a pad grows and a
  hole's wall closes in; negative moves them in). The neighbours extend or trim
  to follow, a cylinder's wall changes its radius, and every face keeps its
  name. In the view: a distance arrow on the first face along its outward
  normal (on a point of the surface for a curved face); the preview replaces
  the body. A distance that is too far says how far it may go ("Face 6 can't
  move in by 25 mm: that is too far for this body (max ≈ 19 mm)").
- **Split Body, Scale and Draft (P3-08, ADR-0053):** Modify › Transform (Split
  Body, Scale) and Modify › Modify (Draft) (no default keys; Ctrl+K finds them). **Split Body**: Bodies, Plane
  (picked like Create Sketch's plane: an origin or construction plane, or a
  flat face, which cuts along its whole plane) and Keep (Both sides, Above the
  plane, Below the plane; above is where the plane's normal points). Each side
  becomes a body; the larger keeps the body's name. **Scale**: Bodies, Point
  (optional: a vertex or construction point that stays put; empty means the
  middle of the bodies' box), Scale type (Uniform, Non-uniform), Scale factor
  or X, Y and Z factor (plain numbers, 1 by default, which previews as a
  warning that nothing changes), Create copy. **Draft**: Faces (flat,
  cylindrical or conical; picking one picks the faces that run smoothly into
  it), Plane (the neutral plane, picked like Create Sketch's; the faces turn
  about where they meet it and its normal is the pull direction), Angle (3° by
  default; positive narrows the body along the pull) and Flip. In the view an
  angle arc stands where the first face meets the plane, starting along the
  pull. A draft too steep for the body says the largest angle that works
  ("The faces can't tilt by 45°: that is too steep for this body (max ≈
  36°)"); faces next to rounded edges say to draft before rounding.
- **Bodies in the browser (P2-06, P2-08, ADR-0030):** the Bodies folder
  lists the model's bodies in timeline order, with a count badge. A new
  body is named "Body1", "Body2"… (the lowest free number) as soon as it
  appears, and keeps that name: removing another body renumbers nothing.
  Each row has a colour dot, the name and an eye. The eye cycles a body
  through **shown**, **ghost** (a grey see-through shape with no edge lines
  and a soft halo round its outline, R3-06, that takes no part in picking,
  Fit or the print checks) and **hidden** (ADR-0030's amendment). A click selects the body in the model (Shift or Ctrl toggles),
  or puts it in an open dialog's field (an extrude's Bodies); the pointer on
  a row highlights the body in the view. F2 renames, Delete removes (all
  selected bodies when the row is one of them). Folders have right-click
  menus too (P3-11: Expand/Collapse, Show/Hide all, Export all bodies), and
  so do the origin rows, user-parameter rows in the Parameters dialog and
  design cards on the home screen. The body right-click menu: Rename, Show
  Body / Show as Ghost / Hide Body (the states the body is not in),
  Appearance… (a popover on the dot: colour swatches, Default first, and
  opacity Opaque, 75 %, 50 %, 25 %; each choice is one undo step) and
  Delete. The row's colour dot is itself a button, "Appearance of <body>",
  that opens the same popover (the owner's UI review 3, R3-07); a click on the
  name still selects the body. The folder's eye hides or shows all bodies in one step (showing
  clears a ghost).
- **Removing bodies:** Delete (the browser, the body menu, or Delete in
  the view with bodies selected) adds a **Remove** feature at the marker
  (a Modify chip, "Remove1"): the body is still made by its features and
  taken out after them, so undo, suppressing or deleting the Remove, or
  rolling the marker back before it brings the body back. A feature whose
  bodies a later Remove (or an extrude's Bodies) names can't be deleted
  until that one is changed.
- **One body per solid:** a cut or intersect that leaves a body in
  separate pieces makes one body per piece; the largest keeps the body's
  name, colour and references, the others are new bodies.

### 3.5 The Parameters dialog (ADR-0086)

A list on the left, the selected parameter on the right.

- **List.** User parameters, one flat "User parameters" section until a
  parameter has a group, then a section per group with "General" (no group)
  first; below them "New parameter" and a collapsed "Model parameters"
  section (selecting one of its parameters, from Used by too, opens it; its
  header collapses it again, the selection and inspector staying). A row: a drag grip, a star (filled = in the Customizer), the name
  in mono, `ƒx` for a formula, the value right-aligned (red "loop" for a
  cycle, "error" otherwise). The selected row is `accent-soft`. Dragging a
  row shows a 2 px accent line where it lands and moves it, into another
  section too (an empty General shows as a drop target while dragging);
  `Alt+↑`/`Alt+↓` move the focused row within its group; right-click opens
  the row's menu (Customizer, Move up/down, Delete, Undo, Redo).
- **Inspector.** Name and Unit (Length / Angle / Number as a segmented
  control), Expression, Comment, Group as chips (No group, each group in use,
  "+ New group" typed in place), "Used by" chips (a parameter's chip selects
  it), the Customizer card (a switch; for a plain value a slider preview and
  Min / Step / Max expression fields that keep formulas; a formula gets a
  read-only note instead), and a footer with Move up/down and Delete.
- **New parameter.** The same fields as a form; Add or `Enter` adds it and
  selects it. A design without parameters opens on the form.
- A refused change shows its message where it was made, so nothing moves: a
  refused name under the name field (red outline, the typed name kept until
  Esc or the next edit), anything else (a delete of a parameter in use) in place
  of the footer's hint beside Delete, or under a model parameter's buttons.
  The footer stays at the pane's bottom while the fields scroll.

### 3.6 Annotations (P6-23, ADR-0126)

Numbered notes on the model: **#1, #2, …**, a number never given twice. In the
3D view each is a **callout**: a box at an offset from its anchor (default
28 px right and up, mirrored left or down when it would leave the view, then
wherever it was dragged; it never moves by itself). The box is a card whose
left edge is a **number tab** (at least 22 px, dark digits on accent, centred
on their cap height) and whose body holds the text, wrapped at 32 ch and cut
to three lines; the whole text shows while hovered, selected or edited. With
no text shown the tab alone is the callout, rounded on all four corners. A
1 px leader runs from a 4 px dot at the anchor to the box's nearest edge.

- **States.** Selected: accent border and ring. Editing: the same, the body
  itself is the field (one line, growing with the text up to eight). Detached
  (its geometry is gone): dashed body, hollow tab, drawn where it was.
  **Done**: collapsed to its muted tab, the text on hover. **Behind the
  part**: a faint dashed tab without text, its leader dotted to a hollow dot
  at the anchor, so the eye finds the point without the note reading as one
  about the face in front; selected, hovered (in the view or the browser) or
  edited, it is drawn in full. Checked after the camera settles and after a
  recompute.
- **Annotate** (Construct › Inspect, `N`, model mode): hovering highlights what
  a click pins the note to (face, edge, vertex, body, plane, axis, point, a
  sketch curve); a click there, or on empty space (a point on the grid plane),
  opens the editor with the next number shown. Enter adds the note (one undo
  step), Shift+Enter is a newline, Esc or an empty text adds nothing. The tool
  stays on until Esc.
- **On a callout:** click selects (Shift/Ctrl/⌘ toggles), Delete deletes the
  selected notes, double-click edits in place, a drag moves the callout (one
  undo step), right-click: Edit, Hide, Done, Delete. The wheel and the middle
  and right buttons still navigate over it.
- **Re-anchor:** select a note, then drag its anchor dot (the 4 px dot has a larger hit area;
  an unselected note's dot lets presses through to the geometry under it) onto other
  geometry: hovering shows what a drop takes, as the tool does; the drop moves the note there
  (on geometry, on the grid plane over nothing, or in an open sketch on an entity or the
  plane), one undo step "Move annotation #n", and the callout stays where it was on screen.
  Esc during the drag cancels it. A detached note dragged onto geometry is on it again.
- **Detached:** while a detached note is hovered or selected, the status bar says
  "Annotation #n lost its geometry: drag it onto something or delete it."
- **In a sketch** (ADR-0126 §7): the overlay draws the open sketch's notes through its plane
  and the model's other notes; a note on a sketch point, curve or text follows it live, during
  a drag too. Annotate is in the Sketch tab (Inspect) and on `N`: a click on a point, curve,
  text or projected curve pins the note to it, a click on empty plane makes a note at that
  sketch position. Constraint glyphs and dimension labels let the clicks through while it
  runs. The palette's Show section has **Notes**, the same global eye. Delete with notes and
  sketch geometry selected deletes both, one undo step. Deleting a point or curve a note is
  on keeps the note where it was; deleting the sketch deletes its notes. In the model a
  sketch's notes show while the sketch is shown.
- **Browser › Annotations** (below Analysis, while there are any): `#n` and
  the first line, open ones by number then the done ones; per row a done tick
  and an eye (hides that note, saved in the design); click selects and turns
  the view to it, double-click or F2 edits. The folder's eye hides them all
  (a preference, also App menu › Toggles › Annotations and the
  `toggleAnnotations` command); its menu: **Numbers only** / **Show text**
  (every callout collapsed to its badge, text on hover and selection),
  **Show through** / **Ghost behind the part**, and **Delete all done** (one undo step,
  disabled while none is done).

## 4. Sketch mode

- Enter by: Create Sketch → pick a plane or face; double-click a sketch in the
  browser or timeline; right-click → Edit Sketch.
- **Sketch on a face (P2-09, ADR-0031):** while Create Sketch waits, flat
  faces of bodies hover in the preselect tint like the origin planes;
  whichever is nearer under the pointer takes the click. A flat face
  selected beforehand takes the sketch at once; a curved one says "A sketch
  needs a flat face or a plane". The sketch moves with its face when the
  model changes; its X runs along world X on floors and roofs, its Y up
  the face on walls, and its origin is the world origin on the face's
  plane.
- **Project (P2-09):** `P`, or Create ▾ → Project. The view picks body edges
  and faces (hovered in the preselect tint); a click projects the edge, or
  the face's outline (with the silhouette lines of a cylinder or cone),
  into the sketch. Projected curves are purple, fixed, make profiles and
  take constraints and dimensions; when the model changes they follow it,
  and whatever is constrained to them follows too, in the same undo step
  as the change. Deleting one keeps it deleted; trimming or filleting it is
  refused. Esc or Select ends the tool. In a sketch that later features
  build on, the view shows the bodies as they were before the sketch while
  the tool runs. Since P4-12 it also projects a sphere's, torus's or free-form
  face's outline, a vertex (a fixed point) and a whole body (picked by its
  browser row: its outline and the sharp edges seen from the sketch's side).
  Since ADR-0125 it also picks a curve or point of an earlier sketch in the view
  and a whole earlier sketch by its browser row; a later sketch is refused.
  A panel in the sketch's column says what to pick and has **Keep linked**
  (on): off, the next picks come in as plain curves that don't follow the
  model, one undo step "Include 4 curves".
- **Intersect (P4-12):** `Shift+P`, or Create ▾ → Intersect. Picks a face, or
  a body by its browser row, and brings in the curves where it meets the
  sketch plane (a cylinder cut by a slanted sketch is an ellipse); they follow
  the model like projected curves, with the same panel and Keep linked.
- The camera animates to look at the plane (can be turned off). The grid
  aligns to the sketch plane; in an inch design it and its snapping step in
  binary fractions of an inch up to feet (1/16 in … 10 ft, ADR-0113 §2). Bodies are optionally sliced or dimmed.
- **SKETCH tab groups:** CREATE (line, rectangle ▾, circle ▾, arc ▾, polygon
  ▾, slot ▾, ellipse, spline ▾, point, text, mirror, pattern ▾, project ▾,
  dimension) · MODIFY (fillet, chamfer, trim, extend, break, offset,
  move/copy, scale, parameters — the dialog, as on the SOLID tab) · CONSTRAINTS (row of constraint icons) · INSPECT ·
  EXPORT (the sketch or its profiles as SVG or DXF, P1-13) ·
  **FINISH SKETCH** (big green ✓).
- **Sketch palette (right panel):** the sketch's name with a Look at icon,
  then one row per setting: an icon, a short caption and a switch at the
  right. Construction (with its key) first; **Grid:** show and snap side by
  side; **Show:** points, dimensions, constraints and profiles in two columns;
  **View:** slice (cuts the bodies away on the camera's side of the
  sketch plane while the sketch is open); **Auto-project:** bodies and sketches
  side by side (a curve or point of an earlier sketch you snap to comes in,
  linked to that sketch; while a drawing tool runs, the earlier sketches' curves
  show thin, dashed and faint on the sketch plane, so you see what you can snap
  to), then face outline: the
  open sketch's projection of the face it sits on, added when switched on and
  removed when switched off; disabled on a plane sketch and while a constraint
  or dimension uses the outline, with the tooltip saying which. Resting on a setting for a second opens a tooltip with
  its full name and what it does. Then the DOF counter ("3 DOF left", "Fully
  constrained ✓", or "Over-constrained") and Finish Sketch.
- **Selecting and editing (no tool running):** hover pre-highlights; click
  and box select points and curves; dragging geometry moves it (or the whole
  selection) with a live solve, except that dragging a circle's rim resizes
  it while its radius is free. A **properties panel** in the view's
  bottom-left corner shows the selection's type and status, a point's X/Y
  and a circle's or arc's radius (typed values move it as the constraints
  allow), a line's length and angle, the construction flag and Delete.
  Deleting geometry also deletes its constraints and dimensions. A
  right-click on a constraint glyph or a dimension label selects it (unless
  it is already in the selection) and opens a small menu: Delete, and Edit
  Value for a dimension (P3-17).
- **Colours:** under-constrained geometry blue; fully constrained dark
  (light theme) or white (dark theme); construction dashed grey; conflicting
  red; projected purple; profiles pale fill. Status is per entity: a
  fully placed side of a rectangle is white while the others are still
  blue. Constraint glyphs and dimension labels that over-constrain are red.
- **Over-constraint:** a new dimension that would over-constrain the
  sketch asks first: add it as driven (it measures) or cancel.
- **Drawing feedback:** inference guides as dashed lines with small snap
  glyphs; a live length/angle heads-up; auto-constraint glyphs flash when
  applied. A rectangle corner placed level with the end of a level line makes
  the two edges **Collinear** (ADR-0094); a Horizontal or Vertical between two
  points (a corner level with a circle centre) shows one glyph halfway between
  them, on the side away from any curve that passes close to it, with a dotted icon and the label "Horizontal (points)".
- **Distances from a circle's or an arc's edge** (ADR-0112): after a circle
  or an arc, the Dimension tool takes a second pick, a point, a line or
  another circle or arc, and dimensions from the edge; a click on empty space
  still places the diameter or radius (a body edge under that click is left
  for the label; a datum axis is taken as the second pick, so click away
  from it to place the diameter). The half
  of the circle that was clicked
  picks the edge: the half facing the other entity measures to the near edge,
  the other half to the far edge. The label's place makes it horizontal,
  vertical or aligned, as for two points (next to a vertical or horizontal
  line it is aligned, which reads level). The extension lines start at the
  edge point (the quadrant point for horizontal and vertical).
- **The origin and axes as picks** (ADR-0093): the dimension and constraint
  tools also pick the origin point and the origin axes the browser shows
  (after the sketch's own geometry, before body edges; a body vertex on an
  axis stays a vertex), and the construction axes and points before the
  sketch in the timeline, shown and not suppressed. A pick projects it as
  fixed construction geometry: an axis a 100 mm line, an axis seen end-on a
  point. After a line, a click on the origin or on an axis parallel to it is
  the second pick, not the label's place; an axis across the line is left for
  the label (pick the axis first for their angle). A distance to a datum waits
  for the placement click like any other dimension, its preview following the
  cursor. Datum projections are not drawn; they show
  while hovered or selected.

## 4a. Drawing mode (P6-24, ADR-0143)

A design's 2D sheets, made from the model (slice S1: sheets, Sheet Setup, the
title block, text items and export; S2: views drawn from the model, Base View,
Projected View, Standard views and the view card; S3: dimensions and the Dimension tool;
S4: notes, centre marks and lines, snapping; S5: parts lists, balloons, free tables and
text fields). The UI says "drawing" and "sheet"; code says `sheet`.

- **Ways in:** Make › **Drawing** (New drawing when the design has no sheet,
  else the sheet edited last); the browser's **Drawings** folder below
  Annotations (a row "n · name" with its size; double-click or Enter opens;
  its menu has Open, Rename, Duplicate, Export and Delete); Ctrl+K "New
  Drawing", "Open Drawing" and "Sheet: name". Entering, and any sheet command
  run from a sketch, ends the open sketch (one undo step), a waiting Create
  Sketch and a feature dialog first.
- **New drawing** (mock-up 2): **Start with** three cards: **Standard views**
  (front, top, the side and an isometric: one base view and three projected
  from it, laid out for first or third angle in a 2 × 2 grid with the
  isometric in the free corner, lined up, at the largest standard scale that
  fits above the title block, 5:1 and 2:1 included, centred), **One view** (the
  sheet's scale fitted to the front view; Base View then runs to place it) or
  **Empty sheet**; then paper, orientation, title block (Simple, Full, None),
  Bodies ("All shown (n)" or one body), Scale ("Fit the sheet · 1:2" or a
  standard one) and first or third angle. The summary says what Create makes
  ("4 views of 3 bodies on one A3 landscape sheet."); while the views are
  measured it says "Measuring the views…" and Create waits. A design with no
  shown body starts with Empty sheet (the other cards are off). Create is one
  undo step ("New drawing"). A new sheet is A3
  landscape, 1:1, first angle, one decimal, the simple title block, a border
  without zones, with the design's name, today's date and the units filled in.
  "Drawn by" is never filled in by itself: the last name typed there is
  offered as a "Use …" button.
- **The screen:** tabs Home and **Drawing** (Views: Base View, Projected View; Dimensions:
  Dimension, Centre Mark, Centreline; Notes: Text, Leader Note, Balloon, Sticky Note; Tables:
  Parts List, Table; Sheet: New Sheet, Sheet Setup; Output: Export PDF; Finish Drawing). The sheet takes the 3D view's place (the view stays
  mounted underneath, inert): white paper in both themes with a shadow, a
  floating bar with Select, Pan, Zoom, Fit, the zoom level, **Snap** (on by default) and
  **Show sticky notes** (on by default; screen only, never stored). Pan and zoom
  follow the mouse preset's bindings (no orbit), the wheel zooms at the
  pointer, F6 fits the sheet. Right-click opens the marking menu with the
  sheet's wedges. Esc stops Pan or Zoom, then clears the selection; it never
  leaves the mode.
- **Sheet tabs** replace the timeline: "n · name" with a page in the sheet's
  orientation; a click switches, double-click or F2 renames, a drag onto
  another tab moves the sheet, `+` adds one; the menu has Rename, Duplicate,
  Export This Sheet and Delete. **Ctrl+PageUp / Ctrl+PageDown** step through
  them; a browser may keep those keys for its own tabs, and the sheet tabs are
  always clickable. The status text and the bell stay on the right.
- **The browser** lists the Sheets tree (each sheet with its views, a Dimensions
  folder, a **Notes** folder with its texts, leader notes, balloons ("Balloon 2 Front"),
  sticky notes, centre marks and centre lines, a **Tables** folder with its parts lists
  ("Parts list Front") and free tables ("Table 3 × 2"), and its title block), then Bodies. The model's folders keep their open or closed state
  for when the drawing ends.
- **Selecting on the sheet** (Select, no nav tool), by what each drawn item
  belongs to, so it is the same for every item kind: the pointer
  pre-highlights the item, view or title block under it; a click selects it,
  Shift or Ctrl/⌘ toggles; a drag on empty paper selects what lies wholly in
  its box; a click on empty paper clears. A drag on a selected item or view
  moves the selection; the arrow keys nudge it 1 mm (10 mm with Shift). A
  projected view beside its parent moves only across, one above or below only
  up and down, so it stays lined up (an isometric one moves freely); **Alt**
  during the drag frees it. Moving or rescaling a view carries the views
  projected from it along the line they share (an isometric one fully);
  Delete deletes the selected items and views (a view with the views
  projected from it). The paper and the border can't be selected; the title
  block can't be moved or deleted (Sheet Setup's Title block "None" removes
  it). A selected view shows its name in a tag above its frame.
- **Views** are drawn from the model at the timeline marker whenever the
  drawing is open: each view's lines are computed one view at a time, quick
  polygonal lines first where a view has nothing current to show, then the
  exact ones, once the model is computed. While a view is recomputed (a parameter changed, the view turned)
  it keeps its last lines at a third of their strength; a view drawn for the
  first time shows its thin frame and name with "Drawing the view…" under it.
  After a moment a notice at the top middle of the sheet says "Drawing the views",
  "View 2 of 4", with a bar and **Cancel**, which stops before the next view
  (the one under way finishes); the views then keep what they show and the
  notice says "Some views are out of date" with **Draw**. Moving a view,
  changing its scale or style computes nothing. Under a view the screen says
  "Box is gone. Choose bodies or delete the view." (a chosen body deleted: the
  view keeps its frame), "Mesh bodies can't be drawn yet." or "No shown bodies
  to draw."; these notes are on screen only. A hidden body leaves the views
  that show all shown bodies and stays in a view that names it. With the
  marker rolled back the status text ends "Showing the model at feature 5 of
  7".
- **Dimensions** (S3): measured from the model, never driving it. The open
  sheet's anchors are asked of the kernel after the model, a view or an item
  changes; a dimension (or note) the kernel has not answered for yet is not
  drawn, so nothing shows as lost while it answers. A **lost** one (its edge
  gone, or the feature it was measured on deleted, suppressed or failing) is
  drawn where it was last, in the paper's red with dashed lines; one the
  kernel found again by its fingerprint ("moved") is drawn as usual. The
  sheet's folder in the browser has **Dimensions**: a row per dimension with
  its text and view ("74 Front"), a click selects it; a moved row has a
  warning triangle and "moved", a lost row is red with "lost its edge" (its
  tooltip says why). While a lost or moved dimension is selected (else under
  the pointer) the status text says why: the kernel's reason ("The feature
  this was measured on is deleted.", "Pocket, the feature this was measured
  on, is suppressed. Unsuppress it to show the dimension again.", "…, has an
  error. Fix it to show the dimension again.") or "This dimension lost its
  edge: drag an end onto an edge, or delete it.". The export resolves the
  anchors (and the parts lists' rows, and the fields as of now) again and writes only the
  model as it is now, in black: a lost
  dimension is its text alone with "?" for the value, a lost leader note its
  text without the arrow, a lost centre mark or line nothing; its summary adds
  "· 1 dimension detached, written as ?" when some are. If the model can't be
  measured, the export stops and says so.
- **Base View** (`V`): the right column shows its choices (Looking from, Scale,
  Style), a frame with the view's quick lines follows the pointer, a click
  places the view with the middle of its lines there (one undo step, "Base
  view") and selects it, and the tool carries on as Projected View from it;
  Esc ends the tool. The choices are kept for the next time in the session.
- **Projected View** (`P`): its parent is the selected view (or the view Base
  View just placed, or the menu's Projected View from This; with none, a
  click on a view chooses it). The pointer's place against the parent's
  middle chooses the side: beside, above or below gives that side's
  orthographic view for the sheet's projection angle, a diagonal an
  isometric; the right column (region "Projected view") names what a click
  makes ("Top", "Isometric"). The frame of that view's lines follows the
  pointer along the parent's line, exactly lined up; a click places it (one
  undo step, "Projected view"). The tool stays on for the next one until Esc.
- **Dimension** (`D`, mock-up 3): one tool for a length, a distance, a radius
  or diameter and an angle, measured from the model and never driving it.
  Hovering highlights what a click takes in the accent: an edge, a vertex at
  a line's end (a diamond), a circle, or a cylinder's or cone's outline. Only
  a view's exact, current lines can be picked: while a view shows its quick
  lines (or lines of an older model) nothing on it is, and the panel says
  "Front is still being drawn: its lines can be picked once they are exact."
  A line alone is its length, a circle its diameter, an arc its radius, an
  outline its length; a second pick in the same view makes a distance (two
  parallel lines, points, a circle's centre), an angle (two lines that cross)
  or a diameter (a cylinder's two outlines). Once the picks make a dimension
  it follows the pointer in blue with its value and "Click to place"; where
  it is placed decides horizontal, vertical or aligned, as in a sketch. A
  click on empty paper places it (one undo step, "Dimension"); the tool
  stays on. The first Esc drops the picks, the next ends the tool. The
  panel says what to pick next and holds the choices the next dimension is
  placed with: Direction (Auto, Horizontal, Vertical, Aligned), Decimals (empty:
  the sheet's), Before, After, In brackets (reference).
- **A dimension selected** shows its card: its text and kind, its view,
  why it is lost or moved, Direction (a linear one), Decimals, Before, After,
  In brackets and Delete; each change one undo step. A lost or moved
  dimension selected has a handle on each end (where its geometry was last
  drawn; by its text when none was kept): **dragging one onto an edge, a
  vertex or an outline picks that again** (one undo step, "Pick again"). Show
  the unit and arrows inside or outside are not offered (no field yet: the
  arrows go outside by themselves when there is no room).
- **Centre Mark** (no key): a click on a circle (a hole's rim) or on a cylinder's
  outline (its face) places a cross on its centre at once (one undo step, "Centre
  mark"); only those can be hovered. **Centreline** (no key): a cylinder's or cone's
  outline places a dash-dot line along its axis at once; a straight edge waits for a
  second, parallel one in the same view (only parallel ones can be hovered) and the
  line runs midway between them ("Centre line"). What the model says doesn't make one
  (a cone's outline for a centre mark, an axis seen end-on) is not placed: the tool says
  why. Both stay on until Esc; neither is ever made by itself.
- **Leader Note** (`N`): hovering highlights what a click takes, an edge, a vertex at a
  line's end, an outline, or a **face** under the pointer (a dot at the pointer; the face
  is the one a ray along the view's direction meets first). After the pick the note
  follows the pointer in blue; a click places it and its text is typed there. On a face
  the leader ends in a dot instead of an arrowhead.
- **Text** (`T`): a click on the paper starts a text there (its top-left), typed in
  place; the panel's Letter height (empty: 3.5 mm) is used for the next ones. **Sticky
  Note** (no key): a click starts a 60 × 40 mm note there in the panel's colour (yellow,
  orange, pink, blue or green), typed in place; it says "On screen only" until its
  **Print** switch is on. **Typing on the sheet** is the same for the three kinds:
  **Enter** finishes (one undo step: "Text", "Leader note", "Sticky note"),
  **Shift+Enter** starts a new line, **Esc** leaves it (a new one is not made); a click
  elsewhere finishes too, and only finishes (it starts nothing). Blank text makes or
  changes nothing. **A double-click** on a text, a leader note or a sticky note types it
  again where it is (one undo step, "Edit text"). All three tools stay on until Esc.
- **A note selected** shows its card, each change one undo step, every number an
  expression field: a **text** its Text (Enter writes, Shift+Enter a new line), Letter
  height and Wrap width ("None": no wrapping); a **leader note** its view, what it points
  at and its Text; a **sticky note** its Text, Colour, Width, Height (5 to 1000 mm) and
  Print; a **centre mark or line** its view (and that it is hidden when the view's
  Centre lines is off). All have Delete. A lost or moved leader note, centre mark or
  line says why (the kernel's reason when it gives one: "The feature this was drawn on
  is deleted.") and has a handle per anchor: dragging it onto what its tool takes picks
  that again ("Pick again"). The browser's row and the status text say why too.
- **Parts List** (no key): a click on a view chooses it (the view under the pointer is
  framed, dashed; a view selected when the tool starts is taken at once), then the list
  follows the pointer in blue by its top-left corner with its rows, and a click places it
  (one undo step, "Parts list"); the first Esc drops the view, the next ends the tool. Its
  rows are the view's bodies as the model has them each time it is drawn (nothing derived is
  stored): equal bodies (volume and box, and the same component or name stem) are one row
  with a quantity. Columns Item, Qty, Name, Material, Size (each part's box along the model's
  axes, longest side first, in the design's unit at the sheet's decimals) and Mass (one
  piece, from Print Info's filament; empty without a density).
- **Balloon** (`B`): a pick like a Leader Note's (an edge, a point, an outline or a face) on
  a body of a view that has a parts list, then the balloon follows the pointer with its
  number and a click places it ("Balloon"). The number is the row of the body it points at.
  The panel says when the sheet has no parts list yet ("place one with Parts List first")
  and, per view, which list numbers it: the first one placed for that view when it has
  several (a balloon's card can choose another list of the sheet). Deleting a parts list
  deletes its balloons in the same step. A lost balloon is red and dashed, "?" as its
  number, and is picked again like any anchored item.
- **Table** (no key): a click places a free table there (two columns of 25 and 45 mm,
  three empty rows; one undo step, "Table"). **A double-click on a cell** types it in place
  with the same keys as other text (one undo step, "Edit cell"; a cell may be left empty);
  a cell's text wraps inside its column and its row grows.
- **A list selected** shows its card, each change one undo step: a **parts list** its view,
  which columns are shown (at least one), per row the Name and Material typed over it (the
  model's name as the placeholder; empty, or the round arrow, goes back to the model's), and
  how many balloons Delete takes along; a **balloon** its number, the list it is numbered by
  (a choice when the sheet has several), its view, why it is lost or moved; a **table** its
  size, Add row, Remove row, Add column, Remove column (at the end; never the last one) and
  each column's width as an expression field. All have Delete.
- **Text fields in braces** (S5): a text, a leader note, a table cell and a typed
  title-block field may hold `{name}` (the design's), `{sheet}`, `{sheets}`, `{scale}`,
  `{date}` (today), `{version}` (the newest saved version, "V3") and `{= expr}` (a parameter
  expression with its unit, at the sheet's decimals). The sheet and the export show them
  filled; typing in place and the cards show what was typed. A field without a value is left
  as typed. The Text and Leader note cards and Sheet Setup's title block have **Insert
  field** (the six fields, then each parameter): it writes at the caret of the field left
  last (in Sheet Setup, the title field left last; the Title when none). Renaming a
  parameter rewrites it inside `{= …}` in the same step.
- **Snap** (plan §4.2): a dragged selection snaps to the other items' and views' edges
  and middles, and a dimension to rows an even 10 mm from another dimension of its
  direction (or onto its row), each axis on its own, within 5 px; a placed text, note
  or a dimension, leader, balloon, parts list or table following the pointer snaps the same
  way. Dashed guides show
  where. Snap off in the floating bar turns it all off; arrow keys never snap.
- **A view's menu** (right-click on a view): Projected View from This, Fit
  Scale (the largest standard scale at which its base view fits inside the
  border, the views projected from it scaled with it, one undo step, "Fit
  scale") and Delete.
- **A body dragged** from the browser onto the sheet makes a front view of
  those bodies alone (named after the body when it is one), its lines' middle
  where it is dropped, at the sheet's scale (one undo step), and selects it.
- **The view label** ("Front (1:2)") sits under the middle of the view's
  lines, on screen and in the export.
- **The right column** is Sheet Setup with nothing selected (name, paper or a
  custom size, orientation, border and zones, default scale, decimals,
  projection, title block and its typed fields, Finish Drawing); a selection
  card (its name, Delete) otherwise; the title block alone selected shows its
  template and fields. **A view alone selected** shows its card (mock-up 1):
  its name; Looking from (the six standard views, four isometrics named by the
  faces they show, the model's current view, each named view; "Custom
  direction" when it matches none); Scale (the sheet's, 1:1 to 1:50, 2:1, 5:1,
  or Custom with two number fields); Style (Visible edges, Visible and
  hidden); Show: Tangent edges, Centre lines (hides the view's centre marks and lines),
  View label; Bodies: All shown, then each body
  at the marker (the last one can't be unticked); Delete and Finish Drawing.
  A view still named after its direction takes the new direction's name; a new
  scale keeps the middle of its lines in place. A projected view's card shows
  its parent, its Centre lines and its label only. Each change is one undo step.
- **Undo:** every sheet edit is one undo step with its own label; Finish
  Drawing is none. Undo in the drawing is a plain undo (it doesn't reopen a
  sketch finished before). An undo that takes the open sheet away opens its
  neighbour, or ends the drawing with the last sheet.
- **Export drawing** (Export PDF, Ctrl+E; Export This Sheet): the sheets as
  checkboxes, **PDF** (one file, a page per chosen sheet) or **SVG** (a file
  per sheet), the file name, **Sticky notes** (off: only the notes switched to Print
  go in, and the summary adds "· 1 sticky note left out"; on: every one) and a summary
  ("2 pages · A3 landscape, A4 landscape"); no sheet chosen can't export. The format and
  the switch are remembered. Export
  first draws every view of the chosen sheets exactly (the summary says
  "Drawing the views · 2 of 4"; closing the dialog stops it and writes
  nothing), so a file never holds the quick placeholder lines. Lengths are
  written in the design's unit.
- **Model-only tools** (Import, Canvas, Customizer) say "Finish the drawing to
  use …"; Parameters stays available; camera and named views are not offered.
  An Edit that opens a sketch or a feature dialog (a recompute error's Edit)
  ends the drawing first. Repeat last skips Make › Drawing, Finish Drawing,
  Sheet Setup and Export PDF; New Sheet repeats. Report a Bug attaches the
  sheet, not the 3D view, in the web build.

## 5. Default keyboard shortcuts

Follow mainstream CAD tools where they have a shortcut; remappable in settings.

| Key | Command | Key | Command |
|---|---|---|---|
| L | Line | E | Extrude |
| R | 2-point rectangle | Q | Press/Pull |
| C | Center circle | F | Fillet |
| A | 3-point arc (ours) | H | Hole |
| P | Project | M | Move/Copy |
| D | Sketch dimension | J | Joint |
| T | Trim | S | Search at the pointer |
| O | Offset | I | Measure |
| X | Construction toggle | Delete | Delete |
| N | Annotate (model) | | |
| Ctrl+Z / Ctrl+Y | Undo / Redo | Ctrl+K | Search |
| Ctrl+S | Save version | Esc | Cancel / clear |
| F6 | Fit | Shift+1…7 | Standard views (ours) |

Shift+1…7 are Home, Top, Bottom, Front, Back, Left, Right, by key
position (they work on any layout). The keys live in one table,
`apps/web/src/commands/keymap.ts`; P is Project (P2-09), Shift+P Intersect in a
sketch (P4-12; Offset Plane on the model); Shift+S is Section
Analysis (P3-09); Q is Press/Pull (P3-08) and J the Joint dialog (P6-05,
ADR-0081 §4). In the drawing (§4a): V Base View, P Projected View, D Dimension (Sketch
Dimension's key: a sketch and the drawing are never open together), T Text (Trim's in a
sketch), N Leader Note (Annotate's on the model), B Balloon, Ctrl+E Export PDF,
Ctrl+PageDown and Ctrl+PageUp the next and previous sheet.

The sketch constraints have no usual keys in mainstream CAD, so they are **K, then a
letter** (a chord; ADR-0023's amendment of 2026-10-18): K C Coincident, K L Collinear,
K O Concentric, K M Midpoint, K F Fix, K P Parallel, K N Perpendicular (normal), K H
Horizontal, K V Vertical, K T Tangent, K G Smooth (G2), K E Equal, K S Symmetric. After
K a small panel above the view navigation lists the letters; the next key runs the
command, Esc or any other key cancels, and a click or leaving the window does too. Like
the tiles, a chord starts the constraint's pick tool. Outside a sketch K does nothing.

### 5.0 Posing a joint (P6-05 J2, ADR-0081 §4, §6)

A joint row's **Pose…** (or Ctrl+K "Pose Joint": the hovered row's joint, else the
only revolute or slider one) opens the **Joint** panel on the right: a slider and
an expression field of the same name, "Angle" (degrees, a whole turn −180…180
without limits) or "Travel" (mm, needs both limits), Reset and Done. A value
typed past a limit is held to it and the panel says "Limited to 90°". A joint
whose frames disagree, or are lost, is not posed: the panel shows the joint's
own message. While the panel is open the view has a **handle**: an arc about
the axis (revolute) or an arrow along the direction (slider) at the moving
side's box centre; dragging it poses the joint, snapping to 5° or 1 mm unless
Shift is held. A bar at the view's top centre says "Posed: Leaf at 72° — the
design is unchanged." with Reset. The pose is **view state**: not saved, not
undoable, recomputes nothing; the moving components (and what rigid joints
carry with them) are drawn through the pose's matrix, are **not pickable** while
posed, take no section cap, and Fit ignores the pose. Starting any tool, dialog
or sketch, closing the panel, or the joint going away puts everything back.

### 5.1 Settings (ADR-0082)

Ctrl+, opens the Settings dialog from anywhere (the app menu's first item, Ctrl+K
"Settings…", the home screen's app menu). A modal dialog, sections in a list on the
left and the selected page on the right (below 640 px one column with a select);
in this order (owner, 2026-10-24): View and navigation, Keyboard (every command's keys,
below), Marking menu (the Radial right-click menu switch above the ring editor: a ring
per mode, a wedge, then the command it runs; Ctrl+K "Customize Marking Menu…" opens
it), Sketch, Appearance (the theme), 3D printing, Export, on the desktop Desktop
(slicers) and Agents (MCP) (the server's switch,
port and state, then the setup text per agent to copy: Claude Code, Codex CLI,
opencode, other clients' `mcpServers` JSON, or a sentence for the agent, and the
skill's state in the agent's skills folder with Install skill / Update skill / Save
skill to…; ADR-0087's amendment of 2026-10-18), and Plugins (install, enable and remove
plugins, P6-03; Ctrl+K "Plugins…" opens it). The last section is remembered; the first
opens when none is. Controls are the same state as the
quick ones elsewhere (app menu, sketch palette, Print Info, Export dialog), so
the dialog never disagrees with them; numbers are `<ExpressionInput>`s with a
per-field Reset when they differ from the default.

**Keyboard** (ADR-0082's amendment of 2026-10-18) lists every command either mode
offers, grouped as the toolbar groups them, with a text filter and All / Model /
Sketch / Changed. Clicking a key (or Add key) records: the next key combination,
then Enter keeps it or a second combination makes a chord ("K H"); Esc cancels;
Esc, Tab, Enter and the browser's Ctrl+W/T/N/Tab are refused. A key another command
uses in the same mode shows "E is Extrude here." with Replace and Cancel; one used only
in the other mode is saved with a note. A changed command shows "changed" and a Reset;
Reset all keys gives every default back. A toolbar tile's right-click "Change
shortcut…" and the keyboard button on a Search row open the page recording that
command (replacing its first key).

## 6. Home screen

- A grid of project cards with thumbnail, name, modified time, and a hover
  menu (rename, duplicate, export `.extrudo`, delete).
- A big playful "New design" card with a unit select (remembered; the
  Home tab's New Design in a design uses the same unit, ADR-0113 §1) and, until it is started, dismissed or
  finished, a "Take the tour" card beside it (P3-12, §7); then "Start from a
  template": a row of four cards with a picture, a name and one line each (Wall
  bracket, Storage box, Box with a lid, PCB enclosure), the last three from the
  benchmark fixtures B2, B4 and B5. A template opens as a new design under its
  own name (a copy, never the template's file) with its picture on the card;
  "Import" (`.extrudo`, STEP, STL, SVG).
- The top bar is a design's (ADR-0079 round 5): the logo, then **About**
  (opens the About dialog, ADR-0085), **Docs** and **GitHub** styled as tabs,
  Docs and GitHub each opening in a new tab
  (the desktop's browser), and on the right the storage badge and the same Menu
  panel as in a design, without Search…, Close design and Help for \<tool\>
  (ADR-0090); its Tutorial starts the tour in a new design.
- Search and sort. A trash view with restore.
- The storage indicator warns if persistent storage is not granted.

## 7. Empty states and onboarding (P3-12, ADR-0052)

- **No new-design hint:** an empty design shows the empty view. The "Start
  with a sketch" hint with its dashed arrow up at Create Sketch was removed in
  the owner's UI review 3 (R3-15: it looked strange and came and went); the
  tutorial below is the guided start, and a hint may come back as part of one.
- **First run:** an optional tutorial of five steps that build a box: sketch
  on the XY plane, a rectangle, a dimension, extrude, fillet (or shell). It is
  offered by the home screen's "Take the tour" card (once), and started later
  from the Menu's Tutorial or Ctrl+K "Tutorial". It runs on an empty design (a design
  with features gets a new one). A small card hangs under the toolbar control
  to use, which has an accent ring: "Step 2 of 5", a title, one or two
  sentences, Skip step and a close button; Esc closes it while focus is in it.
  It is not modal and takes no focus. **Steps are read from the design**, not
  from clicks: a sketch exists, a sketch has four lines, a dimension, an
  extrude, a fillet, chamfer or shell; so it follows any route, undo steps it
  back, and at the end the card says "You made a box".
- **Every tool tooltip** (toolbar tiles and the constraint icons): name,
  shortcut, one sentence and a looping demo of 2 to 10 seconds (WebM,
  480 × 300, under 150 kB) that loads only when the tooltip opens. Every tile of
  the Solid, Modify, Construct, Make and Sketch tabs has one (the owner's UI review 3,
  R3-16); the tools in the Sketch tab's "more" menus have none. A clip
  is framed round the action, so the pick, the handle and the geometry it
  changes fill the tooltip's 236 px; it shows no toolbar and needs no text. With
  reduced motion the clip doesn't play (its first frame is a still); offline,
  or if the file is missing, the tooltip has its words alone. A toolbar tile's
  tooltip ends with a muted "F1 for more" line (plain text: a tooltip holds no
  link or button; P6-06 S9).
- **The Menu panel's Learn column and F1 (P6-06 S9, ADR-0090):** four items
  open the docs on the landing site through `Platform.openDocs` — User Guide,
  Online Tutorials, Examples and Tool Reference; they are commands too
  (`docsGuide`, `docsTutorials`, `docsExamples`, `docsTools`), so Ctrl+K and
  the macOS Help menu list the same. The column starts with **Help for
  \<tool\>** (with F1), named after the tool whose toolbar tile was hovered
  or focused last, and absent when there is none. **F1** (`keymap.help`) opens
  the docs page of the same tool (the one remembered help target, which a
  tile sets for both), or the user guide before any tile was hovered. While a
  sketch is open, F1 opens the sketching guide instead — at the sketch
  palette row's own section when a row was hovered or focused last (P6-22 S2,
  ADR-0116 §4) — and opening or closing a sketch forgets the remembered
  target.

### 7.1 Preparing the design (ADR-0078, ADR-0105)

- **Progress notice:** at the top left of the view's open part (right of the
  browser) a small pill with an animated cube says "Preparing your design…"
  (until the first recompute after opening has finished) or "Updating the model…"
  (a later recompute that runs longer than 800 ms), with "Computing 6 features"
  under it. The cube's faces fill in turn; with reduced motion it stands still.
  It never takes clicks, apart from the Cancel button below. A failed kernel
  keeps its own message.
- **Waiting on a kernel call (ADR-0105 §2):** a kernel call the user made (a
  face pick, a measure, an export) that is still out after 300 ms gets the same
  pill, saying what it is doing ("Reading the pick…", with "and n more" when
  several run); a running recompute's notice wins when both apply. While any
  such call is out the app shows the busy cursor, controls keeping the pointer.
  A call whose own panel already says what it is doing (Measure, the clearance
  check, the export dialog, the OpenSCAD list) shows no notice and no cursor.
- **A long recompute is determinate (ADR-0105 §3):** the "Updating the model…"
  pill, and the "Preparing your design…" pill once the kernel has started on
  the first feature (ADR-0105's amendment of 2026-11-19), adds a thin
  accent-coloured bar, its value the feature being computed of the active
  features, and "Thread1 · 4 of 7" under it; once that feature has run 3 s the
  line adds its seconds, "Thread1 · 4 of 7 · 13 s", counting each second. A long
  name is cut short with "…", the count and the seconds always show. Screen
  readers hear the feature and the count, never the seconds. The status bar's
  kernel text reads "computing 4/7", and the timeline chip of that feature
  pulses softly (not under reduced motion).
- **Cancel a long update (ADR-0111):** the "Updating the model…" pill has a
  quiet **Cancel** button at the right of its title (the pill's only part that
  takes clicks), shown once a model is on screen and no sketch or dialog is
  open; it undoes the changes since the model on screen in one go, a toast says
  so, and Redo brings them back. While the pill offers Cancel, Ctrl+Z and the
  top bar's Undo do the same (ADR-0161), undoing every step since the model on
  screen, quick unrelated edits made during the update included; when that would
  redo instead (the long update came from an undo), Ctrl+Z stays a plain undo,
  and in a sketch or a dialog it is always their own undo. The command search,
  the marking menu and the agent's Undo stay a plain undo. Escape never cancels.
- **Stop while a design opens (ADR-0155):** the "Preparing your design…" pill has a
  quiet **Stop** button in the same place, once the kernel is on a feature (opening
  never offers Cancel). Stop ends that feature's computation at once and opens the
  design without it: its timeline chip shows ✕ with "Stopped: this feature took too
  long. Try again to build it.", the status bar counts it
  as an error, and a toast says "Rectangular Pattern1 was stopped, so the design
  opened without it. Nothing in the design changed." with **Try again**. The
  feature's menu has **Try Again** while it is stopped; it computes the feature
  with no limit, shown like opening, with Stop again. Edit Feature on a stopped
  feature shows no preview until a value changes ("Stopped because it took too long,
  so there is no preview yet. Change a value to build it."). Nothing in the design changes
  and nothing is saved: opening the design again computes the feature again. The
  button has a name for screen readers; when it goes while focused, the focus moves
  to the stopped feature's chip. After 30 s in one feature, counted from that
  feature's start, the pill adds "This feature is taking a long time." (read once
  by screen readers); Stop stays a quiet text button in Cancel's style in every
  state, never filled (ADR-0155's amendment of 2026-11-23), and nothing happens by
  itself. The progress bar stretches to the pill's content width in every state.
- **Stop on a long update (ADR-0161):** once a feature of an update after an edit
  has run 30 s, the "Updating the model…" pill shows **Stop** before **Cancel**,
  both quiet, with "This feature is taking a long time.". Stop keeps the edit and
  updates the model without that feature: its chip shows ✕ ("Stopped: this feature
  took too long. Try again to build it."), and a toast says "Rectangular Pattern1
  was stopped, so the model was updated without it. Your change is kept." with
  **Try again**. Try again shows "Preparing your design…" with Stop from the start
  (Cancel would have nothing to undo). Stop replaces the kernel worker, so the
  other features are built again. After another edit while the long feature still
  runs, the pill keeps the sentence and Stop; that Stop ends the old feature, marks
  nothing and the new edit builds.
- **Stop while Cancel waits (ADR-0161):** Cancel (or Ctrl+Z) undoes the changes at
  once, but the model waits for the running feature to end. Meanwhile the pill
  says "Cancelling…", "Computing 9 features" and "Your changes are undone once the
  running feature ends. Stop ends it now.", with **Stop** alone, in the same quiet
  style. Stop ends the wait: the earlier model is built again without waiting for
  that feature, nothing is marked as stopped and no new toast appears. Ctrl+Z
  meanwhile undoes nothing more (outside a sketch or dialog). When Cancel had the
  keyboard focus, Stop takes it.
- **The model's last step:** once the kernel is past its last feature (building the
  meshes), the line under the bar says "Building the model…" with the bar full, in
  the opening and the update notice alike, and no Stop is offered.
- **Bodies before they are drawn:** the Bodies folder lists the bodies the last
  session made at once, as muted rows with a small cube where the count would be;
  the eye works, selection waits. The first finished recompute replaces them.
  With no cache and features to compute, the folder shows a muted "Computing
  bodies…" with a small cube instead of "No bodies yet" until that recompute ends.

## 8. Error messages

Plain language, with the fix if we know it:

- ✕ "Fillet failed: radius 5 mm is larger than this edge allows (max ≈ 2.4
  mm)." [Set to 2.4 mm]
- ⚠ "Extrude 3 lost its target face after you edited Sketch 1. We picked the
  closest match." [Review] [Pick again]
- ✕ "Parameter `wall` refers to itself: wall → lid_gap → wall."

### 8.1 Graphics problems (ADR-0076)

- **Software rendering** (the browser draws 3D without the graphics card): the
  status bar says "Software rendering" and a one-time toast says "Your browser
  draws 3D without the graphics card, so the view may be slow. Turn on
  hardware acceleration in your browser's settings, or update your graphics
  driver." [Don't show again].
- **No WebGL 2**: the view area shows "Extrudo can't draw the 3D view in this
  browser" with what to try (hardware acceleration: Chrome and Edge, Settings ›
  System › "Use graphics acceleration when available"; Firefox, Settings ›
  Performance; chrome://gpu to see why; software drawing in a VM; a driver
  update; another browser), "Your design is safe…" and [Try again]. In a
  Chromium-based desktop browser the panel leads with "Open a window that draws
  in software": a ready-to-copy command (`[data-swiftshader-command]`, Copy)
  that starts a separate profile with `--enable-unsafe-swiftshader
  --use-angle=swiftshader --app=<this site>`, then "Then open Extrudo in that
  window. The view will be slower than with a graphics card.", why it is a
  separate window (the setting lets websites run graphics code on the
  processor, which Chrome keeps off by default for safety) and that designs are
  per profile (Home › Export › Export .extrudo here, Home › Import › Import .extrudo there). Brave, Opera, Vivaldi and other Chromium browsers get the flags and a separate `--user-data-dir` instead of a command (`[data-swiftshader-flags]`); the Copy button copies `edge://gpu` on Edge, `chrome://gpu` otherwise. The timeline, browser, parameters, customizer and export keep
  working.
- **The view crashed**: "The 3D view stopped working" with the error and
  [Try again]. **The driver reset** (context lost): "The graphics driver reset
  the 3D view" with [Reload view]; it clears by itself if the browser restores
  the context.
- **Any other crash**: a full page, "Something went wrong", the error text,
  "Your work is saved" and [Reload] (which saves first). Never a white page.
