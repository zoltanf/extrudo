# ADR-0100: Performance budgets and the guardrails that keep them

- **Status:** Accepted, 2026-10-23
- **Task:** P6-13 (slice A of `docs/plans/perf-baseline-2026-10-23.md`:
  options 1, 4 and 5).
- **Builds on:** NFR-01 and NFR-02 (`docs/01-requirements.md`), ADR-0037
  (`scripts/measure-startup.mjs`), ADR-0050 §6 (profiling against NFR-01),
  ADR-0067 (startup measurements), ADR-0078 (the progress notice, the status
  bar's render meter).
- **No schema or file-format change.**

## Context

Users praise the app's speed, and the owner wants that to survive every new
feature. The baseline of 2026-10-23 (the plan above, measured on the production
build of v0.8.3 with a real GPU) found interaction in budget: orbiting never
blocks the main thread, input handlers take 32–56 ms, a parameter change on B5
reaches the view in about 170 ms. It also found the places where that can
erode without anyone noticing: opening a project runs two or three main-thread
tasks of 100–160 ms (over NFR-01's 50 ms), the first hover over a body costs
112 ms, every edit re-renders the whole shell, and nothing in the repo measures
any of this. The kernel benchmarks (`packages/kernel/src/benchmarks.test.ts`)
time the recompute but assert nothing but B9's 30 s; `measure-startup.mjs`
measures the download and the startup but its repeat-visit path broke when
the home screen started folding the template gallery.

A budget nobody measures is a wish. This ADR puts three measurements in the
repo so a regression fails CI, shows in the status bar while developing, and is
re-read at every release.

## Decision

1. **`e2e/perf.spec.ts` measures what the user feels and asserts budgets.**
   One spec, Chromium only, in the normal e2e run. It installs a
   `PerformanceObserver` for `longtask` and `event` entries (and a
   `requestAnimationFrame` counter) with `page.addInitScript` before the app
   loads, then drives two example designs through the UI (`#/example/<id>`,
   `e2e/helpers.ts`): **pcb-enclosure** (B5, nine features, two bodies) and
   **knurled-knob** (B7, a pattern, the longest ordinary recompute). For each it
   times and samples:
   - *open → model ready* (`[data-model-status="ready"]` and the viewport's
     `data-ready`);
   - *orbit*: a middle-button drag of 60 pointer moves over about one second;
   - *parameter round trip*: a parameter edit in the Parameters dialog, then
     Ctrl+Z, each until the kernel status has left `ready` and returned, or the
     viewport's `data-bodies` has changed and the status is `ready` (watch both
     attributes with one `MutationObserver` armed **before** the edit; the
     expression field applies while typing);
   - *first hover and click on the body*: the event entries' durations.

   **Budgets (CI, SwiftShader, two workers; about twice the laptop's numbers):**

   | Window | Budget |
   |---|---|
   | open → model ready | no long task over 400 ms; long tasks total under 1.2 s; B5 ready under 8 s, B7 under 10 s |
   | orbit | no long task over 100 ms; at least 20 animation frames per second |
   | parameter edit, undo | no long task over 150 ms; B5 round trip under 1.5 s, B7 under 5 s |
   | hover, click | no input event (`event` entry duration) over 250 ms |

   (§4 below moves these budgets onto the **app's own main-thread time** —
   same sizes, with the edit budget widened against measurement.)

   The budgets are deliberately loose against today's numbers (section 1.4 of
   the plan: the laptop's worst long task while opening is 160 ms, while
   interacting 51 ms, the worst event 112 ms): they catch a step change, not
   noise. Tightening them is a one-line change once CI has a history. The spec
   **writes every raw number** (`testInfo.attach('perf.json', …)`, one object
   per window with the long tasks, the worst event, the frame rate and the
   elapsed time), so the html report artifact (`playwright-report-<shard>`)
   carries the trend. The spec has `retries` like the rest; a failure is read
   like any flaky spec (rerun, then look), never worked around by widening a
   budget without a measurement in the PR.
2. **A long-task observer in development builds** (`import.meta.env.DEV` only;
   nothing of it in the production bundle). `apps/web/src/debug/longTasks.ts`
   observes `longtask` entries and, for each one over 50 ms, logs
   `[perf] long task 123 ms` with the current route, and counts them in the
   viewport store (`longTaskCount`). The status bar's render meter
   (`shell/Timeline.tsx`, `RenderRate`) shows `· 3 long` after the frame time in
   dev builds, with a tooltip saying what a long task is; `data-long-tasks`
   carries the count. The counter resets when a project opens. In production
   the observer is never started and the status bar is unchanged.
3. **`scripts/measure-startup.mjs` is fixed and run per release.** It opens
   the folded gallery ("Start from a template") when the Wall bracket card is
   not visible, as `e2e/helpers.ts`'s `startFromTemplate` does; gets a
   `--json <file>` option writing the sizes and the three visits; and
   `docs/release-checklist.md` gets a step that runs it and compares with the
   numbers below (a step, not a gate: the numbers vary with the machine).

**Baseline recorded** (the startup times here include the measuring script's
own work and are replaced as the comparison baseline by the amendment of
2026-12-11, at the end) (laptop, Ryzen 7 4700U, Node 26, v0.8.3, 50 Mbit):
precache 8.24 MB brotli (OCCT 4.67, app JS 1.48); home screen 0.40–0.48 s on
a first visit, 0.22–0.23 s on a repeat; kernel ready 1.9–2.2 s after opening
the Wall bracket on a first visit, 1.2 s on a repeat. In the browser, headed
with a GPU: open → ready B2 1.1 s, B5 1.5 s, B7 2.0 s, B8 2.0 s, B10 1.5 s,
B9 8.5 s; orbit 50 fps at 0.4–0.6 ms of render per frame with no long task;
parameter round trip B5 170–190 ms, B8 320–330 ms, B7 1.05–1.1 s, B10 30–40 ms.

## §4. Amendment 2026-10-23: the budgets bind the app's JS, not the rasteriser

CI run 39957952394 (commit `d71efddf`) failed the spec on B5. On CI's
SwiftShader every drawn frame is a 100–600 ms task on the main thread, so the
long-task budgets measured the software rasteriser, not the app: CI's numbers
for B5 (two attempts) were open 13 long tasks, total 2165 ms, max 598/532 ms;
orbit 24 long tasks, max 250 ms, 28–33 fps; edit max 234–396 ms, worst event
264–592 ms, round trip 1757–2206 ms; undo 5–7 fps; hover worst event
184–224 ms. With a GPU the same windows have no long task at all.

Investigating the SwiftShader tasks (locally, both Google Chrome stable and
Playwright's Chromium — both report `ANGLE (… SwiftShader …)` as the WebGL
renderer) with a CPU profiler showed what those tasks are: **native time**.
The main thread's JS is 0–3 % of the samples (45 % `(program)`, 41 % idle);
a frame's long task is the renderer's wait for the slow GPU process — frame
pacing — with a few milliseconds of JS at its edge. The render log proves the
same thing from inside the app: `RenderMeterProbe` (which already wraps every
`renderer.render` call) covers only 2–8 % of the long-task time under
SwiftShader, because the raster wait is not inside `render.call`'s JS. A
duration-minus-render subtraction therefore still measures the rasteriser.

What *is* the app's is its **JS execution time**, and the page can measure
it: the Long Animation Frame API (`long-animation-frame`, Chromium 123+) lists
every script that ran in a frame window with its exact duration — module
evaluation, worker message handlers, rAF callbacks, timers — and the Event
Timing API gives each input event's handler time (`processingEnd −
processingStart`), which the next paint does not inflate. So the amendment:

- **`RenderMeterProbe` (`apps/web/src/viewport/Viewport.tsx`) gets one more
  line**: when `window.__extrudoRenderLog` is an array, it also pushes
  `{ start, ms }` per render call (`start` = `performance.now()` before the
  call). Nothing else changes in the app: without that array — every normal
  visit — the probe behaves as before. The spec's init script sets the array
  and keeps the log in `perf.json` (per task the render time inside it), so a
  slow *render call* is still visible where a script-based metric would smear
  it into the rAF callback.
- **`e2e/perf.spec.ts` budgets the app's JS**: a task's app time is the
  merged union of the long-animation-frame's script durations, the render log
  entries and the event handlers' own spans that started inside the task
  (merged so work covered twice — a render call inside its rAF callback —
  counts once), reported per task as `app` and per window as `appMax`/
  `appTotal` (long tasks only) and `jsTotal` (all JS in the window, sub-50 ms
  work included). The raw `longMax`/`longTotal` and the window's
  `renderTotal` stay in `perf.json` for the record. The round trips subtract
  their window's `jsTotal` too (`roundTripAppMs = roundTripMs −
  jsTotal(window)`, `roundTripMs` kept).
- **The §1 budgets apply to the app values** — unchanged in size where the
  measurements allow: open `appMax` < 400, `appTotal` < 1200; orbit `appMax`
  < 100 (measured 1–29); **edit `appMax` < 500** — the one widened budget,
  and widened against measurement, not noise: the B7 grooves edit's
  kernel-message and autosave (`IDBTransaction.oncomplete`) handlers cost
  248–499 ms of JS on a 4-core desktop, and CI's raw edit `longMax` was
  234–396 ms, so §1's 150 would fail on the app's real work (back to 150
  since ADR-0102 §1: that work was the autosave's thumbnail, now taken in
  idle time with an async readback); undo `appMax` <
  150 (measured 1); `roundTripAppMs` within the example's budget and
  `roundTripMs` > 0; hover and click worst handler time < 250. On a GPU
  machine a long task is app work, so these bind what §1's budgets bound;
  under SwiftShader they keep binding it while the rasteriser's native
  passes through unmeasured.
- **The frame-rate floor (≥ 20 fps while orbiting) only holds with a GPU**:
  the spec reads the WebGL renderer string once (`WEBGL_debug_renderer_info`,
  `UNMASKED_RENDERER_WEBGL`) and, when it contains `SwiftShader` or
  `llvmpipe`, records the fps and skips that one assertion, with a
  `software rendering` annotation carrying the renderer string. The renderer
  string goes into `perf.json`.
- **The spec no longer runs serially**: both examples report even when one
  fails.

Rejected here: widening the raw long-task budgets to CI's SwiftShader numbers
(open ≈ 700, orbit ≈ 300, edit ≈ 500) — they would swallow the noise they
were meant to catch and stop guarding anything; and subtracting per task with
the render log alone — it covers 2–8 % of a SwiftShader task, so the budget
would still be the rasteriser's.

## §5. Amendment 2026-10-25: kernel and download-size budgets

The plan's options 2 and 3, set aside above, land as two plain ceilings, so a
slower evaluator or a heavier bundle fails before review:

- **Kernel recompute budgets** (`packages/kernel/src/benchmarks.test.ts`,
  `BUDGET_MS`): every recompute from scratch of a benchmark document must stay
  under its budget, about three times the laptop's time and at least a second:
  B1–B6 and B10 1 s, B8 1.5 s, B7 3 s, B9 30 s. Measured 2026-10-25 on the
  laptop: B5 244–306 ms, B7 650–913 ms, B8 308–363 ms, B9 8.0–8.4 s, the rest
  under 200 ms; CI's check job runs the file about 1.6× slower (35 s against
  about 22 s), so the budgets leave CI about twice its time. `BENCH=1` prints
  each recompute's time.
- **Download-size budgets** (`scripts/measure-startup.mjs --budget`): the
  brotli size of the app's JS under 2 MB (2.25 MB since 2026-11-14, 2.5 MB
  since 2026-12-12, see below) and of the whole precache under 10 MB (2026-10-25: 1.60 MB and
  8.46 MB). "App JS" is every app chunk, lazy ones included, so splitting
  code off doesn't lower it. CI's
  Docker job runs `--no-browser --budget` right after its app build; the
  check job doesn't build, so it is not there.

Both are widened only with a measurement in the commit message, like the
spec's budgets.

## Rejected

- **Asserting render time or frame rate tightly in CI.** The e2e browser draws
  with SwiftShader, about 150× slower than a GPU, so only main-thread numbers
  mean anything there. The frame-rate floor of 20 fps catches a frozen main
  thread, nothing finer.
- **Lighthouse or a web-vitals library.** The app is one page behind a kernel
  worker; LCP and INP would measure the home screen. The spec measures the
  windows that matter for CAD (open, orbit, edit) with the same selectors the
  rest of the suite uses.
- **A unit-test budget on the kernel benchmarks and a size budget in the check
  job** (options 2 and 3 of the plan): worth doing, later and separately; this
  ADR is about the UI thread. (Done in §5.)
- **Shipping the long-task observer in production** (to collect from users):
  no telemetry (NFR-06, no network calls at runtime).

## Consequences

- `pnpm e2e` gets one spec of about a minute; the shard plan (`e2e/timings.json`)
  learns its duration from the next CI run as for any new spec.
- A change that adds main-thread work to opening, orbiting or editing fails
  CI with the number that broke the budget; the html report has the rest.
- `docs/agent/e2e-notes.md` gets the spec's selectors and traps (the
  observer must be armed before the edit; `durationThreshold` on `event`
  entries is 16 ms, so quick events are not listed).

## Amendment of 2026-11-14: app JS budget 2.25 MB

Insert Design (ADR-0140) took app JS from 1,997,893 to 2,001,945 bytes
brotli (main at 9631a707 and the PR, measured on the laptop with
`--no-browser`), past the 2 MB ceiling. The owner raised it to 2.25 MB
(about 12% headroom); the precache budget stays 10 MB (9.01 MB).

## Amendment of 2026-12-11: the startup measurement times the app, not the script

Before v0.11.0 the script reported the first visit's "kernel ready after
opening" at 2.7–3.1 s against the 1.9–2.55 s recorded earlier. Builds of
v0.10.0 and of the release, timed alternately, were equal: the app had not
slowed down. Two things in `scripts/measure-startup.mjs` were in every figure
it had given:

- **Its HTTP server compressed each file on first request** (brotli quality
  5, synchronously, about 0.85 s for the whole precache and 0.55 s of that
  for the OCCT WASM). On a first visit the service worker's precache asks for
  every file, so the page's own requests waited behind that compression on
  Node's one thread: 0.4–0.7 s on the cold first visit on the laptop, growing
  with the precache.
- **It read the clock in Node after Playwright's `waitFor` returned.**
  `waitFor` polls, at intervals that grow to 500 ms, and the click has its
  own checks first. On the same visits the page's clock and the script's
  gave 1.94–2.13 s and 2.26–2.60 s for the first visit's kernel time (the
  two modes of earlier runs, about 2.2 and 2.5 s, are that polling), and
  0.58–0.75 s and 1.20–1.36 s for a repeat visit's; the home screen's time
  read 0.04–0.10 s late.

The script now:

1. compresses every file while it reads it for the size table, before a
   browser starts (not with `--no-browser`), and its server only sends what
   it holds;
2. takes both times **on the page's clock**: an init script notes when the
   "New design" button appears (the home screen's time, from the start of
   the navigation), each click, and when `[data-model-status="ready"]` first
   appears; the kernel's time is from the last click before ready to ready.
   Playwright's locators still drive the visit, and the script stops with an
   error when the page's marks are missing or out of order;
3. takes the three visits **`--runs` times (default 5), each round in a
   browser of its own**, and prints each time's median and range. `--json`'s
   visits keep `label`, `homeMs` and `kernelMs` (now the medians) and gain
   `runs`, `homeMinMs`, `homeMaxMs`, `kernelMinMs`, `kernelMaxMs` and
   `samples`.

**Figures from before this change are not comparable with later ones**: the
baseline above, and the script's times quoted in ADR-0037, ADR-0052,
ADR-0102 §8 and `docs/02-architecture.md`. The repeat visit's "1.1–1.2 s" was about 0.6 s of app and
0.6 s of polling.

**Baseline to compare releases with** (laptop, Ryzen 7 4700U, Node 26, main
at `10b5eb8e`, between v0.10.0 and v0.11.0, 50 Mbit, three runs of five
rounds; the medians of the three runs, then the range of the fifteen
rounds):

| | home screen | kernel ready after opening |
|---|---|---|
| first visit | 0.45–0.47 s (0.43–0.48) | 1.95–1.97 s (1.92–2.07) |
| repeat visit (service worker) | 0.23 s (0.22–0.25) | 0.59–0.60 s (0.58–0.64) |
| repeat visit, offline | 0.23–0.24 s (0.22–0.25) | 0.58–0.60 s (0.57–0.65) |

Sizes of that build: precache 9.27 MB brotli (OCCT 4.84, app JS 2.24).
With `--home-wait 3000` the first visit's kernel time is 0.64 s (three
rounds, at 20 Mbit): the prewarm of ADR-0102 §8 brings it to a repeat
visit's.

Rejected: a worker thread or a second process for the server (with the files
compressed ahead it only copies buffers); one browser with a new context per
round (every visit taken before was a just-started browser's, and a browser
per round keeps each round like that); more rounds instead of the
page's clock (the polling's two modes are 0.3 s apart, so a median still
lands on either).

## Amendment of 2026-12-12: app JS budget 2.5 MB

The v0.11.0 release commit builds the release's changelog section (93
lines) into the What's new chunk (ADR-0133), about 8 kB brotli. That took app
JS from about 2,242,700 bytes on main to 2,250,754 (measured on the laptop
with `--no-browser`), 754 past the 2.25 MB ceiling. v0.10.0 was 1.71 MB. The
owner raised the ceiling to 2.5 MB (about 11% headroom); the precache budget
stays 10 MB (9.28 MB).
