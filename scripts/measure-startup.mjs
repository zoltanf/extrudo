#!/usr/bin/env node
// Measures Extrudo's download size and startup against NFR-02 (ADR-0037).
//
//   pnpm build && node scripts/measure-startup.mjs [--no-browser] [--budget] [--mbit 50] [--json <file>]
//     [--home-wait <ms>] [--runs 5]
//
// 1. Sizes: raw and brotli (quality 11) of every file in apps/web/dist, grouped.
// 2. Timing (needs Chromium: Playwright's, or PLAYWRIGHT_CHROMIUM_PATH): serves
//    dist over HTTP with brotli, throttles the network to --mbit (default 50,
//    plus 20 ms latency) through the DevTools protocol, and takes
//      - a first visit: page load to the home screen, then opening the Wall
//        bracket template to the kernel's first finished recompute;
//      - a repeat visit, in the same profile once the service worker has
//        precached the app: the same two times, and again with the network off.
//    It takes the three visits --runs times (default 5), each round in a
//    browser of its own, so every first visit starts with no service worker
//    and empty caches, and prints each time's median and range.
//    Every file is compressed (brotli quality 5) before the first browser
//    starts: a visit never waits for the server to compress (until
//    2026-12-11 it compressed on first request, on the one thread that also
//    answered the page, which added 0.4–0.7 s to the first visit's kernel
//    time; ADR-0100's amendment of that day).
//    Both times are read on the page's own clock (a MutationObserver and a
//    click listener the script adds before the app loads): the home screen's
//    time from the start of the navigation, the kernel's from the click.
//    --home-wait <ms> (default 0) waits that long on the home screen after
//    "New design" shows, before the template click — time for the home
//    screen's own work (the kernel prewarm, ADR-0102 §8) to run. It is
//    excluded from the kernel-ready time.
//    The precache's own downloads happen inside the service worker, which the
//    page's network log doesn't show: read that cost from the size table.
//    Once a design is stored the home screen folds the template gallery, so
//    the Wall bracket card is opened through "Start from a template" first.
// --json <file> writes { sizes: { groups, precacheRaw, precacheBr }, visits }
// (with --no-browser, the sizes only) for ADR-0100's per-release comparison.
// A visit is { label, homeMs, kernelMs } (the medians) with runs, homeMinMs,
// homeMaxMs, kernelMinMs, kernelMaxMs and samples (every round's two times).
// --budget exits 1 when the brotli sizes pass BUDGETS below (ADR-0100 §5; CI's
// Docker job runs it with --no-browser after its build).
// Numbers vary with the machine: compare medians taken on the same one.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants } from 'node:zlib';

const DIST = join(fileURLToPath(new URL('..', import.meta.url)), 'apps/web/dist');
const args = process.argv.slice(2);
const mbit = args.includes('--mbit') ? Number(args[args.indexOf('--mbit') + 1]) : 50;
const jsonPath = args.includes('--json') ? args[args.indexOf('--json') + 1] : undefined;
const homeWait = args.includes('--home-wait') ? Number(args[args.indexOf('--home-wait') + 1]) : 0;
const runs = args.includes('--runs') ? Number(args[args.indexOf('--runs') + 1]) : 5;
const timing = !args.includes('--no-browser');
if (!Number.isInteger(runs) || runs < 1) {
  console.error('--runs takes a whole number of rounds, 1 or more');
  process.exit(2);
}
const fmt = (n) => `${(n / 1e6).toFixed(2)} MB`;
/** Brotli ceilings, bytes (ADR-0100 §5; 2026-10-25: app JS 1.60 MB, precache 8.46 MB; app JS raised
 * to 2.25 MB on 2026-11-14 at 2.00 MB and to 2.5 MB on 2026-12-12 at 2.25 MB, the owner). */
const BUDGETS = { 'app JS': 2.5e6, precache: 10e6 };

const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
  );
const brotli = (buf) =>
  brotliCompressSync(buf, {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: 11,
      [constants.BROTLI_PARAM_SIZE_HINT]: buf.length,
    },
  });

// ---- sizes -----------------------------------------------------------------
/** What the timing server sends, by URL path: every file, compressed here so no visit waits for it. */
const served = new Map();
const files = walk(DIST).map((path) => {
  const data = readFileSync(path);
  const name = relative(DIST, path).split(sep).join('/');
  if (timing)
    served.set(
      `/${name}`,
      brotliCompressSync(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } }),
    );
  return { name, raw: data.length, br: brotli(data).length };
});
/** Fetched on first use, not precached: the demo clips and OpenSCAD's WASM (ADR-0071 §4). */
const notPrecached = (name) =>
  name.startsWith('demos/') || /^assets\/openscad-[^/]*\.wasm$/.test(name);
const group = (name) =>
  name.startsWith('demos/')
    ? 'demos (no cache)'
    : notPrecached(name)
      ? 'OpenSCAD WASM (no cache)'
      : name.endsWith('.wasm')
        ? name.includes('occt')
          ? 'OCCT WASM'
          : name.includes('manifold')
            ? 'manifold WASM'
            : 'planegcs WASM'
        : /woff2?$/.test(name)
          ? 'fonts'
          : name.endsWith('.js')
            ? name.includes('worker') || name.includes('extrudo_occt')
              ? 'kernel JS'
              : 'app JS'
            : name.endsWith('.css')
              ? 'CSS'
              : 'other';
const groups = new Map();
for (const f of files) {
  const g = groups.get(group(f.name)) ?? { raw: 0, br: 0 };
  g.raw += f.raw;
  g.br += f.br;
  groups.set(group(f.name), g);
}
// The tools' demo clips (P3-12) are fetched when a tooltip opens and OpenSCAD's
// WASM when a design imports a `.scad` file (ADR-0071 §4): neither is precached.
const precached = files.filter((f) => !notPrecached(f.name));
const sum = (key) => precached.reduce((n, f) => n + f[key], 0);
const sizes = () => ({
  groups: Object.fromEntries(groups),
  precacheRaw: sum('raw'),
  precacheBr: sum('br'),
});
const visits = [];
const writeJson = () => {
  if (!jsonPath) return;
  const payload = { sizes: sizes() };
  if (visits.length > 0) payload.visits = visits;
  writeFileSync(jsonPath, `${JSON.stringify(payload, null, 2)}\n`);
  console.log(`\nWrote ${jsonPath}`);
};
console.log(`Sizes of apps/web/dist (${files.length} files)\n`);
console.log('group'.padEnd(26), 'raw'.padStart(12), 'brotli'.padStart(12));
for (const [g, v] of [...groups].sort((a, b) => b[1].br - a[1].br))
  console.log(g.padEnd(26), fmt(v.raw).padStart(12), fmt(v.br).padStart(12));
console.log('precache total'.padEnd(26), fmt(sum('raw')).padStart(12), fmt(sum('br')).padStart(12));
console.log(
  `\nAt ${mbit} Mbit, the whole precache takes ${((sum('br') * 8) / (mbit * 1e6)).toFixed(1)} s`,
);
if (args.includes('--budget')) {
  const over = [
    ['app JS', groups.get('app JS')?.br ?? 0],
    ['precache', sum('br')],
  ].filter(([name, br]) => br > BUDGETS[name]);
  for (const [name, br] of over)
    console.error(`\nOver budget: ${name} is ${fmt(br)} brotli, the budget ${fmt(BUDGETS[name])}`);
  if (over.length > 0) process.exit(1);
  console.log('\nWithin the size budgets');
}
if (!timing) {
  writeJson();
  process.exit(0);
}

// ---- timing ----------------------------------------------------------------
const { chromium } = await import('@playwright/test');
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.webm': 'video/webm',
  '.webmanifest': 'application/manifest+json',
};
const server = createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://x');
  const path = pathname === '/' ? '/index.html' : pathname;
  const entry = served.get(path);
  if (!entry) return res.writeHead(404).end();
  res
    .writeHead(200, {
      'content-type': TYPES[extname(path)] ?? 'application/octet-stream',
      'content-encoding': 'br',
      'cache-control': 'no-cache',
    })
    .end(entry);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}/`;

const LABELS = ['first visit', 'repeat visit (service worker)', 'repeat visit, offline'];
const samples = new Map(LABELS.map((label) => [label, []]));
const secs = (ms) => (ms / 1e3).toFixed(2);

/**
 * Runs in the page before the app: notes, on the page's own clock, when the
 * home screen's "New design" button appears, each click, and when the kernel
 * status first says ready. Playwright's `waitFor` polls, at intervals that
 * grow to 500 ms, so the time it returns at is late by up to that much.
 */
const marker = () => {
  const marks = { home: undefined, click: undefined, ready: undefined };
  window.__startup = marks;
  const look = () => {
    if (marks.home === undefined)
      for (const button of document.querySelectorAll('button'))
        if (button.textContent.includes('New design')) marks.home = performance.now();
    if (marks.ready === undefined && document.querySelector('[data-model-status="ready"]'))
      marks.ready = performance.now();
  };
  new MutationObserver(look).observe(document, {
    subtree: true,
    childList: true,
    attributeFilter: ['data-model-status'],
  });
  // The last click before the kernel is ready is the one on the template.
  addEventListener(
    'click',
    () => {
      if (marks.ready === undefined) marks.click = performance.now();
    },
    true,
  );
};

async function visit(context, label, { offline = false } = {}) {
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline,
    latency: 20,
    downloadThroughput: (mbit * 1e6) / 8,
    uploadThroughput: (mbit * 1e6) / 8,
  });
  await page.goto(origin);
  await page.getByRole('button', { name: 'New design' }).waitFor();
  if (homeWait > 0) await page.waitForTimeout(homeWait);
  // Once a design is stored the gallery folds under "Start from a template"
  // (as e2e/helpers.ts's startFromTemplate): open it, again if the list's
  // first load folded it under the click.
  const card = page.getByRole('button', { name: 'Start from the Wall bracket template' });
  for (let tries = 0; tries <= 20; tries++) {
    if (await card.isVisible()) break;
    await page.getByRole('button', { name: 'Start from a template', exact: true }).click();
    await card.waitFor({ timeout: 1000 }).catch(() => {});
  }
  await card.click();
  await page
    .getByRole('status', { name: 'Kernel' })
    .and(page.locator('[data-model-status="ready"]'))
    .waitFor({ timeout: 60_000 });
  const marks = await page.evaluate(() => window.__startup);
  if (!(marks.home > 0 && marks.click >= marks.home && marks.ready > marks.click))
    throw new Error(`The page's marks don't fit the app any more: ${JSON.stringify(marks)}`);
  const home = marks.home;
  const kernel = marks.ready - marks.click;
  samples.get(label).push({ homeMs: Math.round(home), kernelMs: Math.round(kernel) });
  await page.close();
  return `${secs(home)} / ${secs(kernel)}`;
}

/** One round: a new browser (no service worker, empty caches), then the three visits in its one profile. */
async function round(n) {
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
  });
  const context = await browser.newContext({ serviceWorkers: 'allow' });
  await context.addInitScript(marker);
  const first = await visit(context, LABELS[0]);
  // The service worker precaches while the first visit runs; wait until it has.
  const probe = await context.newPage();
  await probe.goto(origin);
  await probe.evaluate('navigator.serviceWorker.ready.then(() => true)');
  await probe.close();
  const repeat = await visit(context, LABELS[1]);
  const offline = await visit(context, LABELS[2], { offline: true });
  await browser.close();
  console.log(
    `round ${n}: first ${first} s   repeat ${repeat} s   offline ${offline} s   (home / kernel ready)`,
  );
}

console.log(
  `\nTiming at ${mbit} Mbit, 20 ms latency, brotli, Chromium, ${runs} round${runs > 1 ? 's' : ''}\n`,
);
for (let n = 1; n <= runs; n++) await round(n);
server.close();

const stats = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return {
    median: sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2),
    min: sorted[0],
    max: sorted[sorted.length - 1],
  };
};
const show = ({ median, min, max }) =>
  runs > 1 ? `${secs(median)} s (${secs(min)}–${secs(max)})` : `${secs(median)} s`;
console.log(runs > 1 ? `\nMedian (range) of ${runs} rounds\n` : '');
for (const label of LABELS) {
  const all = samples.get(label);
  const home = stats(all.map((s) => s.homeMs));
  const kernel = stats(all.map((s) => s.kernelMs));
  visits.push({
    label,
    homeMs: home.median,
    kernelMs: kernel.median,
    runs,
    homeMinMs: home.min,
    homeMaxMs: home.max,
    kernelMinMs: kernel.min,
    kernelMaxMs: kernel.max,
    samples: all,
  });
  console.log(
    `${label.padEnd(34)} home ${show(home)}   kernel ready ${show(kernel)} after opening`,
  );
}
writeJson();
