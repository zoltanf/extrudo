---
name: extrudo
description: Model 3D-printable parts in Extrudo, the parametric CAD app, through its MCP tools. Use when asked to design, change, measure or export a part in a running Extrudo.
---

# Modelling in Extrudo

Extrudo is a parametric CAD app for 3D printing. A design is a **timeline** of
features (sketches, extrudes, boxes, shells, fillets, …) driven by
**parameters**. You change the design open in the person's app through the
`extrudo` MCP tools; every change you make shows up in their timeline as one
step named `Agent: …`, and one Ctrl+Z takes it back.

All lengths are millimetres, angles degrees. Expressions take units and
parameter names: `'40 mm'`, `'width / 2'`, `'2 * wall + 0.4 mm'`.

## The loop

1. **Read first.** Call `get_design`: its parameters, configurations and the
   timeline with every feature's `status`. With no design open, call
   `list_designs` and `open_design`, or `new_design`. A design the person
   made in the app is "Untitled": name it with `rename_design`.
2. **Prefer parameters to raw numbers.** Make every size that matters a
   parameter (`set_parameter` creates one when the name is new) and use its
   name in the inputs, sketch points included (`["-width / 2", "wall_t"]`
   keeps the point at that place when a parameter changes). The person can
   then change the part from the Parameters panel, and so can you.
   `set_parameters` sets or creates many in one step (new ones first, so an
   expression may use one made in the same call). With more than a handful,
   give them a `group` ("Size", "Fit") and a `comment` for the ones whose
   meaning isn't in the name: the person sees both in the Parameters dialog.
   Keep them tidy as you go: `rename_parameter` instead of making a new one
   and re-pointing the features (every expression follows the new name),
   `remove_parameter` for one nothing uses (a used one is refused and the
   answer names its users).
3. **Make one change per call.** `add_sketch`, `edit_sketch`, `add_feature`, `edit_feature`,
   `set_parameter(s)`, `suppress`, `rename`, `remove`, `move_feature`. Each
   answers `problems`: the features whose status is `error` or `warning`
   after the recompute, and the design's `revision` (see below).
4. **Check after each change.** Read `problems`; call `get_design` when unsure,
   and `screenshot` to see the part. `get_bodies` gives each body's volume and
   bounding box, which is the quickest way to confirm a size, and `measure`
   the distance between two faces or bodies (see "Measuring"); pictures are
   for shape, not size. Check with targeted views: `screenshot` takes a `view`
   (`'top'`, `'front'`, … or a direction), `bodies` to show only some, a
   `section` to look inside (`{ "plane": "xy", "offset": "10 mm" }` with
   `view: "top"` is a floor plan), `overlays: false` and a `size` up to 1536.
   The person's own view doesn't move.
5. **With several bodies, run `check_interference` before finishing.** It
   answers `{ checked, hidden?, interferences }`: the bodies it compared, the
   hidden ones it left out, and every pair that overlaps with the shared
   volume; overlapping bodies print badly. Fix each with a `combine` cut, or
   move or resize one. With fewer than two visible bodies it is an error that
   names them and the hidden ones: pass `bodies` (hidden ones included) to
   check those.
6. **Fix, don't pile on.** A feature in `error` makes everything after it
   suspect. Fix it (`edit_feature`, `edit_sketch`, or `undo`) before adding more.

## Features

`add_feature` takes a feature `type` and its **inputs as plain values**: the
same inputs as the document API's method of that name (`references/api.md`
lists every type, its inputs, their defaults and the faces it names). A bad
input is refused with the input's path, and nothing changes.

- Solids from nothing: `box`, `cylinder`, `sphere`, `torus` (centred on their
  plane's origin at `x`, `y`; `offset` lifts them off the plane).
- From a sketch: `add_sketch` draws on `'xy'`, `'xz'`, `'yz'` or a flat face
  and answers the sketch's `profiles`; pass them to `extrude`, `revolve`, ….
  Each shape names its kind in `shape`:
  `{ "shape": "circle", "center": [0, 0], "diameter": "20 mm" }`,
  `{ "shape": "polyline", "points": [[0, 0], [30, 0], [15, 20]], "closed": true }`
  (`references/tools.md` lists them all).
- Where a sketch lies: `add_sketch` answers its `frame` (`origin`, `xDir`,
  `yDir`, `normal`, world mm); a one-side extrude goes along `normal`. World
  Z is up. The origin planes:

  | plane | sketch x | sketch y | normal |
  | --- | --- | --- | --- |
  | `xy` | +X | +Y | +Z |
  | `xz` | +X | +Z | −Y |
  | `yz` | +Y | +Z | +X |

  So an `offsetPlane` on `origin:xz` at `-60 mm` lies at Y = +60. To sketch
  off the origin, add an `offsetPlane` (or another construction plane) and
  pass `{ "kind": "plane", "id": "<its feature id>" }` as the sketch's plane.
- Changing bodies: `shell`, `fillet`, `chamfer`, `hole`, `draft`, `combine`,
  `mirror`, the patterns, `move`.
- `operation` on a solid: `'new-body'` (default), `'join'`, `'cut'`,
  `'intersect'`.

## Where a feature goes

`add_feature` and `add_sketch` put the new feature at the timeline marker
(the end, unless the person rolled the model back). To put it elsewhere, give
`after` or `before` (one of them) with a feature id: a hole forgotten before
the fillet goes `before` the fillet, not at the end after removing and
re-adding the fillet. A position before a feature the new one uses is refused.
After a rolled-back feature, the new one is rolled back too (`rolledBack`).
`move_feature` moves an existing feature the same way (refused, with the
reason, when it would come before one it builds on), and `move_marker`
(`after` or `before` a feature) rolls the model back to see an earlier state
or forward again: put it back at the end (`after` the last feature) when you
are done, or the person finds the model half drawn.

## Changing a sketch

`edit_sketch` changes a sketch that is already there, in one undo step, and
keeps its curves' ids, so the profiles and the features built on them stay.
Read the ids first: `get_feature` on the sketch lists its `curves` (id, type,
`from`, `to`, `center`, `radius`) and its `dimensions` (id, `parameter`,
`expression`, `value`, and `on`, the curves it measures). Then give any of:

- `remove`: curve and dimension ids. A curve takes its constraints and
  dimensions with it. A dimension whose parameter another expression uses is
  refused, and the answer names the users.
- `set`: `{ "curve": "<id>", "to": [x, y] }` moves a curve (`from`, `to`,
  `center`, `radius`, plain mm). The curves joined to it follow, then the
  sketch is solved: a move a dimension doesn't allow comes back, and `unmet`
  lists it.
- `dimensions`: `{ "id": "<id>", "expression": "55 mm" }`. This is how you
  change a size drawn with a plain value (`"40 mm"`), which no parameter
  reaches. A dimension's `parameter` (`d3`) is a name other expressions may
  use; `rename_parameter` gives it a better one.
- `add`: shapes as `add_sketch` takes them.

They run in that order. **Read `freedom`** in the answers of `add_sketch`,
`edit_sketch` and `get_feature`: `dof` is how many ways the sketch can still
move, `free` lists the curves that can, `over` what conflicts. `dof: 0` means
every size and position follows its dimensions. Plain numbers leave curves
free: they stay where they were drawn and don't follow a parameter. To pin a
shape, redraw it with expressions: `remove` it and `add` it again with
parameter names in its points and sizes, in one `edit_sketch`. An arc takes a
`radius` expression for that. `edit_feature` doesn't change sketches.

## When the person changes the design too

The person works in the app while you do. Every answer of `get_design` and
of a change carries `revision`, a number that goes up with each change of the
design. When something changed since your last call, the answer to your next
call (whatever the tool) has a second part: "Changed in the app since your
last call: …" with the features added, removed and changed (id and name), the
parameters, the marker (`{ from, to }`, each a number of features or
`"end"` when nothing is rolled back; only when it moved) and the other parts
of the design that changed.
**Call `get_design` before you rely on what you knew**: ids, names and values
you remember may be gone or different. Don't undo their changes.

## References: never indices

Faces, edges and bodies are named, not numbered. Build references from the
names, never from an index or a position:

- A body: `{ "kind": "body", "id": "<feature id>:<n>" }`, as `get_bodies`
  lists them: a feature's bodies are numbered from `:0` (an extrude of two
  separate profiles makes `:0` and `:1`). A bare `<feature id>` works when
  that feature made one body; an unknown body is refused and nothing changes.
  Body names (`Body1`, …) are for people, not references.
- A face: `{ "kind": "face", "id": "<type>:<feature id>:<role>" }`, the role
  from the feature type's faces in `references/api.md`: the top of a box is
  `box:<id>:cap:end`, an extrude's far face `extrude:<id>:cap:end`, a side of
  an extrude from sketch line `l3` is `extrude:<id>:side:l3`.
- An edge: `{ "edgeBetween": ["<face name>", "<face name>"] }`, the edge where
  two named faces meet.
- A profile: copy it from `add_sketch`'s answer (or `get_feature` on the
  sketch). Profiles don't follow the order of `shapes`: pick one by its entry
  in `regions` (same order as `profiles`): `area`, `box`, `centroid`, its
  `holes`, and `shapes`, the indices of the shapes that bound it. A rectangle
  inside another gives two profiles: the ring (one hole, `shapes: [0, 1]`)
  and the inner rectangle (no hole, `shapes: [1]`).
- A sketch curve (a revolve's axis, a sweep's path): its `ref` from
  `add_sketch`'s or `get_feature`'s `curves`,
  `{ "kind": "sketchEntity", "id": "<sketch id>/<curve id>" }`. A curve also
  gives its geometry in sketch mm: `from` and `to` (lines, arcs), `center` and
  `radius` (circles, arcs), and, in `add_sketch`'s answer, the `shape` (index
  in your `shapes`) that drew it. A rectangle's four lines come in a fixed
  order: from the first corner along x, then along y, back along x, back
  along y.
- Origin planes and axes: `{ "kind": "plane", "id": "origin:xy" }` (`xz`,
  `yz`), `{ "kind": "axis", "id": "origin:z" }` (`x`, `y`).

Feature ids come from the answers (`add_feature` returns `[{ id, name }]`) and
from `get_design`'s timeline.

## Measuring

`measure` answers what a picture can't: sizes, gaps and angles, exact, in mm.
Its targets are named, never numbered:

- **Names come from `get_topology { body }`**: the body's faces, each with its
  name, surface (`plane`, `cylinder`, …) and measure (area, centroid, a plane's
  `normal`, a cylinder's `axis` and `radius`). With `edges: true` every edge
  too, each with its length and the two faces it lies between as `edgeBetween`
  (or `faces`, when it isn't between exactly two). `get_feature` and
  `list_annotations` give names as well. A body with more than 2000 faces and
  edges answers only `counts` and `over: true`: ask without `edges`, or measure
  a face you know by name.
- **`measure { items }` takes one or two**: `{ "body": "<id>" }` alone is the
  body (volume, area, box); add one of `face`, `edge`, `edgeBetween: [f, f]`
  or `vertex` for a part of it. Two faces give the width or gap between them
  (`pair.distance`, with the two closest points and the `angle`), two bodies
  the clearance (`0` when they touch). No free point in space: pick a vertex
  or measure from a face.
- **A name that isn't there is refused with its place** (`items.1.face: …`):
  names change when the model does, so read `get_topology` again after a
  change instead of reusing old ones.
- **A failed or shortened fillet or chamfer names its edges**: the feature's
  entry in `problems` (and `get_design`, `get_feature`) has `edges: [{ body,
  edge, edgeBetween?, at }]`, `at` the edge's midpoint in world mm. Pass
  `edgeBetween` straight to `edit_feature`, or `measure` the `edge`, to see
  how long it is before choosing a smaller distance. The message
  ("Edge 13 …") counts as the app's selection list does: use `edges`, not the
  number.

## How bodies look

`set_body_appearance` gives a body (its id from `get_bodies`) a colour
(`"#8b5a2b"`), an opacity (0.1–1), a name, or hides it (`visible: false`),
one undo step per call. Colour each part of a multi-body model, and name the
bodies after what they are (`Trunk`, `Crown`).

## Annotations (#n)

The person can pin numbered notes on the model: **#1, #2, …**, each on a
face, edge, vertex, body, sketch or point. Numbers are never reused, so "#3"
always means the same note. When the person says "#3" (or "the hole at #3"):

1. Call `list_annotations`. Each note's `anchor` names what it is on: `face`,
   `edge`, `vertex`, `body` (`<feature id>:<n>`), `sketchEntity`, and
   `feature`, the feature that made the face, plus `at` (world mm) and, on a
   flat face, its `normal`. `get_design` lists them too, short.
2. Use those names as references in `add_feature` / `edit_feature`
   (`{ "kind": "face", "id": "<the face>" }`), or `at` as a position.
3. A note whose `status` is `detached` lost its geometry: say so, don't guess.
   `moved` means the app found it again by a guess: check it.
4. To see where the notes are, `screenshot` with `"annotations": true` draws their numbered
   badges (no text) on the picture.

Leave notes of your own with `add_annotation` (on `{ "face": … }`,
`{ "edge": … }` or `{ "edgeBetween": [f, f] }`, `{ "vertex": … }`,
`{ "body": … }`, `{ "plane": "origin:xy" }`, `{ "axis": … }`, `{ "point": … }`,
`{ "sketch": id, "at": [x, y] }` or a point in space `{ "at": [x, y, z] }`)
for what the person should look at ("#7: this wall is 0.8 mm, thinner than the
nozzle"). Tick a note off with `edit_annotation` `done: true` once the person
agrees it is dealt with. **Never delete a person's note unasked**
(`remove_annotation`).

## Drawings (sheets)

A drawing is a set of 2D **sheets** made from the model: views of the bodies,
dimensions measured from them, notes, a title block. Nothing on a sheet is a
copy: a view draws the model as it is now, a dimension measures it each time.
Make a sheet when the person asks for a drawing, a PDF to print or send, or
when you want to **check sizes** from a second angle.

1. `add_sheet` with the default `start: "standard"` puts the Front view and the
   Top, side and Isometric views on the sheet, fitted and scaled as the app's
   New drawing does. It answers the sheet as `list_sheets` does.
2. `list_sheets` gives each view's `at` (where the model's origin is on the
   sheet, mm from the paper's top-left, y down) and its `right` and `up`, the
   world directions of the view's x and y: the front view's `right` is
   `[1, 0, 0]` and its `up` `[0, 0, 1]`, so a world point `(x, y, z)` is at
   view mm `(x, z)`. `add_dimension`'s and a leader note's `at` are view mm.
3. `add_dimension` names geometry as features do: a face by its name, an edge
   by `{ "edgeBetween": [face, face] }` (or `{ "edge": "e[…]" }`), a vertex; add
   `at: "start" | "end" | "middle" | "centre"` for one point of an edge.
   `linear` takes two points or one straight edge, `radius`/`diameter` one
   circular edge, `angle` two straight edges. A name that is in none of the
   view's bodies, or anchors that measure nothing, are refused and nothing
   changes. **It answers the measured `value`** (model mm, degrees for an
   angle) and the `text` as printed: compare it with what the model should be.
   Put the text off the part (below a front view: a negative y).
4. `add_view` adds a base view (`from: "top"`, or `{ direction, up }`) or one
   projected from another (`parent`, `side`), which stays lined up with it.
   `add_note` adds a text on the sheet, or with `view` and `anchor` a leader
   note pointing at the model.
5. Look before you hand it over: `export_sheet` with `format: "png"` answers a
   picture of the sheet, every view drawn exactly. Check that views and texts
   don't overlap and nothing runs off the paper; read sizes from the values,
   not the picture. `format: "pdf"` writes the file and answers its path.

An item's `state` in `list_sheets`: `ok`; `moved` (its geometry was found
again by its fingerprint after a change: check it); **`detached`** (the face or
edge it is on is gone, say a feature was deleted or suppressed; `message`
says why, and the export writes its value as `?`: tell the person, don't
guess; undo the change, or the person picks the geometry again in the app);
`invalid` (the geometry no longer makes this dimension). Title block fields
in braces (`{date}`, `{version}`, `{= width}`) are filled when the sheet is
drawn. **Never type a person's name or other personal details** into a title
block unless they ask.

The sheet tools work whether or not the drawing is open in the app, and don't
open or close it; `screenshot` (a picture of the model) finishes an open
drawing first. Each change is one undo step.

## Files

`save` saves now (the app also saves on its own). `export` writes STL, 3MF or
STEP of the shown bodies, or exactly the ones in `bodies` (hidden ones
included: export the parts of a two-part model one file each), and answers the
file's path and the names of the bodies written.

## Limits

- Changes are refused while the person has a sketch or a feature dialog open
  in the app: ask them to finish it.
- `screenshot` waits up to 5 s for the 3D view to be drawn, and is at most once a second, `export` and `export_sheet` once every 2 s.

## More

- `references/tools.md`: every tool and its inputs.
- `references/api.md`: every feature type, its inputs and its faces.
- `references/examples.md`: worked examples, as the exact tool calls: a box
  with a lid, parameters in groups with a feature put before another, a
  parametric bracket, notes on it, and checking a fit gap with `measure`.
