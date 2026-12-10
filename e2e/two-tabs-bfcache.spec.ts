import { expect, type Page, test } from '@playwright/test';
import { readArchive } from '../packages/storage/src/archive';
import { fileAction, folderStub, openProject, saveStatus, writes } from './helpers';

// One editing tab per design (ADR-0170 rule 10), with the back/forward cache on. Playwright
// launches Chromium with `--disable-back-forward-cache`; this spec drops the flag, so it has a
// worker (and file) of its own. A page in the cache keeps the Web Locks it holds, and a tab that
// was already waiting never gets one while the page sits there: the app lets go on the way in,
// its rescue copies first, and from then on writes nothing; it reloads whenever it comes back.

const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH;
test.use({
  viewport: { width: 1440, height: 900 },
  // Playwright's default headless shell never puts a page in the cache: the full build does.
  ...(executablePath ? {} : { channel: 'chromium' }),
  launchOptions: {
    ...(executablePath ? { executablePath } : {}),
    ignoreDefaultArgs: ['--disable-back-forward-cache'],
  },
});
test.describe.configure({ timeout: 90_000 });

let errors: string[] = [];
test.beforeEach(() => {
  errors = [];
});
test.afterEach(() => {
  expect(errors).toEqual([]);
});

const watchErrors = (page: Page) => page.on('pageerror', (err) => errors.push(err.message));
const notice = (page: Page) => page.locator('[data-editing-notice]');
const pill = (page: Page) => page.locator('[data-read-only-pill]');
const nameButton = (page: Page) => page.getByRole('button', { name: /^Project name: / });
const viewReady = (page: Page) =>
  expect(page.getByRole('region', { name: 'Viewport' })).toHaveAttribute('data-ready', 'true');

/**
 * Chromium keeps a page that listens on WebHID (the 3D mouse) out of the cache: without it, as
 * in a browser with no WebHID, the page is cached. A page restored from the cache fires no
 * `load`: the mark in `sessionStorage` (kept across the reload the app does then) says it was.
 * The page events are noted in order too.
 */
const cacheable = `(() => {
  Object.defineProperty(Navigator.prototype, 'hid', { get: () => undefined });
  const note = (what) =>
    sessionStorage.setItem('events', (sessionStorage.getItem('events') ?? '') + what + ' ');
  addEventListener('pageshow', (event) => {
    if (event.persisted) sessionStorage.setItem('restored', 'yes');
  });
  addEventListener('pagehide', (event) => note('pagehide' + (event.persisted ? '-persisted' : '')));
  document.addEventListener('visibilitychange', () => note('visibility-' + document.visibilityState));
})()`;

const restored = (page: Page) => page.evaluate("sessionStorage.getItem('restored')");

async function rename(page: Page, name: string) {
  await nameButton(page).click();
  await page.getByRole('textbox', { name: 'Project name' }).fill(name);
  await page.getByRole('textbox', { name: 'Project name' }).press('Enter');
  await expect(page.getByRole('button', { name: `Project name: ${name}. Rename` })).toBeVisible();
}

/** What storage holds for the design: its name. */
const storedName = (page: Page, id: string) =>
  page.evaluate(`(async () => {
    const db = await new Promise((resolve, reject) => {
      const open = indexedDB.open('extrudo');
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    const row = await new Promise((resolve, reject) => {
      const get = db.transaction('projects').objectStore('projects').get(${JSON.stringify(id)});
      get.onsuccess = () => resolve(get.result);
      get.onerror = () => reject(get.error);
    });
    db.close();
    return row?.name;
  })()`) as Promise<string | undefined>;

const rescueCopies = (page: Page) =>
  page.evaluate(
    "Object.keys(localStorage).filter((key) => key.startsWith('extrudo.rescue.'))",
  ) as Promise<string[]>;

/** The document name in a linked file, or undefined while it is being written. */
const linkedName = (page: Page, file: string) =>
  page
    .evaluate(`(async () => {
      const root = await navigator.storage.getDirectory();
      const dir = await root.getDirectoryHandle('linked');
      const bytes = new Uint8Array(await (await (await dir.getFileHandle(${JSON.stringify(file)})).getFile()).arrayBuffer());
      let text = '';
      for (const byte of bytes) text += String.fromCharCode(byte);
      return btoa(text);
    })()`)
    .then((base64) => readArchive(new Uint8Array(Buffer.from(base64 as string, 'base64'))).doc.name)
    .catch(() => undefined);

/** Away to another page of the site: the editing page goes into the cache. */
const away = (page: Page, url: string) => page.goto(new URL('favicon.svg', url).href);

test('an editing tab that goes into the cache lets the waiting tab in, and edits again when it comes back', async ({
  page,
  context,
}) => {
  watchErrors(page);
  await page.addInitScript(cacheable);
  await openProject(page);
  await expect(saveStatus(page)).toHaveText('Saved');
  const url = page.url();
  const two = await context.newPage();
  watchErrors(two);
  await two.goto(url);
  await viewReady(two);
  await expect(notice(two)).toHaveAttribute('data-editing-notice', 'elsewhere');

  await away(page, url);
  await expect(notice(two)).toHaveAttribute('data-editing-notice', 'closed');

  // Back: it came from the cache, reloads, and takes the design back from the waiting tab.
  await page.goBack({ waitUntil: 'commit' });
  await viewReady(page);
  expect(await restored(page)).toBe('yes');
  await expect(nameButton(page)).toBeVisible();
  await expect(pill(page)).toHaveCount(0);
  await expect(notice(two)).toHaveAttribute('data-editing-notice', 'elsewhere');
  // Chromium: on the way into the cache `pagehide` comes first, then `visibilitychange`.
  expect(await page.evaluate("sessionStorage.getItem('events')")).toMatch(
    /^pagehide-persisted visibility-hidden visibility-visible /,
  );
});

test('an edit not yet saved when the page goes into the cache is in its rescue copy, and the page writes nothing after', async ({
  page,
  context,
}) => {
  watchErrors(page);
  await page.addInitScript(cacheable);
  await openProject(page);
  await rename(page, 'Bracket');
  await expect(saveStatus(page)).toHaveText('Saved');
  const url = page.url();
  const id = url.split('/').pop() ?? '';
  const two = await context.newPage();
  watchErrors(two);
  await two.goto(url);
  await viewReady(two);
  await expect(notice(two)).toHaveAttribute('data-editing-notice', 'elsewhere');

  // An edit, and away inside the autosave delay: not stored yet.
  await rename(page, 'Unsaved');
  await away(page, url);
  await expect(notice(two)).toHaveAttribute('data-editing-notice', 'closed');
  // Nothing more of the page landed, and its copy is there. (This holds with or without the
  // skipped save on leaving: a save started then freezes before it lands.)
  expect(await storedName(two, id)).toBe('Bracket');
  expect(await rescueCopies(two)).toEqual([`extrudo.rescue.${id}`]);

  await notice(two).getByRole('button', { name: 'Edit here' }).click();
  await expect(two.getByRole('button', { name: 'Project name: Unsaved. Rename' })).toBeVisible();
  expect(await storedName(two, id)).toBe('Unsaved');

  // Back from the cache: it reloads, read-only beside the tab that edits now. Restored from the
  // cache is what shows the save on leaving did not start: one that had started would hold the
  // store's entry lock, frozen, and Chrome evicts the page when the other tab's save asks for it.
  await page.goBack({ waitUntil: 'commit' });
  await viewReady(page);
  expect(await restored(page)).toBe('yes');
  await expect(notice(page)).toHaveAttribute('data-editing-notice', 'elsewhere');
  await expect(page.locator('[data-title-group]').getByTitle('Unsaved')).toBeVisible();
});

test('a write in flight when the page went into the cache never lands over what another tab stored meanwhile', async ({
  page,
  context,
}) => {
  watchErrors(page);
  await page.addInitScript(cacheable);
  await page.addInitScript(folderStub);
  await page.goto('./');
  const section = page.getByRole('region', { name: 'Linked folder' });
  await section.getByRole('button', { name: 'Link a folder…' }).click();
  await expect(section).toHaveAttribute('data-linked-folder', 'ready');
  await page.getByRole('button', { name: 'New design' }).click();
  await viewReady(page);
  await rename(page, 'Clip');
  await expect(saveStatus(page)).toHaveText('Saved');
  await fileAction(page, 'Save to Linked Folder');
  await expect.poll(() => linkedName(page, 'Clip.extrudo')).toBe('Clip');
  const url = page.url();
  const id = url.split('/').pop() ?? '';
  const two = await context.newPage();
  watchErrors(two);
  await two.addInitScript(folderStub);
  await two.goto(url);
  await viewReady(two);
  await expect(notice(two)).toHaveAttribute('data-editing-notice', 'elsewhere');

  // The editing tab's write of the linked file hangs (in life: the page is frozen half-way).
  await writes(page, 'hang', 'Clip.extrudo');
  await rename(page, 'Stale');
  await expect(saveStatus(page)).toHaveText('Saved');
  // The first write after a quiet time is at once, the next after the throttle (`LINK_THROTTLE_MS`).
  await expect.poll(() => page.evaluate('window.__hung === true'), { timeout: 15_000 }).toBe(true);
  // When the page comes back, the write goes on; and its reload is slow, so it would land.
  await page.evaluate(
    "addEventListener('pageshow', (event) => { if (event.persisted) window.__release(); })",
  );
  await away(page, url);
  await expect(notice(two)).toHaveAttribute('data-editing-notice', 'closed');

  // The other tab edits and stores a newer design, its linked file included.
  await notice(two).getByRole('button', { name: 'Edit here' }).click();
  await expect(two.getByRole('button', { name: 'Project name: Stale. Rename' })).toBeVisible();
  await rename(two, 'Newer');
  await expect(saveStatus(two)).toHaveText('Saved');
  await expect.poll(() => linkedName(two, 'Clip.extrudo')).toBe('Newer');

  await page.route(
    (target) => target.pathname === new URL(url).pathname,
    async (route) => {
      if (route.request().isNavigationRequest()) await new Promise((r) => setTimeout(r, 1500));
      await route.continue();
    },
  );
  await page.goBack({ waitUntil: 'commit' });
  await viewReady(page);
  expect(await restored(page)).toBe('yes');
  // The write it had on its way stopped: the file and storage keep the newer design.
  expect(await linkedName(two, 'Clip.extrudo')).toBe('Newer');
  expect(await storedName(two, id)).toBe('Newer');
  await expect(notice(page)).toHaveAttribute('data-editing-notice', 'elsewhere');
  await expect(page.locator('[data-title-group]').getByTitle('Newer')).toBeVisible();
});
