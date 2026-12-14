/**
 * The agent tools against the real kernel: what an agent following the skill
 * does, recomputed, so body IDs, profiles and frames are the kernel's own.
 */
import { Design } from '@extrudo/api';
import { describe, expect, it } from 'vitest';
import type { AgentReply } from '../platform/agent';
import { kernelHost } from './kernelTesting';
import { fakeContext } from './testing';
import { runTool } from './tools';

const textOf = (reply: AgentReply) => (reply.result.content[0] as { text: string }).text;
const jsonOf = (reply: AgentReply) => JSON.parse(textOf(reply));
/** A box to 0.01 mm (an arc's extent comes from its tessellation; `+ 0` turns -0 into 0). */
const roundBox = ({ box }: { box: { min: number[]; max: number[] } }) => ({
  min: box.min.map((v) => Math.round(v * 100) / 100 + 0),
  max: box.max.map((v) => Math.round(v * 100) / 100 + 0),
});

async function open() {
  const k = await kernelHost(Design.create({ name: 'Agent' }).toJSON());
  const ctx = fakeContext(k.host, [], { settleMs: 30_000 });
  const call = (name: string, args: Record<string, unknown> = {}) => runTool(name, args, ctx);
  return { ...k, call };
}

/** A sketch of one rectangle and its extrude; answers the extrude's id. */
async function plate(
  call: (name: string, args?: Record<string, unknown>) => Promise<AgentReply>,
  inputs: Record<string, unknown> = {},
  at: [number, number] = [0, 0],
) {
  const sketch = jsonOf(
    await call('add_sketch', {
      plane: 'xy',
      shapes: [{ shape: 'rectangle', from: at, to: [at[0] + 40, at[1] + 20] }],
    }),
  ).result;
  const added = jsonOf(
    await call('add_feature', {
      type: 'extrude',
      inputs: { profiles: sketch.profiles, distance: '5 mm', ...inputs },
    }),
  );
  expect(added.problems).toEqual([]);
  return added.result[0].id as string;
}

describe('the agent tools on the real kernel', { timeout: 60_000 }, () => {
  it('joins into a body named by its feature id, as the skill says (#84)', async () => {
    const { call, dispose } = await open();
    const first = await plate(call);
    const bodies = jsonOf(await call('get_bodies'));
    expect(bodies.map((b: { id: string }) => b.id)).toEqual([`${first}:0`]);

    const sketch = jsonOf(
      await call('add_sketch', {
        plane: 'xy',
        shapes: [{ shape: 'rectangle', from: [10, 5], to: [20, 15] }],
      }),
    ).result;
    const joined = jsonOf(
      await call('add_feature', {
        type: 'extrude',
        inputs: {
          profiles: sketch.profiles,
          distance: '10 mm',
          operation: 'join',
          bodies: [{ kind: 'body', id: first }],
        },
      }),
    );
    expect(joined.problems).toEqual([]);
    const after = jsonOf(await call('get_bodies'));
    expect(after).toHaveLength(1);
    expect(after[0].volume).toBeCloseTo(40 * 20 * 5 + 10 * 10 * 5, 3);
    dispose();
  });

  it('refuses a body that is not there with its path, and changes nothing (#84)', async () => {
    const { call, store, dispose } = await open();
    await plate(call);
    const before = store.getState().doc;
    const refused = await call('add_feature', {
      type: 'shell',
      inputs: { bodies: [{ kind: 'body', id: 'nothing:0' }], thickness: '1 mm' },
    });
    expect(refused.result.isError).toBe(true);
    expect(textOf(refused)).toMatch(/^bodies\.0: There is no body "nothing:0"/);
    expect(store.getState().doc).toBe(before);
    dispose();
  });

  it('asks which body when the feature made several', async () => {
    const { call, dispose } = await open();
    const sketch = jsonOf(
      await call('add_sketch', {
        plane: 'xy',
        shapes: [
          { shape: 'rectangle', from: [0, 0], to: [10, 10] },
          { shape: 'rectangle', from: [20, 0], to: [30, 10] },
        ],
      }),
    ).result;
    const two = jsonOf(
      await call('add_feature', {
        type: 'extrude',
        inputs: { profiles: sketch.profiles, distance: '5 mm' },
      }),
    ).result[0];
    const ids = jsonOf(await call('get_bodies')).map((b: { id: string }) => b.id);
    expect(ids).toEqual([`${two.id}:0`, `${two.id}:1`]);
    const refused = await call('add_feature', {
      type: 'shell',
      inputs: { bodies: [{ kind: 'body', id: two.id }], thickness: '1 mm' },
    });
    expect(textOf(refused)).toBe(
      `bodies.0: ${two.name} made 2 bodies: name one, ${two.id}:0, ${two.id}:1.`,
    );
    dispose();
  });
  it('colours two bodies, each one undo step (#83)', async () => {
    const { call, dispose } = await open();
    const a = await plate(call);
    const b = await plate(call, {}, [50, 0]);
    const red = jsonOf(await call('set_body_appearance', { id: `${a}:0`, color: '#FF0000' }));
    expect(red.done).toMatch(/^Agent: Change Body\d+$/);
    expect(red.result).toMatchObject({ id: `${a}:0`, color: '#ff0000', visible: true });
    await call('set_body_appearance', { id: b, color: '#00ff00', opacity: 0.5, name: 'Lid' });
    const bodies = jsonOf(await call('get_bodies'));
    expect(bodies.map((x: Record<string, unknown>) => [x.id, x.name, x.color, x.opacity])).toEqual([
      [`${a}:0`, expect.stringMatching(/^Body/), '#ff0000', undefined],
      [`${b}:0`, 'Lid', '#00ff00', 0.5],
    ]);
    expect(jsonOf(await call('undo')).undone).toMatch(/^Agent: Change Body\d+$/);
    const undone = jsonOf(await call('get_bodies'));
    expect(undone[1].color).toBeUndefined();
    expect(undone[0].color).toBe('#ff0000');
    const hidden = jsonOf(await call('set_body_appearance', { id: `${a}:0`, visible: false }));
    expect(hidden.result.visible).toBe(false);
    expect(textOf(await call('set_body_appearance', { id: 'x:0', color: '#000000' }))).toMatch(
      /^id: There is no body "x:0"/,
    );
    expect(textOf(await call('set_body_appearance', { id: `${a}:0`, color: 'red' }))).toBe(
      'color: A colour is #rrggbb.',
    );
    dispose();
  });
  it('tells a ring from the hole inside it by area, holes and shapes (#85)', async () => {
    const { call, dispose } = await open();
    const sketch = jsonOf(
      await call('add_sketch', {
        plane: 'xy',
        shapes: [
          { shape: 'rectangle', from: [0, 0], to: [40, 30] },
          { shape: 'rectangle', from: [10, 10], to: [30, 20] },
        ],
      }),
    ).result;
    expect(sketch.regions).toHaveLength(2);
    expect(sketch.regions.map((r: { profile: unknown }) => r.profile)).toEqual(sketch.profiles);
    const ring = sketch.regions.find((r: { holes: unknown[] }) => r.holes.length === 1);
    const inner = sketch.regions.find((r: { holes: unknown[] }) => r.holes.length === 0);
    expect(ring).toMatchObject({
      area: 40 * 30 - 20 * 10,
      box: { min: [0, 0], max: [40, 30] },
      centroid: [20, 15],
      shapes: [0, 1],
    });
    expect(ring.outer).toHaveLength(4);
    expect(inner).toMatchObject({ area: 200, box: { min: [10, 10], max: [30, 20] }, shapes: [1] });
    // get_feature answers the same regions, without shapes.
    const detail = jsonOf(await call('get_feature', { id: sketch.id }));
    expect(detail.regions.map((r: { area: number }) => r.area)).toEqual(
      sketch.regions.map((r: { area: number }) => r.area),
    );
    expect(detail.regions[0].shapes).toBeUndefined();
    // Extruding the ring alone makes the hollow frame.
    await call('add_feature', {
      type: 'extrude',
      inputs: { profiles: [ring.profile], distance: '5 mm' },
    });
    expect(jsonOf(await call('get_bodies'))[0].volume).toBeCloseTo(1000 * 5, 3);
    dispose();
  });
  it("answers a sketch's frame, on origin and construction planes, and curve references (#86)", async () => {
    const { call, dispose } = await open();
    const front = jsonOf(
      await call('add_sketch', {
        plane: 'xz',
        shapes: [{ shape: 'rectangle', from: [0, 0], to: [10, 10] }],
      }),
    ).result;
    expect(front.frame).toEqual({
      origin: [0, 0, 0],
      xDir: [1, 0, 0],
      yDir: [0, 0, 1],
      normal: [0, -1, 0],
    });
    const [plane] = jsonOf(
      await call('add_feature', {
        type: 'offsetPlane',
        inputs: { plane: { kind: 'plane', id: 'origin:xz' }, distance: '-60 mm' },
      }),
    ).result;
    const onPlane = jsonOf(
      await call('add_sketch', {
        plane: { kind: 'plane', id: plane.id },
        shapes: [
          { shape: 'rectangle', from: [5, 0], to: [10, 10] },
          { shape: 'line', from: [0, 0], to: [0, 10] },
        ],
      }),
    );
    expect(onPlane.problems).toEqual([]);
    expect(onPlane.result.frame.origin).toEqual([0, 60, 0]);
    expect(onPlane.result.frame.normal).toEqual([0, -1, 0]);
    const detail = jsonOf(await call('get_feature', { id: onPlane.result.id }));
    expect(detail.frame).toEqual(onPlane.result.frame);
    const axis = detail.curves.at(-1);
    expect(axis.ref).toEqual({ kind: 'sketchEntity', id: `${onPlane.result.id}/${axis.id}` });
    // A revolve about that line: a tube 10 mm tall from r = 5 to r = 10.
    const revolved = jsonOf(
      await call('add_feature', {
        type: 'revolve',
        inputs: { profiles: onPlane.result.profiles, axis: axis.ref },
      }),
    );
    expect(revolved.problems).toEqual([]);
    const bodies = jsonOf(await call('get_bodies'));
    expect(bodies.at(-1).volume).toBeCloseTo(Math.PI * (100 - 25) * 10, 0);
    dispose();
  });
  it('finds overlapping bodies, not touching ones (#89)', async () => {
    const { call, dispose } = await open();
    const cube = async (x: number) =>
      jsonOf(
        await call('add_feature', {
          type: 'box',
          inputs: { length: '20 mm', width: '20 mm', height: '20 mm', x: `${x} mm` },
        }),
      ).result[0].id as string;
    const a = await cube(0);
    const b = await cube(10);
    const c = await cube(40);
    const d = await cube(60);
    expect(jsonOf(await call('check_interference'))).toEqual({
      checked: [`${a}:0`, `${b}:0`, `${c}:0`, `${d}:0`],
      interferences: [
        {
          a: `${a}:0`,
          b: `${b}:0`,
          volume: 4000,
          box: { min: [0, -10, 0], max: [10, 10, 20] },
        },
      ],
    });
    // Only the two that touch face to face: nothing.
    expect(
      jsonOf(
        await call('check_interference', {
          bodies: [
            { kind: 'body', id: c },
            { kind: 'body', id: `${d}:0` },
          ],
        }),
      ),
    ).toEqual({ checked: [`${c}:0`, `${d}:0`], interferences: [] });
    // A hidden body is left out and named; one visible body is an error, not [].
    for (const id of [b, c, d]) await call('set_body_appearance', { id, visible: false });
    const one = await call('check_interference');
    expect(one.result.isError).toBe(true);
    expect(textOf(one)).toBe(
      `Only one body to check (${a}:0 Body1): interference needs two. Hidden: ${b}:0, ${c}:0, ${d}:0. Pass \`bodies\` to check hidden ones.`,
    );
    const named = jsonOf(
      await call('check_interference', {
        bodies: [
          { kind: 'body', id: a },
          { kind: 'body', id: b },
        ],
      }),
    );
    expect(named.checked).toEqual([`${a}:0`, `${b}:0`]);
    expect(named.hidden).toBeUndefined();
    expect(named.interferences).toHaveLength(1);
    dispose();
  });
  it('takes a floor plan: one body from the top, cut at z = 10, apart from the view (#88)', async () => {
    const { call, host, dispose } = await open();
    const asked: unknown[][] = [];
    host.snapshot = async (...args) => {
      asked.push(args);
      return new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });
    };
    const box = jsonOf(
      await call('add_feature', {
        type: 'box',
        inputs: { length: '20 mm', width: '20 mm', height: '20 mm' },
      }),
    ).result[0].id;
    // No inputs: as before.
    expect((await call('screenshot')).result.content[0]?.type).toBe('image');
    await call('screenshot', {
      view: 'top',
      bodies: [{ kind: 'body', id: box }],
      section: { plane: 'xy', offset: '10 mm' },
      overlays: false,
      size: 1024,
    });
    expect(asked).toEqual([
      [768, undefined],
      [
        1024,
        {
          view: 'top',
          overlays: false,
          bodies: [`${box}:0`],
          section: { origin: [0, 0, 10], normal: [0, 0, 1] },
        },
      ],
    ]);
    const refused = await call('screenshot', { section: { plane: 'xy', offset: 'ten' } });
    expect(textOf(refused)).toBe("section.offset: a number of mm or '10 mm'.");
    expect(textOf(await call('screenshot', { size: 100 }))).toMatch(/^size: /);
    dispose();
  });

  it('keeps expression coordinates as dimensions, so the sketch follows a parameter (#103)', async () => {
    const { call, dispose } = await open();
    await call('set_parameter', { name: 'wall_t', expression: '3 mm' });
    const sketch = jsonOf(
      await call('add_sketch', {
        plane: 'xy',
        shapes: [
          { shape: 'rectangle', from: ['-40 mm + wall_t', '-5 mm + wall_t'], to: [37, 52] },
          { shape: 'circle', center: [100, 'wall_t'], diameter: 4 },
          {
            shape: 'polyline',
            points: [
              ['150 mm + wall_t', 0],
              [170, 0],
              [170, 20],
            ],
            closed: true,
          },
          { shape: 'slot', from: [200, 0], to: [220, 0], width: '2 * wall_t' },
        ],
      }),
    ).result;
    const byX = (regions: { box: { min: number[]; max: number[] } }[]) =>
      regions.map(roundBox).sort((a, b) => (a.min[0] as number) - (b.min[0] as number));
    expect(byX(sketch.regions)).toEqual([
      { min: [-37, -2], max: [37, 52] },
      { min: [98, 1], max: [102, 5] },
      { min: [153, 0], max: [170, 20] },
      { min: [197, -3], max: [223, 3] },
    ]);
    const extrude = jsonOf(
      await call('add_feature', {
        type: 'extrude',
        inputs: { profiles: [sketch.profiles[0]], distance: '5 mm' },
      }),
    );
    expect(extrude.problems).toEqual([]);
    const box = async () => roundBox(jsonOf(await call('get_bodies'))[0]);
    expect(await box()).toEqual({ min: [-37, -2, 0], max: [37, 52, 5] });

    const changed = jsonOf(await call('set_parameter', { name: 'wall_t', expression: '5 mm' }));
    expect(changed.problems).toEqual([]);
    expect(await box()).toEqual({ min: [-35, 0, 0], max: [37, 52, 5] });
    // The other shapes followed too, and the polyline stayed closed.
    const after = jsonOf(await call('get_feature', { id: sketch.id }));
    expect(byX(after.regions)).toEqual([
      { min: [-35, 0], max: [37, 52] },
      { min: [98, 3], max: [102, 7] },
      { min: [155, 0], max: [170, 20] },
      { min: [195, -5], max: [225, 5] },
    ]);
    dispose();
  });

  it("draws an arc on its through point's side, whichever side that is (#104)", async () => {
    const { call, dispose } = await open();
    const sketch = jsonOf(
      await call('add_sketch', {
        plane: 'xz',
        shapes: [
          { shape: 'arc', start: [-72, 20], end: [-72, 52], through: [-88, 36] },
          { shape: 'line', from: [-72, 52], to: [-72, 20] },
          { shape: 'arc', start: [70, 20], end: [70, 52], through: [86, 36] },
          { shape: 'line', from: [70, 52], to: [70, 20] },
        ],
      }),
    ).result;
    const boxes = sketch.regions.map(roundBox);
    expect(boxes).toEqual(
      expect.arrayContaining([
        { min: [-88, 20], max: [-72, 52] },
        { min: [70, 20], max: [86, 52] },
      ]),
    );
    dispose();
  });

  it('an annotation on a cap face follows a parameter and detaches when the feature goes (ADR-0126)', async () => {
    const { call, dispose } = await open();
    await call('set_parameter', { name: 'thickness', expression: '5 mm' });
    const extrude = await plate(call, { distance: 'thickness' });
    const face = `extrude:${extrude}:cap:end`;
    const added = jsonOf(
      await call('add_annotation', { text: 'Hole M4 here', anchor: { face, at: [10, 5, 5] } }),
    );
    expect(added.problems).toEqual([]);
    expect(added.result.number).toBe(1);
    let [note] = jsonOf(await call('list_annotations'));
    expect(note.anchor).toEqual({
      kind: 'model',
      status: 'ok',
      at: [10, 5, 5],
      normal: [0, 0, 1],
      face,
      body: `${extrude}:0`,
      feature: extrude,
    });
    // The face's centre without `at`; a name that isn't there is refused.
    const centre = jsonOf(await call('add_annotation', { text: 'Centre', anchor: { face } }));
    expect(centre.result.number).toBe(2);
    const missing = await call('add_annotation', {
      text: 'x',
      anchor: { face: 'extrude:no:cap:end' },
    });
    expect(missing.result.isError).toBe(true);
    expect(textOf(missing)).toMatch(/^anchor\.face: There is no face/);

    await call('set_parameter', { name: 'thickness', expression: '12 mm' });
    [note] = jsonOf(await call('list_annotations'));
    expect(note.anchor.status).toBe('ok');
    expect(note.anchor.at).toEqual([10, 5, 12]);
    const listed = jsonOf(await call('list_annotations'));
    expect(listed[1].anchor.at).toEqual([20, 10, 12]);
    expect(jsonOf(await call('get_design')).annotations).toEqual([
      { number: 1, text: 'Hole M4 here', status: 'ok' },
      { number: 2, text: 'Centre', status: 'ok' },
    ]);

    await call('remove', { id: extrude });
    [note] = jsonOf(await call('list_annotations'));
    expect(note.anchor).toMatchObject({ kind: 'model', status: 'detached', at: [10, 5, 5], face });
    dispose();
  });

  it('sets many parameters in one recompute and one undo step (ADR-0171 §1)', async () => {
    const { call, store, recomputes, dispose } = await open();
    const made = jsonOf(
      await call('set_parameters', {
        parameters: [
          { name: 'len', expression: '40 mm', group: 'Size' },
          { name: 'half', expression: 'len / 2', group: 'Size' },
          { name: 'thick', expression: '5 mm' },
        ],
      }),
    );
    expect(made.problems).toEqual([]);
    const sketch = jsonOf(
      await call('add_sketch', {
        plane: 'xy',
        shapes: [{ shape: 'rectangle', from: [0, 0], to: ['len', 'half'] }],
      }),
    ).result;
    await call('add_feature', {
      type: 'extrude',
      inputs: { profiles: sketch.profiles, distance: 'thick' },
    });
    const box = async () => roundBox(jsonOf(await call('get_bodies'))[0]);
    expect(await box()).toEqual({ min: [0, 0, 0], max: [40, 20, 5] });

    const before = recomputes();
    const steps = store.getState().undoLabel;
    const changed = jsonOf(
      await call('set_parameters', {
        parameters: [
          { name: 'len', expression: '60 mm' },
          { name: 'thick', expression: '8 mm' },
          { name: 'extra', expression: 'thick + 1 mm' },
        ],
      }),
    );
    expect(changed.problems).toEqual([]);
    expect(recomputes() - before).toBe(1);
    expect(await box()).toEqual({ min: [0, 0, 0], max: [60, 30, 8] });
    expect(store.getState().undoLabel).toBe('Agent: Set 3 parameters');
    store.getState().undo();
    expect(store.getState().undoLabel).toBe(steps);
    dispose();
  });

  it('puts a feature before a later fillet and recomputes without problems (ADR-0171 §2)', async () => {
    const { call, store, dispose } = await open();
    const plateId = jsonOf(
      await call('add_feature', {
        type: 'box',
        name: 'Plate',
        inputs: { length: '50 mm', width: '30 mm', height: '4 mm' },
      }),
    ).result[0].id;
    const upright = jsonOf(
      await call('add_feature', {
        type: 'box',
        name: 'Upright',
        inputs: { x: '-23 mm', length: '4 mm', width: '30 mm', height: '40 mm', operation: 'join' },
      }),
    ).result[0].id;
    const fillet = jsonOf(
      await call('add_feature', {
        type: 'fillet',
        inputs: {
          edges: { edgeBetween: [`box:${plateId}:cap:end`, `box:${upright}:side:right`] },
          radius: '3 mm',
        },
      }),
    ).result[0].id;
    const hole = jsonOf(
      await call('add_feature', {
        type: 'cylinder',
        name: 'Hole',
        inputs: { x: '8 mm', diameter: '4.5 mm', height: '4 mm', operation: 'cut' },
        before: fillet,
      }),
    );
    expect(hole.problems).toEqual([]);
    expect(store.getState().doc.features.map((f) => f.name)).toEqual([
      'Plate',
      'Upright',
      'Hole',
      'Fillet1',
    ]);
    const fixed = jsonOf(await call('get_design'));
    expect(fixed.timeline.map((f: { status: string }) => f.status)).toEqual([
      'ok',
      'ok',
      'ok',
      'ok',
    ]);
    // The fillet moved back in front of the hole: still fine (it uses neither).
    const moved = jsonOf(await call('move_feature', { id: fillet, before: hole.result[0].id }));
    expect(moved.problems).toEqual([]);
    dispose();
  });

  it("gives a sketch's curves their geometry, from add_sketch and from get_feature (ADR-0171 §7)", async () => {
    const { call, dispose } = await open();
    const drawn = jsonOf(
      await call('add_sketch', {
        plane: 'xy',
        shapes: [
          { shape: 'rectangle', from: [0, 0], to: [40, 20] },
          { shape: 'circle', center: [100, 5], diameter: 8 },
          { shape: 'arc', start: [0, 50], end: [20, 50], through: [10, 60] },
        ],
      }),
    );
    const curves = drawn.result.curves as {
      id: string;
      type: string;
      shape: number;
      from?: number[];
      to?: number[];
      center?: number[];
      radius?: number;
      ref: { kind: string; id: string };
    }[];
    const rectangle = curves.filter((c) => c.shape === 0);
    // Four lines, always in this order, each from its start to its end.
    expect(rectangle.map((c) => [c.type, c.from, c.to])).toEqual([
      ['line', [0, 0], [40, 0]],
      ['line', [40, 0], [40, 20]],
      ['line', [40, 20], [0, 20]],
      ['line', [0, 20], [0, 0]],
    ]);
    const circle = curves.find((c) => c.shape === 1);
    expect(circle).toMatchObject({ type: 'circle', center: [100, 5], radius: 4 });
    expect(circle?.from).toBeUndefined();
    const arc = curves.find((c) => c.shape === 2);
    expect(arc).toMatchObject({
      type: 'arc',
      center: expect.any(Array),
      radius: expect.any(Number),
    });
    expect(arc?.from).toBeDefined();
    expect(arc?.to).toBeDefined();
    expect(circle?.ref).toEqual({ kind: 'sketchEntity', id: `${drawn.result.id}/${circle?.id}` });
    // get_feature gives the same curves, without the shape index.
    const read = jsonOf(await call('get_feature', { id: drawn.result.id }));
    expect(read.curves).toEqual(curves.map(({ shape: _shape, ...rest }) => rest));
    // A centred rectangle: the four sides go round from the bottom-left corner.
    const centred = jsonOf(
      await call('add_sketch', {
        plane: 'xy',
        shapes: [{ shape: 'centeredRectangle', center: [0, 0], corner: [10, 5] }],
      }),
    ).result.curves as { type: string; from?: number[]; to?: number[]; construction?: boolean }[];
    expect(centred.filter((c) => !c.construction).map((c) => [c.from, c.to])).toEqual([
      [
        [-10, -5],
        [10, -5],
      ],
      [
        [10, -5],
        [10, 5],
      ],
      [
        [10, 5],
        [-10, 5],
      ],
      [
        [-10, 5],
        [-10, -5],
      ],
    ]);
    expect(centred.filter((c) => c.construction)).toHaveLength(2);
    dispose();
  });

  describe('measuring by name (ADR-0171 slice 2)', () => {
    type Call = (name: string, args?: Record<string, unknown>) => Promise<AgentReply>;
    type Face = { name: string; surface: string; normal?: number[]; radius?: number };
    type Edge = { name: string; length: number; faces?: string[]; edgeBetween?: string[] };

    const box = async (call: Call, inputs: Record<string, unknown> = {}) =>
      `${jsonOf(await call('add_feature', { type: 'box', inputs: { length: '40 mm', width: '30 mm', height: '10 mm', ...inputs } })).result[0].id}:0`;

    it('measures two opposite side faces: distance 40, angle 0 (planes are undirected)', async () => {
      const { call, dispose } = await open();
      const body = await box(call);
      const topology = jsonOf(await call('get_topology', { body }));
      expect(topology.counts).toEqual({ faces: 6, edges: 12, vertices: 8 });
      expect(topology.edges).toBeUndefined();
      const x = (nx: number) =>
        (topology.faces as Face[]).find((f) => f.normal?.[0] === nx)?.name as string;
      const answer = jsonOf(
        await call('measure', {
          items: [
            { body, face: x(1) },
            { body, face: x(-1) },
          ],
        }),
      );
      expect(answer.items.map((i: { face: string }) => i.face)).toEqual([x(1), x(-1)]);
      expect(answer.items[0]).toMatchObject({ body, kind: 'face', area: 300, surface: 'plane' });
      expect(answer.pair.distance).toBe(40);
      expect(answer.pair.angle).toBe(0);
      // A name the body doesn't have: refused with the path, nothing else changes.
      const refused = await call('measure', {
        items: [
          { body, face: x(1) },
          { body, face: 'nope' },
        ],
      });
      expect(refused.result.isError).toBe(true);
      expect(textOf(refused)).toBe(
        `items.1.face: ${body} has no face named nope. get_topology lists a body's face and edge names.`,
      );
      dispose();
    });

    it('measures the clearance between two bodies 0.1 mm apart', async () => {
      const { call, dispose } = await open();
      const a = await box(call);
      // 40 mm long, centred on x = 0: the next one starts 0.1 mm past the first's end.
      const b = await box(call, { x: '40.1 mm' });
      const answer = jsonOf(await call('measure', { items: [{ body: a }, { body: b }] }));
      expect(answer.items.map((i: { kind: string }) => i.kind)).toEqual(['body', 'body']);
      expect(answer.pair.distance).toBe(0.1);
      dispose();
    });

    it('lists a through hole as a cylinder face with radius 3', async () => {
      const { call, dispose } = await open();
      const body = await box(call);
      const cut = jsonOf(
        await call('add_feature', {
          type: 'cylinder',
          inputs: { diameter: '6 mm', height: '12 mm', operation: 'cut' },
        }),
      );
      expect(cut.problems).toEqual([]);
      const topology = jsonOf(await call('get_topology', { body }));
      const cylinders = (topology.faces as Face[]).filter((f) => f.surface === 'cylinder');
      expect(cylinders.map((f) => f.radius)).toEqual([3]);
      dispose();
    });

    it('fillets an edge given as the edgeBetween that get_topology lists', async () => {
      const { call, dispose } = await open();
      const body = await box(call);
      const topology = jsonOf(await call('get_topology', { body, edges: true }));
      const edge = (topology.edges as Edge[]).find((e) => e.edgeBetween !== undefined) as Edge;
      expect(edge.faces).toBeUndefined();
      const filleted = jsonOf(
        await call('add_feature', {
          type: 'fillet',
          inputs: { edges: { edgeBetween: edge.edgeBetween }, radius: '2 mm' },
        }),
      );
      expect(filleted.problems).toEqual([]);
      const [{ volume }] = jsonOf(await call('get_bodies'));
      expect(volume).toBeCloseTo(12000 - (1 - Math.PI / 4) * 4 * edge.length, 2);
      dispose();
    });

    it('a chamfer too large for its edge blames it by two face names that get_topology lists', async () => {
      const { call, dispose } = await open();
      const body = await box(call);
      const before = jsonOf(await call('get_topology', { body, edges: true }));
      const edges = before.edges as Edge[];
      const picked = edges.find((e) => e.edgeBetween !== undefined) as Edge;
      const failed = jsonOf(
        await call('add_feature', {
          type: 'chamfer',
          inputs: { edges: { edgeBetween: picked.edgeBetween }, distance: '50 mm' },
        }),
      );
      expect(failed.problems).toHaveLength(1);
      const problem = failed.problems[0];
      expect(problem.status).toBe('error');
      expect(problem.message).toMatch(/too large/);
      expect(problem.edges).toHaveLength(1);
      const blamed = problem.edges[0];
      expect(blamed.body).toBe(body);
      expect(blamed.edge).toBe(picked.name);
      expect([...blamed.edgeBetween].sort()).toEqual([...(picked.edgeBetween ?? [])].sort());
      expect(edges.map((e) => e.name)).toContain(blamed.edge);
      const faces = (before.faces as Face[]).map((f) => f.name);
      for (const face of blamed.edgeBetween) expect(faces).toContain(face);
      expect(blamed.at).toHaveLength(3);
      // The same answer from get_design.
      const entry = jsonOf(await call('get_design')).timeline.at(-1);
      expect(entry.edges).toEqual(problem.edges);
      dispose();
    });
  });
});

describe('editing a sketch on the real solver and kernel (ADR-0171 slice 3)', {
  timeout: 60_000,
}, () => {
  type Curve = { id: string; type: string; from?: number[]; to?: number[]; shape?: number };
  type Dimension = {
    id: string;
    parameter?: string;
    expression: string;
    value: number;
    on: string[];
  };
  const sketchData = (
    doc: { features: { id: string; inputs: Record<string, unknown> }[] },
    id: string,
  ) =>
    (doc.features.find((f) => f.id === id)?.inputs.sketch as { sketch: unknown } | undefined)
      ?.sketch;

  it('says what is still free: plain numbers leave curves free, expressions pin them', async () => {
    const { call, dispose } = await open();
    const plain = jsonOf(
      await call('add_sketch', {
        plane: 'xy',
        shapes: [{ shape: 'rectangle', from: [0, 0], to: [40, 20] }],
      }),
    ).result;
    expect(plain.freedom.dof).toBeGreaterThan(0);
    expect([...plain.freedom.free].sort()).toEqual(plain.curves.map((c: Curve) => c.id).sort());
    await call('set_parameters', {
      parameters: [
        { name: 'x0', expression: '5 mm' },
        { name: 'y0', expression: '2 mm' },
        { name: 'w', expression: '40 mm' },
        { name: 'h', expression: '20 mm' },
      ],
    });
    const pinned = jsonOf(
      await call('add_sketch', {
        plane: 'xy',
        shapes: [{ shape: 'rectangle', from: ['x0', 'y0'], to: [45, 22], width: 'w', height: 'h' }],
      }),
    ).result;
    expect(pinned.freedom).toEqual({ dof: 0 });
    // get_feature says the same.
    expect(jsonOf(await call('get_feature', { id: pinned.id })).freedom).toEqual({ dof: 0 });
    dispose();
  });

  it('moves a corner with set: the joined line follows, ids and the extrude stay', async () => {
    const { call, dispose } = await open();
    const sketch = jsonOf(
      await call('add_sketch', {
        plane: 'xy',
        shapes: [{ shape: 'rectangle', from: [0, 0], to: [40, 20] }],
      }),
    ).result;
    const [bottom, right, top] = sketch.curves as Curve[];
    const extrude = jsonOf(
      await call('add_feature', {
        type: 'extrude',
        inputs: { profiles: sketch.profiles, distance: '5 mm' },
      }),
    );
    expect(extrude.problems).toEqual([]);
    const edited = jsonOf(
      await call('edit_sketch', {
        id: sketch.id,
        set: [
          { curve: bottom?.id, to: [50, 0] },
          { curve: top?.id, from: [50, 20] },
        ],
      }),
    );
    expect(edited.problems).toEqual([]);
    const curves = edited.result.curves as Curve[];
    expect(curves.map((c) => c.id)).toEqual(sketch.curves.map((c: Curve) => c.id));
    const byId = new Map(curves.map((c) => [c.id, c]));
    expect(byId.get(bottom?.id as string)?.to).toEqual([50, 0]);
    // The right side's ends were joined to the corners: they came along.
    expect(byId.get(right?.id as string)).toMatchObject({ from: [50, 0], to: [50, 20] });
    expect(edited.result.unmet).toBeUndefined();
    expect(edited.result.profiles).toEqual(sketch.profiles);
    expect(jsonOf(await call('get_bodies'))[0].volume).toBeCloseTo(50 * 20 * 5, 3);
    dispose();
  });

  it('lets a dimension take a move back, and says so in unmet', async () => {
    const { call, dispose } = await open();
    await call('set_parameters', {
      parameters: [
        { name: 'x0', expression: '0 mm' },
        { name: 'y0', expression: '0 mm' },
      ],
    });
    const sketch = jsonOf(
      await call('add_sketch', {
        plane: 'xy',
        shapes: [
          {
            shape: 'rectangle',
            from: ['x0', 'y0'],
            to: [40, 20],
            width: '40 mm',
            height: '20 mm',
          },
        ],
      }),
    ).result;
    expect(sketch.freedom).toEqual({ dof: 0 });
    const right = (sketch.curves as Curve[])[1];
    const edited = jsonOf(
      await call('edit_sketch', {
        id: sketch.id,
        set: [{ curve: right?.id, from: [50, 0], to: [50, 20] }],
      }),
    );
    expect(edited.result.unmet).toEqual([0]);
    const after = (edited.result.curves as Curve[]).find((c) => c.id === right?.id);
    expect(after).toMatchObject({ from: [40, 0], to: [40, 20] });
    dispose();
  });

  it('gives a dimension a new expression, and the body follows', async () => {
    const { call, dispose } = await open();
    const sketch = jsonOf(
      await call('add_sketch', {
        plane: 'xy',
        shapes: [{ shape: 'rectangle', from: [0, 0], to: [40, 20], width: '40 mm' }],
      }),
    ).result;
    await call('add_feature', {
      type: 'extrude',
      inputs: { profiles: sketch.profiles, distance: '5 mm' },
    });
    expect(jsonOf(await call('get_bodies'))[0].volume).toBeCloseTo(40 * 20 * 5, 3);
    const [width] = jsonOf(await call('get_feature', { id: sketch.id })).dimensions as Dimension[];
    expect(width).toMatchObject({ expression: '40 mm', value: 40 });
    const edited = jsonOf(
      await call('edit_sketch', {
        id: sketch.id,
        dimensions: [{ id: width?.id, expression: '55 mm' }],
      }),
    );
    expect(edited.problems).toEqual([]);
    expect(edited.result.dimensions[0]).toMatchObject({ expression: '55 mm', value: 55 });
    expect(jsonOf(await call('get_bodies'))[0].volume).toBeCloseTo(55 * 20 * 5, 3);
    dispose();
  });

  it('removes a hole, and refuses a dimension another expression uses', async () => {
    const { call, store, dispose } = await open();
    const sketch = jsonOf(
      await call('add_sketch', {
        plane: 'xy',
        shapes: [
          { shape: 'rectangle', from: [0, 0], to: [40, 20], width: '40 mm' },
          { shape: 'circle', center: [20, 10], diameter: 6 },
        ],
      }),
    ).result;
    const outer = sketch.regions.find((r: { holes: string[][] }) => r.holes.length === 1);
    expect(outer).toBeDefined();
    const circle = (sketch.curves as Curve[]).find((c) => c.type === 'circle');
    const edited = jsonOf(await call('edit_sketch', { id: sketch.id, remove: [circle?.id] }));
    expect(edited.result.regions).toHaveLength(1);
    expect(edited.result.regions[0].holes).toEqual([]);
    expect(edited.result.curves.map((c: Curve) => c.type)).not.toContain('circle');

    const [width] = edited.result.dimensions as Dimension[];
    await call('set_parameter', { name: 'twice', expression: `${width?.parameter} * 2` });
    const before = store.getState().doc;
    const refused = await call('edit_sketch', { id: sketch.id, remove: [width?.id] });
    expect(refused.result.isError).toBe(true);
    expect(textOf(refused)).toContain('twice');
    expect(store.getState().doc).toBe(before);
    dispose();
  });

  it('adds a circle with an expression diameter, measured from the existing origin point', async () => {
    const { call, store, dispose } = await open();
    await call('set_parameters', {
      parameters: [
        { name: 'x0', expression: '0 mm' },
        { name: 'hole_d', expression: '4 mm' },
      ],
    });
    const sketch = jsonOf(
      await call('add_sketch', {
        plane: 'xy',
        shapes: [{ shape: 'rectangle', from: ['x0', 0], to: [40, 20] }],
      }),
    ).result;
    const fixedPoints = () => {
      const data = sketchData(store.getState().doc as never, sketch.id) as {
        constraints: Record<string, { type: string }>;
      };
      return Object.values(data.constraints).filter((c) => c.type === 'fix').length;
    };
    expect(fixedPoints()).toBe(1);
    const dimensionsBefore = jsonOf(await call('get_feature', { id: sketch.id })).dimensions;
    const edited = jsonOf(
      await call('edit_sketch', {
        id: sketch.id,
        add: [{ shape: 'circle', center: ['x0 + 20 mm', 10], diameter: 'hole_d' }],
      }),
    );
    expect(edited.problems).toEqual([]);
    const added = (edited.result.curves as Curve[]).filter((c) => c.shape === 0);
    expect(added.map((c) => c.type)).toEqual(['circle']);
    expect(added[0]).toMatchObject({ center: [20, 10], radius: 2 });
    const dims = edited.result.dimensions as Dimension[];
    expect(dims.length).toBe(dimensionsBefore.length + 2);
    expect(dims.find((d) => d.expression === 'hole_d')).toMatchObject({
      value: 4,
      on: [added[0]?.id],
    });
    // The new horizontal coordinate measures from the one origin point the sketch had.
    expect(fixedPoints()).toBe(1);
    expect(edited.result.regions[0].holes).toHaveLength(1);
    dispose();
  });

  it('is one undo step with all four parts', async () => {
    const { call, store, dispose } = await open();
    const sketch = jsonOf(
      await call('add_sketch', {
        plane: 'xy',
        shapes: [
          { shape: 'rectangle', from: [0, 0], to: [40, 20], width: '40 mm' },
          { shape: 'circle', center: [10, 10], diameter: 4 },
        ],
      }),
    ).result;
    const before = sketchData(store.getState().doc as never, sketch.id);
    const curves = sketch.curves as Curve[];
    const circle = curves.find((c) => c.type === 'circle');
    const width = jsonOf(await call('get_feature', { id: sketch.id })).dimensions[0] as Dimension;
    const edited = jsonOf(
      await call('edit_sketch', {
        id: sketch.id,
        remove: [circle?.id],
        set: [{ curve: curves[1]?.id, from: [40, 0], to: [40, 30] }],
        dimensions: [{ id: width.id, expression: '50 mm' }],
        add: [{ shape: 'circle', center: [30, 10], diameter: 5 }],
      }),
    );
    expect(edited.problems).toEqual([]);
    expect(edited.done).toBe(`Agent: Edit ${sketch.name}`);
    expect(sketchData(store.getState().doc as never, sketch.id)).not.toEqual(before);
    await call('undo');
    expect(sketchData(store.getState().doc as never, sketch.id)).toEqual(before);
    dispose();
  });

  it('lists dimensions with parameter, expression, value and what they measure', async () => {
    const { call, dispose } = await open();
    await call('set_parameter', { name: 'wall', expression: '3 mm' });
    const sketch = jsonOf(
      await call('add_sketch', {
        plane: 'xy',
        shapes: [
          { shape: 'rectangle', from: [0, 'wall'], to: [40, 20], width: 'wall * 10' },
          { shape: 'arc', start: [60, 0], end: [80, 0], through: [70, 10], radius: '10 mm' },
        ],
      }),
    ).result;
    const curves = sketch.curves as Curve[];
    const dims = jsonOf(await call('get_feature', { id: sketch.id })).dimensions as Dimension[];
    const width = dims.find((d) => d.expression === 'wall * 10');
    expect(width).toMatchObject({ value: 30, on: [curves[0]?.id] });
    expect(width?.parameter).toMatch(/^d\d+$/);
    // The vertical coordinate: from the origin point (left out) to the first corner.
    expect(dims.find((d) => d.expression === 'wall')).toMatchObject({
      value: 3,
      on: [curves[0]?.id],
    });
    const arc = curves.find((c) => c.type === 'arc');
    expect(dims.find((d) => d.expression === '10 mm')).toMatchObject({ value: 10, on: [arc?.id] });
    dispose();
  });
});
