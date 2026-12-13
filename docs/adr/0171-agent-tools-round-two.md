# ADR-0171: Agent tools, round two (parameters, timeline, answers that say more)

- **Status:** Accepted, 2026-12-13
- **Builds on:** ADR-0087 (the desktop MCP server, its tools and skill) and its amendments,
  ADR-0086 (parameter groups), ADR-0142 (model parameter names), ADR-0065 (timeline groups).
- **No schema or file-format change.** Every new tool runs commands core already has.

## Context

An agent rebuilt a two-part housing (about 30 features, 35 parameters) through the MCP tools and
reported what stopped it and what misled it. Four things had no tool at all: deleting or renaming
a parameter, editing a sketch after it was made, putting a feature anywhere but the end of the
timeline, and measuring. Several answers hid what the agent needed: `check_interference` answered
`[]` for one visible body, nothing said the person had changed the design between two calls, a
sketch's curves came without their endpoints, and a screenshot asked for too early failed instead
of waiting.

The work is cut in slices. This ADR decides slice 1 (below). Measuring and the edge names in
fillet and chamfer messages (slice 2) and sketch editing (slice 3) are added here as amendments
when they land. Comparing against a reference mesh is deferred.

## Decision (slice 1)

All of it lives in `apps/web/src/agent/` and keeps ADR-0087's rules: every change is one undo
transaction `Agent: <what>` through `change`, parameter writes go through the shell's `apply`, a
refusal changes nothing.

1. **Parameters.**
   - `remove_parameter { name }` runs core's `removeParameter`. Its refusal already names the
     users ("`wall` is used by `inner`, Extrude 2. Change those first."). A name that is no user
     parameter is refused ("There is no parameter …"); a model parameter (`d3`) belongs to its
     dimension and is not removed this way.
   - `rename_parameter { name, newName }`: a user parameter goes through `updateParameter`
     (which rewrites every expression that uses it), any other name through
     `renameModelParameter` (ADR-0142), whose refusal is the answer when nothing has that name.
   - `set_parameter` also takes `comment` and `group` (ADR-0086; an empty string clears either).
     `expression` is required only when the parameter is new. `get_design` lists `group`.
   - `set_parameters { parameters: [{ name, expression?, comment?, group? }] }` sets or creates
     many in **one undo step and one recompute**: new parameters first, then the changes, so an
     expression may use a parameter made in the same call. One bad entry refuses the whole call
     with its path (`parameters.3.expression: …`).
2. **Timeline.**
   - `add_feature` and `add_sketch` take `after` or `before` (a feature id, at most one of the
     two): the new feature (all of them, in order, when the API makes several) goes there instead
     of at the marker. A position before a feature the new one refers to is refused
     (`checkNewReferences`). References are still checked against the model at the marker, so a
     body that does not exist yet at that position shows as the feature's problem in `problems`,
     not as a refusal.
   - `move_feature { id, after | before }` runs core's `moveFeature`; `moveProblem`'s sentence
     is the refusal (a feature can't come before one it builds on).
   - `move_marker { after | before }` runs `moveTimelineMarker` and answers the marker's index
     and the ids rolled back. No keywords: the end is `after` the last feature, the start
     `before` the first.
   - Exactly one of `after`/`before` where a tool needs a position, checked in the tool (the
     input schema stays a plain object).
3. **`check_interference` says what it checked.** The answer becomes
   `{ checked: [ids], hidden?: [ids], interferences: [...] }` (`hidden`: the bodies left out
   because they are hidden, only when `bodies` was not given). **Fewer than two bodies to check
   is an error** that names them and the hidden ones, never `[]`.
4. **A revision, and a note when the design changed in the app.** `agent/revision.ts` keeps, per
   document store, a counter that goes up with every change of the document and the document as
   it was when the last tool call ended. `get_design` and every change answer carry `revision`.
   When the document is not the one the last call left, `runTool` appends a second text block to
   that call's answer, whatever the tool: the revisions, the features added, removed and changed
   (id and name), the parameters added, removed and changed (names), the marker when it moved,
   and the other top-level document keys that changed. Structural sharing makes this a
   comparison by identity. The counter is the app's, not an MCP session's: with two agents
   connected, one sees the other's changes the same way.
5. **`export` takes `bodies`** (references, as `screenshot`'s): exactly those bodies, hidden ones
   included. The answer names the bodies written. **There is no `path` input**: ADR-0087's rule
   stands, the renderer never names a path and files go only to `agent-exports`.
6. **`screenshot` waits for the view.** While the snapshot is null because the view isn't drawn,
   it tries again every 200 ms for up to 5 s before it answers the error. Bodies asked for that
   are all hidden are refused at once, as before.
7. **A sketch's curves come with their geometry.** `get_feature`'s `curves` and a new `curves` in
   `add_sketch`'s answer give, in sketch mm, `from` and `to` (lines, arcs, anything with two
   ends), `center` and `radius` (circles, arcs), and in `add_sketch`'s answer the index of the
   input `shape` that drew each.
8. **Plain numbers in `add_sketch` stay undimensioned** (ADR-0087's amendment of 2026-10-22).
   What the answer says about a sketch's remaining freedom is decided with sketch editing
   (slice 3).

## Rejected

- **A `path` for `export`.** Any connected agent could write files anywhere the app can.
- **`revision` inside every answer's JSON.** Several answers are arrays (`get_bodies`); changing
  every shape for a number the agent needs only when it changed costs more than the note.
- **A per-session "last seen" document.** The renderer doesn't know MCP sessions (main does), and
  one agent at a time is the case that matters.
- **Position keywords (`'start'`, `'end'`) or indices** for the timeline tools. An id with
  `after`/`before` says the same and can't go stale by one.
- **One `parameter` tool with a `mode`.** Separate tools read better in a tool list and keep each
  input schema plain.

## Consequences

- `check_interference`'s answer changes shape (an object, not an array): the skill and its
  examples change with it.
- Five new tools: `remove_parameter`, `rename_parameter`, `set_parameters`, `move_feature`,
  `move_marker`. `references/tools.md` and `SKILL.md` follow.

## Amendment (slice 2, 2026-12-13): measuring by name

The Measure tool's kernel work (`inspectShapes`, ADR-0035) takes sub-shape indices, which only the
viewport has. An agent has names. Slice 2 gives the kernel service the same measures by persistent
name, and the agent tools on top of them.

1. **`KernelService.inspectNamed(targets)`** measures what `inspect` measures, each target given
   as `{ kind: 'body' | 'face' | 'edge' | 'vertex', body, name? }` (no `name` for a body). The
   engine turns a name into its index with the body's name table at the marker, the way
   `reference` does; a name the body doesn't have is a `KernelError` that says which. The answer
   is `inspect`'s `Inspection`: each item's measure, the box around them, and for two items the
   smallest distance with its two points, the angle and the centre distance. Two bodies give the
   clearance between them.
2. **`KernelService.topology(body, { edges? })`** lists a body's faces, and with `edges` its
   edges, each with its persistent name and its `ItemMeasure`; an edge also names the faces it
   lies between, so an agent can write it as `edgeBetween`. Past 2000 items in one call the
   answer is the counts only (`over`), as `describeBodies` does. A mesh body has one face.
3. **A fillet or chamfer that fails on edges says which, by name.**
   `FeatureStatus.edges?: { body, name, faces, at }[]` (core's store type, not the document):
   the edges the failure blames, each with its persistent name, the names of its faces and its
   midpoint in world mm. The evaluators set it from the diagnosis they already make
   (`FilletError`, `ChamferError`). A warning that leaves edges out (`skipLostEdges`'s chain
   dropping) lists those edges the same way. **The message a person reads is unchanged**
   ("Edge 13 …" counts as the app's selection list does); the agent tools read `edges`.
4. **No facade change**: everything is built from `describe`, `properties`, `surfaceGeometry`,
   `edgeGeometry` and `closestPoints`. A free point as a measuring target is left out unless the
   kernel can already make a vertex shape without one.
5. **The agent tools** (`apps/web/src/agent/`), read tools: no undo step, no `revision` bump.
   - `measure { items }`, one or two targets `{ body, face | edge | edgeBetween: [f, f] | vertex }`
     (names; none of the four measures the body; a feature id stands for the body it made; no
     free point). It answers the kernel's `Inspection` with its field names, rounded to 3
     decimals, each item prefixed with its `body` and the name given (`face`, `edge` with
     `edgeBetween` if given, `vertex`): `{ items, bbox?, pair? }`, `pair` being the distance
     with its two points, the angle and the centre distance (two bodies: the clearance). A name
     the body doesn't have is refused with its input path (`items.1.face: …`) and "get_topology
     lists a body's face and edge names."
   - `get_topology { body, edges? }` answers `{ body, counts, faces, edges? }`, each with its
     `name` and measure; an edge also has `edgeBetween: [f, f]` when it lies between exactly two
     faces and its name is the one they make (else `faces`: an edge with `@n` on its name can't
     be said as `edgeBetween`). Past the limit: `{ body, counts, over: true, limit }`.
   - Failed or shortened fillets and chamfers show `edges: [{ body, edge, edgeBetween?, at }]` in
     their timeline entry (`get_design`, `get_feature`, every change's `problems`); the message
     is unchanged.

## Amendment (slice 3, 2026-12-13): editing a sketch, and what is still free

An agent could draw a sketch once (`add_sketch`) and afterwards only change the parameters its
dimensions use. A wrong line meant deleting the sketch and everything built on it. And a sketch
drawn with plain numbers looked the same in the answer as a dimensioned one, until a parameter
changed and it didn't follow.

1. **`edit_sketch { id, remove?, set?, dimensions?, add? }`** changes a sketch in one undo step
   (`Agent: Edit <sketch name>`), applied in that order, through the shell's `apply` so the sketch
   is solved in the same step. A refusal anywhere changes nothing.
   - `remove`: ids of curves (`get_feature`'s `curves[].id`) and of dimensions. Core's
     `removeFromSketch` cleans up after a curve (its points, the constraints and dimensions on
     it) and refuses a dimension whose parameter something else uses, with its message.
   - `set`: an existing curve's geometry by the names `curves` gives it:
     `{ curve, from?, to?, center?, radius? }`, plain numbers in sketch mm. The tool moves the
     curve's points there, and with each of them every point joined to it by `coincident`
     constraints (so a corner stays a corner), then the solve has the last word: a move a
     dimension or constraint doesn't allow comes back. The curve keeps its id, so the profiles
     and references built on the sketch stay. **`set` solves itself**: the shell's settle rule
     (`settleSketches`, scope `'changed'`) solves a sketch only when its dimension values
     changed, it lost a constraint or it is new, never after a geometry-only move, so the tool
     solves the moved sketch with the host's `solveSketch` and stores the result with one
     `setSketchGeometry`. A point held by a `fix` constraint or by a projection doesn't move,
     nor does anything joined to it. Moves that don't solve while the stored sketch does are
     refused; a sketch that didn't solve before takes them as given. Moves are never stored
     unsolved: while the solver isn't in, `set` is refused ("The sketch solver isn't ready: try
     again.").
   - `dimensions`: `{ id, expression }` gives an existing dimension a new expression (core's
     `updateSketchDimension`): the way to change a size that was drawn with a plain value in a
     dimension (`'40 mm'`), which no user parameter reaches.
   - `add`: shapes as `add_sketch` takes them, drawn into the sketch with the same builder
     (`newSketchEdit`, core's `addToSketch`); expressions are kept as dimensions as there. The
     fixed point at the sketch origin that coordinate dimensions measure from is the sketch's
     existing one when it has one.
2. **The answer is the sketch after the solve**: `curves` (with `shape` for the ones `add` drew),
   `dimensions`, `profiles`, `freedom`, and `unmet` (indices into `set`) for the moves the solve
   took back, with the revision and problems every change answers. A feature that lost its
   profile because its curves were removed shows in `problems`, as after any change.
3. **`get_feature` lists a sketch's dimensions**: `{ id, parameter?, expression, value, driven?,
   on }`, `on` being the curve ids it measures (a curve's own id for one of its points) and
   `parameter` its model-parameter name (`d3`), which other expressions may use and
   `rename_parameter` renames.
4. **Freedom.** `add_sketch`'s and `edit_sketch`'s answers and `get_feature` on a sketch carry
   `freedom: { dof, free?, over? }`: the degrees of freedom left, the ids of the curves that can
   still move, and the constraints and dimensions that conflict, as the sketch's own status
   colours them (`sketchStatus`). `dof: 0` means every size and position follows its dimensions.
   The host gets `solveSketch(feature, data?)` (replacing a `sketchFreedom(feature)` planned
   here), which solves the stored sketch, or a changed copy of it, with the shell's solver and
   changes nothing: `freedom` reads its `status`, and `set` (point 1) needs the solve of a copy
   because the settle rule doesn't solve a geometry-only move. It never runs on the shell's
   solver while the person has a sketch open (that solver is the open sketch's, and a solve ends
   a drag): it answers nothing then, so `get_feature` leaves `freedom` out while the person is
   sketching (the change tools are refused then anyway).
5. **Plain numbers stay undimensioned** (slice 1, point 8): `freedom` is how the agent sees it,
   and redrawing the shape with expressions (`remove` and `add`) is the fix. So that an arc can
   reach `dof: 0` its shape takes an optional `radius` expression, kept as a radius dimension.
6. `edit_feature` on a sketch still refuses, and now names `edit_sketch`.

Rejected for this slice:

- **Dimensions and constraints added to existing curves** (`{ on, expression }`, `horizontal`,
  `tangent`, …). It needs a way to name a curve's ends and a constraint vocabulary; redrawing a
  shape with expressions covers the case that came up. Later if agents ask.
- **Dimensioning plain numbers automatically.** It would turn every number into a model
  parameter (`d1`…`d40`) nobody named, and a sketch drawn from measured points into one that
  fights its own dimensions.
- **Dragging through the solver** (`beginDrag`/`drag`) for `set`. It moves what a person's drag
  would, but the host would have to hold a solver session per call; moving the joined points
  first and solving once is enough for the edits an agent makes.
- **A second text block that warns about `dof > 0`.** The number is in the answer, and the
  tool's description says what it means.
