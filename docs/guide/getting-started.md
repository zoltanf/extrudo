---
title: The app in five minutes
section: Guide
order: 1
---

# The app in five minutes

This page shows you where everything is. The next ones go deeper:
[sketching](./sketching.md), [features and the timeline](./features-and-timeline.md)
and [parameters](./parameters.md).

Where a key is written with `Ctrl`, it is `⌘` on a Mac.

## Opening it

Open [{{APP_URL}}]({{APP_URL}}/) in a current Chrome, Edge, Firefox or Safari. There is
nothing to install and no account. After the first visit the app is kept in your browser, so
it also opens without a connection.

There is a desktop app too, with the same screens: an AppImage or deb on Linux, an installer
or a portable exe on Windows and a dmg on macOS (also `brew install --cask zoltanf/extrudo/extrudo`). It opens
`.extrudo` files from your file manager and updates itself, except as a deb, as the portable exe or on macOS.

## The home screen

You start on the home screen:

- **New design** opens an empty design in millimetres, or in the unit picked on the card (`mm`,
  `cm`, `m` or `in`; the choice is remembered for the next one, and the Home tab's **New Design**
  inside a design uses it too).
- **Import…** adds a design from a file: an `.extrudo` or `.f3d` design, or a STEP, mesh or
  OpenSCAD file, which becomes a new design with the [Import Model](./files.md) dialog open.
- **Start from a template** shows the templates: the Wall bracket, Storage box, Box with a lid
  and PCB enclosure. Each opens as a copy, with parameters and a timeline to poke at, which is a
  good way to see how a finished design is put together. While you have no designs the
  templates are always shown; once you have some, they fold away so your designs come first.
- **Take the tour** builds a first box in five short steps, with a card that follows what you do.
- **More examples…**, under the templates, lists further designs. Each one opens as a copy you can edit.
- **Your designs** lists what is stored in this browser, with search and sorting.

## The layout

![The app's layout, with numbers for the parts listed below](./images/getting-started/layout.png)

1. **The top bar** has the logo (back to the home screen), the tabs, **Undo** and **Redo**,
   then the design's name and its save state (click it for **Version history**), then **Search** and the
   **Menu**.
2. **The toolbar** shows the groups of the selected tab. In a model the tabs are Home, Solid,
   Modify, Construct and Make; while a sketch is open they are Home and Sketch. Home holds
   what concerns the whole design: importing and exporting files, versions and parameters.
   Plugins are in the **Settings** menu.
   When a group has more tools than fit, the rest are under its ▾ menu.
3. **The browser** lists the origin, sketches, construction geometry and bodies. The eye hides
   or shows an item, a click selects it, and `F2` renames.
4. **The view** is where the model is. The ViewCube in its corner turns the model, and the
   navigation bar under it holds Select, Orbit, Pan, Zoom, Fit, Orthographic, the visual
   style and the grid. The mouse controls are in the **Settings** menu.
5. **The timeline** is the row of chips along the bottom: one per sketch or feature, in the
   order they were made. See [features and the timeline](./features-and-timeline.md).
6. **The status bar** is at the right end of the same row: how many features there are, the
   unit, whether the model is computing, and what your selection measures.

The save state next to the name reads **Saved**, **Saving…**, **Edited** or **Couldn't save**.
It shows a word when there is room; when the bar is narrow it drops to the dot, and the
word is in the dot's tooltip.

## Moving the view

The default mouse controls are:

| To | Do this |
|---|---|
| Orbit | Drag with the middle button (the view turns about the spot of the part under the pointer, or about the middle of the view when you start beside the part) |
| Pan | Drag with the right button |
| Zoom | Turn the wheel (it zooms towards the pointer, onto the part under it; in a sketch, on the sketch) |
| Fit everything | `F6` |
| Fit what is selected | Ctrl+K, **Look at Selection**, or the right-click list |

Hold **Shift** to swap them: Shift + middle-drag pans and Shift + right-drag orbits. The
**Settings** menu's **Mouse controls** switches to another layout, each with its bindings under
its name: **Crank** (right-drag orbits, middle-drag pans), **Glide** (middle-drag pans,
Shift + middle-drag orbits), **Blender**, **Slicer** (as in your slicer: left-drag orbits,
right-drag or middle-drag pans; hold Shift to drag a selection box instead) or a
**Trackpad**.

Seven keys jump to a named view: `Shift+1` is the home view, then `Shift+2` Top, `Shift+3`
Bottom, `Shift+4` Front, `Shift+5` Back, `Shift+6` Left and `Shift+7` Right. Clicking a face of
the ViewCube does the same. **Orthographic** in the navigation bar turns perspective off, which
is what you want when you read a position off the screen.

Beyond the seven standard views you can save your own **named views** (2026-10-10): the
navigation bar's **Named views** menu lists them to restore, and **Save Current View…** stores
where the camera is now (name, then Save). A saved view comes back exactly — including whether
it was orthographic — as one entry of the design, so it survives undo, reload and export. The
browser's **Named views** folder has the same views: a click restores, and the right-click menu
updates one to where the camera is now, renames it or deletes it. A view saved while a
[section](./tools/section.md) is shown keeps it and brings it back when restored; restoring a view
without one leaves the section on screen alone. A hidden body is not part of a view.

The browser's **Document settings** folder holds the design's **unit** (`mm`, `cm`, `m` or `in`:
what a plain number means and what dimensions show) and **precision** (decimal places). Changing
the unit never resizes anything: every plain number already in the design gets its old unit
written out (`10` becomes `10 mm`), so only the display and what you type next change. Both are
undoable like any edit. In an inch design the grid and grid snapping are in sixteenths of an inch
and up — 1/16, 1/8, 1/4, 1/2 in, whole inches, then 6 in, 1 ft, 10 ft — instead of millimetres;
a metric design keeps its millimetre grid. Tools open with sizes in the design's unit (3/8 in
where a millimetre design gets 10 mm), and an inch design can show every length as a
fraction (**Fractions**, see [Units](./parameters.md#units)).

## Selecting

Hover to see what a click would take, click to select, and `Shift` or `Ctrl` with a click adds
to the selection or takes from it. Dragging a box from left to right selects what lies wholly
inside; from right to left it selects whatever the box touches. `Esc` clears the selection or
cancels the tool you are in.

What you can pick is set by the selection filter beside the **Select** button. If two things
lie behind each other, right-click and choose **Select other…** to pick from a list.

Selecting before you choose a tool saves work: select an edge, press `F`, and the Fillet
dialog opens with the edge already in it.

## Finding commands

There are four ways to a tool, and you will use all of them:

- **The toolbar.** Hover a tile for its name, key and, for some, a short clip.
- **The right-click menu.** Right-click without moving and a ring of eight wedges opens round the
  pointer, with a list under it that depends on what you clicked. In a model the ring has Sketch,
  Extrude, Fillet, Move, Press Pull, Undo, Repeat last and Delete; in a sketch it has Line,
  Rectangle, Circle, Dimension, Trim, Undo, Construction and Finish Sketch. A right-drag still
  pans. You can remap the wedges under **Settings › Marking menu**.
- **Search** finds every command. `Ctrl+K` opens it in the middle of the window, `S` opens it
  where the pointer is, and the **Search** button in the top bar opens it under the button. Type a
  few letters of a name and press `Enter`. Your pinned commands sit at the top as tiles, up to
  ten; `Shift+Enter` on a result pins or unpins it.

Every tool has its own page in the [tool reference](./tools/index.md). The **Menu** (four squares)
in the top bar links to these pages in its Learn column: **User Guide**, **Online Tutorials**,
**Examples** and **Tool Reference** open on the docs site, **Tutorial** starts the in-app tour,
and **Help for** a tool opens the page of the toolbar tile you hovered last. `F1` opens the same page:
the tool whose toolbar tile you hovered last, or the guide if you haven't hovered one yet.

## Undo covers everything

`Ctrl+Z` undoes the last change and `Ctrl+Y` (or `Ctrl+Shift+Z`) redoes it. That includes
dragging a sketch point, changing a parameter, hiding a sketch, reordering the timeline and
renaming a body. A parameter that moves several sketches is still one step, and so is a whole
sketch session. The Undo button's tooltip says what it would undo.

What does not go on the undo stack is what you see rather than what you made: the camera, a
section plane and the analysis overlays.

## Where your designs are kept

A design is saved in your browser as you work, a moment after each change. The save state in the
top bar says when it is done. Nothing is sent anywhere.

A browser can clear its storage when the disk is nearly full. The home screen tells you whether
yours promised not to: **Stored on this device** is good, **Storage may be cleared** means you
should keep a copy. To keep one, use **Home › Export Design**, which writes an `.extrudo` file
you can store anywhere and open again with **Import Design** (or **Import…** on the home
screen). The file holds the whole design, with its versions.

**Ctrl+S** does not save the file; it saves a named version inside the design, which you can
restore or open as a copy from **Version history**. It is a good habit before a risky change.
