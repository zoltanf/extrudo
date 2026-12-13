# The desktop app

The Electron app lives in `apps/desktop` (ADR-0075): the web app's own UI over a
Node-fs project store. There is no README in that package; this is its guide.

```sh
pnpm --filter @extrudo/desktop dev       # run it, renderer with HMR
pnpm --filter @extrudo/desktop build     # main + preload + renderer into apps/desktop/out
pnpm --filter @extrudo/desktop package   # build, then electron-builder for this OS
pnpm --filter @extrudo/desktop package:linux   # also :win and :mac
```

## Packaging

`package` writes installers (macOS ad-hoc signed, nothing notarised) to `apps/desktop/release/` (gitignored):
AppImage and deb on Linux, an NSIS installer and a portable exe on Windows, a dmg and a zip on
macOS, named `extrudo-<version>-<os>-<arch>.<ext>` (the portable exe
`extrudo-<version>-win-<arch>-portable.exe`). The configuration is
`apps/desktop/electron-builder.yml`. The portable exe installs nothing and
writes nothing to the registry: it unpacks the app into `%TEMP%` at each start
(a few seconds), removes it on exit, and keeps the user data in an
`Extrudo-data` folder beside the exe (main reads `PORTABLE_EXECUTABLE_DIR`,
which electron-builder's portable launcher sets), so the exe and that folder
are all there is. It doesn't register `.extrudo` files and only notifies of
updates. On Arch-based systems (Arch, Omarchy,
Manjaro) an AppImage needs `fuse2` (`sudo pacman -S fuse2`), or run it with
`--appimage-extract-and-run`; with the latter, the in-app update may not replace
the file. Building for another OS than the one you
are on is not supported; the `desktop` workflow builds all three (`docs/deploy.md`).

The workspace keeps `electron: false` in `pnpm-workspace.yaml`, so `pnpm install`
does not download Electron's binary. `dev` needs it once:
`node apps/desktop/node_modules/electron/install.js`. `package` does not (electron-builder
downloads the Electron it packs itself), but running the result does.

Every `package*` script first runs `pnpm --filter @extrudo/desktop cadmpeg`
(`scripts/fetch-cadmpeg.mjs`): it downloads the cadmpeg pinned in
`apps/desktop/cadmpeg.json` for this OS, refuses it unless its SHA-256 matches
the pin, and puts `cadmpeg[.exe]` and its `LICENSE` in `apps/desktop/vendor/cadmpeg/`
(gitignored), which the installers carry as `resources/cadmpeg/`. A second run
says "already fetched"; `--force` fetches again, `--target <triple>` fetches
another OS's build (without running it).

## Slicers

"Open in slicer" (the Export dialog and the Send to Slicer tile, ADR-0062's
amendment) writes the file to `<temp>/extrudo-slicer/<name>` (`app.getPath('temp')`;
directory mode 0700, emptied when the app quits) and starts the slicer on it.
It finds PrusaSlicer, OrcaSlicer, Bambu Studio and Cura on `PATH` or as a flatpak
(Linux), in `Program Files` or `%LOCALAPPDATA%\Programs` (Windows) and in
`/Applications` (macOS). For a slicer installed elsewhere add its path to
`preferences.json` in the app's user data directory:

```json
{ "slicers.paths": { "orcaslicer": "/opt/orca/orca-slicer", "cura": "D:\\Cura\\UltiMaker-Cura.exe" } }
```

(slicer IDs: `prusaslicer`, `orcaslicer`, `bambustudio`, `cura`; there is no UI
for it yet). Flatpak slicers get the file through the document portal.

## Rendering with Blender

The Render Picture dialog (Make › Output, ADR-0101) renders the design
with a Blender installed by the person. `apps/desktop/src/main/blender.ts`
does the finding and running, pure over an injected environment like
`slicers.ts`, so detection on all three OSes and the whole render flow are
unit-tested on Linux (`blender.test.ts`).

**Finding Blender.** `findBlender` tries, in order: the `blender.path`
preference (a program path; a macOS `.app` is used through its
`Contents/MacOS/Blender`; or the Flatpak ID `org.blender.Blender`), then
`blender` on `PATH`, then the usual places per OS — on Linux the Flatpak
`org.blender.Blender` (`flatpak info` decides), `/snap/bin/blender` and Steam
(`~/.steam/steam/…` and `~/.local/share/Steam/…`); on Windows
`Program Files\Blender Foundation\Blender *\blender.exe` with the highest
version first and Steam under `Program Files (x86)`; on macOS
`/Applications/Blender.app`, `~/Applications/Blender.app` and Steam's app.
**The version gate:** `blender --version` (10 s timeout) must say 4.2 or
newer (`BLENDER_MIN_VERSION`); a Blender that cannot report a version counts
as missing. The preference is the **Blender path** row in Settings › Desktop
(`blender.path` in `preferences.json`; empty means search). Flatpak users
enter `org.blender.Blender`; the Flatpak gets the job directory with
`flatpak run --filesystem=<dir>`, since its sandbox has a private `/tmp`.

**One render at a time.** `blenderService.ts` validates every field of the
job that crosses IPC (names and lengths, colours, the preset, quality, finish
and size enums from `@extrudo/core`, the camera through `ViewCameraSchema`,
sides 256–8192) before anything is written, refuses a second render while one
runs, and re-reads the environment per call, so a Blender installed while the
app runs is found. Cancel kills the process (the whole tree on Windows).

**The job directory.** A render writes `<temp>/extrudo-render-<8 hex>` (a
direct child of the temp directory, created with mode 0700; an existing
directory or a symlink there fails the run): `model.obj`, `model.mtl`,
`job.json` and `render.py`, then the picture (`out.png`, or `out1.png` after
Blender's own render, below) is read back and the directory is removed
whatever happened. Leftover directories are removed on
quit (`cleanupRenderFiles`).

**The command.** With the job directory as its working directory:

```sh
blender -b --factory-startup -noaudio --python render.py [-f 1] -- job.json out.png
```

`--factory-startup` keeps the person's add-ons and start-up file out of the
run. The script's only stdout is its `EXTRUDO <phase>` lines (importing,
scene, rendering, saving), `EXTRUDO note <text>` for version differences it
worked around, and `EXTRUDO ERROR <one sentence>` before exit code 2 on a
failure. A render started from a script prints no progress in Blender 5.x,
so for Standard and High main adds `-f 1` before `--`: the script then only
builds the scene, and Blender's own command-line render follows, printing
`Sample n/m` lines (the progress bar) and saving the numbered frame
`out1.png`. Draft has no `-f 1`: the script renders itself (seconds; its bar
stands still) so it can fall back from EEVEE to Cycles at 32 samples when
EEVEE cannot start without a display.

**The script.** `apps/desktop/blender/render.py` builds the scenes, materials
and camera in Python — no `.blend` or texture files in the repository — and
is bundled into main as text (`?raw` via `apps/desktop/src/main/renderScript.ts`,
so the installer carries no loose files) and written into the job directory
at render time. Blender renames a few things between 4.2 LTS and 5.x, so the
script tries both names where they differ: the EEVEE engine id
(`BLENDER_EEVEE_NEXT`, then `BLENDER_EEVEE`) and the Nishita sky
(`MULTIPLE_SCATTERING`, then `NISHITA`); a material input whose name moved is
set by the first name the node has, and a name that is not there is a note,
not an error.

**Running the script by hand** (for debugging; the docstring says the desktop
app runs it, never a person): make a directory holding `model.obj`,
`model.mtl`, `job.json` and `render.py`, and run the command above from it
(with `-f 1` the picture is `out1.png`).
`job.json` is the job without the model texts — `project`, `obj`, `objects`
(name, finish, colour), `preset`, `camera`, `width`, `height`, `quality`, as
the docstring shows.

**The integration test.** `apps/desktop/src/main/blender.integration.test.ts`
renders a cube in every preset at draft quality and once at standard, through
the real `nodeBlenderEnv`. It runs only with `EXTRUDO_BLENDER=1` and a
`blender` on `PATH` (`EXTRUDO_BLENDER_PATH` points at a program instead);
the pictures stay in `<tmp>/extrudo-pictures/` for a look.

## Other CAD files

The desktop app imports `.sldprt .ipt .iam .catpart .sat .smt .smb .sab
.igs .iges .pvz` by converting them to STEP with the bundled cadmpeg (P6-19,
ADR-0115) and then importing that STEP: pick one with **Import…** (the Insert
tab's tile, the File menu, or the home screen, which makes a new design for
it). The app says "Converting *file*…" while cadmpeg runs, then that the file
was converted to STEP: shapes only, without colours, names or history. The
Import dialog that follows is the one for a STEP file. The design stores the
STEP, not the original file, so it opens in the browser too; the browser itself
can't convert these files and says the desktop app does.

FreeCAD's `.FCStd` files no longer go through cadmpeg (ADR-0144, P6-25 S3):
Extrudo reads them itself, in the desktop app and the browser alike, and makes
a new design of the file's final shapes with their names, colours and
visibility (the intermediate shapes a FreeCAD file stores stay out).

A file over 100 MB, a conversion that takes longer than 2 minutes or a file
cadmpeg's own check refuses is not imported; the message is cadmpeg's last
line of output. A conversion that gives no solid body (cadmpeg couldn't read
the part's geometry) is not imported either: the app says so and suggests
exporting STEP from the program the part was made in. A conversion that gives
solids and also pieces cadmpeg could only write as open surfaces imports the
solids, and the notice says how many pieces were left out, with the same
suggestion. During the conversion the file is written to a folder under the
OS temp directory (`extrudo-cadmpeg/`) and removed afterwards. To use another
cadmpeg build, set `cadmpeg.path` in `preferences.json` in the app's user data
directory:

```json
{ "cadmpeg.path": "/opt/cadmpeg/cadmpeg" }
```

## Connecting an agent (MCP)

While the app runs it hosts an MCP server (ADR-0087) that AI agents such as
Claude Code and Claude Desktop use to read and change the open design: the
timeline and each feature's status, parameters, bodies and their volumes, a
screenshot, and changes through the document API, each one undo step named
`Agent: …`; and the drawing's sheets: `list_sheets`, `add_sheet` (the standard
views fitted to the model), `add_view`, `add_dimension` (it answers the value
it measures), `add_note`, and `export_sheet` (a PDF, or a PNG of a sheet for the
agent to look at). The sheet tools leave the drawing open or closed as it is; a
`screenshot` finishes an open drawing first. The top bar shows **Agent
connected** while one is.

The server listens on `http://127.0.0.1:7474/mcp` (this computer only) and
needs the install's token (`userData/mcp-token`, made on first start). Settings ›
**Agents (MCP)** shows its state, turns it off (the port closes at once), changes
the port, and under **Add it to your agent** gives the setup text for each
popular agent, every one holding the URL and the token, with **Copy**:

| Agent | The text | Where it goes |
|---|---|---|
| Claude Code | `claude mcp add --transport http extrudo http://127.0.0.1:7474/mcp --header "Authorization: Bearer <token>"` | a terminal (`--scope project` shares it with a project) |
| Codex CLI | `[mcp_servers.extrudo]` with `url` and `http_headers = { "Authorization" = "Bearer <token>" }` | `~/.codex/config.toml` |
| opencode | `"mcp": { "extrudo": { "type": "remote", "url": …, "enabled": true, "headers": { "Authorization": "Bearer <token>" } } }` | `opencode.json` |
| Other (mcpServers JSON) | `{"mcpServers":{"extrudo":{"type":"http","url":…,"headers":{"Authorization":"Bearer <token>"}}}}` | the client's MCP settings (Claude Desktop, Cursor and others) |
| Tell the agent | a sentence with the URL, the header and the skill to read | the agent's prompt: it adds the server itself |

**Regenerate token** makes a new one; agents with the old one are refused until
they get the new text. The texts are read-only fields, so they can be selected
and copied by hand too.

The page's **Skill** row says whether the Extrudo skill is in the agent's global
skills folder (Claude Code `~/.claude/skills`, Codex CLI `~/.codex/skills`,
opencode `~/.config/opencode/skills`) and whether it is this version's;
**Install skill** (or **Update skill**) opens a folder dialog at that folder and
writes `extrudo/` there; for Other and Tell the agent, **Save skill to…** lets
you pick the folder. Codex sees the skill once skills are enabled and it is
restarted.

The server serves the **Extrudo skill** (`apps/desktop/skill/extrudo/`), which
teaches an agent how to model here: read the design first, use parameters,
name faces and edges, check each change. Clients that read skills over MCP find
it through `skills/list` (`skill://extrudo/SKILL.md`); the others get it from
the `get_skill` tool, or from `extrudo-skill-<version>.zip` attached to each
release (unzip it into the client's skills folder).

`apps/desktop/scripts/mcp-client.mjs` is the acceptance client: `--launch`
starts the built app with a throwaway data directory (under `xvfb-run -a` on a
headless machine; Chromium's headless Ozone platform crashes Electron) and runs
token, tools, skill, a sketch, an extrude, a parameter change and the body's
volume against it, then the round-two tools (ADR-0171), a sketch's `freedom` and
a dimension changed with `edit_sketch`; `--examples` runs the skill's worked
examples.

## Smoke test

`apps/desktop/scripts/smoke.mjs` launches the app and waits for the kernel to
compute a new design. `--app <path>` launches a packaged AppImage instead; main
reads the environment variable `EXTRUDO_USER_DATA` as its data directory, which
the script points at a temporary directory. Both need a display (`xvfb-run -a` on Linux). On a release tag (or a manual run with `windows_smoke`), the Windows job installs the NSIS installer silently and runs it against the installed `Extrudo.exe`, then against the portable exe (which passes the arguments and the environment on to the app it unpacks).

## Updates

The packaged app checks the **published** GitHub releases of `zoltanf/extrudo`
with `electron-updater` (ADR-0075's slice 4 amendment): 10 s after it starts,
every six hours, when the window gets focus more than an hour after the last
check, and from Check for Updates… (the Menu strip's Check now, Ctrl+K, or
the macOS Help menu). A draft release is invisible to it,
so publishing the release is what ships an update. Prereleases are ignored.

| Install | What happens |
|---|---|
| Linux AppImage | downloads in the background; "Extrudo 0.5.0 is ready." with **Restart** (saves every open design, then installs and relaunches; the Menu strip has the same **Restart** while the update waits), or installs on the next quit |
| Windows (NSIS) | the same |
| Windows portable exe | the same as a deb: there is no installer to run, so it says a version is out and offers the release page; download the new exe and keep the `Extrudo-data` folder beside it |
| Linux deb | "Extrudo 0.5.0 is available." with **Open the release page**: the package manager owns a deb, so nothing is downloaded |
| macOS | the same as a deb: Squirrel.Mac refuses an ad-hoc signed app, and a certificate is deferred until the app has users (owner, 2026-10-07) |

`electron-builder` writes `app-update.yml` into the package from
`electron-builder.yml`'s `publish` block, and the manifests the updater reads
(`latest-linux.yml`, `latest.yml` for Windows, `latest-mac.yml`) beside the
installers; a `v*` tag attaches them to the release with the installers. A dev
run (`app.isPackaged` false) never checks, and **`EXTRUDO_DISABLE_UPDATES=1`**
turns the updater off in a packaged app (the smoke test sets it, so CI never
asks GitHub). A failed check is logged and kept in the notification history
without a toast.

## Install on macOS with Homebrew

The macOS build is also a Homebrew cask. The `desktop` workflow's `homebrew`
job renders `apps/desktop/homebrew/extrudo.rb.template` from the
`extrudo-<version>-mac-arm64.zip` it just built (the sha256 included; the
renderer is `apps/desktop/homebrew/render.mjs` and its test pins the output)
and pushes `Casks/extrudo.rb` to the tap
[`zoltanf/homebrew-extrudo`](https://github.com/zoltanf/homebrew-extrudo) as
one commit per release ("Extrudo <version>"). Install:

```sh
brew install --cask zoltanf/extrudo/extrudo
```

The app is signed ad hoc, with no Apple certificate (ADR-0075's amendments), so
Gatekeeper blocks it while it is quarantined; the cask removes the quarantine
attribute after every install and upgrade, so it opens with no prompt. A
download from the release page still needs **System Settings › Privacy &
Security › Open Anyway** once. Since the app's own updater only notifies on macOS (the
table above), **`brew upgrade` is the update path there**. One-time setup and
the per-release check are in `docs/release-checklist.md`.
If a tag's cask was not pushed, `gh workflow run desktop.yml --ref main -f
cask_tag=v0.4.1` runs only the cask job again, with the zip from that release.
