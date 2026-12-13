import { expect, type Locator, type Page, test } from '@playwright/test';
import {
  clicker,
  dragOnView,
  openAppMenu,
  openProject,
  pickPreset,
  pickTool,
  projector,
  sketchOnXY,
} from './helpers';

// P0-05: the viewport. The camera state is mirrored on the viewport element
// as data attributes (direction, up, target, size), so these tests check
// the camera itself, not pixels.

test.use({ viewport: { width: 1440, height: 900 } });

let errors: string[] = [];

test.beforeEach(async ({ page }) => {
  errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
});

test.afterEach(() => {
  expect(errors).toEqual([]);
});

const open = (page: Page) => openProject(page);

const attr = async (el: Locator, name: string) => (await el.getAttribute(name)) ?? '';
const numbers = async (el: Locator, name: string) => (await attr(el, name)).split(',').map(Number);

/** Centre of the viewport's canvas area, clear of the ViewCube and the nav bar. */
async function centre(viewport: Locator) {
  const box = await viewport.boundingBox();
  if (!box) throw new Error('no viewport');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test('clicking the ViewCube Top face looks straight down, then Home goes back', async ({
  page,
}) => {
  const viewport = await open(page);
  const status = page.getByRole('status', { name: 'Current view' });
  const cube = page.getByRole('group', { name: 'ViewCube' });

  // The document opens in the home view: front, right, top.
  await expect(status).toHaveText('Top Front Right view');
  await expect(viewport).toHaveAttribute('data-camera-direction', '-0.577,0.577,-0.577');

  await cube.getByRole('button', { name: 'Top', exact: true }).click();
  await expect(viewport).toHaveAttribute('data-camera-direction', '0,0,-1');
  await expect(viewport).toHaveAttribute('data-camera-up', '0,1,0');
  await expect(status).toHaveText('Top view');

  await cube.getByRole('button', { name: 'Home view' }).click();
  await expect(viewport).toHaveAttribute('data-camera-direction', '-0.577,0.577,-0.577');
  await expect(status).toHaveText('Top Front Right view');
});

test('ViewCube edges, turn arrows and roll arrows', async ({ page }) => {
  const viewport = await open(page);
  const cube = page.getByRole('group', { name: 'ViewCube' });
  const top = cube.getByRole('button', { name: 'Top', exact: true });

  // The arrows only show when the view is face-on.
  await expect(cube.getByRole('button', { name: 'Roll the view clockwise' })).toHaveCount(0);
  await top.click();
  await expect(viewport).toHaveAttribute('data-camera-direction', '0,0,-1');

  // From above, the strip below the Top face's centre is the Top Front edge.
  const box = await top.boundingBox();
  if (!box) throw new Error('no Top face');
  await page.mouse.click(box.x + box.width / 2, box.y + box.height + 3);
  await expect(viewport).toHaveAttribute('data-camera-direction', '0,0.707,-0.707');
  await expect(page.getByRole('status', { name: 'Current view' })).toHaveText('Top Front view');

  await top.click();
  await expect(viewport).toHaveAttribute('data-camera-direction', '0,0,-1');
  await cube.getByRole('button', { name: 'Roll the view clockwise' }).click();
  await expect(viewport).toHaveAttribute('data-camera-up', '-1,0,0');
  await cube.getByRole('button', { name: 'Roll the view counter-clockwise' }).click();
  await expect(viewport).toHaveAttribute('data-camera-up', '0,1,0');

  // Turning to the face below the Top view lands on the Front view.
  await cube.getByRole('button', { name: 'Turn to the face below' }).click();
  await expect(viewport).toHaveAttribute('data-camera-direction', '0,1,0');
  await expect(viewport).toHaveAttribute('data-camera-up', '0,0,1');
});

/** The app menu rail's Mouse controls (R3-03: it left the nav bar; ADR-0090: a radiogroup). */
const mouseControls = async (page: Page) =>
  (await openAppMenu(page)).getByRole('radiogroup', { name: 'Mouse controls' });

/** Chooses a mouse preset in the app menu's rail, then closes the panel. */
async function choosePreset(page: Page, name: string) {
  await expect(await pickPreset(page, name)).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Menu' })).toHaveCount(0);
}

test('the rail lists six presets, Spindle the default; each says what it binds', async ({
  page,
}) => {
  await open(page);
  // The nav bar has no mouse button any more (R3-03).
  await expect(
    page.getByRole('navigation', { name: 'View navigation' }).getByRole('button', {
      name: 'Mouse controls',
    }),
  ).toHaveCount(0);
  const menu = await mouseControls(page);
  const presets = menu.getByRole('radio');
  const names = ['Crank', 'Spindle', 'Glide', 'Blender', 'Slicer', 'Trackpad'];
  await expect(presets).toHaveCount(6);
  for (const [i, name] of names.entries()) await expect(presets.nth(i)).toHaveAccessibleName(name);
  await expect(presets.nth(1)).toHaveAttribute('aria-checked', 'true');
  // Slicer is a preset like the others since ADR-0090's amendment of 2026-10-31.
  await expect(presets.nth(4)).not.toHaveAttribute('aria-disabled');
  // Every preset's bindings are readable before choosing it (R3-03): its tooltip's hint.
  await presets.nth(1).hover();
  await expect(page.getByRole('tooltip')).toContainText('Mouse controls: Spindle');
  await expect(page.getByRole('tooltip')).toContainText(
    'Middle-drag orbits, right-drag pans; Shift swaps them. The wheel zooms.',
  );
  // Escape closes the open tooltip first (a pointer moving on from it may keep it open).
  await page.keyboard.press('Escape');
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Menu' })).toBeVisible();
  await presets.nth(4).hover();
  await expect(page.getByRole('tooltip')).toContainText('Shift+left-drag selects');
  await page.keyboard.press('Escape');
});

test('the app menu and the Settings dialog set the same preset (R3-03)', async ({ page }) => {
  await open(page);
  await choosePreset(page, 'Crank');
  await page.keyboard.press('Control+,');
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await expect(dialog).toBeVisible();
  await dialog.locator('[data-settings-nav] [data-settings-section="view"]').click();
  const field = dialog.getByRole('combobox', { name: 'Mouse buttons' });
  await expect(field).toHaveValue('crank');
  await field.selectOption('glide');
  await page.keyboard.press('Escape');
  const menu = await mouseControls(page);
  await expect(menu.getByRole('radio', { name: 'Glide', exact: true })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await page.keyboard.press('Escape');
});

test('Spindle mouse: middle-drag orbits, right-drag pans, left-drag does neither', async ({
  page,
}) => {
  const viewport = await open(page);
  const { x, y } = await centre(viewport);
  const direction = await attr(viewport, 'data-camera-direction');

  // Orbit: the direction changes, the target stays.
  await page.mouse.move(x, y);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(x + 100, y + 40, { steps: 6 });
  await page.mouse.up({ button: 'middle' });
  await expect(viewport).not.toHaveAttribute('data-camera-direction', direction);
  await expect(viewport).toHaveAttribute('data-camera-target', '0,0,0');

  // Pan: the direction stays, the target moves.
  const orbited = await attr(viewport, 'data-camera-direction');
  await page.mouse.move(x, y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(x - 120, y + 30, { steps: 6 });
  await page.mouse.up({ button: 'right' });
  await expect(viewport).toHaveAttribute('data-camera-direction', orbited);
  await expect(viewport).not.toHaveAttribute('data-camera-target', '0,0,0');

  // A left-drag in the empty view is a selection box: the camera stays.
  const target = await attr(viewport, 'data-camera-target');
  await dragOnView(page, { x, y }, { x: x + 80, y: y + 60 });
  await expect(viewport).toHaveAttribute('data-camera-direction', orbited);
  await expect(viewport).toHaveAttribute('data-camera-target', target);

  // Shift swaps them (R3-04): Shift+middle-drag pans, Shift+right-drag orbits.
  await page.keyboard.down('Shift');
  await page.mouse.move(x, y);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(x - 60, y - 40, { steps: 6 });
  await page.mouse.up({ button: 'middle' });
  await expect(viewport).toHaveAttribute('data-camera-direction', orbited);
  await expect(viewport).not.toHaveAttribute('data-camera-target', target);
  await page.mouse.move(x, y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(x + 90, y + 20, { steps: 6 });
  await page.mouse.up({ button: 'right' });
  await page.keyboard.up('Shift');
  await expect(viewport).not.toHaveAttribute('data-camera-direction', orbited);
});

test('with a body, the wheel zooms onto the surface under the pointer and an orbit turns about it, or about the middle of the view', async ({
  page,
}) => {
  // ADR-0008's amendment of 2026-12-13. The debug page's test part, in perspective.
  await page.goto('./#/debug/kernel');
  await expect(page.getByRole('status', { name: 'Kernel status' })).toContainText('ready', {
    timeout: 15_000,
  });
  const viewport = page.getByRole('region', { name: 'Viewport' });
  await page.getByRole('button', { name: 'Render test part' }).click();
  await expect(page.getByTestId('part-summary')).toContainText('Valid solid');
  const camera = async () =>
    `${await attr(viewport, 'data-camera-size')} ${await attr(viewport, 'data-camera-target')} ${await attr(viewport, 'data-camera-direction')}`;
  /** Waits until the camera has stopped moving (the fit, a wheel's several events). */
  const settled = async () => {
    let last = '';
    await expect
      .poll(async () => {
        const now = await camera();
        const still = now === last;
        last = now;
        return still;
      })
      .toBe(true);
  };
  await page.waitForTimeout(400);
  await settled();
  await expect(viewport).toHaveAttribute('data-camera-projection', 'perspective');

  // A point of the part's top face: off the target plane, nearer the camera.
  const top = [10, 7, 20] as const;
  const gap = (t: number[]) =>
    Math.hypot((t[0] ?? 0) - top[0], (t[1] ?? 0) - top[1], (t[2] ?? 0) - top[2]);
  const p = (await projector(viewport))(top);
  await page.mouse.move(p.x, p.y);

  // The wheel: the face point stays under the pointer, and the target comes towards it by
  // the zoom factor (on the target plane's point it would keep its depth).
  const [size = 0] = await numbers(viewport, 'data-camera-size');
  const before = await numbers(viewport, 'data-camera-target');
  await page.mouse.wheel(0, -300);
  await expect
    .poll(async () => (await numbers(viewport, 'data-camera-size'))[0])
    .toBeLessThan(size);
  await settled();
  const [zoomedSize = 0] = await numbers(viewport, 'data-camera-size');
  const target = await numbers(viewport, 'data-camera-target');
  const zoomed = (await projector(viewport))(top);
  expect(Math.hypot(zoomed.x - p.x, zoomed.y - p.y)).toBeLessThan(1.5);
  expect(gap(target)).toBeCloseTo((gap(before) * zoomedSize) / size, 1);

  // An orbit from there (Spindle: middle-drag): the point stays where it shows, and the
  // target swings around it, as far from it as before.
  const direction = await attr(viewport, 'data-camera-direction');
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(p.x + 140, p.y + 50, { steps: 6 });
  await page.mouse.up({ button: 'middle' });
  await expect(viewport).not.toHaveAttribute('data-camera-direction', direction);
  const swung = await numbers(viewport, 'data-camera-target');
  const turned = (await projector(viewport))(top);
  expect(Math.hypot(turned.x - p.x, turned.y - p.y)).toBeLessThan(1.5);
  expect(swung).not.toEqual(target);
  expect(gap(swung)).toBeCloseTo(gap(target), 1);

  // An orbit that starts beside the part turns about what is in the middle of the view. Fit,
  // then a wheel step out in the middle tells which surface point is there: the zoom's fixed
  // point, (t1 − f·t0) / (1 − f) for targets t0, t1 and the size ratio f.
  await page.keyboard.press('F6');
  await settled();
  const box = await viewport.boundingBox();
  if (!box) throw new Error('no viewport');
  const [shift = 0] = await numbers(viewport, 'data-camera-shift');
  const middle = { x: box.x + ((shift + 1) / 2) * box.width, y: box.y + box.height / 2 };
  const [s0 = 0] = await numbers(viewport, 'data-camera-size');
  const t0 = await numbers(viewport, 'data-camera-target');
  await page.mouse.move(middle.x, middle.y);
  await page.mouse.wheel(0, 300);
  await expect
    .poll(async () => (await numbers(viewport, 'data-camera-size'))[0])
    .toBeGreaterThan(s0);
  await settled();
  const [s1 = 0] = await numbers(viewport, 'data-camera-size');
  const t1 = await numbers(viewport, 'data-camera-target');
  const f = s1 / s0;
  const surface = [0, 1, 2].map((i) => ((t1[i] ?? 0) - f * (t0[i] ?? 0)) / (1 - f)) as [
    number,
    number,
    number,
  ];
  // The wheel met the part there: its fixed point is off the target plane.
  expect(Math.hypot(...surface.map((c, i) => c - (t0[i] ?? 0)))).toBeGreaterThan(0.5);
  const shown = (await projector(viewport))(surface);
  expect(Math.hypot(shown.x - middle.x, shown.y - middle.y)).toBeLessThan(1.5);

  const before2 = await attr(viewport, 'data-camera-direction');
  await page.mouse.move(box.x + 60, box.y + 60);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(box.x + 200, box.y + 130, { steps: 6 });
  await page.mouse.up({ button: 'middle' });
  await expect(viewport).not.toHaveAttribute('data-camera-direction', before2);
  const kept = (await projector(viewport))(surface);
  expect(Math.hypot(kept.x - middle.x, kept.y - middle.y)).toBeLessThan(1.5);
  expect(await numbers(viewport, 'data-camera-target')).not.toEqual(t1);
});

test('Glide mouse: middle-drag pans, Shift+middle-drag orbits, the wheel zooms, F6 fits', async ({
  page,
}) => {
  const viewport = await open(page);
  await choosePreset(page, 'Glide');
  const { x, y } = await centre(viewport);
  const direction = await attr(viewport, 'data-camera-direction');
  const fitted = await attr(viewport, 'data-camera-size');

  // Pan: the direction stays, the target moves.
  await page.mouse.move(x, y);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(x + 120, y + 40, { steps: 6 });
  await page.mouse.up({ button: 'middle' });
  await expect(viewport).toHaveAttribute('data-camera-direction', direction);
  await expect(viewport).not.toHaveAttribute('data-camera-target', '0,0,0');

  // Orbit: the direction changes, the target stays.
  const target = await attr(viewport, 'data-camera-target');
  await page.keyboard.down('Shift');
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(x - 100, y + 60, { steps: 6 });
  await page.mouse.up({ button: 'middle' });
  await page.keyboard.up('Shift');
  await expect(viewport).not.toHaveAttribute('data-camera-direction', direction);
  await expect(viewport).toHaveAttribute('data-camera-target', target);

  // Wheel up zooms in.
  const [before] = await numbers(viewport, 'data-camera-size');
  await page.mouse.wheel(0, -300);
  await expect
    .poll(async () => (await numbers(viewport, 'data-camera-size'))[0])
    .toBeLessThan(before ?? 0);

  // F6 fits the (empty) scene again: same size as when the document opened.
  await page.keyboard.press('F6');
  await expect(viewport).toHaveAttribute('data-camera-size', fitted);
  await expect(viewport).toHaveAttribute('data-camera-target', '0,0,0');
});

test('Slicer mouse: left-drag orbits, right-drag pans, Shift+left-drag selects', async ({
  page,
}) => {
  const viewport = await open(page);
  await choosePreset(page, 'Slicer');
  const { x, y } = await centre(viewport);
  const direction = await attr(viewport, 'data-camera-direction');

  // Orbit with the left button: the direction changes, the target stays; the cursor says so.
  await dragOnView(
    page,
    { x, y },
    { x: x + 100, y: y + 40 },
    {
      steps: 6,
      started: async () => (await attr(viewport, 'data-camera-direction')) !== direction,
      release: false,
    },
  );
  await expect(viewport.locator('div.touch-none')).toHaveAttribute('data-cursor', 'orbit');
  await page.mouse.up();
  await expect(viewport.locator('div.touch-none')).not.toHaveAttribute('data-cursor');
  await expect(viewport).not.toHaveAttribute('data-camera-direction', direction);
  await expect(viewport).toHaveAttribute('data-camera-target', '0,0,0');

  // Pan with the right button: the direction stays, the target moves.
  const orbited = await attr(viewport, 'data-camera-direction');
  await page.mouse.move(x, y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(x - 120, y + 30, { steps: 6 });
  await page.mouse.up({ button: 'right' });
  await expect(viewport).toHaveAttribute('data-camera-direction', orbited);
  await expect(viewport).not.toHaveAttribute('data-camera-target', '0,0,0');

  // The middle button pans too.
  const target = await attr(viewport, 'data-camera-target');
  await page.mouse.move(x, y);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(x + 60, y - 40, { steps: 6 });
  await page.mouse.up({ button: 'middle' });
  await expect(viewport).toHaveAttribute('data-camera-direction', orbited);
  await expect(viewport).not.toHaveAttribute('data-camera-target', target);

  // Shift+left-drag draws the selection box instead: the camera stays.
  const panned = await attr(viewport, 'data-camera-target');
  await page.keyboard.down('Shift');
  await dragOnView(page, { x, y }, { x: x + 80, y: y + 60 }, { release: false });
  await expect(viewport.locator('[data-selection-box]')).toHaveAttribute(
    'data-selection-box',
    'window',
  );
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await expect(viewport.locator('[data-selection-box]')).toHaveCount(0);
  await expect(viewport).toHaveAttribute('data-camera-direction', orbited);
  await expect(viewport).toHaveAttribute('data-camera-target', panned);
});

test('the Blender preset orbits with the middle button, and is remembered', async ({ page }) => {
  let viewport = await open(page);
  await choosePreset(page, 'Blender');

  await page.reload();
  viewport = page.getByRole('region', { name: 'Viewport' });
  await expect(viewport).toHaveAttribute('data-ready', 'true');
  const { x, y } = await centre(viewport);
  const direction = await attr(viewport, 'data-camera-direction');
  await page.mouse.move(x, y);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(x + 80, y, { steps: 4 });
  await page.mouse.up({ button: 'middle' });
  await expect(viewport).not.toHaveAttribute('data-camera-direction', direction);
  await expect(viewport).toHaveAttribute('data-camera-target', '0,0,0');
});

test('the nav-bar Orbit tool orbits with the left button until Esc', async ({ page }) => {
  const viewport = await open(page);
  const orbit = page.getByRole('button', { name: 'Orbit', exact: true });
  const { x, y } = await centre(viewport);

  // Without the tool, a left-drag doesn't move the camera.
  const direction = await attr(viewport, 'data-camera-direction');
  await dragOnView(page, { x, y }, { x: x + 80, y });
  await expect(viewport).toHaveAttribute('data-camera-direction', direction);

  await orbit.click();
  await expect(orbit).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 80, y, { steps: 4 });
  await page.mouse.up();
  await expect(viewport).not.toHaveAttribute('data-camera-direction', direction);

  await page.keyboard.press('Escape');
  await expect(orbit).toHaveAttribute('aria-pressed', 'false');
});

test('projection, grid and origin settings change the picture and are remembered', async ({
  page,
}) => {
  const viewport = await open(page);
  const canvas = viewport.locator('canvas');
  const picture = () => canvas.screenshot();
  const start = await picture();

  const ortho = page.getByRole('button', { name: 'Orthographic' });
  await ortho.click();
  await expect(ortho).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => (await picture()).equals(start)).toBe(false);

  const grid = page.getByRole('button', { name: 'Grid', exact: true });
  await grid.click();
  await expect(grid).toHaveAttribute('aria-pressed', 'false');
  const noGrid = await picture();

  await page.getByRole('button', { name: 'Show XY plane' }).click();
  await expect(page.getByRole('button', { name: 'Hide XY plane' })).toBeVisible();
  await expect.poll(async () => (await picture()).equals(noGrid)).toBe(false);

  await page.reload();
  await expect(page.getByRole('region', { name: 'Viewport' })).toHaveAttribute(
    'data-ready',
    'true',
  );
  await expect(ortho).toHaveAttribute('aria-pressed', 'true');
  await expect(grid).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('button', { name: 'Hide XY plane' })).toBeVisible();
});

test('one pointer mode at a time: Select, a nav tool with its cursor, or a tool', async ({
  page,
}) => {
  const viewport = await open(page);
  const nav = page.getByRole('navigation', { name: 'View navigation' });
  const select = nav.getByRole('button', { name: 'Select', exact: true });
  // The pointer surface over the canvas: it carries the cursor.
  const surface = viewport.locator('div.touch-none');

  // The Select tile left the toolbar for the nav bar, where it's the default mode.
  await expect(page.getByRole('group', { name: 'Select' })).toHaveCount(0);
  await expect(select).toHaveAttribute('aria-pressed', 'true');

  // Each nav tool shows what a drag does: its own cursor, not a hand for all three.
  await nav.getByRole('button', { name: 'Orbit', exact: true }).click();
  await expect(select).toHaveAttribute('aria-pressed', 'false');
  await expect(surface).toHaveAttribute('data-cursor', 'orbit');
  await expect(surface).toHaveCSS('cursor', /data:image\/svg\+xml/);
  await nav.getByRole('button', { name: 'Zoom', exact: true }).click();
  await expect(surface).toHaveAttribute('data-cursor', 'zoom');
  await expect(surface).toHaveCSS('cursor', /data:image\/svg\+xml/);
  await nav.getByRole('button', { name: 'Pan', exact: true }).click();
  await expect(surface).toHaveCSS('cursor', 'grab');
  await select.click();
  await expect(select).toHaveAttribute('aria-pressed', 'true');
  await expect(surface).not.toHaveAttribute('data-cursor');

  // Starting a tool ends a nav tool; Select stops the tool.
  await pickTool(page, 'Create Sketch');
  await page
    .getByRole('region', { name: 'Create Sketch' })
    .getByRole('button', { name: 'XY' })
    .click();
  await expect(viewport).toHaveAttribute('data-camera-direction', '0,0,-1');
  await nav.getByRole('button', { name: 'Orbit', exact: true }).click();
  await page.keyboard.press('l');
  const line = page.getByRole('button', { name: 'Line', exact: true });
  await expect(line).toHaveAttribute('aria-pressed', 'true');
  await expect(nav.getByRole('button', { name: 'Orbit', exact: true })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await expect(select).toHaveAttribute('aria-pressed', 'false');
  await expect(surface).toHaveCSS('cursor', 'crosshair');
  await select.click();
  await expect(line).not.toHaveAttribute('aria-pressed', 'true');
  await expect(select).toHaveAttribute('aria-pressed', 'true');

  // A tool from a group's menu has no tile: the group's label lights up instead.
  const create = page.getByRole('button', { name: 'Create', exact: true });
  await create.click();
  await page.getByRole('menuitem', { name: /^3-Point Rectangle/ }).click();
  await expect(create).toHaveAttribute('data-active', 'true');
  await select.click();
  await expect(create).not.toHaveAttribute('data-active');
});

test("the browser's right-click menu stays out of the view and panels, not text fields", async ({
  page,
}) => {
  const viewport = await open(page);
  await choosePreset(page, 'Crank');
  // Every right-click the page leaves to the browser, by what was under it.
  await page.evaluate(`
    window.__menus = [];
    window.addEventListener('contextmenu', (e) => {
      if (!e.defaultPrevented) window.__menus.push(e.target.tagName);
    });
  `);
  const menus = () => page.evaluate('window.__menus.splice(0)');

  // A right-drag in the empty view orbits, and no menu opens.
  const { x, y } = await centre(viewport);
  const direction = await attr(viewport, 'data-camera-direction');
  await page.mouse.move(x, y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(x + 80, y, { steps: 4 });
  await page.mouse.up({ button: 'right' });
  await expect(viewport).not.toHaveAttribute('data-camera-direction', direction);

  // Nor over what sits on the view, or the panels beside it, in a sketch.
  await pickTool(page, 'Create Sketch');
  await page
    .getByRole('region', { name: 'Create Sketch' })
    .getByRole('button', { name: 'XY' })
    .click();
  const targets = [
    page
      .getByRole('navigation', { name: 'View navigation' })
      .getByRole('button', { name: 'Select', exact: true }),
    page.getByRole('navigation', { name: 'View navigation' }),
    page.getByRole('region', { name: 'Sketch palette' }).getByText('Points', { exact: true }),
    page.getByRole('button', { name: 'Finish Sketch' }).last(),
    page.getByRole('complementary', { name: 'Browser' }),
    page.getByRole('tab', { name: 'Sketch' }),
  ];
  for (const target of targets) await target.click({ button: 'right' });
  expect(await menus()).toEqual([]);

  // A text field keeps it: copy and paste.
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: 'Search commands' }).click({ button: 'right' });
  expect(await menus()).toEqual(['INPUT']);
});

test('F6 fills the view with what is drawn, not a sphere around it', async ({ page }) => {
  const at = await sketchOnXY(page);
  const viewport = page.getByRole('region', { name: 'Viewport' });
  const click = clicker(page, at);
  await page.keyboard.press('c');
  await click(0, 0);
  await click(20, 0);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('F6');
  // 40 mm across plus a 15 % margin: 46 mm of view height (the sphere gave 74).
  await expect
    .poll(async () => Number(await attr(viewport, 'data-camera-size')))
    .toBeCloseTo(46, 0);
  await expect(viewport).toHaveAttribute('data-camera-direction', '0,0,-1');
});
