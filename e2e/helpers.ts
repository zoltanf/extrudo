import { expect, type Locator, type Page } from '@playwright/test';

/**
 * Opens a project in the shell from a fresh home screen (P0-08): a blank
 * design, or the Wall bracket template (parameters, a timeline, a body).
 * Each Playwright test has its own browser context, so storage starts empty.
 */
export async function openProject(page: Page, from: 'blank' | 'wall-bracket' = 'blank') {
  await page.goto('./');
  if (from === 'blank') {
    await page.getByRole('button', { name: 'New design' }).click();
  } else {
    await startFromTemplate(page, 'Wall bracket');
  }
  await expect(page).toHaveURL(/#\/p\/[0-9a-f-]+$/);
  const viewport = page.getByRole('region', { name: 'Viewport' });
  // The viewport is lazy: wait until its first frame is drawn.
  await expect(viewport).toHaveAttribute('data-ready', 'true');
  return viewport;
}

/**
 * Starts a design from a home-screen template. Once designs are stored the
 * gallery is folded under Start › Start from a template, so that opens it first
 * (again if the list's first load folded it under the click).
 */
export async function startFromTemplate(page: Page, name: string) {
  const card = page.getByRole('button', { name: `Start from the ${name} template` });
  await expect(async () => {
    if (!(await card.isVisible())) {
      await page.getByRole('button', { name: 'Start from a template', exact: true }).click();
    }
    await expect(card).toBeVisible({ timeout: 1000 });
  }).toPass();
  await card.click();
}

export const saveStatus = (page: Page) => page.getByRole('status', { name: 'Save status' });

/** The timeline's rollback marker, a slider (FR-TL-02). */
export const timelineMarker = (page: Page) => page.getByRole('slider', { name: 'Timeline marker' });

/**
 * Moves the timeline marker with its keys, as the playback buttons did before the owner's
 * UI review 3 (R3-01): Home rolls back to the start, End forward to the end, the arrows step
 * (a folded group whole). The marker keeps the focus in its new place.
 */
export async function rollMarker(page: Page, key: 'Home' | 'End' | 'ArrowLeft' | 'ArrowRight') {
  await timelineMarker(page).focus();
  await page.keyboard.press(key);
}

/**
 * Makes the right-click menu the list style for this page, before it loads. Since the owner's
 * UI review 3 (R3-08) the ring has no list under it, so a test that picks a list entry
 * (`[data-marking-entry]`) uses the list style, where every wedge and entry is a row.
 */
export async function listStyleMenu(page: Page) {
  await page.addInitScript("localStorage.setItem('extrudo.marking.radial', 'false')");
}

/**
 * Waits until the kernel has computed the document (P2-01): chips show their status.
 * "Ready" counts only with no recompute waiting to be sent (`data-model-pending`): the
 * app gathers changes for 30 ms before it says "computing", so right after an edit the
 * old result's "ready" doesn't pass. Both are read in one locator check. An edit the app
 * applies later (after an await) is not waited for: wait for its sign first.
 */
export async function kernelReady(page: Page, timeout = 30_000) {
  await expect(
    page.getByRole('status', { name: 'Kernel' }).and(page.locator(':not([data-model-pending])')),
  ).toHaveAttribute('data-model-status', 'ready', { timeout });
}

/** Opens a sketch on XY and waits for the Top view. Returns a sketch-mm → page-px mapping. */
export async function sketchOnXY(page: Page) {
  await openProject(page);
  return newSketchOnXY(page);
}

/** Starts a sketch on XY in the open project, like `sketchOnXY`. */
export async function newSketchOnXY(page: Page) {
  const viewport = page.getByRole('region', { name: 'Viewport' });
  await pickTool(page, 'Create Sketch');
  await page
    .getByRole('region', { name: 'Create Sketch' })
    .getByRole('button', { name: 'XY' })
    .click();
  await expect(viewport).toHaveAttribute('data-camera-direction', '0,0,-1');
  await expect(viewport).toHaveAttribute('data-camera-up', '0,1,0');
  return mapping(viewport);
}

/**
 * The ID of the sketch that is open (the one Create Sketch just made). Not
 * simply the last entry of `data-sketch-frames`: an older sketch can still be
 * shown, whose frame keeps the attribute non-empty while the new sketch is
 * still being created (a face pick resolves a kernel reference first, AppShell
 * `sketchOnFace`) — that wrong id was the face-outline test's CI flake. So:
 * snapshot the ids shown before the call, wait for one that was not there,
 * and until `data-sketch-frames` carries that id's frame. When the pick was a
 * plane (synchronous) the snapshot already names the sketch, and the overlays
 * — which come up with the commit that lists it — say so.
 */
export async function openSketch(page: Page): Promise<string> {
  const viewport = page.getByRole('region', { name: 'Viewport' });
  const read = async () =>
    ((await viewport.getAttribute('data-sketches')) ?? '').split(' ').filter(Boolean);
  const open = (await viewport.locator('[data-sketch-summary]').count()) > 0;
  const before = await read();
  let ids = before;
  let id = '';
  if (!open) {
    const deadline = Date.now() + 10_000;
    while (id === '' && Date.now() < deadline) {
      await page.waitForTimeout(100);
      ids = await read();
      id = ids.find((s) => !before.includes(s)) ?? '';
    }
  }
  if (id === '') id = ids.at(-1) ?? '';
  await expect
    .poll(async () => {
      const frames = ((await viewport.getAttribute('data-sketch-frames')) ?? '').split(' ');
      return frames.find((entry) => entry.startsWith(`${id}:`)) ?? '';
    })
    .not.toBe('');
  return id;
}

export async function mapping(viewport: Locator) {
  const box = await viewport.boundingBox();
  if (!box) throw new Error('no viewport');
  const [tx = 0, ty = 0] = ((await viewport.getAttribute('data-camera-target')) ?? '')
    .split(',')
    .map(Number);
  const size = Number(await viewport.getAttribute('data-camera-size'));
  // The target shows `shift` (NDC) right of the middle when the browser covered part of the
  // view as it was fitted.
  const shift = Number((await viewport.getAttribute('data-camera-shift')) ?? 0);
  // Orthographic or perspective, the target plane is `size` mm tall on screen.
  const perPixel = size / box.height;
  return (x: number, y: number) => ({
    x: box.x + ((1 + shift) * box.width) / 2 + (x - tx) / perPixel,
    y: box.y + box.height / 2 - (y - ty) / perPixel,
  });
}

/** Entity and constraint counts of the open sketch (the overlay shows while a tool runs). */
export async function counts(page: Page) {
  const summary =
    (await page.locator('[data-sketch-summary]').getAttribute('data-sketch-summary')) ?? '';
  return Object.fromEntries(
    summary.split(' ').map((pair) => {
      const [key, value] = pair.split('=');
      return [key, Number(value)];
    }),
  );
}

/** The toolbar's tabs, in the top bar (ADR-0079). */
export const toolbarTabs = (page: Page) => page.getByRole('tablist', { name: 'Toolbar tabs' });

/** Selects a toolbar tab by its label ("Home", "Solid", "Modify", "Make"…). */
export async function selectTab(page: Page, name: string) {
  const tab = toolbarTabs(page).getByRole('tab', { name, exact: true });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A tile of the selected tab: its accessible name, or the tool's full name (`data-label`). */
const tileNamed = (page: Page, name: string) =>
  page
    .locator('#toolbar-groups button[data-tool]')
    .and(page.getByRole('button', { name, exact: true }).or(page.locator(`[data-label="${name}"]`)))
    .first();

/** A group menu's item: its label, then the key it may show ("Text Shift+T"). */
const menuItemNamed = (page: Page, name: string) =>
  page.getByRole('menuitem', {
    name: new RegExp(`^${escapeRegExp(name)}( (Shift\\+|Ctrl\\+|⌘)?[A-Z0-9]{1,3})?$`),
  });

/**
 * Runs a toolbar tool by its name wherever it is (ADR-0079): a tile of the
 * selected tab, else a tile of another visible tab (each tab in order), else an
 * item of a group's ▾ menu (tools that never have a tile, or tiles a narrow
 * window moved there).
 */
export async function pickTool(page: Page, name: string) {
  const tabs = toolbarTabs(page).getByRole('tab');
  if ((await tileNamed(page, name).count()) > 0) {
    await tileNamed(page, name).click();
    return;
  }
  const count = await tabs.count();
  for (let i = 0; i < count; i++) {
    const tab = tabs.nth(i);
    if ((await tab.getAttribute('aria-selected')) === 'true') continue;
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    if ((await tileNamed(page, name).count()) > 0) {
      await tileNamed(page, name).click();
      return;
    }
  }
  for (let i = 0; i < count; i++) {
    const tab = tabs.nth(i);
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    const triggers = page.locator('#toolbar-groups button[aria-haspopup="menu"]');
    const menus = await triggers.count();
    for (let j = 0; j < menus; j++) {
      await triggers.nth(j).click();
      const item = menuItemNamed(page, name);
      await expect(page.getByRole('menu')).toBeVisible();
      if ((await item.count()) > 0) {
        await item.first().click();
        return;
      }
      await page.keyboard.press('Escape');
      await expect(page.getByRole('menu')).toHaveCount(0);
    }
  }
  throw new Error(`No toolbar tool named "${name}"`);
}

/**
 * Runs what used to be a File menu item (ADR-0079): a tile of the Home tab, or
 * an item of one of its groups' ▾ menus (Import and Export, R3-09). `label` is the
 * command's name ("Export .extrudo", "Save to Linked Folder", "Import Model" for STEP,
 * mesh, OpenSCAD and .f3d). Plugins… is in the Settings menu since R3-12.
 */
export async function fileAction(page: Page, label: string) {
  await selectTab(page, 'Home');
  const tile = tileNamed(page, label);
  if ((await tile.count()) > 0) {
    await tile.click();
    return;
  }
  const triggers = page.locator('#toolbar-groups button[aria-haspopup="menu"]');
  const menus = await triggers.count();
  for (let j = 0; j < menus; j++) {
    await triggers.nth(j).click();
    await expect(page.getByRole('menu')).toBeVisible();
    const item = menuItemNamed(page, label);
    if ((await item.count()) > 0) {
      await item.first().click();
      return;
    }
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
  }
  throw new Error(`No Home tab command named "${label}"`);
}

/** Whether the Home tab offers a command (a tile or a group's ▾ menu item). */
export async function hasFileAction(page: Page, label: string): Promise<boolean> {
  await selectTab(page, 'Home');
  if ((await tileNamed(page, label).count()) > 0) return true;
  const triggers = page.locator('#toolbar-groups button[aria-haspopup="menu"]');
  const menus = await triggers.count();
  for (let j = 0; j < menus; j++) {
    await triggers.nth(j).click();
    await expect(page.getByRole('menu')).toBeVisible();
    const found = (await menuItemNamed(page, label).count()) > 0;
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    if (found) return true;
  }
  return false;
}

type At = Awaited<ReturnType<typeof sketchOnXY>>;

export function clicker(page: Page, at: At) {
  return async (x: number, y: number) => {
    const p = at(x, y);
    await page.mouse.move(p.x, p.y);
    await page.mouse.click(p.x, p.y);
  };
}

/**
 * A world (mm) → page (px) mapping for the Viewport region's camera, in
 * either projection (P2-03): the camera attributes give the view direction,
 * up, target, size and projection. Read it again after the camera moves.
 */
export async function projector(viewport: Locator) {
  const box = await viewport.boundingBox();
  if (!box) throw new Error('no viewport');
  const read = async (name: string) =>
    ((await viewport.getAttribute(name)) ?? '').split(',').map(Number) as [number, number, number];
  const dir = await read('data-camera-direction');
  const up = await read('data-camera-up');
  const target = await read('data-camera-target');
  const [size = 1] = await read('data-camera-size');
  const perspective = (await viewport.getAttribute('data-camera-projection')) === 'perspective';
  const [shift = 0] = await read('data-camera-shift');
  const dot = (a: readonly number[], b: readonly number[]) =>
    (a[0] ?? 0) * (b[0] ?? 0) + (a[1] ?? 0) * (b[1] ?? 0) + (a[2] ?? 0) * (b[2] ?? 0);
  // right = direction × up
  const right = [
    dir[1] * up[2] - dir[2] * up[1],
    dir[2] * up[0] - dir[0] * up[2],
    dir[0] * up[1] - dir[1] * up[0],
  ];
  const half = size / 2;
  const aspect = box.width / box.height;
  // Vertical field of view 35° (viewport/camera.ts FOV).
  const focal = half / Math.tan((17.5 * Math.PI) / 180);
  const eye = target.map((t, i) => t - (dir[i] ?? 0) * focal);
  return (p: readonly [number, number, number]) => {
    let nx: number;
    let ny: number;
    if (perspective) {
      const rel = p.map((c, i) => c - (eye[i] ?? 0));
      const scale = (dot(rel, dir) * half) / focal;
      nx = dot(rel, right) / (scale * aspect);
      ny = dot(rel, up) / scale;
    } else {
      const rel = p.map((c, i) => c - (target[i] ?? 0));
      nx = dot(rel, right) / (half * aspect);
      ny = dot(rel, up) / half;
    }
    return {
      x: box.x + ((nx + shift + 1) / 2) * box.width,
      y: box.y + ((1 - ny) / 2) * box.height,
    };
  };
}

/** The top bar's app menu button (four squares), on the home screen and in a design. */
export const appMenu = (page: Page) =>
  page.locator('header').getByRole('button', { name: 'Menu', exact: true });

/** Opens the app menu's panel (ADR-0090) and returns it: the `dialog` "Menu". */
export async function openAppMenu(page: Page) {
  const panel = page.getByRole('dialog', { name: 'Menu', exact: true });
  if (!(await panel.isVisible())) await appMenu(page).click();
  await expect(panel).toBeVisible();
  return panel;
}

/** Picks a mouse preset in the panel's rail by keyboard (focus, Space); the panel stays open. */
export async function pickPreset(page: Page, name: string) {
  const panel = await openAppMenu(page);
  const radio = panel
    .getByRole('radiogroup', { name: 'Mouse controls' })
    .getByRole('radio', { name, exact: true });
  await radio.focus();
  await page.keyboard.press('Space');
  return radio;
}

/** One of the rail's three toggles (`aria-pressed`), with the panel open. */
export async function railToggle(page: Page, name: string) {
  const panel = await openAppMenu(page);
  return panel.getByRole('button', { name, exact: true });
}

/** A column item's accessible name: its label, then its shortcut if it has one. */
export const menuItemName = (label: string) =>
  new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z])`);

/** Runs an item of the panel's App or Learn column by its label; the panel closes. */
export async function pickMenuItem(page: Page, column: 'App' | 'Learn', label: string) {
  const panel = await openAppMenu(page);
  await panel
    .getByRole('menu', { name: column })
    .getByRole('menuitem', { name: menuItemName(label) })
    .click();
}

/** The Parameters dialog (ADR-0086: a list on the left, the selected parameter on the right). */
export const parametersDialog = (page: Page) => page.getByRole('dialog', { name: 'Parameters' });

/**
 * Selects a parameter in the Parameters dialog's list, so its fields show on
 * the right; a model parameter opens the collapsed Model parameters first,
 * and the Show line if it only follows a user parameter (ADR-0142 §6).
 */
export async function selectParameter(page: Page, name: string) {
  const dialog = parametersDialog(page);
  const row = dialog.locator(`[data-parameter-row="${name}"]`);
  if ((await row.count()) === 0) {
    const section = dialog.getByRole('button', { name: /^Model parameters/ });
    if ((await section.getAttribute('aria-expanded')) !== 'true') await section.click();
    await expect(section).toHaveAttribute('aria-expanded', 'true');
    const show = dialog.getByRole('button', { name: /^Show \d+ that follows? a user parameter$/ });
    if ((await row.count()) === 0 && (await show.count()) > 0) await show.click();
  }
  await row.click();
  await expect(row).toHaveAttribute('aria-current', 'true');
}

/** A parameter's expression field in the Parameters dialog, with the parameter selected. */
export async function parameterExpression(page: Page, name: string): Promise<Locator> {
  await selectParameter(page, name);
  return parametersDialog(page).getByRole('textbox', {
    name: `Expression of ${name}`,
    exact: true,
  });
}

/**
 * Adds a user parameter through the New parameter form, which then selects it.
 * The form shows by itself in a design without parameters.
 */
export async function addUserParameter(
  page: Page,
  name: string,
  expression: string,
  unit: 'length' | 'angle' | 'unitless' = 'length',
) {
  const dialog = parametersDialog(page);
  const nameField = dialog.getByRole('textbox', { name: 'New parameter name' });
  if (!(await nameField.isVisible())) {
    await dialog.getByRole('button', { name: 'New parameter', exact: true }).click();
  }
  await nameField.fill(name);
  const label = { length: 'Length', angle: 'Angle', unitless: 'Number' }[unit];
  // The radio itself is visually hidden: a person clicks its label, the segment.
  const units = dialog.getByRole('group', { name: 'New parameter unit' });
  await units.getByText(label, { exact: true }).click();
  await expect(units.getByRole('radio', { name: label })).toBeChecked();
  await dialog.getByRole('textbox', { name: 'New parameter expression' }).fill(expression);
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(
    dialog.getByRole('textbox', { name: `Expression of ${name}`, exact: true }),
  ).toHaveValue(expression);
}

/** Resolves when the page has idle time (nothing it was busy with is still pending), or after 1 s. */
export const idle = (page: Page) =>
  page.evaluate('new Promise((done) => requestIdleCallback(() => done(), { timeout: 1000 }))');

/**
 * A left-button drag on the model view from `from` to `to` (page px), for a box selection or the
 * Slicer preset's orbit. The view takes a press held still for `LONG_PRESS_MS` (500 ms) as a long
 * press ("Select other…") and drops the drag, and a busy page can keep Playwright's next move from
 * it that long. So the first move leaves the click slop at once (a smaller one only asks for a
 * hover pick: more work before the drag starts), and once the page is idle the drag must have
 * started (`started`: by default the selection box is drawn); if it hasn't, the press is let go
 * of, a "Select other" menu it opened is closed, and the drag is made again, three times at most.
 * With `release: false` the button stays down for the caller's own checks.
 */
export async function dragOnView(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
  options: { steps?: number; started?: () => Promise<boolean>; release?: boolean } = {},
) {
  const view = page.getByRole('region', { name: 'Viewport' });
  const menu = page.getByRole('menu', { name: 'Select other' });
  const started =
    options.started ?? (async () => (await view.locator('[data-selection-box]').count()) > 0);
  const steps = Math.max(2, options.steps ?? 4);
  // The first move: a step of the way, at least 10 px (the slop is 5).
  const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  const first = Math.min(length, Math.max(length / steps, 10));
  const via = {
    x: from.x + ((to.x - from.x) * first) / length,
    y: from.y + ((to.y - from.y) * first) / length,
  };
  for (let attempt = 1; ; attempt++) {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(via.x, via.y);
    await page.mouse.move(to.x, to.y, { steps: steps - 1 });
    await idle(page);
    if (attempt === 3 || (await started())) {
      if (options.release !== false) await page.mouse.up();
      return;
    }
    await page.mouse.up();
    if ((await menu.count()) > 0) {
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
    }
  }
}

/**
 * `showDirectoryPicker` over an OPFS directory, with permission answers.
 *
 * One shim more than ADR-0065's Slices item says: **an OPFS handle cannot be
 * read back out of IndexedDB in this Chromium build** (it crashes the
 * renderer, which is what the first CI run showed), so the stub keeps the
 * folder's *name* in the handle store and rebuilds the handle on the way out.
 * The app's own code is untouched: it puts what the picker gave it and gets a
 * directory handle back, which is all it ever asked for.
 */
export const folderStub = `(() => {
  const answer = { permission: 'granted' };
  window.__linkedFolder = answer;
  const define = (name, value) =>
    Object.defineProperty(FileSystemDirectoryHandle.prototype, name, { value, configurable: true });
  define('queryPermission', () => Promise.resolve(answer.permission));
  define('requestPermission', () => {
    answer.permission = 'granted';
    return Promise.resolve('granted');
  });
  window.showDirectoryPicker = async () => {
    const root = await navigator.storage.getDirectory();
    return root.getDirectoryHandle('linked', { create: true });
  };
  const live = new Map();
  const folderOf = (name) =>
    navigator.storage.getDirectory().then((root) => root.getDirectoryHandle(name, { create: true }));
  const put = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function (value, key) {
    if (this.name !== 'handles') return put.apply(this, arguments);
    live.set(key, value);
    return put.call(this, value.name, key);
  };
  const get = IDBObjectStore.prototype.get;
  IDBObjectStore.prototype.get = function (key) {
    const request = get.apply(this, arguments);
    if (this.name !== 'handles') return request;
    const answer = { onsuccess: null, onerror: null, result: undefined, error: null };
    request.addEventListener('success', () => {
      const stored = request.result;
      const handle = typeof stored === 'string' ? folderOf(stored) : Promise.resolve(stored);
      handle.then(
        (value) => {
          answer.result = value;
          answer.onsuccess && answer.onsuccess({ target: answer });
        },
        (error) => {
          answer.error = error;
          answer.onerror && answer.onerror(error);
        },
      );
    });
    return answer;
  };
})();`;

/**
 * Makes the page's next writes to storage fail (`fail`), hang until `release`
 * (`window.__release`; `window.__hung` says one hangs), or work again; `only`
 * limits it to files of that name.
 */
export async function writes(page: Page, how: 'fail' | 'hang' | 'work' | 'release', only?: string) {
  await page.evaluate(`(() => {
    const proto = FileSystemFileHandle.prototype;
    proto.__createWritable ??= proto.createWritable;
    const real = proto.__createWritable;
    const how = ${JSON.stringify(how)};
    const only = ${JSON.stringify(only ?? null)};
    const mine = (handle) => only === null || handle.name === only;
    if (how === 'fail') {
      proto.createWritable = function (...args) {
        if (!mine(this)) return real.apply(this, args);
        return Promise.reject(new DOMException('No space left.', 'QuotaExceededError'));
      };
    } else if (how === 'hang') {
      proto.createWritable = function (...args) {
        if (!mine(this)) return real.apply(this, args);
        window.__hung = true;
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
