import { expect, type Page, test } from '@playwright/test';
import { openProject, saveStatus } from './helpers';

// One editing tab per design (ADR-0170 rule 10), with the back/forward cache on. Playwright
// launches Chromium with `--disable-back-forward-cache`; this spec drops the flag, so it has a
// worker (and file) of its own. A page in the cache keeps the Web Locks it holds, and a tab that
// was already waiting never gets one while the page sits there: the app lets go on the way in.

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

const notice = (page: Page) => page.locator('[data-editing-notice]');
const pill = (page: Page) => page.locator('[data-read-only-pill]');
const nameButton = (page: Page) => page.getByRole('button', { name: /^Project name: / });
const viewReady = (page: Page) =>
  expect(page.getByRole('region', { name: 'Viewport' })).toHaveAttribute('data-ready', 'true');

test('an editing tab that goes into the cache lets the waiting tab in, and edits again when it comes back', async ({
  page,
  context,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  // Chromium keeps a page that listens on WebHID (the 3D mouse) out of the cache: without it,
  // as in a browser with no WebHID, the page is cached.
  await page.addInitScript(`Object.defineProperty(Navigator.prototype, 'hid', { get: () => undefined });
    addEventListener('pageshow', (event) => {
      if (event.persisted) sessionStorage.setItem('restored', 'yes');
    })`);
  await openProject(page);
  await expect(saveStatus(page)).toHaveText('Saved');
  const url = page.url();
  const two = await context.newPage();
  two.on('pageerror', (err) => errors.push(err.message));
  await two.goto(url);
  await viewReady(two);
  await expect(notice(two)).toHaveAttribute('data-editing-notice', 'elsewhere');

  // Away to another page of the site: the editing page goes into the cache, and lets go.
  await page.goto(new URL('favicon.svg', url).href);
  await expect(notice(two)).toHaveAttribute('data-editing-notice', 'closed');

  // Back: it came from the cache, reloads, and takes the design back from the waiting tab.
  await page.goBack({ waitUntil: 'commit' });
  await viewReady(page);
  expect(await page.evaluate("sessionStorage.getItem('restored')")).toBe('yes');
  await expect(nameButton(page)).toBeVisible();
  await expect(pill(page)).toHaveCount(0);
  await expect(notice(two)).toHaveAttribute('data-editing-notice', 'elsewhere');
  expect(errors).toEqual([]);
});
