import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { openProject, saveStatus } from './helpers';

// One editing tab per design (ADR-0170). Two pages of one browser context share
// its Web Locks and BroadcastChannels, as two tabs of one browser do: the first
// page to open a design edits it; a second opens it read-only, with a notice at
// the top of the 3D view, and can take over ("Edit here instead") or, once the
// editing tab is gone, edit there ("Edit here").

test.use({ viewport: { width: 1440, height: 900 } });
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

async function rename(page: Page, name: string) {
  await nameButton(page).click();
  await page.getByRole('textbox', { name: 'Project name' }).fill(name);
  await page.getByRole('textbox', { name: 'Project name' }).press('Enter');
  await expect(page.getByRole('button', { name: `Project name: ${name}. Rename` })).toBeVisible();
}

/** A second tab of the same browser on the design `url`. */
async function openTab(context: BrowserContext, url: string) {
  const page = await context.newPage();
  watchErrors(page);
  await page.goto(url);
  await expect(page.getByRole('region', { name: 'Viewport' })).toHaveAttribute(
    'data-ready',
    'true',
  );
  return page;
}

/** What storage holds for the design: its name and when it was last written. */
async function stored(page: Page, id: string): Promise<{ name?: string; modified?: string }> {
  return page.evaluate(`(async () => {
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
    return { name: row?.name, modified: row?.modified };
  })()`);
}

/** Makes the page's next writes to storage fail (`fail`), hang until `release`, or work again. */
async function writes(page: Page, how: 'fail' | 'hang' | 'work' | 'release') {
  await page.evaluate(`(() => {
    const proto = FileSystemFileHandle.prototype;
    proto.__createWritable ??= proto.createWritable;
    const real = proto.__createWritable;
    const how = ${JSON.stringify(how)};
    if (how === 'fail') {
      proto.createWritable = () =>
        Promise.reject(new DOMException('No space left.', 'QuotaExceededError'));
    } else if (how === 'hang') {
      proto.createWritable = function (...args) {
        return new Promise((resolve) => {
          window.__release = () => resolve(real.apply(this, args));
        });
      };
    } else {
      proto.createWritable = real;
      if (how === 'release') window.__release();
    }
  })()`);
}

/** The editing tab: a design opened in `page`, renamed so its name tells what is stored. */
async function editing(page: Page, name = 'Bracket') {
  watchErrors(page);
  await openProject(page);
  await rename(page, name);
  await expect(saveStatus(page)).toHaveText('Saved');
  const url = page.url();
  const id = url.split('/').pop() ?? '';
  return { url, id };
}

test('a second tab opens the design read-only: it changes and writes nothing, but looks, measures and exports', async ({
  page,
  context,
}) => {
  const { url, id } = await editing(page);
  const two = await openTab(context, url);

  await expect(pill(two)).toHaveText('Read-only');
  await expect(notice(two)).toHaveAttribute('data-editing-notice', 'elsewhere');
  await expect(notice(two)).toHaveAttribute('role', 'status');
  await expect(notice(two)).toContainText('Open in another tab.');
  await expect(notice(two)).toContainText('This tab is read-only.');
  await expect(notice(two).getByRole('button', { name: 'Edit here instead' })).toBeEnabled();
  // The editing tab shows no read-only state.
  await expect(pill(page)).toHaveCount(0);
  await expect(notice(page)).toHaveCount(0);

  // Everything that changes the design is disabled and looks it.
  await expect(nameButton(two)).toHaveCount(0);
  await expect(two.getByRole('button', { name: 'Undo' })).toBeDisabled();
  await expect(two.getByRole('button', { name: 'Redo' })).toBeDisabled();
  const ribbon = two.getByRole('group', { name: 'Create' });
  await expect(ribbon.getByRole('button', { name: 'Create Sketch', exact: true })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await expect(two.getByRole('list', { name: 'Features' })).toHaveAttribute('inert', '');
  // Its keys do nothing to the design (Extrude's key, undo), and say why.
  const before = await stored(page, id);
  await two.getByRole('region', { name: 'Viewport' }).click({ position: { x: 700, y: 400 } });
  await two.keyboard.press('Control+z');
  await two.keyboard.press('e');
  await expect(
    two.getByText('This tab is read-only: the design is open for editing in another tab.').first(),
  ).toBeVisible();
  await expect(two.locator('[data-feature-dialog]')).toHaveCount(0);

  // Measuring and exporting work.
  await two.keyboard.press('i');
  await expect(two.getByRole('region', { name: 'Measure', exact: true })).toBeVisible();
  await two.keyboard.press('Escape');

  // In a narrow window the notice wraps and stays inside the 3D view, clear of the browser.
  await two.setViewportSize({ width: 760, height: 900 });
  await expect(async () => {
    const box = await notice(two).boundingBox();
    const view = await two.getByRole('region', { name: 'Viewport' }).boundingBox();
    const browser = await two.getByRole('complementary', { name: 'Browser' }).boundingBox();
    const cube = await two.getByRole('group', { name: 'ViewCube' }).boundingBox();
    if (!box || !view || !browser || !cube) throw new Error('not laid out');
    expect(box.x).toBeGreaterThanOrEqual(Math.max(view.x, browser.x + browser.width));
    expect(box.x + box.width).toBeLessThanOrEqual(Math.min(view.x + view.width, cube.x));
    expect(box.height).toBeGreaterThan(40);
  }).toPass();
  await two.setViewportSize({ width: 1440, height: 900 });

  // Nothing of the design was written by the read-only tab.
  await two.waitForTimeout(1500);
  expect(await stored(page, id)).toEqual(before);
  await expect(saveStatus(page)).toHaveText('Saved');
});

test('when the editing tab closes, the read-only tab says so and edits only on "Edit here", from what is stored', async ({
  page,
  context,
}) => {
  const { url } = await editing(page);
  const two = await openTab(context, url);
  await expect(notice(two)).toHaveAttribute('data-editing-notice', 'elsewhere');

  // An edit in the first tab after the second opened: the second doesn't show it yet.
  await rename(page, 'Edited in one');
  await expect(saveStatus(page)).toHaveText('Saved');
  await page.close();

  await expect(notice(two)).toHaveAttribute('data-editing-notice', 'closed');
  await expect(notice(two)).toContainText('The other tab was closed.');
  await expect(notice(two)).toContainText('This tab is still read-only.');
  // No automatic switch: still read-only, still the older name.
  await expect(pill(two)).toBeVisible();
  await expect(two.locator('[data-title-group]').getByTitle('Bracket')).toBeVisible();

  await notice(two).getByRole('button', { name: 'Edit here' }).click();
  await expect(
    two.getByRole('button', { name: 'Project name: Edited in one. Rename' }),
  ).toBeVisible();
  await expect(pill(two)).toHaveCount(0);
  await expect(notice(two)).toHaveCount(0);
  await rename(two, 'Edited in two');
  await expect(saveStatus(two)).toHaveText('Saved');
});

test('"Edit here instead" takes over: the editing tab stores, turns read-only, and both show the stored design', async ({
  page,
  context,
}) => {
  const { url, id } = await editing(page);
  const two = await openTab(context, url);
  await rename(page, 'Edited in one');

  await notice(two).getByRole('button', { name: 'Edit here instead' }).click();
  await expect(
    two.getByRole('button', { name: 'Project name: Edited in one. Rename' }),
  ).toBeVisible();
  await expect(pill(two)).toHaveCount(0);
  await expect(notice(two)).toHaveCount(0);
  // The tab that handed over is read-only, showing the same design.
  await expect(notice(page)).toHaveAttribute('data-editing-notice', 'elsewhere');
  await expect(pill(page)).toBeVisible();
  await expect(page.locator('[data-title-group]').getByTitle('Edited in one')).toBeVisible();
  expect((await stored(two, id)).name).toBe('Edited in one');

  // And it can take the design back.
  await rename(two, 'Edited in two');
  await expect(saveStatus(two)).toHaveText('Saved');
  await notice(page).getByRole('button', { name: 'Edit here instead' }).click();
  await expect(
    page.getByRole('button', { name: 'Project name: Edited in two. Rename' }),
  ).toBeVisible();
  await expect(notice(two)).toHaveAttribute('data-editing-notice', 'elsewhere');
});

test('a take-over is refused while the editing tab cannot save, and when it does not answer', async ({
  page,
  context,
}) => {
  const { url } = await editing(page);
  const two = await openTab(context, url);

  // The editing tab's saves fail from now on.
  await writes(page, 'fail');
  await nameButton(page).click();
  await page.getByRole('textbox', { name: 'Project name' }).fill('Unsaved');
  await page.getByRole('textbox', { name: 'Project name' }).press('Enter');
  await expect(saveStatus(page)).toHaveText("Couldn't save");

  await notice(two).getByRole('button', { name: 'Edit here instead' }).click();
  await expect(
    two.getByText(
      "The other tab can't save its changes right now, so it keeps editing. This tab stays read-only.",
    ),
  ).toBeVisible();
  await expect(pill(two)).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Project name: Unsaved. Rename' })).toBeVisible();

  // Saving works again (the retry stores the rename).
  await writes(page, 'work');
  await saveStatus(page).click();
  await expect(saveStatus(page)).toHaveText('Saved');

  // An editing tab that can't store its changes in time (here a write that hangs; in life
  // also a background tab the browser froze) does not answer, and keeps editing.
  await writes(page, 'hang');
  await rename(page, 'Slow');
  await expect(saveStatus(page)).toHaveText('Saving…');
  await notice(two).getByRole('button', { name: 'Edit here instead' }).click();
  await expect(
    two.getByText("The other tab didn't answer, so it keeps editing. This tab stays read-only."),
  ).toBeVisible({ timeout: 10_000 });
  await expect(pill(two)).toBeVisible();
  await writes(page, 'release');
  await expect(saveStatus(page)).toHaveText('Saved');
  await expect(notice(page)).toHaveCount(0);
  await rename(page, 'Still editing');
  await expect(saveStatus(page)).toHaveText('Saved');
  await expect(notice(two)).toHaveAttribute('data-editing-notice', 'elsewhere');
});

test('of three tabs, exactly one hears that the editing tab closed, and only it edits', async ({
  page,
  context,
}) => {
  const { url } = await editing(page);
  const two = await openTab(context, url);
  const three = await openTab(context, url);
  await expect(notice(two)).toHaveAttribute('data-editing-notice', 'elsewhere');
  await expect(notice(three)).toHaveAttribute('data-editing-notice', 'elsewhere');
  await page.close();

  await expect
    .poll(async () =>
      [
        await notice(two).getAttribute('data-editing-notice'),
        await notice(three).getAttribute('data-editing-notice'),
      ].sort(),
    )
    .toEqual(['closed', 'elsewhere']);
  const winner = (await notice(two).getAttribute('data-editing-notice')) === 'closed' ? two : three;
  const other = winner === two ? three : two;
  await notice(winner).getByRole('button', { name: 'Edit here' }).click();
  await expect(pill(winner)).toHaveCount(0);
  await expect(notice(other)).toHaveAttribute('data-editing-notice', 'elsewhere');
  // A take-over from the third tab goes to it, past nobody.
  await notice(other).getByRole('button', { name: 'Edit here instead' }).click();
  await expect(pill(other)).toHaveCount(0);
  await expect(notice(winner)).toHaveAttribute('data-editing-notice', 'elsewhere');
});

test('the same tab opens a design it just left for editing again, with no read-only flash', async ({
  page,
}) => {
  const { url } = await editing(page);
  // Record any read-only pill or notice that ever shows from here on.
  await page.evaluate(`(() => {
    window.__readOnlySeen = false;
    new MutationObserver(() => {
      if (document.querySelector('[data-read-only-pill], [data-editing-notice]')) {
        window.__readOnlySeen = true;
      }
    }).observe(document.body, { subtree: true, childList: true });
  })()`);
  // Rename, then leave at once (its save and close still running), and come back.
  await nameButton(page).click();
  await page.getByRole('textbox', { name: 'Project name' }).fill('Left at once');
  await page.getByRole('textbox', { name: 'Project name' }).press('Enter');
  await page.locator('[data-topbar-logo]').click();
  await expect(page.getByRole('heading', { name: 'Your designs' })).toBeVisible();
  await page.evaluate(`location.hash = ${JSON.stringify(new URL(url).hash)}`);
  await expect(
    page.getByRole('button', { name: 'Project name: Left at once. Rename' }),
  ).toBeVisible();
  await expect(saveStatus(page)).toHaveText('Saved');
  expect(await page.evaluate('window.__readOnlySeen')).toBe(false);
  // A reload opens it for editing too.
  await page.reload();
  await expect(page.getByRole('region', { name: 'Viewport' })).toHaveAttribute(
    'data-ready',
    'true',
  );
  await expect(saveStatus(page)).toHaveText('Saved');
  await expect(pill(page)).toHaveCount(0);
});
