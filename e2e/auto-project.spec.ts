import { expect, type Locator, type Page, test } from '@playwright/test';
import { primitive, settled, zoomOutTo } from './benchmark-helpers';
import {
  clicker,
  counts,
  kernelReady,
  mapping,
  openProject,
  openSketch,
  pickTool,
  projector,
  railToggle,
  sketchOnXY,
} from './helpers';

// P6-07 (ADR-0074): a body edge or vertex a sketch tool snaps to is projected
// into the sketch on the fly. A Line end that snaps to a Box vertex brings the
// vertex into the sketch and holds the point on it, all in one undo step; the
// preference turns it off; and with the face-outline preference on a sketch
// started on a face comes in with the face's outline already projected. A
// Circle started near a face's centre is held on the projected centre (issue #140).
// The palette's Face outline switch adds an open sketch's outline, and removes it
// only while nothing refers to it (ADR-0074's 2026-10-31 amendment).
//
// ADR-0125 (issue #171): a curve or point of an earlier sketch a tool snaps to
// is projected too, behind the palette's "Auto-project sketches" switch.

test.use({ viewport: { width: 1440, height: 900 } });
test.describe.configure({ timeout: 120_000 });

let errors: string[] = [];

test.beforeEach(async ({ page }) => {
  errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
});

test.afterEach(() => {
  expect(errors).toEqual([]);
});

const attr = async (el: Locator, name: string) => (await el.getAttribute(name)) ?? '';
const viewportOf = (page: Page) => page.getByRole('region', { name: 'Viewport' });
const chip = (page: Page, name: string) =>
  page
    .getByRole('list', { name: 'Features' })
    .getByRole('button', { name: new RegExp(`^${name}`) });

/** A 40 × 40 × 20 box around the origin, its top face at z = 20. */
async function box(page: Page) {
  await openProject(page);
  await kernelReady(page);
  await primitive(page, 'Box', { Length: '40 mm', Width: '40 mm', Height: '20 mm' });
  await expect(viewportOf(page)).toHaveAttribute('data-bodies', 'Body1:6:40,40,20');
}

/** Create Sketch on the Box's top face (world (0,0,20)): the sketch opens on it. */
async function sketchOnTopFace(page: Page): Promise<string> {
  const viewport = viewportOf(page);
  await page.keyboard.press('Shift+1');
  await settled(viewport);
  const world = await projector(viewport);
  await pickTool(page, 'Create Sketch');
  const create = page.getByRole('region', { name: 'Create Sketch' });
  await expect(create).toContainText('flat face');
  const top = world([10, 10, 20]);
  await page.mouse.move(top.x, top.y);
  await page.mouse.click(top.x, top.y);
  await expect(viewport).toHaveAttribute('data-camera-direction', '0,0,-1');
  const id = await openSketch(page);
  await expect.poll(() => attr(viewport, 'data-sketch-frames')).toContain(`${id}:0,0,20:0,0,1`);
  // A face sketch opens fitted tight; clear the palette before clicking a far corner.
  const at = await mapping(viewport);
  const depth = (await attr(viewport, 'data-camera-target')).split(',')[2];
  await zoomOutTo(page, at(0, 0), 150);
  // In an open sketch the wheel zooms on the target plane, not onto the face under the
  // pointer (ADR-0008's amendment of 2026-12-13): the target keeps its depth.
  expect((await attr(viewport, 'data-camera-target')).split(',')[2]).toBe(depth);
  return id;
}

const FINISH = (page: Page) => page.getByRole('button', { name: 'Finish Sketch' }).last();

/** After Finish: the first undo reopens the sketch, the second takes back its last edit. */
async function undoTheEdit(page: Page) {
  await page.keyboard.press('Control+z');
  await expect(FINISH(page)).toBeVisible();
  await page.keyboard.press('Control+z');
}

/** Draws a Line from the top-right corner (a body vertex) to (5,0) and ends the tool. */
async function lineFromCorner(page: Page) {
  const viewport = viewportOf(page);
  const at = await mapping(viewport);
  await page.keyboard.press('l');
  const corner = at(20, 20);
  await page.mouse.move(corner.x, corner.y);
  await page.mouse.click(corner.x, corner.y);
  const end = at(5, 0);
  await page.mouse.move(end.x, end.y);
  await page.mouse.click(end.x, end.y);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('status', { name: 'Tool prompt' })).toHaveCount(0);
  return viewport;
}

test('a Line end snapping to a Box vertex projects it and holds the point on it', async ({
  page,
}) => {
  await box(page);
  const sketch = await sketchOnTopFace(page);
  const viewport = await lineFromCorner(page);

  // The kernel reports the vertex on the next recompute; the coincidence follows.
  await expect.poll(async () => (await counts(page)).constraints, { timeout: 60_000 }).toBe(1);

  await page.getByRole('button', { name: 'Finish Sketch' }).last().click();
  await kernelReady(page);
  await expect
    .poll(() => attr(viewport, 'data-sketch-projected'))
    .toBe(`${sketch}:curves=0:x=20..20:y=20..20`);

  // Undo reopens the sketch (ADR-0010's 2026-11-06 amendment); the next undo
  // takes the line, the projection and the constraint away together.
  await undoTheEdit(page);
  await expect.poll(() => counts(page)).toMatchObject({ points: 0, lines: 0, constraints: 0 });
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(async () => (await counts(page)).constraints).toBe(1);
  await FINISH(page).click();
  await kernelReady(page);
  await expect.poll(() => attr(viewport, 'data-sketch-projected')).toContain(`${sketch}:curves=0`);

  // Reopening the sketch shows the coincidence the projection brought.
  await chip(page, 'Sketch1').dblclick();
  await expect.poll(async () => (await counts(page)).constraints).toBe(1);
  await page.getByRole('button', { name: 'Finish Sketch' }).last().click();
});

test("a Circle centred on a face's centre is held there (issue #140)", async ({ page }) => {
  // The box sits 10 mm along X, so its top face's centre (10,0) is not the sketch's origin.
  await openProject(page);
  await kernelReady(page);
  await primitive(page, 'Box', { Length: '40 mm', Width: '40 mm', Height: '20 mm', X: '10 mm' });
  await expect(viewportOf(page)).toHaveAttribute('data-bodies', 'Body1:6:40,40,20');
  const sketch = await sketchOnTopFace(page);
  const viewport = viewportOf(page);
  const at = await mapping(viewport);
  await page.keyboard.press('c');
  // A little off the centre: the snap pulls the circle's centre onto it.
  const centre = at(10.4, 0.3);
  await page.mouse.move(centre.x, centre.y);
  await page.mouse.click(centre.x, centre.y);
  const rim = at(17, 6);
  await page.mouse.move(rim.x, rim.y);
  await page.mouse.click(rim.x, rim.y);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  // The kernel reports the face's centre; the circle's centre is held on it.
  await expect.poll(async () => (await counts(page)).constraints, { timeout: 60_000 }).toBe(1);
  await page.getByRole('button', { name: 'Finish Sketch' }).last().click();
  await kernelReady(page);
  await expect
    .poll(() => attr(viewport, 'data-sketch-projected'))
    .toBe(`${sketch}:curves=0:x=10..10:y=0..0`);
});

test('the Auto-project preference off leaves the snap and the projection out', async ({ page }) => {
  await box(page);
  const sketch = await sketchOnTopFace(page);
  await page.getByRole('checkbox', { name: 'Auto-project bodies', exact: true }).uncheck();
  const viewport = await lineFromCorner(page);
  // The corner is a grid point: no model snap, no projection, no constraint.
  await expect.poll(async () => (await counts(page)).constraints).toBe(0);
  await page.getByRole('button', { name: 'Finish Sketch' }).last().click();
  await kernelReady(page);
  await expect.poll(() => attr(viewport, 'data-sketch-projected')).not.toContain(sketch);
});

test('the face-outline preference projects a face a sketch starts on', async ({ page }) => {
  await box(page);
  await (await railToggle(page, 'Auto-project face outline')).click();
  await page.keyboard.press('Escape');

  const viewport = viewportOf(page);
  await page.keyboard.press('Shift+1');
  await settled(viewport);
  const world = await projector(viewport);
  await pickTool(page, 'Create Sketch');
  const top = world([10, 10, 20]);
  await page.mouse.move(top.x, top.y);
  await page.mouse.click(top.x, top.y);
  const second = await openSketch(page);
  // The face's four edges come in as fixed curves, in the same undo step.
  await expect
    .poll(() => attr(viewport, 'data-sketch-projected'), { timeout: 60_000 })
    .toContain(`${second}:curves=4`);
  await page.getByRole('button', { name: 'Finish Sketch' }).last().click();
});

test("the palette's Face outline switch adds the open sketch's outline, locked while used", async ({
  page,
}) => {
  await box(page);
  const sketch = await sketchOnTopFace(page);
  const viewport = viewportOf(page);
  const palette = page.getByRole('region', { name: 'Sketch palette' });
  const outline = palette.getByRole('checkbox', { name: 'Face outline', exact: true });
  await expect(outline).not.toBeChecked();
  await outline.check();
  await expect
    .poll(() => attr(viewport, 'data-sketch-projected'), { timeout: 60_000 })
    .toContain(`${sketch}:curves=4`);

  // A constraint on the outline locks the switch, and its hint says why.
  await rawLine(page, viewport, [5, 0], [5, 10]);
  await constraintTool(page, 'Coincident').click();
  const at = await mapping(viewport);
  const end = at(5, 0);
  await page.mouse.move(end.x, end.y);
  await page.mouse.click(end.x, end.y);
  const corner = at(20, 20); // the outline's corner
  await page.mouse.move(corner.x, corner.y);
  await page.mouse.click(corner.x, corner.y);
  await expect.poll(async () => (await counts(page)).constraints).toBe(1);
  await page.keyboard.press('Escape');
  await expect(outline).toBeChecked();
  await expect(outline).toBeDisabled();
  await palette.getByText('Face outline', { exact: true }).hover();
  await expect(page.getByRole('tooltip')).toContainText(
    'In use: 1 constraint refers to the outline. Delete it first.',
  );

  // Without the constraint it switches off, and the outline goes.
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await counts(page)).constraints).toBe(0);
  await outline.uncheck();
  await expect
    .poll(() => attr(viewport, 'data-sketch-projected'))
    .not.toContain(`${sketch}:curves=4`);
});

/** Draws a Line between two sketch points with inference off, then ends the tool. */
async function rawLine(page: Page, viewport: Locator, a: [number, number], b: [number, number]) {
  const at = await mapping(viewport);
  const p = at(...a);
  const q = at(...b);
  await page.keyboard.press('l');
  await page.keyboard.down('Control');
  await page.mouse.click(p.x, p.y);
  await page.mouse.click(q.x, q.y);
  await page.keyboard.up('Control');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
}

/** Clicks the constraint tool's tile in the Constraints group. */
function constraintTool(page: Page, name: string) {
  return page
    .getByRole('group', { name: 'Constraints' })
    .getByRole('button', { name, exact: true });
}

// P6-07 slice 2 (ADR-0074's amendment): the constraint and dimension tools
// pick a body edge or vertex directly, and the host projects it and writes the
// constraint or dimension in the same undo step.

test('Coincident between a sketch point and a Box vertex projects it', async ({ page }) => {
  await box(page);
  const sketch = await sketchOnTopFace(page);
  const viewport = viewportOf(page);
  await rawLine(page, viewport, [5, 0], [5, 10]);
  await constraintTool(page, 'Coincident').click();
  const at = await mapping(viewport);
  const point = at(5, 0);
  await page.mouse.click(point.x, point.y); // the line's end (a sketch point)
  const corner = at(20, 20); // the Box's top vertex
  await page.mouse.move(corner.x, corner.y);
  await page.mouse.click(corner.x, corner.y);

  // The kernel reports the vertex; the coincidence follows.
  await expect.poll(async () => (await counts(page)).constraints, { timeout: 60_000 }).toBe(1);
  await page.getByRole('button', { name: 'Finish Sketch' }).last().click();
  await kernelReady(page);
  await expect
    .poll(() => attr(viewport, 'data-sketch-projected'))
    .toBe(`${sketch}:curves=0:x=20..20:y=20..20`);

  // Undo reopens the sketch; the next undo takes the coincidence and the
  // projected vertex away together, leaving the line.
  await undoTheEdit(page);
  await expect.poll(() => counts(page)).toMatchObject({ points: 2, lines: 1, constraints: 0 });
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(async () => (await counts(page)).constraints).toBe(1);
  await FINISH(page).click();
  await kernelReady(page);
  await expect.poll(() => attr(viewport, 'data-sketch-projected')).toContain(`${sketch}:curves=0`);
});

test('Parallel to a Box edge projects the edge', async ({ page }) => {
  await box(page);
  const sketch = await sketchOnTopFace(page);
  const viewport = viewportOf(page);
  await rawLine(page, viewport, [0, 0], [10, 0]);
  await constraintTool(page, 'Parallel').click();
  const at = await mapping(viewport);
  const line = at(5, 0);
  await page.mouse.click(line.x, line.y);
  const edge = at(0, 20); // the top face's far edge
  await page.mouse.move(edge.x, edge.y);
  await page.mouse.click(edge.x, edge.y);

  await expect.poll(async () => (await counts(page)).constraints, { timeout: 60_000 }).toBe(1);
  await page.getByRole('button', { name: 'Finish Sketch' }).last().click();
  await kernelReady(page);
  await expect
    .poll(() => attr(viewport, 'data-sketch-projected'), { timeout: 60_000 })
    .toContain(`${sketch}:curves=1`);

  // Undo reopens the sketch; the next undo takes the parallel and the
  // projected edge away together.
  await undoTheEdit(page);
  await expect.poll(() => counts(page)).toMatchObject({ lines: 1, constraints: 0 });
  await FINISH(page).click();
  await kernelReady(page);
  await expect.poll(() => attr(viewport, 'data-sketch-projected')).toBe('');
});

test('a Dimension from a sketch point to a Box vertex projects it', async ({ page }) => {
  await box(page);
  const sketch = await sketchOnTopFace(page);
  const viewport = viewportOf(page);
  await rawLine(page, viewport, [5, 0], [5, 10]);
  await page.keyboard.press('d');
  const at = await mapping(viewport);
  const point = at(5, 0);
  await page.mouse.click(point.x, point.y); // the line's end
  const corner = at(20, 20);
  await page.mouse.move(corner.x, corner.y);
  await page.mouse.click(corner.x, corner.y);
  const label = at(12, 12);
  await page.mouse.click(label.x, label.y); // place the dimension

  await expect.poll(async () => (await counts(page)).dimensions, { timeout: 60_000 }).toBe(1);
  await page.getByRole('button', { name: 'Finish Sketch' }).last().click();
  await kernelReady(page);
  await expect
    .poll(() => attr(viewport, 'data-sketch-projected'), { timeout: 60_000 })
    .toBe(`${sketch}:curves=0:x=20..20:y=20..20`);

  // Undo reopens the sketch; the next undo takes the dimension and the
  // projected vertex away together.
  await undoTheEdit(page);
  await expect.poll(() => counts(page)).toMatchObject({ points: 2, lines: 1, dimensions: 0 });
  await FINISH(page).click();
  await kernelReady(page);
  await expect.poll(() => attr(viewport, 'data-sketch-projected')).toBe('');
});

// The review's gap 7: a curved body edge is still snappable for placing a
// point (the exact curve supports it), unlike a picking tool's straight-edge
// rule. A Line end on a cylinder's rim projects the circle.
test('a Line end snapping to a cylinder rim projects the curved edge', async ({ page }) => {
  await openProject(page);
  await kernelReady(page);
  await primitive(page, 'Cylinder', { Diameter: '40 mm', Height: '20 mm' });
  const viewport = viewportOf(page);
  await page.keyboard.press('Shift+1');
  await settled(viewport);
  const world = await projector(viewport);
  await pickTool(page, 'Create Sketch');
  const top = world([0, 0, 20]); // the cylinder's top face
  await page.mouse.move(top.x, top.y);
  await page.mouse.click(top.x, top.y);
  await expect(viewport).toHaveAttribute('data-camera-direction', '0,0,-1');
  const sketch = await openSketch(page);
  const fitted = await mapping(viewport);
  await zoomOutTo(page, fitted(0, 0), 150);
  const at = await mapping(viewport);
  await page.keyboard.press('l');
  // A point on the rim, away from the seam vertex at (20,0): the curved edge wins.
  const angle = (17 * Math.PI) / 180;
  const rim = at(20 * Math.cos(angle), 20 * Math.sin(angle));
  await page.mouse.move(rim.x, rim.y);
  await page.mouse.click(rim.x, rim.y);
  const end = at(5, 5);
  await page.mouse.move(end.x, end.y);
  await page.mouse.click(end.x, end.y);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  // The curved edge is projected and the point is held on it.
  await expect
    .poll(async () => (await counts(page)).constraints, { timeout: 60_000 })
    .toBeGreaterThanOrEqual(1);
  await page.getByRole('button', { name: 'Finish Sketch' }).last().click();
  await kernelReady(page);
  await expect
    .poll(() => attr(viewport, 'data-sketch-projected'), { timeout: 60_000 })
    .toContain(`${sketch}:curves=1`);
});

// ADR-0125 (issue #171): a curve or point of an earlier sketch a tool snaps to
// is projected too. A circle's centre in an earlier sketch is offered to the
// Circle tool on a plane above it; the palette's "Auto-project sketches"
// switch turns it off.

/** Makes an Offset Plane 10 mm above XY and starts a sketch on it. Returns the sketch's id. */
async function sketchAboveXY(page: Page): Promise<string> {
  const viewport = viewportOf(page);
  await settled(viewport);
  const world = await projector(viewport);
  const half = Number(await viewport.getAttribute('data-camera-size')) * 0.16;
  await pickTool(page, 'Offset Plane');
  const dialog = page.getByRole('region', { name: 'Offset Plane dialog' });
  await expect(dialog).toBeVisible();
  const square = world([half * 0.5, -half * 0.5, 0]);
  await page.mouse.click(square.x, square.y);
  await dialog.getByRole('textbox', { name: 'Distance' }).fill('10 mm');
  await dialog.getByRole('button', { name: 'OK' }).click();
  await expect(dialog).toBeHidden();
  await kernelReady(page);

  await pickTool(page, 'Create Sketch');
  await page
    .getByRole('region', { name: 'Create Sketch' })
    .getByRole('group', { name: 'Construction planes' })
    .getByRole('button', { name: 'Offset Plane1' })
    .click();
  const sketch = await openSketch(page);
  await expect(viewport).toHaveAttribute('data-camera-direction', '0,0,-1');
  return sketch;
}

test("a circle's centre snaps to an earlier sketch's centre point (ADR-0125)", async ({ page }) => {
  const viewport = viewportOf(page);
  const at = await sketchOnXY(page);
  const click = clicker(page, at);
  // Sketch1 on XY: a circle centred on the origin.
  await page.keyboard.press('c');
  await click(20, 0);
  await click(30, 0);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Finish Sketch' }).last().click();
  await kernelReady(page);

  const sketch = await sketchAboveXY(page);
  const box = await viewport.boundingBox();
  if (!box) throw new Error('no viewport');
  await zoomOutTo(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 }, 150);
  await settled(viewport);
  const on = await mapping(viewport);
  const palette = page.getByRole('region', { name: 'Sketch palette' });
  const switch_ = palette.getByRole('checkbox', { name: 'Auto-project sketches', exact: true });

  // Off: the click lands on the grid, with no projection and no constraint.
  await switch_.uncheck();
  await page.keyboard.press('c');
  await expect(viewport).not.toHaveAttribute('data-carried-curves');
  await page.mouse.click(on(20.4, 0.3).x, on(20.4, 0.3).y);
  await page.mouse.click(on(26, 0).x, on(26, 0).y);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await counts(page)).constraints).toBe(0);
  await page.keyboard.press('Control+z');

  // On: the circle's centre snaps to Sketch1's circle centre, held on the projection.
  await switch_.check();
  // Amendment 1: no tool, no preview; a drawing tool shows Sketch1's circle faintly on this plane.
  await expect(viewport).not.toHaveAttribute('data-carried-curves');
  await page.keyboard.press('c');
  await expect(viewport).toHaveAttribute('data-carried-curves', /^[1-9]\d*$/);
  await page.mouse.move(on(20.4, 0.3).x, on(20.4, 0.3).y);
  await page.mouse.click(on(20.4, 0.3).x, on(20.4, 0.3).y);
  await page.mouse.move(on(26, 0).x, on(26, 0).y);
  await page.mouse.click(on(26, 0).x, on(26, 0).y);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await counts(page)).constraints, { timeout: 60_000 }).toBe(1);
  await page.getByRole('button', { name: 'Finish Sketch' }).last().click();
  await kernelReady(page);
  await expect
    .poll(() => attr(viewport, 'data-sketch-projected'))
    .toBe(`${sketch}:curves=0:x=20..20:y=0..0`);
});

// ADR-0074's 2026-11-04 amendment: a dimension whose pick waits for its
// projection still gets its own undo step, so one undo takes the dimension and
// leaves the line drawn before it (it used to take both).
test("undoing a dimension to an earlier sketch's line leaves the line drawn before", async ({
  page,
}) => {
  const viewport = viewportOf(page);
  await sketchOnXY(page);
  // Sketch1 on XY: a horizontal line at y = 30.
  await rawLine(page, viewport, [-20, 30], [40, 30]);
  await page.getByRole('button', { name: 'Finish Sketch' }).last().click();
  await kernelReady(page);

  await sketchAboveXY(page);
  const box = await viewport.boundingBox();
  if (!box) throw new Error('no viewport');
  await zoomOutTo(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 }, 150);
  await settled(viewport);
  // Sketch2: its own line at y = 0.
  await rawLine(page, viewport, [0, 0], [20, 0]);
  await expect.poll(async () => (await counts(page)).lines).toBe(1);

  // The distance from Sketch1's dashed line to it: pick, pick, place.
  await page.keyboard.press('d');
  await expect(viewport).toHaveAttribute('data-carried-curves', /^[1-9]\d*$/);
  const at = await mapping(viewport);
  const click = clicker(page, at);
  await click(10, 30);
  await click(10, 0);
  // Before the placing click, the dimension follows the cursor like any other.
  const label = page.locator('[data-preview="dimension-label"]');
  await page.mouse.move(at(24, 15).x, at(24, 15).y);
  await page.mouse.move(at(25, 15).x, at(25, 15).y);
  await expect(label).toBeVisible();
  await expect(label).toHaveText(/^\d+\.\d+$/); // measured, not '?'
  await click(25, 15);
  await expect.poll(async () => (await counts(page)).dimensions, { timeout: 60_000 }).toBe(1);
  await page.keyboard.press('Enter'); // keep the measured value
  await expect.poll(async () => (await counts(page)).lines).toBe(2); // with the projected one

  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await counts(page)).dimensions).toBe(0);
  await expect.poll(async () => (await counts(page)).lines).toBe(1);
});
