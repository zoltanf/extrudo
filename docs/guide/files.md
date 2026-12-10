---
title: Files, versions and where your work lives
section: Guide
order: 7
---

# Files, versions and where your work lives

Extrudo has no account and no server that holds your designs. In the browser they live in the
browser's own storage; on the desktop they are files in a folder the app owns. This page covers
how that works, how to take a design out and bring one in, and how to keep earlier states of it.

## Autosave

You never press Save. A moment after each change, the design is written to your browser's
storage, and the word beside its name in the top bar goes from **Edited** through **Saving…** to
**Saved**. If a write fails, it reads **Couldn't save**. Treat that one as a prompt to export the
design, because it means the browser could not keep it.

Closing or reloading the tab in the middle of a write is covered too. When the page is hidden
with unsaved changes, Extrudo also keeps a rescue copy in a place that writes instantly, and the
next time the app starts it saves that copy as the design. Your last edit survives a reload.

Browsers may clear a site's storage when the disk is nearly full. The home screen says
**Stored on this device** when the browser has promised not to, and **Storage may be cleared**
when it has not. In the second case, export the designs you care about.

## Taking a design out: Export Design

**Home › Export › Export .extrudo** downloads the design as an `.extrudo` file. It is the whole
design: the timeline, parameters, bodies' names and colours, any fonts or files you imported,
the thumbnail, and every saved version. Import it on another machine or in another browser and
you have the same design.

The format is open. It is a zip archive with the design as JSON inside, and
[`docs/file-format.md`](https://github.com/zoltanf/extrudo/blob/main/docs/file-format.md) in the
repository describes every field. A design saved by an older Extrudo still opens in a newer one.
A design saved by a newer one opens too, and Extrudo tells you if it had to leave out something
it does not know.

**Home › Export › Export as Script** opens a dialog where you pick the language. **TypeScript**
rebuilds the whole design, which is useful if you want to turn a design into a program (see the
[API reference](../api/README.md)); **OpenSCAD** writes a `.scad` file (see
[OpenSCAD export](./openscad.md)). The dialog previews the code, and Copy puts the whole
file on the clipboard.

## Bringing things in

These are in the Home tab's **Import** group.

- **Import Design** opens an `.extrudo` file as a new design. The home screen's **Import…**
  card does the same, and takes `.f3d`, FreeCAD `.FCStd` and the model files below too: a model
  file becomes a new design with the Import Model dialog open. A FreeCAD file becomes a new
  design with its bodies' timelines, sketches and parameters where Extrudo can rebuild them,
  and the file's own shapes where it can't. [FreeCAD files](./freecad.md) says what comes in
  and what the notices mean. A design downloaded from a GitHub issue is
  often an `.extrudo.gz`: import it as it is, no need to unpack it first.
- **Import Model** brings in a STEP file, an STL, 3MF or OBJ mesh, or an OpenSCAD `.scad`
  file, as bodies in the current design. A STEP file keeps its exact surfaces. A mesh becomes a
  [mesh body](./bodies.md) and must be closed. **Mesh to Solid** turns it into a solid with
  real faces when you need to fillet, shell or sketch on it. Tick **As solid** in the Import dialog to do both in
  one step. An OpenSCAD file is compiled in your browser, and
  its customizer variables show up as fields you can change. The **Up** setting says whether the
  file's up is Z or Y, and a mesh has a **Units** setting. **Position** centres the model on the
  origin, standing on the XY plane (the default), or keeps it where the file has it. An `.f3d` file picked here opens as a
  new design instead, with its parameters, sketches, pulled solids, fillets and chamfers; a
  notice says what came across. A very large design may come in with some features
  suppressed, where it asks for more pattern copies, hole centres, thread turns, text or sketch
  copies than one import takes, and with sketches no feature uses hidden; the notice names
  them, and you can unsuppress or show them yourself. Extrudo also checks each body it rebuilt against the shape
  stored in the file. A body it couldn't rebuild, or rebuilt differently, comes in as the
  file's own shape, without history (an **Import Body3** feature at the end of the timeline),
  and one **Remove rebuilt bodies** feature takes the rebuilt version out: suppress it to see
  what the timeline made.
- **Import SVG/DXF** needs an open sketch. It reads an SVG or DXF file and adds its lines and
  curves to the sketch, at the **Scale** and **Units** you choose. **Fixed** (on by default)
  pins the curves where they are, so they do not move when you add constraints.
- **Canvas** lays a picture on a plane for you to trace. **Calibrate** sets its real size from
  two clicks and the distance between them.

The imported file is stored inside the design, so exporting the design carries it along.

## Bringing a design over as STEP

STEP is the common language between CAD tools. If your part lives in another program, export it
from there as STEP — **AP214** or **AP242** both work — and open it with **Import Model**, or
drop it on the home screen's **Import…** card. Extrudo reads the exact surfaces, not a mesh of
triangles, so the part is a real solid you can keep working on. The [desktop app](./desktop.md)
also imports `.sldprt`, `.ipt`, `.iam`, `.catpart`, `.sat`, `.smt`, `.smb`, `.sab`,
`.igs`, `.iges` and `.pvz` files directly, by converting them to STEP first.

What comes across:

- **The solids themselves**, one body each, at the size and in the place they had.
- **Colours**, as each body's appearance in the browser.
- **Part names**, as each body's name. If two parts share a name, the second is called
  "Name (2)" and so on; a name that is only a placeholder is ignored, and the body keeps its
  default "Body n".

What does not come across:

- **No history and no timeline.** The file is the finished shape: there are no sketches, no
  parameters and no feature steps to edit. A body that arrives this way has one step, the
  Import that made it.
- **No assemblies as assemblies.** Each part of an assembly becomes a body of its own; the
  assembly structure (which part sits in which group) is not rebuilt. Use
  [components](./components.md) to group the bodies yourself if you want them.

That is still plenty: an imported body behaves like any other. Move it, Combine it with another,
round its edges with Fillet or Chamfer, hollow it with Shell, or push and pull a face with
Press-Pull. If you need the history too, start from a `.f3d` file instead: **Import Model** reads
it directly and rebuilds its parameters, sketches and features.

## Version history

A version is a named snapshot kept inside the design. Press `Ctrl+S`, or open **Home ›
Versions › Version History** or click the save state beside the design's name, to reach the **Versions**
dialog.

![The Versions dialog with two saved versions](./images/files/versions.png)

- **Save version** keeps the design as it is, with an optional **Description** (`Enter` saves).
  The dialog closes and a message says **Saved V1.** Open it again to see the list.
- **Restore** brings an older version back into the design. The state you had is saved as a
  version first, and one `Ctrl+Z` undoes the restore.
- **Open copy** opens the version as a new design and leaves the current one alone. Use it when
  you want to take a different direction without losing the first.
- The bin button deletes one version. After ten, **Delete older versions** offers to keep the
  newest ten.

Versions are not backups against losing the browser's storage. They live in the same place as
the design, but they travel with the `.extrudo` file.

## Linked folders

Browsers that allow it (Chrome and Edge) can keep a copy of your designs as real files. On the
home screen, **Linked folder › Link a folder…** asks you to choose a folder. From then on:

- the folder's `.extrudo` files are listed on the home screen, and clicking one opens it;
- **Home › Export › Save to Linked Folder** links an open design to the folder;
- a linked design is written to its file after each autosave, at most every ten seconds.

The browser's own copy stays the main one. If the folder is unreachable (the browser can lose
permission after a restart), the home screen shows **Reconnect**. If the file changed on disk
since Extrudo last wrote it, nothing is overwritten. A message says the file changed, and you
choose **Load from disk** or **Overwrite**. Extrudo looks when you open the design, too. A file
whose contents are still Extrudo's own doesn't count as changed, even when a sync app such as
Google Drive has touched its date. **Unlink the folder** leaves the files where they are.

This is handy for keeping designs in a synced folder, or in a repository. Firefox and Safari do
not offer folder access, and there the tile and the section are not shown.

## One design in two tabs

A design is edited in one browser tab at a time. Open it in a second tab (or in a tab and the
installed app's window) and the second shows it **read-only**: the top bar says **Read-only**
where it usually says **Saved**, and a notice at the top of the 3D view says **Open in another
tab.** You can still look around, select, measure, take section views and export from it;
everything that would change the design is greyed out or says why, and nothing is saved from
that tab.

- **Edit here instead** moves the editing to this tab. The other tab checks it can save, saves
  your work (including its last write to a linked file) as it turns read-only, and this tab then
  opens the design as saved. An open feature dialog in the other tab closes without applying, as
  when you leave a design; an open sketch keeps what you drew. If the other tab can't save (its
  top bar says **Couldn't save**) or doesn't answer (a background tab the browser has frozen), it
  keeps what it has and this tab says so. If its last save takes longer than 10 seconds (a linked
  file on a slow network drive), this tab stops waiting and says the other tab is still saving.
- When the editing tab is closed, the read-only tab says **The other tab was closed.** Click
  **Edit here** to open the design as saved and edit it. It doesn't switch by itself, because
  what it shows may be older than what was saved.
- Reloading the editing tab, going to the home screen and back in it, or leaving it for another
  page and coming back with **Back**, brings it back as the editing tab if no other tab edits
  the design meanwhile, even with read-only tabs open. Edits the closing tab had no time to save
  are kept and are in the design the next editing tab opens. If the browser has no room to store
  them then, the design opens with them as unsaved changes and the top bar says
  **Couldn't save** until it can.

A read-only tab doesn't follow the editing tab's changes as they happen; reload it to see the
latest saved state. In browsers without the Web Locks API every tab edits, and the last save
wins. The desktop app has one window and is not affected.

## Offline, and updates

After your first visit, Extrudo keeps itself in your browser, so it opens without a connection,
and the CAD kernel is already there. The one exception is OpenSCAD import, which downloads its
compiler the first time you use it. After that it works offline too.

When a new version of the app is out, a message says **A new version of Extrudo is ready.** with
a **Reload** button. Nothing changes until you press it, so you will not lose work to a surprise
reload. Reload first saves every open design, and stops if a save failed.

## Examples

The home screen's **More examples…** lists designs to open, take apart and change. Each one
opens as your own copy. The same designs are on the [examples page](./examples.md), where
**Open in Extrudo** goes to `#/example/<name>` in the app, for instance `{{APP_URL}}/#/example/plate`.
The link is not left in your history, so Back goes to where you were before it.

If you would rather be guided, start with the [first tutorial](./tutorials/first-part.md).
