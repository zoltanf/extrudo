import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { fileAction, folderStub, openProject, saveStatus, writes } from './helpers';

// One editing tab per design (ADR-0170). Two pages of one browser context share
// its Web Locks and BroadcastChannels, as two tabs of one browser do: the first
// page to open a design edits it; a second opens it read-only, with a notice at
// the top of the 3D view, and can take over ("Edit here instead") or, once the
// editing tab is gone, edit there ("Edit here").

test.use({ viewport: { width: 1440, height: 900 } });
test.describe.configure({ timeout: 90_000 });

const READ_ONLY = 'This tab is read-only: the design is open for editing in another tab.';
/**
 * A take-over waits 2.5 s for its answer rather than 3 (the app's test hook may only shorten
 * it): what the editing tab does before it answers (a flush, a store) has room on a busy runner.
 */
const ANSWER_MS = 2500;
const ANSWER_SOONER = `window.__extrudoTakeOverMs = ${ANSWER_MS}`;
/** The tab's "handing over" messages arrive this much later than they are sent, past its answer bound. */
const LATE_HAND_OVER = `(() => {
  const own = Object.getOwnPropertyDescriptor(BroadcastChannel.prototype, 'onmessage');
  Object.defineProperty(BroadcastChannel.prototype, 'onmessage', {
    configurable: true,
    get() { return own.get.call(this); },
    set(listener) {
      own.set.call(this, (event) => {
        if (event.data?.type === 'handing-over') setTimeout(() => listener.call(this, event), ${ANSWER_MS + 1500});
        else listener.call(this, event);
      });
    },
  });
})()`;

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

async function rename(page: Page, name: string) {
  await nameButton(page).click();
  await page.getByRole('textbox', { name: 'Project name' }).fill(name);
  await page.getByRole('textbox', { name: 'Project name' }).press('Enter');
  await expect(page.getByRole('button', { name: `Project name: ${name}. Rename` })).toBeVisible();
}

/**
 * Records, from the page's first script on, every write it makes to storage:
 * OPFS files (a design's document, versions, thumbnail, model cache and
 * attachments are all files), removals, IndexedDB rows of the projects and
 * files stores, and rescue copies.
 */
const writeRecorder = `(() => {
  const writes = (window.__writes = []);
  const wrap = (proto, name, note) => {
    const real = proto[name];
    proto[name] = function (...args) {
      const what = note(this, args);
      if (what) writes.push(what);
      return real.apply(this, args);
    };
  };
  wrap(FileSystemFileHandle.prototype, 'createWritable', (h) => 'write ' + h.name);
  wrap(FileSystemDirectoryHandle.prototype, 'removeEntry', (_h, [name]) => 'remove ' + name);
  for (const method of ['put', 'add', 'delete', 'clear']) {
    wrap(IDBObjectStore.prototype, method, (s) =>
      s.name === 'projects' || s.name === 'files' ? 'idb ' + s.name + ' ' + method : undefined,
    );
  }
  for (const method of ['setItem', 'removeItem']) {
    wrap(Storage.prototype, method, (_s, [key]) =>
      String(key).startsWith('extrudo.rescue.') ? method + ' ' + key : undefined,
    );
  }
})()`;

/** A second tab of the same browser on the design `url`. */
async function openTab(context: BrowserContext, url: string, scripts: string[] = []) {
  const page = await context.newPage();
  watchErrors(page);
  for (const script of scripts) await page.addInitScript(script);
  await page.goto(url);
  await viewReady(page);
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

/** The rescue copies in the browser's storage (shared by its tabs). */
const rescueCopies = (page: Page) =>
  page.evaluate(
    "Object.keys(localStorage).filter((key) => key.startsWith('extrudo.rescue.'))",
  ) as Promise<string[]>;

/** Makes the page's reads of stored files fail (`fail`) or work again. */
async function reads(page: Page, how: 'fail' | 'work') {
  await page.evaluate(`(() => {
    const proto = FileSystemFileHandle.prototype;
    proto.__getFile ??= proto.getFile;
    proto.getFile = ${JSON.stringify(how)} === 'fail'
      ? () => Promise.reject(new DOMException('The disk could not be read.', 'NotReadableError'))
      : proto.__getFile;
  })()`);
}

/** From here on, whether a read-only pill or notice ever shows in the page (also after a reload). */
const flashRecorder = `(() => {
  const watch = () => {
    window.__readOnlySeen = false;
    new MutationObserver(() => {
      if (document.querySelector('[data-read-only-pill], [data-editing-notice]')) {
        window.__readOnlySeen = true;
      }
    }).observe(document.documentElement, { subtree: true, childList: true, attributes: true });
  };
  if (document.documentElement) watch();
  else document.addEventListener('DOMContentLoaded', watch);
})()`;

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
  await page.addInitScript(writeRecorder);
  const { url, id } = await editing(page);
  const two = await openTab(context, url, [writeRecorder]);

  await expect(pill(two)).toHaveText('Read-only');
  await expect(notice(two)).toHaveAttribute('data-editing-notice', 'elsewhere');
  await expect(notice(two)).toHaveAttribute('role', 'status');
  await expect(notice(two)).toHaveAttribute('aria-live', 'polite');
  await expect(notice(two)).toContainText('Open in another tab.');
  await expect(notice(two)).toContainText('This tab is read-only.');
  await expect(notice(two).getByRole('button', { name: 'Edit here instead' })).toBeEnabled();
  // The pill's hint is reachable by keyboard.
  await pill(two).focus();
  await expect(pill(two)).toBeFocused();
  await expect(pill(two)).toHaveAccessibleDescription(READ_ONLY);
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
  await expect(two.getByText(READ_ONLY).first()).toBeVisible();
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

  // Nothing of the design was written by the read-only tab, not even when it is hidden or left
  // (where an editing tab stores its changes and a rescue copy): no document, version,
  // thumbnail, model cache or attachment file, no index row, no rescue copy.
  const hideAndLeave = `(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new PageTransitionEvent('pagehide'));
    delete document.visibilityState;
  })()`;
  await two.evaluate(hideAndLeave);
  expect(await stored(page, id)).toEqual(before);
  // The same events in the editing tab, with an edit not saved yet: its writes land (a rescue
  // copy, the document). Once they have, any write of the read-only tab would have too.
  const earlier = ((await page.evaluate('window.__writes')) as string[]).length;
  await nameButton(page).click();
  await page.getByRole('textbox', { name: 'Project name' }).fill('Written');
  await page.getByRole('textbox', { name: 'Project name' }).press('Enter');
  await page.evaluate(hideAndLeave);
  await expect
    .poll(async () => ((await page.evaluate('window.__writes')) as string[]).slice(earlier))
    .toEqual(expect.arrayContaining(['write document.json']));
  await expect(saveStatus(page)).toHaveText('Saved');
  expect(await two.evaluate('window.__writes')).toEqual([]);
  expect(await rescueCopies(two)).toEqual([]);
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
  // Focus on the notice's button follows it when the notice changes.
  await notice(two).getByRole('button', { name: 'Edit here instead' }).focus();
  await page.close();

  await expect(notice(two)).toHaveAttribute('data-editing-notice', 'closed');
  await expect(notice(two)).toContainText('The other tab was closed.');
  await expect(notice(two)).toContainText('This tab is still read-only.');
  await expect(notice(two).getByRole('button', { name: 'Edit here' })).toBeFocused();
  // No automatic switch: still read-only, still the older name.
  await expect(pill(two)).toBeVisible();
  await expect(two.locator('[data-title-group]').getByTitle('Bracket')).toBeVisible();

  await two.keyboard.press('Enter');
  await expect(
    two.getByRole('button', { name: 'Project name: Edited in one. Rename' }),
  ).toBeVisible();
  // Focus went with the notice's button to the design's name.
  await expect(nameButton(two)).toBeFocused();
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
  const two = await openTab(context, url, [ANSWER_SOONER]);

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
  await expect(two.getByText("The other tab didn't answer. This tab stays read-only.")).toBeVisible(
    { timeout: 10_000 },
  );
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
  await page.evaluate(flashRecorder);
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
  await viewReady(page);
  await expect(saveStatus(page)).toHaveText('Saved');
  await expect(pill(page)).toHaveCount(0);
});

test('the editing tab reloads while a second tab is open: it comes back as the editing tab', async ({
  page,
  context,
}) => {
  const { url } = await editing(page);
  const two = await openTab(context, url);
  const three = await openTab(context, url);
  await expect(notice(two)).toHaveAttribute('data-editing-notice', 'elsewhere');
  await expect(notice(three)).toHaveAttribute('data-editing-notice', 'elsewhere');
  await rename(page, 'Before the reload');
  await expect(saveStatus(page)).toHaveText('Saved');

  // While it reloads one waiting tab holds the lock; the reloaded tab gets it back, unasked.
  await page.addInitScript(flashRecorder);
  await page.reload();
  await viewReady(page);
  await expect(
    page.getByRole('button', { name: 'Project name: Before the reload. Rename' }),
  ).toBeVisible();
  await expect(saveStatus(page)).toHaveText('Saved');
  expect(await page.evaluate('window.__readOnlySeen')).toBe(false);
  // Both others wait read-only behind it again, and say another tab has it.
  await expect(notice(two)).toHaveAttribute('data-editing-notice', 'elsewhere');
  await expect(notice(three)).toHaveAttribute('data-editing-notice', 'elsewhere');
  await rename(page, 'After the reload');
  await expect(saveStatus(page)).toHaveText('Saved');
  // And the take-over still works from either.
  await notice(three).getByRole('button', { name: 'Edit here instead' }).click();
  await expect(
    three.getByRole('button', { name: 'Project name: After the reload. Rename' }),
  ).toBeVisible();
  await expect(notice(page)).toHaveAttribute('data-editing-notice', 'elsewhere');
  await expect(notice(two)).toHaveAttribute('data-editing-notice', 'elsewhere');
});

test('home screen and back with a waiting read-only tab: the tab edits again, the other waits', async ({
  page,
  context,
}) => {
  const { url } = await editing(page);
  const two = await openTab(context, url);
  await expect(notice(two)).toHaveAttribute('data-editing-notice', 'elsewhere');

  await page.locator('[data-topbar-logo]').click();
  await expect(page.getByRole('heading', { name: 'Your designs' })).toBeVisible();
  // Nobody edits now: the waiting tab holds the lock and says so.
  await expect(notice(two)).toHaveAttribute('data-editing-notice', 'closed');

  await page.evaluate(flashRecorder);
  await page.evaluate(`location.hash = ${JSON.stringify(new URL(url).hash)}`);
  await expect(page.getByRole('button', { name: 'Project name: Bracket. Rename' })).toBeVisible();
  expect(await page.evaluate('window.__readOnlySeen')).toBe(false);
  await expect(notice(two)).toHaveAttribute('data-editing-notice', 'elsewhere');
  await rename(page, 'Back again');
  await expect(saveStatus(page)).toHaveText('Saved');
});

test('the last edit an editing tab could not save before it closed is what "Edit here" opens', async ({
  page,
  context,
}) => {
  const { url, id } = await editing(page);
  const two = await openTab(context, url);
  // The editing tab's save hangs; it closes inside it, leaving a rescue copy.
  await writes(page, 'hang');
  await rename(page, 'Last edit');
  await expect(saveStatus(page)).toHaveText('Saving…');
  await page.close({ runBeforeUnload: true });

  await expect(notice(two)).toHaveAttribute('data-editing-notice', 'closed');
  expect((await stored(two, id)).name).toBe('Bracket');
  expect(await rescueCopies(two)).toEqual([`extrudo.rescue.${id}`]);
  await notice(two).getByRole('button', { name: 'Edit here' }).click();
  // The copy went into storage before the design was read: nothing is lost.
  await expect(two.getByRole('button', { name: 'Project name: Last edit. Rename' })).toBeVisible();
  expect((await stored(two, id)).name).toBe('Last edit');
  expect(await rescueCopies(two)).toEqual([]);
});

test('a rescue copy that cannot be stored opens as unsaved changes, and stays until a save works', async ({
  page,
  context,
}) => {
  const { url, id } = await editing(page);
  const two = await openTab(context, url);
  await writes(page, 'hang');
  await rename(page, 'Last edit');
  await expect(saveStatus(page)).toHaveText('Saving…');
  await page.close({ runBeforeUnload: true });
  await expect(notice(two)).toHaveAttribute('data-editing-notice', 'closed');

  // This tab's storage is full: the copy can't go in, and the design opens all the same.
  await writes(two, 'fail');
  await notice(two).getByRole('button', { name: 'Edit here' }).click();
  await expect(two.getByRole('button', { name: 'Project name: Last edit. Rename' })).toBeVisible();
  await expect(saveStatus(two)).toHaveText("Couldn't save");
  expect((await stored(two, id)).name).toBe('Bracket');
  expect(await rescueCopies(two)).toEqual([`extrudo.rescue.${id}`]);
  // Saving works again: the retry stores it, and the copy goes.
  await writes(two, 'work');
  await saveStatus(two).click();
  await expect(saveStatus(two)).toHaveText('Saved');
  expect((await stored(two, id)).name).toBe('Last edit');
  expect(await rescueCopies(two)).toEqual([]);
});

test('a failed load on "Edit here" goes back to the notice; a design that could not open holds no lock', async ({
  page,
  context,
}) => {
  const { url } = await editing(page);
  const two = await openTab(context, url);
  await page.close();
  await expect(notice(two)).toHaveAttribute('data-editing-notice', 'closed');

  await reads(two, 'fail');
  await notice(two).getByRole('button', { name: 'Edit here' }).click();
  await expect(two.getByText('The disk could not be read.').first()).toBeVisible();
  await expect(notice(two)).toHaveAttribute('data-editing-notice', 'closed');
  await expect(pill(two)).toBeVisible();
  await reads(two, 'work');
  await notice(two).getByRole('button', { name: 'Edit here' }).click();
  await expect(pill(two)).toHaveCount(0);
  await two.close();

  // A tab whose open fails shows "Couldn't open this design" and leaves the design to others.
  const three = await context.newPage();
  watchErrors(three);
  await three.goto('./');
  await expect(three.getByRole('heading', { name: 'Your designs' })).toBeVisible();
  await reads(three, 'fail');
  await three.evaluate(`location.hash = ${JSON.stringify(new URL(url).hash)}`);
  await expect(three.getByRole('heading', { name: "Couldn't open this design" })).toBeVisible();
  const four = await openTab(context, url);
  await expect(nameButton(four)).toBeVisible();
  await expect(pill(four)).toHaveCount(0);
});

/**
 * A design "Clip" saved to a linked folder, open in a second tab (with `scripts`), whose
 * editing tab's writes of the linked file now hang (its project's saves work), renamed
 * "Clip v2" since.
 */
async function hangingLinkedWrite(page: Page, context: BrowserContext, scripts: string[]) {
  watchErrors(page);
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
  await expect
    .poll(() =>
      page.evaluate(`(async () => {
        const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('linked');
        const names = [];
        for await (const [name] of dir.entries()) names.push(name);
        return names;
      })()`),
    )
    .toEqual(['Clip.extrudo']);
  const two = await openTab(context, page.url(), [folderStub, ...scripts]);
  await expect(notice(two)).toHaveAttribute('data-editing-notice', 'elsewhere');
  await writes(page, 'hang', 'Clip.extrudo');
  await rename(page, 'Clip v2');
  await expect(saveStatus(page)).toHaveText('Saved');
  return two;
}

test('a take-over waits for the linked file write of the tab that hands over', async ({
  page,
  context,
}) => {
  const two = await hangingLinkedWrite(page, context, [ANSWER_SOONER]);
  await notice(two).getByRole('button', { name: 'Edit here instead' }).click();
  await expect(notice(page)).toHaveAttribute('data-editing-notice', 'elsewhere');
  await expect.poll(() => page.evaluate('window.__hung === true')).toBe(true);
  // The tab that handed over still writes the file: the asking tab waits, read-only, past its
  // answer bound (it was answered).
  await two.waitForTimeout(ANSWER_MS + 1000);
  await expect(pill(two)).toBeVisible();
  await expect(notice(two).getByRole('button', { name: 'Edit here instead' })).toHaveAttribute(
    'aria-busy',
    'true',
  );
  await page.evaluate('window.__release()');
  await expect(two.getByRole('button', { name: 'Project name: Clip v2. Rename' })).toBeVisible();
  await expect(pill(two)).toHaveCount(0);
});

test('a hand-over answered after "didn\'t answer" still makes the asker the editing tab: the toast goes, focus moves to the name', async ({
  page,
  context,
}) => {
  // The tab that hands over still writes the linked file when the asker's bound ends, and its
  // "handing over" reaches the asker only after that bound.
  const two = await hangingLinkedWrite(page, context, [ANSWER_SOONER, LATE_HAND_OVER]);
  const button = notice(two).getByRole('button', { name: 'Edit here instead' });
  await button.click();
  await expect(notice(page)).toHaveAttribute('data-editing-notice', 'elsewhere');
  const refused = two.getByText("The other tab didn't answer. This tab stays read-only.");
  await expect(refused).toBeVisible({ timeout: 10_000 });
  // The late answer: the asker waits for the lock again, busy.
  await expect(button).toHaveAttribute('aria-busy', 'true', { timeout: 10_000 });
  await page.evaluate('window.__release()');
  await expect(two.getByRole('button', { name: 'Project name: Clip v2. Rename' })).toBeVisible();
  // Gone before its own lifetime (6 s) would end it.
  await expect(refused).toHaveCount(0, { timeout: 1000 });
  await expect(nameButton(two)).toBeFocused();
});
