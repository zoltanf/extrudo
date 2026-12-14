# Worked examples

Each example is the exact tool calls, in order, one JSON object per call:
`{ "tool": …, "args": … }`. Where a call needs an id an earlier call answered,
the text says `<Name id>`: the id of the feature named `Name` (from that
call's answer or `get_design`). `<Name profiles>` is the `profiles` list
`add_sketch` answered for the sketch named `Name`. `<Name curve 4>` and
`<Name dimension 0>` are the ids of the fifth curve and the first dimension
`get_feature` lists for the sketch named `Name`.

After every change, read the answer's `problems` (it should be empty); at the
end, `get_bodies` and `screenshot` confirm the result.

## A box with a lid

A 60 × 40 × 30 mm open box with 2 mm walls, and its lid printed beside it: a
3 mm plate with a lip that fits inside the box with 0.3 mm of clearance.

```json
{ "tool": "new_design", "args": { "name": "Box with lid" } }
```

The sizes, as parameters:

```json
{ "tool": "set_parameter", "args": { "name": "length", "expression": "60 mm" } }
{ "tool": "set_parameter", "args": { "name": "width", "expression": "40 mm" } }
{ "tool": "set_parameter", "args": { "name": "height", "expression": "30 mm" } }
{ "tool": "set_parameter", "args": { "name": "wall", "expression": "2 mm" } }
{ "tool": "set_parameter", "args": { "name": "lid", "expression": "3 mm" } }
{ "tool": "set_parameter", "args": { "name": "clearance", "expression": "0.3 mm" } }
```

The box, hollowed with its top face removed:

```json
{ "tool": "add_feature", "args": { "type": "box", "name": "Base", "inputs": { "length": "length", "width": "width", "height": "height" } } }
{ "tool": "add_feature", "args": { "type": "shell", "inputs": { "faces": { "kind": "face", "id": "box:<Base id>:cap:end" }, "thickness": "wall" } } }
```

The lid beside it, and the lip joined on top of the lid (the lid is turned
over to close the box):

```json
{ "tool": "add_feature", "args": { "type": "box", "name": "Lid", "inputs": { "x": "length + 10 mm", "length": "length", "width": "width", "height": "lid" } } }
{ "tool": "add_feature", "args": { "type": "box", "name": "Lip", "inputs": { "x": "length + 10 mm", "offset": "lid", "length": "length - 2 * (wall + clearance)", "width": "width - 2 * (wall + clearance)", "height": "4 mm", "operation": "join" } } }
```

Check it:

```json
{ "tool": "get_design", "args": {} }
{ "tool": "get_bodies", "args": {} }
{ "tool": "screenshot", "args": {} }
```

Two bodies: the box (60 × 40 × 30 mm) and the lid (60 × 40 × 7 mm). Making the
box taller is now one call: `set_parameter` `height` to `"45 mm"`.

## Parameters in groups, and a feature put earlier

A plate with a post and a rounded corner. The sizes come in one call, grouped
and commented; a hole forgotten after the fillet goes in before it instead of
at the end.

```json
{ "tool": "new_design", "args": { "name": "Plate and post" } }
{ "tool": "set_parameters", "args": { "parameters": [{ "name": "width", "expression": "60 mm", "group": "Size", "comment": "Plate width" }, { "name": "depth", "expression": "40 mm", "group": "Size" }, { "name": "wall", "expression": "4 mm", "group": "Strength", "comment": "Thickness of plate and post" }, { "name": "inner", "expression": "width - 2 * wall", "group": "Size" }, { "name": "hole", "expression": "5 mm", "group": "Fit" }] } }
```

The plate, the post joined at its left end, and the corner between them:

```json
{ "tool": "add_feature", "args": { "type": "box", "name": "Plate", "inputs": { "length": "width", "width": "depth", "height": "wall" } } }
{ "tool": "add_feature", "args": { "type": "box", "name": "Post", "inputs": { "x": "-(width - wall) / 2", "length": "wall", "width": "depth", "height": "30 mm", "operation": "join" } } }
{ "tool": "add_feature", "args": { "type": "fillet", "name": "Round", "inputs": { "edges": { "edgeBetween": ["box:<Plate id>:cap:end", "box:<Post id>:side:right"] }, "radius": "wall / 2" } } }
```

A screw hole, forgotten. It goes right before the fillet (`before`), so the
fillet stays last and nothing is removed or re-added:

```json
{ "tool": "add_feature", "args": { "type": "cylinder", "name": "Hole", "inputs": { "x": "width / 4", "diameter": "hole", "height": "wall", "operation": "cut" }, "before": "<Round id>" } }
```

A feature can also be moved later: `move_feature` puts the hole right after
the plate, and `get_design` shows the timeline order.

```json
{ "tool": "move_feature", "args": { "id": "<Hole id>", "after": "<Plate id>" } }
{ "tool": "get_design", "args": {} }
```

Tidying the parameters: `inner` is used by nothing, so it can go; `wall` is
renamed, and every expression and feature input that used it follows.

```json
{ "tool": "remove_parameter", "args": { "name": "inner" } }
{ "tool": "rename_parameter", "args": { "name": "wall", "newName": "wall_t" } }
```

Timeline: Plate, Hole, Post, Round. Asking `remove_parameter` for `width` now
is refused, naming the features that use it.

## A sketch changed after it was drawn

A plate outline with a hole, drawn quickly with plain numbers, then made
wider, the hole moved, and the hole pinned to parameters.

```json
{ "tool": "new_design", "args": { "name": "Plate with a hole" } }
{ "tool": "add_sketch", "args": { "plane": "xy", "name": "Outline", "shapes": [{ "shape": "rectangle", "from": [0, 0], "to": [40, 20], "width": "40 mm" }, { "shape": "circle", "center": [10, 10], "diameter": "4 mm" }] } }
```

The answer's `freedom` has `dof: 5`, and `free` lists all five curves: the
width and the hole's size follow their dimensions, but the rectangle's place
and height and the hole's centre are plain numbers. `get_feature` lists the
curves (the rectangle's four lines, then the circle) and the two dimensions:
`40 mm` on the bottom line, `4 mm` on the circle.

```json
{ "tool": "get_feature", "args": { "id": "<Outline id>" } }
```

Wider, and the hole moved towards the new end. Both keep their ids, so an
extrude of this sketch keeps its profile:

```json
{ "tool": "edit_sketch", "args": { "id": "<Outline id>", "dimensions": [{ "id": "<Outline dimension 0>", "expression": "55 mm" }] } }
{ "tool": "edit_sketch", "args": { "id": "<Outline id>", "set": [{ "curve": "<Outline curve 4>", "center": [45, 10] }] } }
```

The hole should follow a parameter: redraw it with expressions, in one step.
Its centre is then dimensioned from the sketch origin, and the circle leaves
`free`.

```json
{ "tool": "set_parameters", "args": { "parameters": [{ "name": "hole_x", "expression": "45 mm" }, { "name": "hole_y", "expression": "10 mm" }, { "name": "hole_d", "expression": "4 mm" }] } }
{ "tool": "edit_sketch", "args": { "id": "<Outline id>", "remove": ["<Outline curve 4>"], "add": [{ "shape": "circle", "center": ["hole_x", "hole_y"], "diameter": "hole_d" }] } }
```

## A parametric bracket

An L-shaped bracket: a base plate with two screw holes and an upright, the
inside corner rounded. Every size is a parameter.

```json
{ "tool": "new_design", "args": { "name": "Bracket" } }
{ "tool": "set_parameter", "args": { "name": "base", "expression": "50 mm" } }
{ "tool": "set_parameter", "args": { "name": "width", "expression": "30 mm" } }
{ "tool": "set_parameter", "args": { "name": "upright", "expression": "40 mm" } }
{ "tool": "set_parameter", "args": { "name": "thickness", "expression": "4 mm" } }
{ "tool": "set_parameter", "args": { "name": "screw", "expression": "4.5 mm" } }
{ "tool": "set_parameter", "args": { "name": "corner", "expression": "3 mm" } }
```

The base plate, centred on the origin, and the upright joined at its left end:

```json
{ "tool": "add_feature", "args": { "type": "box", "name": "Plate", "inputs": { "length": "base", "width": "width", "height": "thickness" } } }
{ "tool": "add_feature", "args": { "type": "box", "name": "Upright", "inputs": { "x": "-(base - thickness) / 2", "length": "thickness", "width": "width", "height": "upright", "operation": "join" } } }
```

The inside corner rounded: the edge where the upright's right side meets the
plate's top.

```json
{ "tool": "add_feature", "args": { "type": "fillet", "inputs": { "edges": { "edgeBetween": ["box:<Plate id>:cap:end", "box:<Upright id>:side:right"] }, "radius": "corner" } } }
```

Two screw holes through the plate, as cylinders cut from it:

```json
{ "tool": "add_feature", "args": { "type": "cylinder", "name": "Hole A", "inputs": { "x": "base / 6", "diameter": "screw", "height": "thickness", "operation": "cut" } } }
{ "tool": "add_feature", "args": { "type": "cylinder", "name": "Hole B", "inputs": { "x": "base / 3", "diameter": "screw", "height": "thickness", "operation": "cut" } } }
```

Check it:

```json
{ "tool": "get_design", "args": {} }
{ "tool": "get_bodies", "args": {} }
{ "tool": "screenshot", "args": {} }
```

One body, 50 × 30 × 40 mm. A sturdier bracket is `set_parameter` `thickness`
to `"6 mm"`; everything follows.

## Notes on the bracket

The agent leaves the person a note at the first screw hole (on the plate's top
at x = base / 6) and lists the notes. On a face of the model the anchor is its
name instead, `{ "face": "<face name>" }`, which follows the face when a
parameter moves it.

```json
{ "tool": "add_annotation", "args": { "text": "Screw holes are 4.5 mm, for M4 self-tappers: change screw if yours differ.", "anchor": { "at": [8.333, 0, 4] } } }
{ "tool": "list_annotations", "args": {} }
```

The answer is note `#1`. When the person later says "#1 is fine", tick it off
(a note is never deleted unasked):

```json
{ "tool": "edit_annotation", "args": { "number": 1, "done": true } }
```

## Checking a fit gap

Two printed parts must slide together with 0.1 mm between them: a block and a
sleeve beside it. These calls need a computed model with the two bodies, so
they are shown, not run by the tests (`jsonc`). Read each body's id from
`get_bodies` first, then its faces' names from `get_topology`:

```jsonc
{ "tool": "get_bodies", "args": {} }
{ "tool": "get_topology", "args": { "body": "<Block id>:0" } }
{ "tool": "get_topology", "args": { "body": "<Sleeve id>:0" } }
```

The faces that face each other have opposite `normal`s (the block's `[1, 0, 0]`,
the sleeve's `[-1, 0, 0]`). Measure them: `pair.distance` is the gap, and
`pair.angle` is 0 when they are parallel.

```jsonc
{ "tool": "measure", "args": { "items": [{ "body": "<Block id>:0", "face": "<block face>" }, { "body": "<Sleeve id>:0", "face": "<sleeve face>" }] } }
```

For the least clearance anywhere between the parts, measure the two bodies:

```jsonc
{ "tool": "measure", "args": { "items": [{ "body": "<Block id>:0" }, { "body": "<Sleeve id>:0" }] } }
```

If `pair.distance` isn't 0.1, change the parameter that sets the gap
(`set_parameter`) and measure again: the names stay the same while the model
keeps its faces.
