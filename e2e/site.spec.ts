import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { type StaticHost, startStaticHost } from './static-host';

// The landing page at extrudo.org (apps/site, ADR-0057), served from its build the way
// Cloudflare Pages does (its own _headers, .html redirects). The app moved to
// app.extrudo.org; extrudo.org must still send old links there and retire the app's
// service worker that visitors from before the move have.

const SITE = resolve('apps/site/dist');
const APP = resolve('apps/web/dist');
const APP_URL = 'https://app.extrudo.org';

const BEACON_SRC = 'https://static.cloudflareinsights.com/beacon.min.js';
const RUM_URL = 'https://cloudflareinsights.com/cdn-cgi/rum';

test.use({ serviceWorkers: 'allow', viewport: { width: 1280, height: 860 } });

let host: StaticHost;
test.beforeEach(async () => {
  host = await startStaticHost(SITE);
});
test.afterEach(async () => {
  await host.close();
});

const heading = (page: Page) =>
  page.getByRole('heading', { name: 'Parametric CAD for 3D printing, in your browser.' });

/**
 * Scrolls to where step `n`'s picture rests on the pinned stage (ADR-0057
 * amendment, 2026-10-05): the track is `n - 0.4` stretches long and each step's
 * picture rests for the first 0.4 of its stretch. `extra` moves on from there, in
 * steps (3.75 is three quarters of the way from step 4 to step 5).
 */
function scrollToStep(page: Page, n: number, extra = 0.2) {
  return page.evaluate(`(() => {
    const track = document.querySelector('.scrolly-track');
    const pin = track.querySelector('.scrolly-pin');
    const span = track.offsetHeight - pin.offsetHeight;
    const top = scrollY + track.getBoundingClientRect().top;
    scrollTo({ top: top + (${n - 1} + ${extra}) / (9 - 0.4) * span, behavior: 'instant' });
  })()`);
}

/** A computed style property of the first element matching `selector`, as a string. */
function computed(page: Page, selector: string, property: string) {
  return page.evaluate(
    `getComputedStyle(document.querySelector(${JSON.stringify(selector)})).getPropertyValue(${JSON.stringify(property)})`,
  );
}

/**
 * The deck: which pictures are marked active, and the transform of the active one
 * (`none` while it rests, a matrix while it is being dealt in).
 */
function deck(page: Page) {
  return page.evaluate(`(() => {
    const images = Array.from(document.querySelectorAll('[data-walkthrough-stage] img[data-step]'));
    const active = images.filter((image) => image.hasAttribute('data-active'));
    return {
      active: active.map((image) => image.dataset.step),
      transform: active[0] ? getComputedStyle(active[0]).transform : null,
    };
  })()`) as Promise<{ active: string[]; transform: string | null }>;
}

/** Asserts that step `n` is the one picture marked active and that it rests. */
async function expectResting(page: Page, n: number) {
  await expect.poll(() => deck(page)).toEqual({ active: [String(n)], transform: 'none' });
}

/**
 * What the site's content policy refuses and what the console reports while a
 * page loads (ADR-0057). The docs pages carry no script and load nothing from
 * another origin, so both stay empty.
 */
async function watchPolicy(
  page: Page,
): Promise<{ errors: string[]; violations: () => Promise<string[]> }> {
  await page.addInitScript(`
    window.__violations = [];
    document.addEventListener('securitypolicyviolation', (e) => {
      window.__violations.push(e.violatedDirective + ' ' + e.blockedURI);
    });
  `);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return {
    errors,
    violations: () => page.evaluate('window.__violations') as Promise<string[]>,
  };
}

test('the landing page leads to the app, shows the walkthrough and keeps to its content policy', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(
    `document.addEventListener('securitypolicyviolation', (e) => console.error('CSP ' + e.violatedDirective + ' ' + e.blockedURI));`,
  );
  await page.goto(`${host.url}/`);
  await expect(heading(page)).toBeVisible();

  const open = page.getByRole('link', { name: /^Open Extrudo/ });
  await expect(open.first()).toHaveAttribute('href', `${APP_URL}/`);
  await expect(page.locator('[data-open-app]')).toHaveAttribute('href', `${APP_URL}/`);
  await expect(page.getByRole('link', { name: 'Try the latest build' })).toHaveAttribute(
    'href',
    'https://edge.extrudo.org/',
  );
  // The stage shows the app itself: its first picture is in the build, not a placeholder.
  const first = page.locator('[data-walkthrough-stage] img[data-step="1"]');
  await expect(first).toBeVisible();
  await expect
    .poll(() => first.evaluate((el) => (el as unknown as { naturalWidth: number }).naturalWidth))
    .toBeGreaterThan(0);
  await expect(page.getByRole('heading', { name: 'What it does' })).toBeVisible();
  // The features live on a page of their own (ADR-0057's amendment of 2026-10-11).
  await expect(page.locator('[data-all-features]')).toHaveAttribute('href', '/features/');
  // The contact address, as a mailto and as text to copy (ADR-0057).
  await expect(page.getByRole('link', { name: 'hello@extrudo.org' })).toHaveAttribute(
    'href',
    'mailto:hello@extrudo.org',
  );
  await expect(page.locator('[data-contact]')).toContainText('Questions or feedback?');
  // What the page says about itself: the site counts visits, the app doesn't (ADR-0057
  // amendment).
  await expect(page.locator('[data-privacy]')).toContainText('Cloudflare Web Analytics');
  expect(errors).toEqual([]);
});

test('the scroll stage follows the scroll', async ({ page }) => {
  // ADR-0057 amendment: the app's window is pinned and the scroll position deals the
  // nine pictures over each other; the list of figures stays for screen readers.
  await page.goto(`${host.url}/`);
  const section = page.locator('[data-walkthrough]');
  await expect(section).toHaveAttribute('data-enhanced', '');
  const steps = section.locator('li.step');
  await expect(steps).toHaveCount(9);
  for (let n = 1; n <= 9; n++) {
    const step = steps.nth(n - 1);
    await expect(step).toHaveAttribute('data-step', String(n));
    await expect(step.locator('h3')).not.toBeEmpty();
    await expect(step.locator('img.shot')).toHaveAttribute('alt', /./);
  }
  // The list is out of sight but not out of the accessibility tree; the stage is the
  // other way round.
  const box = await section.locator('ol.steps').boundingBox();
  expect(box?.width ?? 99).toBeLessThanOrEqual(1);
  await expect(section.locator('[data-walkthrough-stage]')).toHaveAttribute('aria-hidden', 'true');
  await expect(section.locator('[data-walkthrough-stage] .chip')).toHaveCount(9);
  expect(
    await page.evaluate(
      `Array.from(document.querySelectorAll('[data-walkthrough-stage] .chip')).every((chip) => chip.tabIndex === -1)`,
    ),
  ).toBe(true);
  // The window leans back below the hero and stands up once it is pinned.
  await expect.poll(() => computed(page, '.hero-shot', '--tilt')).toBe('12');
  await expect(page.locator('.scrolly-pin')).toBeVisible();
  for (const n of [1, 4, 9]) {
    await scrollToStep(page, n);
    await expect.poll(() => section.getAttribute('data-active-step')).toBe(String(n));
    await expect(section.locator('[data-walkthrough-counter]')).toHaveText(`Step ${n} of 9`);
    await expect(section.locator('li.step[aria-current="step"]')).toHaveCount(1);
    await expect(steps.nth(n - 1)).toHaveAttribute('aria-current', 'step');
    await expectResting(page, n);
    await expect(section.locator('.caption[data-active] h3')).toHaveText(
      (await steps
        .nth(n - 1)
        .locator('h3')
        .textContent()) ?? '',
    );
    await expect(section.locator('.chip[data-active]')).toHaveCount(1);
    await expect.poll(() => computed(page, '.hero-shot', '--tilt')).toBe('0');
  }
  // The picture is dealt in with the scroll: a quarter of the way to step 5 it is
  // still on its way, and scrolling back deals it away again.
  await scrollToStep(page, 4, 0.85);
  await expect.poll(async () => (await deck(page)).active).toEqual(['5']);
  expect((await deck(page)).transform).not.toBe('none');
  await scrollToStep(page, 4);
  await expectResting(page, 4);
  // A chip of the timeline jumps to its step.
  await section.locator('[data-walkthrough-stage] .chip').nth(6).click();
  await expect.poll(() => section.getAttribute('data-active-step')).toBe('7');
  await expectResting(page, 7);
});

test('the scroll stage works on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`${host.url}/`);
  const section = page.locator('[data-walkthrough]');
  await expect(section).toHaveAttribute('data-enhanced', '');
  // The stage sticks to the screen; the timeline fits it and the page doesn't scroll sideways.
  await expect.poll(() => computed(page, '.scrolly-pin', 'position')).toBe('sticky');
  for (const n of [1, 5, 9]) {
    await scrollToStep(page, n);
    await expect.poll(() => section.getAttribute('data-active-step')).toBe(String(n));
    await expect(section.locator('[data-walkthrough-counter]')).toHaveText(`Step ${n} of 9`);
    await expect(section.locator('li.step[aria-current="step"]')).toHaveCount(1);
    await expectResting(page, n);
    const rail = await section.locator('.rail').boundingBox();
    expect(rail?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect((rail?.x ?? 0) + (rail?.width ?? 999)).toBeLessThanOrEqual(375);
    const frame = await section.locator('.hero-shot').boundingBox();
    expect((frame?.x ?? 0) + (frame?.width ?? 999)).toBeLessThanOrEqual(375);
  }
  expect(await page.evaluate('document.documentElement.scrollWidth')).toBeLessThanOrEqual(375);
  await section.locator('.chip').nth(2).click();
  await expect.poll(() => section.getAttribute('data-active-step')).toBe('3');
});

test('the steps are a plain list without JavaScript', async ({ browser }) => {
  const context = await browser.newContext({
    javaScriptEnabled: false,
    viewport: { width: 1280, height: 860 },
  });
  const page = await context.newPage();
  await page.goto(`${host.url}/`);
  const section = page.locator('[data-walkthrough]');
  await expect(section).toBeVisible();
  await expect(page.locator('[data-walkthrough-stage]')).toHaveCount(0);
  await expect(page.locator('[data-walkthrough][data-enhanced]')).toHaveCount(0);
  // Every step's own picture shows, in order, at full size.
  const shots = section.locator('li.step img.shot');
  await expect(shots).toHaveCount(9);
  for (let n = 0; n < 9; n++) {
    const box = await shots.nth(n).boundingBox();
    expect(box?.height ?? 0).toBeGreaterThan(100);
  }
  // The hero is the text alone (the toy needs a script), and the templates show.
  await expect(heading(page)).toBeVisible();
  await expect(page.locator('[data-toy]')).toBeHidden();
  await expect(page.locator('.templates')).toBeVisible();
  expect(await computed(page, '.templates', 'opacity')).toBe('1');
  await context.close();
});

test('the stage deals no partial pictures and does not tilt under reduced motion', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${host.url}/`);
  const section = page.locator('[data-walkthrough]');
  await expect(section).toHaveAttribute('data-enhanced', '');
  await expect.poll(() => computed(page, '.hero-shot', '--tilt')).toBe('0');
  expect(await computed(page, '.frame', 'transform')).toBe('none');
  // The picture swaps at once: three quarters of the way to step 5 it already rests
  // there, where the scrubbing deck would still be dealing it.
  await scrollToStep(page, 4, 0.85);
  await expectResting(page, 5);
  await scrollToStep(page, 4, 0.3);
  await expectResting(page, 4);
  await expect
    .poll(() => computed(page, '.caption[data-active]', 'transition-duration'))
    .toBe('0s');
});

test('every stage picture comes from the build', async ({ page }) => {
  await page.goto(`${host.url}/`);
  const section = page.locator('[data-walkthrough]');
  await expect(section).toHaveAttribute('data-enhanced', '');
  // Reaching the last step needs every picture decoded, since the deck never deals
  // past one that isn't ready.
  await scrollToStep(page, 9);
  await expect.poll(() => section.getAttribute('data-active-step'), { timeout: 15_000 }).toBe('9');
  const sources = (await page.evaluate(`(() => {
    const out = [];
    for (const img of document.querySelectorAll('[data-walkthrough-stage] img[data-step]')) {
      out.push({ src: img.currentSrc, width: img.naturalWidth });
    }
    return out;
  })()`)) as { src: string; width: number }[];
  expect(sources).toHaveLength(9);
  for (const { src, width } of sources) {
    expect(src.startsWith(`${host.url}/assets/`)).toBe(true);
    expect(width).toBeGreaterThan(0);
  }
});

test('the toy redraws the tray and the weight as a slider moves', async ({ page }) => {
  const policy = await watchPolicy(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${host.url}/`);
  const drawing = page.locator('[data-toy-drawing]');
  const weight = page.locator('[data-toy-weight]');
  // The default tray is in the page, drawn, before the script has a say.
  await expect(drawing).toContainText('width 80');
  await expect(weight).toHaveText(/^≈ \d+\.\d g of PLA$/);
  const before = await drawing.innerHTML();
  const grams = async () => Number(/[\d.]+/.exec((await weight.textContent()) ?? '')?.[0]);
  const light = await grams();

  // The sliders have names, and the keyboard moves them.
  const width = page.getByRole('slider', { name: 'width' });
  await expect(page.getByRole('slider', { name: 'height' })).toBeVisible();
  await expect(page.getByRole('slider', { name: 'fillet radius' })).toBeVisible();
  await width.focus();
  await page.keyboard.press('End');
  await expect(width).toHaveValue('120');
  await expect(drawing).toContainText('width 120');
  await expect(width).toHaveAttribute('aria-valuetext', '120 mm');
  expect(await drawing.innerHTML()).not.toBe(before);
  expect(await grams()).toBeGreaterThan(light);

  // A drag along the fillet slider's track changes the radius label and the weight.
  const fillet = page.getByRole('slider', { name: 'fillet radius' });
  const box = await fillet.boundingBox();
  if (!box) throw new Error('no fillet slider');
  const mid = await grams();
  await page.mouse.move(box.x + box.width * 0.33, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.9, box.y + box.height / 2, { steps: 6 });
  await page.mouse.up();
  expect(Number(await fillet.inputValue())).toBeGreaterThan(14);
  await expect(drawing).toContainText(`R${await fillet.inputValue()}`);
  expect(await grams()).toBeLessThan(mid);
  expect(policy.errors).toEqual([]);
  expect(await policy.violations()).toEqual([]);
});

test('the toy breathes until it is touched, and not under reduced motion', async ({ page }) => {
  const width = page.getByRole('slider', { name: 'width' });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto(`${host.url}/`);
  await expect.poll(() => width.inputValue()).not.toBe('80');
  // The first touch stops it.
  await width.focus();
  await page.keyboard.press('Home');
  await expect(width).toHaveValue('40');
  await page.waitForTimeout(700);
  await expect(width).toHaveValue('40');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  await expect(width).toHaveValue('80');
  await page.waitForTimeout(1200);
  await expect(width).toHaveValue('80');
});

test('the page has a Changelog link and says the desktop app is available', async ({ page }) => {
  await page.goto(`${host.url}/`);
  const nav = page.getByRole('navigation', { name: 'Site' });
  await expect(nav.getByRole('link')).toHaveText([
    'Apps',
    'Features',
    'Changelog',
    'Docs',
    'GitHub',
    'Open Extrudo',
  ]);
  await expect(nav.getByRole('link', { name: 'Features' })).toHaveAttribute('href', '/features/');
  // Apps leads to the desktop app's download page.
  const apps = nav.getByRole('link', { name: 'Apps' });
  await expect(apps).toHaveAttribute('href', '/download/');
  await expect(nav.getByRole('link', { name: 'Changelog' })).toHaveAttribute(
    'href',
    'https://github.com/zoltanf/extrudo/blob/main/docs/CHANGELOG.md',
  );
  // The pill under the headline leads to the download page (ADR-0057's amendment of
  // 2026-10-11; it said "Soon" until the desktop app was out).
  const pill = page.locator('[data-download]');
  await expect(pill).toHaveAttribute('href', '/download/');
  await expect(pill).toContainText('The desktop app for Linux, macOS and Windows');
  await expect(pill.locator('b')).toHaveText('Available');
  // The headline keeps its exact words, in its two highlighted spans.
  await expect(page.locator('h1 .hl-sketch')).toHaveText('Parametric CAD');
  await expect(page.locator('h1 .hl-solid')).toHaveText('3D printing');
});

test('the features page lists what Extrudo does and the formats it reads and writes', async ({
  page,
}) => {
  // ADR-0057's amendment of 2026-10-11: the features moved off the landing page, so
  // the nav's Features link no longer scrolls through the walkthrough's stage.
  const policy = await watchPolicy(page);
  await page.goto(`${host.url}/`);
  await page
    .getByRole('navigation', { name: 'Site' })
    .getByRole('link', { name: 'Features' })
    .click();
  await expect(page).toHaveURL(`${host.url}/features/`);
  await expect(page.getByRole('heading', { level: 1, name: 'What Extrudo does' })).toBeVisible();
  // The shared header marks the page, and the footer is the landing page's.
  const nav = page.getByRole('navigation', { name: 'Site' });
  await expect(nav.getByRole('link', { name: 'Features' })).toHaveAttribute('aria-current', 'page');
  await expect(nav.getByRole('link', { name: /^Open Extrudo/ })).toHaveAttribute(
    'href',
    `${APP_URL}/`,
  );
  await expect(page.locator('[data-privacy]')).toContainText('Cloudflare Web Analytics');
  // One link per section, each to a section that is there.
  const jump = page.getByRole('navigation', { name: 'On this page' }).getByRole('link');
  await expect(jump).toHaveText([
    'Sketching',
    'Solids',
    'Parameters',
    '3D printing',
    'Import and export',
    'Scripts and plugins',
    'Your designs',
  ]);
  for (const href of await jump.evaluateAll((links) =>
    links.map((link) => link.getAttribute('href')),
  )) {
    await expect(page.locator(href ?? '#none')).toHaveCount(1);
  }
  // The format matrix: a row per format, an import and an export cell each.
  const matrix = page.getByRole('table', { name: 'File formats Extrudo imports and exports' });
  await expect(matrix.getByRole('columnheader')).toHaveText(['Format', 'Import', 'Export']);
  const row = (name: string) => matrix.getByRole('row', { name: new RegExp(`^${name}`) });
  await expect(matrix.locator('tbody tr')).toHaveCount(14);
  await expect(row('STEP').getByRole('cell').nth(0)).toContainText('Yes: Exact solid bodies');
  await expect(row('OBJ').getByRole('cell').nth(1)).toHaveText(/^\s*–\s*No\s*$/);
  await expect(row('TypeScript').getByRole('cell').nth(0)).toHaveText(/^\s*–\s*No\s*$/);
  await expect(row('f3d design').getByRole('cell').nth(0)).toContainText('Yes: A new design');
  await expect(row('FreeCAD design').getByRole('cell').nth(0)).toContainText('Yes: A new design');
  // Its frame scrolls on a phone, so it takes the keyboard's focus.
  await expect(
    page.getByRole('region', { name: 'File formats Extrudo imports and exports' }),
  ).toHaveAttribute('tabindex', '0');
  // Every docs link on the page is a page the site built.
  for (const href of await page
    .locator('a[href^="/docs/"]')
    .evaluateAll((links) => links.map((link) => link.getAttribute('href') as string))) {
    expect((await page.request.get(`${host.url}${href}`)).status(), href).toBe(200);
  }
  expect(policy.errors).toEqual([]);
  expect(await policy.violations()).toEqual([]);
});

test('the download page says how to install the desktop app on each system', async ({ page }) => {
  const policy = await watchPolicy(page);
  await page.goto(`${host.url}/`);
  await page.locator('[data-download]').click();
  await expect(page).toHaveURL(`${host.url}/download/`);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Extrudo on your desktop' }),
  ).toBeVisible();
  // The nav's Apps link is this page, marked as current.
  await expect(page.locator('.top nav [aria-current]')).toHaveCount(1);
  await expect(
    page.getByRole('navigation', { name: 'Site' }).getByRole('link', { name: /^Apps/ }),
  ).toHaveAttribute('aria-current', 'page');
  const latest = 'https://github.com/zoltanf/extrudo/releases/latest';
  await expect(page.locator('[data-latest-release]')).toHaveAttribute('href', latest);
  const platforms = page.getByRole('navigation', { name: 'Platforms' }).getByRole('link');
  await expect(platforms).toHaveText(['Windows', 'macOS', 'Linux', 'Docker']);
  const section = (name: string) => page.getByRole('region', { name, exact: true });
  // Each section names its file by what it ends in (the version is in the name).
  await expect(section('Windows')).toContainText('win-x64.exe');
  await expect(section('Windows')).toContainText('Run anyway');
  await expect(section('macOS')).toContainText('brew install --cask zoltanf/extrudo/extrudo');
  await expect(section('macOS')).toContainText('mac-arm64.dmg');
  await expect(section('macOS')).toContainText('Open Anyway');
  await expect(section('Linux')).toContainText('chmod +x extrudo-*-linux-x86_64.AppImage');
  await expect(section('Linux')).toContainText('sudo apt install ./extrudo-*-linux-amd64.deb');
  for (const name of ['Windows', 'macOS', 'Linux']) {
    await expect(
      section(name).getByRole('link', { name: 'latest release' }).first(),
    ).toHaveAttribute('href', latest);
  }
  // Self-hosting: the image's pull command and its tags.
  const docker = section('On your own server, with Docker');
  await expect(docker).toContainText('docker run -d -p 8080:80 ghcr.io/zoltanf/extrudo:latest');
  await expect(docker).toContainText('edge');
  await expect(docker.getByRole('link')).toHaveAttribute(
    'href',
    'https://github.com/zoltanf/extrudo/blob/main/docs/deploy.md#self-hosting-with-docker',
  );
  // The footer links here from every page.
  await expect(page.locator('.foot').getByRole('link', { name: 'Desktop app' })).toHaveAttribute(
    'href',
    '/download/',
  );
  expect(policy.errors).toEqual([]);
  expect(await policy.violations()).toEqual([]);
});

test('the landing page links each feature group to its section, and answers questions', async ({
  page,
}) => {
  await page.goto(`${host.url}/`);
  const groups = page.getByRole('navigation', { name: 'Features' }).getByRole('link');
  await expect(groups).toHaveCount(7);
  await expect(groups.first()).toHaveAttribute('href', '/features/#sketch');
  await groups.filter({ hasText: 'Import and export' }).click();
  await expect(page).toHaveURL(`${host.url}/features/#files`);
  await expect(page.getByRole('heading', { name: 'Import and export' })).toBeInViewport();

  // The FAQ: <details>, so it works without a script; an answer shows on a click.
  await page.goto(`${host.url}/`);
  const faq = page.getByRole('region', { name: 'Questions and answers' });
  await expect(faq.locator('details')).toHaveCount(11);
  const question = faq.getByText('Where are my designs stored?');
  await expect(faq.locator('details[open]')).toHaveCount(0);
  await question.click();
  await expect(faq.locator('details[open]')).toHaveCount(1);
  await expect(faq.locator('details[open] p')).toContainText('Export Design');
  await question.click();
  await expect(faq.locator('details[open]')).toHaveCount(0);
  await faq.getByText('Are my designs shared with others?').click();
  await expect(faq.locator('details[open] p')).toContainText('nothing you make is uploaded');
  await faq.getByText('Can I open files from other CAD programs?').click();
  await expect(faq.getByRole('link', { name: 'the full table of formats' })).toHaveAttribute(
    'href',
    '/features/#files',
  );
});

test('the landing page is dark under a light system theme, the docs are not', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(`${host.url}/`);
  await expect(heading(page)).toBeVisible();
  await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute('content', 'dark');
  expect(await computed(page, ':root', 'color-scheme')).toBe('dark');
  expect(await computed(page, 'body', 'color')).toBe('rgb(233, 237, 243)');
  expect(await computed(page, ':root', '--x-bg')).toBe('#1b1f27');
  // The API docs share the tokens and keep following the system.
  await page.goto(`${host.url}/docs/api/`);
  expect(await computed(page, ':root', 'color-scheme')).toBe('light');
  await page.emulateMedia({ colorScheme: 'dark' });
  expect(await computed(page, ':root', 'color-scheme')).toBe('dark');
});

test("Cloudflare Web Analytics runs under the landing page's content policy", async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(
    `document.addEventListener('securitypolicyviolation', (e) => console.error('CSP ' + e.violatedDirective + ' ' + e.blockedURI));`,
  );

  // What Pages injects before </body> when Web Analytics is enabled for the project
  // (Metrics > Web Analytics). It is not in the repository (the token would be), so the
  // test writes the tag into the built page it serves. The script and its RUM request
  // are stubbed: the two hosts in the site's policy are the only thing under test.
  let scriptAsked = false;
  let rumAsked = false;
  await page.route('https://static.cloudflareinsights.com/**', (route) => {
    scriptAsked = true;
    void route.fulfill({
      contentType: 'text/javascript',
      headers: {
        'access-control-allow-origin': '*',
        'cross-origin-resource-policy': 'cross-origin',
      },
      body: `fetch(${JSON.stringify(RUM_URL)}, { method: 'POST', body: '{}', mode: 'no-cors', keepalive: true });`,
    });
  });
  await page.route('https://cloudflareinsights.com/**', (route) => {
    rumAsked = true;
    void route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });
  });

  const tag = `<!-- Cloudflare Pages Analytics --><script defer src='${BEACON_SRC}' data-cf-beacon='{"token": "test"}'></script><!-- Cloudflare Pages Analytics -->`;
  const html = readFileSync(join(SITE, 'index.html'), 'utf8').replace('</body>', `${tag}</body>`);
  host.override('/', html, 'text/html; charset=utf-8');
  await page.goto(`${host.url}/`);
  await expect(heading(page)).toBeVisible();

  // Nothing the policy refused (a blocked beacon is a console error), then the beacon
  // itself runs and sends its one request.
  expect(errors).toEqual([]);
  await expect.poll(() => scriptAsked && rumAsked, { timeout: 15_000 }).toBe(true);
  // And nothing it refused afterwards either: a blocked beacon reports from its own
  // script, so a `connect-src` refusal only shows up once the deferred script has run.
  expect(errors).toEqual([]);
});

test('the API docs are built into the site and the footer links to them', async ({ page }) => {
  const policy = await watchPolicy(page);

  // The landing page's footer carries the link (ADR-0068 §6).
  await page.goto(`${host.url}/`);
  const link = page.getByRole('link', { name: 'API docs' });
  await expect(link).toHaveAttribute('href', '/docs/api/');

  // The docs' own index: a sidebar, a heading and the examples.
  await link.click();
  await expect(page).toHaveURL(`${host.url}/docs/api/`);
  await expect(page.getByRole('heading', { name: 'The Extrudo document API' })).toBeVisible();
  const sidebar = page.getByRole('navigation', { name: 'Docs' });
  await expect(sidebar.getByRole('link', { name: 'References' })).toHaveAttribute(
    'href',
    '/docs/api/references/',
  );
  await expect(sidebar.getByRole('heading', { name: 'Create' })).toBeVisible();
  await expect(page.locator('pre code').first()).toBeVisible();

  // Nothing refused, and nothing the pages brought with them: no script at all
  // (the site's own policy allows the app's, not these pages').
  expect(policy.errors).toEqual([]);
  expect(await policy.violations()).toEqual([]);
  expect(await page.evaluate('document.querySelectorAll("script").length')).toBe(0);
  await expect(page.locator('link[rel="stylesheet"]')).toHaveAttribute(
    'href',
    /\/assets\/docs-[^/]+\.css$/,
  );
});

test('the docs index has the sidebar, and the nav\u2019s Docs link goes there', async ({
  page,
}) => {
  const policy = await watchPolicy(page);

  await page.goto(`${host.url}/`);
  const nav = page.getByRole('navigation', { name: 'Site' });
  const docs = nav.getByRole('link', { name: 'Docs', exact: true });
  await expect(docs).toHaveAttribute('href', '/docs/');
  // Between Changelog and GitHub.
  await expect(nav.getByRole('link')).toContainText([
    'Features',
    'Changelog',
    'Docs',
    'GitHub',
    'Open Extrudo',
  ]);
  await docs.click();
  await expect(page).toHaveURL(`${host.url}/docs/`);
  await expect(page.getByRole('heading', { name: 'Extrudo docs', exact: true })).toBeVisible();
  await expect(page).toHaveTitle('Extrudo docs · Extrudo docs');

  // The sidebar: Guide first, API last, nothing for the sections with no pages yet.
  const sidebar = page.getByRole('navigation', { name: 'Docs' });
  await expect(sidebar.getByRole('link', { name: 'Extrudo docs' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(sidebar.getByRole('heading', { level: 2 })).toHaveText([
    'Guide',
    'Tutorials',
    'Tools',
    'Examples',
    'API',
  ]);
  await expect(sidebar.getByRole('link', { name: 'References' })).toHaveAttribute(
    'href',
    '/docs/api/references/',
  );
  // The link to the API reference from the page's own text is a page too.
  await expect(page.getByRole('main').getByRole('link', { name: 'API reference' })).toHaveAttribute(
    'href',
    '/docs/api/',
  );

  expect(policy.errors).toEqual([]);
  expect(await policy.violations()).toEqual([]);
  expect(await page.evaluate('document.querySelectorAll("script").length')).toBe(0);
});

test('a feature page shows its inputs table, its face roles and its example', async ({ page }) => {
  const policy = await watchPolicy(page);

  await page.goto(`${host.url}/docs/api/features/extrude/`);
  await expect(page.getByRole('heading', { name: 'Extrude', exact: true })).toBeVisible();
  // The page's own sidebar entry is the marked one (the Tools section has an Extrude too).
  await expect(page.locator('nav[aria-label="Docs"] a[aria-current="page"]')).toHaveText('Extrude');

  // The inputs table, with the rows the generator wrote from the schemas.
  const table = page.locator('table').first();
  const headers = table.locator('th');
  await expect(headers).toHaveText(['Input', 'Type', 'Required or default', 'What it does']);
  await expect(table.getByRole('cell', { name: 'distance', exact: true })).toBeVisible();
  await expect(table).toContainText('string | number | ParameterHandle');
  await expect(table).toContainText('default one-side');

  // The face roles, and an example call with the code in it.
  await expect(page.getByRole('cell', { name: 'cap:end' })).toBeVisible();
  await expect(page.locator('pre code')).toContainText(
    "d.extrude({ profiles: profile, distance: '10 mm' });",
  );
  // A link between pages is a page, not a Markdown file.
  await page.getByRole('main').getByRole('link', { name: 'Sketches', exact: true }).click();
  await expect(page).toHaveURL(`${host.url}/docs/api/sketch/`);
  await expect(page.getByRole('heading', { name: 'Sketches', exact: true })).toBeVisible();

  expect(policy.errors).toEqual([]);
  expect(await policy.violations()).toEqual([]);
});

test('the examples page lists the three levels, every example and its picture', async ({
  page,
}) => {
  const policy = await watchPolicy(page);
  const examples = JSON.parse(readFileSync(resolve('fixtures/examples/examples.json'), 'utf8')) as {
    id: string;
  }[];

  await page.goto(`${host.url}/docs/examples/`);
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'Examples', exact: true })).toBeVisible();
  for (const level of ['Beginner', 'Intermediate', 'Advanced']) {
    await expect(main.getByRole('heading', { name: level, exact: true })).toBeVisible();
  }
  await expect(main.getByRole('link', { name: 'Open in Extrudo' })).toHaveCount(examples.length);
  for (const { id } of examples) {
    await expect(main.locator(`a[href="${APP_URL}/#/example/${id}"]`)).toHaveCount(1);
  }
  // Every picture came from the build and loaded. They are lazy: scroll each one in first.
  const images = main.locator('img');
  await expect(images).toHaveCount(examples.length);
  for (const image of await images.all()) await image.scrollIntoViewIfNeeded();
  await expect
    .poll(() =>
      page.evaluate(
        'Array.from(document.querySelectorAll("main img")).every((i) => i.complete && i.naturalWidth > 0)',
      ),
    )
    .toBe(true);

  expect(policy.errors).toEqual([]);
  expect(await policy.violations()).toEqual([]);
  expect(await page.evaluate('document.querySelectorAll("script").length')).toBe(0);
});

test('the tool reference is generated into the site and carries its demo clip', async ({
  page,
}) => {
  const policy = await watchPolicy(page);

  // The index lists every tool by tab and group: Extrude is under Solid › Create.
  await page.goto(`${host.url}/docs/tools/`);
  await expect(
    page.getByRole('main').getByRole('heading', { name: 'Tools', exact: true }),
  ).toBeVisible();
  const sidebar = page.getByRole('navigation', { name: 'Docs' });
  await expect(sidebar.getByRole('heading', { name: 'Solid' })).toBeVisible();
  await expect(sidebar.locator('a[href="/docs/tools/extrude/"]')).toHaveText('Extrude');
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'Solid' })).toBeVisible();
  await expect(main.getByRole('link', { name: 'Extrude', exact: true })).toHaveAttribute(
    'href',
    '/docs/tools/extrude/',
  );

  // The page: its shortcut and its demo clip, served from the build.
  await main.getByRole('link', { name: 'Extrude', exact: true }).click();
  await expect(page).toHaveURL(`${host.url}/docs/tools/extrude/`);
  await expect(page.getByRole('heading', { name: 'Extrude', exact: true })).toBeVisible();
  await expect(page.locator('td', { hasText: /^E$/ })).toBeVisible();
  const video = page.locator('video');
  await expect(video).toBeVisible();
  const src = await video.getAttribute('src');
  expect(src).toMatch(/^\/assets\/extrude-[^/]+\.webm$/);
  const clip = await page.request.get(`${host.url}${src}`);
  expect(clip.ok()).toBe(true);

  expect(policy.errors).toEqual([]);
  expect(await policy.violations()).toEqual([]);
  expect(await page.evaluate('document.querySelectorAll("script").length')).toBe(0);
});

// NFR-07, like the landing page's own audit below: the docs are pages of the site, and
// their tables and code blocks are as much content as its cards are. One test per page:
// all fourteen audits in one test took 22-28 s of its 30 s in CI and timed out under load.
for (const path of [
  '/docs/',
  '/docs/tools/',
  '/docs/tools/extrude/',
  '/docs/sketching/',
  '/docs/tools/trim/',
  '/docs/api/',
  '/docs/api/features/extrude/',
]) {
  test(`the docs page ${path} passes an axe audit in both themes`, async ({ page }) => {
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await page.goto(`${host.url}${path}`);
      await expect(page.locator('main h1')).toBeVisible();
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect
        .soft(
          results.violations.map((v) => ({
            theme: colorScheme,
            page: path,
            rule: v.id,
            impact: v.impact,
            help: v.help,
            nodes: v.nodes.map((n) => `${n.target.join(' ')} :: ${n.html.slice(0, 220)}`),
          })),
          `axe violations on ${path} in the ${colorScheme} theme`,
        )
        .toEqual([]);
    }
  });
}

test('an old link to a design goes on to the app with its route', async ({ page }) => {
  await page.route(`${APP_URL}/**`, (route) =>
    route.fulfill({ contentType: 'text/html', body: '<title>App</title><h1>The app</h1>' }),
  );
  await page.goto(`${host.url}/#/p/0b8a7f1e-1111-4222-8333-944455556666`);
  await expect(page).toHaveURL(`${APP_URL}/#/p/0b8a7f1e-1111-4222-8333-944455556666`);
});

test("the old app's home route stays on the landing page", async ({ page }) => {
  await page.goto(`${host.url}/#/`);
  await expect(heading(page)).toBeVisible();
  expect(new URL(page.url()).hash).toBe('');
});

test("a returning visitor's app service worker retires itself and the landing page shows", async ({
  page,
}) => {
  // Before the move: the app at this address, its worker installed and in control.
  host.serve(APP);
  await page.goto(`${host.url}/`);
  await expect(page.getByRole('heading', { name: 'Your designs' })).toBeVisible();
  await page.evaluate('navigator.serviceWorker.ready.then(() => true)');
  await expect.poll(() => page.evaluate('!!navigator.serviceWorker.controller')).toBe(true);

  // The move: the address now serves the landing page. The next visit is still answered
  // by the old worker from its cache and finds the new sw.js. That one takes over, cleans
  // up and reloads the page; or, when Chrome holds it back behind the open tab, the old
  // app offers "A new version of Extrudo is ready" and its Reload sends SKIP_WAITING.
  host.serve(SITE);
  await page.reload();
  const landed = await heading(page)
    .waitFor({ timeout: 8_000 })
    .then(() => true)
    .catch(() => false);
  if (!landed) {
    await page.getByRole('button', { name: 'Reload', exact: true }).click();
  }
  await expect(heading(page)).toBeVisible({ timeout: 15_000 });
  await expect
    .poll(() => page.evaluate('navigator.serviceWorker.getRegistrations().then((r) => r.length)'))
    .toBe(0);
  await expect.poll(() => page.evaluate('caches.keys().then((k) => k.length)')).toBe(0);
  // And it stays the landing page.
  await page.reload();
  await expect(heading(page)).toBeVisible();
});

/** WCAG 2.1's contrast ratio of two colours (`rgb()` or hex, 1 to 21). */
function contrast(a: string, b: string): number {
  const channels = (colour: string): [number, number, number] => {
    const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(colour.trim())?.[1];
    if (hex) {
      const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex;
      return [0, 2, 4].map((i) => Number.parseInt(full.slice(i, i + 2), 16)) as [
        number,
        number,
        number,
      ];
    }
    const numbers = colour.match(/[\d.]+/g);
    if (!numbers || numbers.length < 3) throw new Error(`Cannot read the colour "${colour}"`);
    return numbers.slice(0, 3).map(Number) as [number, number, number];
  };
  const luminance = (colour: string) => {
    const [r, g, bl] = channels(colour).map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const l1 = luminance(a);
  const l2 = luminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

/** A piece of text on the page: its colour, whether WCAG counts it as large, its line boxes. */
interface TextBox {
  text: string;
  colour: string;
  large: boolean;
  /** The element's own and its ancestors' `opacity`, multiplied; below 1 the colour isn't real. */
  opacity: number;
  rects: { x: number; y: number; w: number; h: number }[];
}

// Every visible text node of the page, with its line boxes in page coordinates. Text
// off the page (the skip link until it has focus) is left out.
const TEXT_BOXES = `(() => {
  const out = [];
  const width = document.documentElement.scrollWidth;
  const height = document.documentElement.scrollHeight;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = (node.textContent || '').trim().replace(/\\s+/g, ' ');
    const element = node.parentElement;
    if (!text || !element || element.closest('script, style, noscript')) continue;
    // Text for screen readers only (the walkthrough's list, the matrix's "Yes:") is
    // clipped to nothing: it paints no glyph, so whatever lies at its box is no background.
    if (element.closest('.sr-only')) continue;
    const style = getComputedStyle(element);
    if (style.visibility !== 'visible') continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const rects = Array.from(range.getClientRects())
      .map((r) => ({ x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height }))
      .filter((r) => r.w >= 2 && r.h >= 2 && r.x >= 0 && r.y >= 0 &&
        r.x + r.w <= width && r.y + r.h <= height);
    if (rects.length === 0) continue;
    const size = parseFloat(style.fontSize);
    const bold = Number(style.fontWeight) >= 700;
    // The real colour of a text node is its inherited colour times every
    // ancestor's opacity; the measurement below reads pixels, so it can't see it.
    let opacity = 1;
    for (let e = element; e; e = e.parentElement) {
      const o = parseFloat(getComputedStyle(e).opacity);
      if (Number.isFinite(o)) opacity *= o;
      if (opacity === 0) break;
    }
    // SVG text (the toy's labels) is painted with fill, not color.
    const colour = element instanceof SVGElement ? style.fill : style.color;
    out.push({ text: text.slice(0, 48), colour, rects,
      opacity,
      large: size >= 24 || (bold && size >= 18.66) });
  }
  return out;
})()`;

// Makes every glyph transparent, so a screenshot shows only what is painted behind the
// text. Through the CSSOM, which the site's content policy allows (an injected <style>
// would not be).
const HIDE_TEXT = `(() => {
  // The headline's dashed underline hangs below "Parametric CAD" into the box of the
  // next line's text (it never touches a glyph there), so it is left out of the picture.
  document.styleSheets[0].insertRule('.hl-sketch::before, .hl-sketch::after { display: none !important }');
  for (const element of document.querySelectorAll('*')) {
    element.style.setProperty('color', 'transparent', 'important');
    element.style.setProperty('-webkit-text-fill-color', 'transparent', 'important');
    element.style.setProperty('text-shadow', 'none', 'important');
    if (element instanceof SVGTextElement) element.style.setProperty('fill', 'transparent', 'important');
  }
})()`;

/**
 * The light and dark end of what is painted behind each text box, read from a PNG of the
 * page in a blank page of its own (no content policy there), so the worst background for a
 * light text and for a dark one are both known. Each box is read 2 px inside its edges,
 * and its ends are the 2nd and 98th percentile of the pixels' luminance rather than the
 * extremes: a code chip's border can land on the first row of its text's box (sub-pixel
 * layout), and the pixels at a box's edge are no glyph's background.
 */
function backgroundRange(png: Buffer, boxes: TextBox[]): string {
  return `(async () => {
    const image = new Image();
    image.src = 'data:image/png;base64,${png.toString('base64')}';
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(image, 0, 0);
    const luminance = (r, g, b) => [r, g, b]
      .map((v) => v / 255)
      .map((s) => (s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4))
      .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
    return ${JSON.stringify(boxes)}.map((box) => {
      const pixels = [];
      for (const r of box.rects) {
        const x = Math.ceil(r.x) + 2;
        const y = Math.ceil(r.y) + 2;
        const w = Math.max(1, Math.floor(r.w) - 5);
        const h = Math.max(1, Math.floor(r.h) - 5);
        const data = context.getImageData(x, y, w, h).data;
        for (let i = 0; i < data.length; i += 4) {
          pixels.push([luminance(data[i], data[i + 1], data[i + 2]), data[i], data[i + 1], data[i + 2]]);
        }
      }
      pixels.sort((a, b) => a[0] - b[0]);
      const at = (q) => {
        const p = pixels[Math.min(pixels.length - 1, Math.floor(q * pixels.length))];
        return 'rgb(' + p[1] + ', ' + p[2] + ', ' + p[3] + ')';
      };
      return { light: at(0.98), dark: at(0.02) };
    });
  })()`;
}

test('every text on the landing, features and download pages meets WCAG AA contrast against what is painted behind it', async ({
  page,
}) => {
  // axe reports text over the body's gradient (`--x-glow`) as *incomplete* instead of
  // judging it (see the audit below), and that is where the hero and the nav sit. So
  // this measures the real pixels: every glyph made transparent, a screenshot, and each
  // text's own colour against the lightest and the darkest pixel behind its line boxes.
  // AA is 4.5:1, or 3:1 for large text (24 px, or 18.66 px bold). The page is dark
  // under both system themes (ADR-0057 amendment, 2026-10-05), and both are measured.
  test.setTimeout(240_000);
  const failures: {
    path: string;
    scheme: string;
    width: number;
    text: string;
    ratio: number;
    need: number;
    opacity?: number;
  }[] = [];
  for (const path of ['/', '/features/', '/download/']) {
    for (const colorScheme of ['dark', 'light'] as const) {
      for (const viewport of [
        { width: 1280, height: 860 },
        { width: 375, height: 812 },
      ]) {
        await page.setViewportSize(viewport);
        await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
        await page.goto(`${host.url}${path}`);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        await page.evaluate('document.fonts.ready.then(() => true)');
        // The FAQ's answers are measured too.
        await page.evaluate(
          "document.querySelectorAll('details').forEach((details) => { details.open = true; })",
        );
        const boxes = (await page.evaluate(TEXT_BOXES)) as TextBox[];
        expect(boxes.length).toBeGreaterThan(20);
        await page.evaluate(HIDE_TEXT);
        const png = await page.screenshot({ fullPage: true, animations: 'disabled' });
        const blank = await page.context().newPage();
        const ranges = (await blank.evaluate(backgroundRange(png, boxes))) as {
          light: string;
          dark: string;
        }[];
        await blank.close();
        boxes.forEach((box, i) => {
          // The measurement reads the computed colour, which ignores opacity: a
          // translucent text node can look fine here and be far under AA on screen.
          if (box.opacity < 1) {
            failures.push({
              path,
              scheme: colorScheme,
              width: viewport.width,
              text: box.text,
              ratio: box.opacity,
              need: 1,
              opacity: box.opacity,
            });
            return;
          }
          const range = ranges[i];
          if (!range) return;
          const ratio = Math.min(
            contrast(box.colour, range.light),
            contrast(box.colour, range.dark),
          );
          const need = box.large ? 3 : 4.5;
          if (ratio < need) {
            failures.push({
              path,
              scheme: colorScheme,
              width: viewport.width,
              text: box.text,
              ratio: Number(ratio.toFixed(2)),
              need,
            });
          }
        });
      }
    }
  }
  expect(failures, 'text under WCAG AA contrast against its painted background').toEqual([]);
});

// NFR-07, like e2e/a11y.spec.ts for the app: WCAG 2.1 A and AA. The page is dark
// whatever the system theme (ADR-0057 amendment, 2026-10-05); both schemes are
// emulated to prove it.
// This is a net for the rules axe can judge; it deliberately does **not** judge text
// over the body's gradient (`--x-glow`), which it reports as *incomplete* instead of
// passing or failing, so the measurement of every text against its painted
// background above covers contrast.
// One test per page, as the docs audit above.
for (const path of ['/', '/features/', '/download/']) {
  test(`the site page ${path} passes an axe audit under both system themes`, async ({ page }) => {
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await page.goto(`${host.url}${path}`);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await page.evaluate(
        "document.querySelectorAll('details').forEach((details) => { details.open = true; })",
      );
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect
        .soft(
          results.violations.map((v) => ({
            path,
            theme: colorScheme,
            rule: v.id,
            impact: v.impact,
            help: v.help,
            nodes: v.nodes.map((n) => `${n.target.join(' ')} :: ${n.html.slice(0, 220)}`),
          })),
          `axe violations on ${path} in the ${colorScheme} theme`,
        )
        .toEqual([]);
    }
  });
}
