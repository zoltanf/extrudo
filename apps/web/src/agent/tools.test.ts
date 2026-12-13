import { Design } from '@extrudo/api';
import {
  type AnnotationId,
  addAnnotation,
  addParameter as addParameterCommand,
  type BodyId,
  type ExtrudoDocument,
  type GeomFingerprint,
  type GeomRef,
  moveTimelineMarker,
  renameFeature,
  type SketchData,
  updateBody,
  updateParameter,
} from '@extrudo/core';
import type { ProjectSummary } from '@extrudo/storage';
import { describe, expect, it, vi } from 'vitest';
import type { AgentReply } from '../platform/agent';
import type { SnapshotOptions } from '../viewport/snapshotView';
import type { AgentHost } from './host';
import { TOOL_NAMES, toolDefinitions } from './schemas';
import { NO_SHEET_KERNEL } from './sheetTools';
import { fakeContext, fakeHost } from './testing';
import {
  type AgentContext,
  BUSY,
  createPacer,
  expandShorthands,
  NO_DESIGN,
  NOT_FOR_AGENTS,
  plainInput,
  resolveBodyRefs,
  runTool,
} from './tools';

function plate(): ExtrudoDocument {
  const d = Design.create({ name: 'Plate' });
  d.parameter('thickness', '5 mm');
  const sketch = d.sketch(d.origin.xy, (k) => {
    k.rectangle([0, 0], [40, 20]);
  });
  d.extrude({ profiles: sketch.profileAt([10, 10]), distance: 'thickness' });
  return d.toJSON();
}

const plateHost = (doc = plate()) => fakeHost(doc, 'p1');

const designs: ProjectSummary[] = [
  {
    id: 'p1',
    name: 'Plate',
    created: 0,
    modified: 0,
    hasThumbnail: false,
  } as unknown as ProjectSummary,
  {
    id: 'p2',
    name: 'Old',
    created: 0,
    modified: 0,
    hasThumbnail: false,
    trashed: true,
  } as unknown as ProjectSummary,
];

function context(host: AgentHost | undefined, extra: Partial<AgentContext> = {}) {
  return fakeContext(host, designs, extra);
}

const textOf = (reply: AgentReply) => (reply.result.content[0] as { text: string }).text;
const jsonOf = (reply: AgentReply) => JSON.parse(textOf(reply));

describe('the agent tools (ADR-0087 §5)', () => {
  it('lists every tool with an object schema', () => {
    const tools = toolDefinitions();
    expect(tools.map((t) => t.name)).toEqual(TOOL_NAMES);
    for (const tool of tools) {
      expect(tool.inputSchema.type).toBe('object');
      expect(tool.description.length).toBeGreaterThan(10);
      expect(tool.name).toMatch(/^[a-z][a-z_]*$/);
    }
    const add = tools.find((t) => t.name === 'add_feature');
    expect(add?.inputSchema.required).toEqual(['type']);
  });

  it('answers a change with no design open as a tool error', async () => {
    const reply = await runTool(
      'set_parameter',
      { name: 'w', expression: '1 mm' },
      context(undefined),
    );
    expect(reply.result).toEqual({ content: [{ type: 'text', text: NO_DESIGN }], isError: true });
    expect((await runTool('get_design', {}, context(undefined))).result.isError).toBe(true);
  });

  it('answers a bad input with its path', async () => {
    const { host } = plateHost();
    const reply = await runTool('set_parameter', { name: 'w' }, context(host));
    expect(reply.result.isError).toBe(true);
    expect(textOf(reply)).toMatch(/^expression: /);
    expect((await runTool('nope', {}, context(host))).result.isError).toBe(true);
  });

  it('lists the designs, leaving out the trashed ones', async () => {
    const { host } = plateHost();
    expect(jsonOf(await runTool('list_designs', {}, context(host)))).toEqual([
      { id: 'p1', name: 'Plate', modified: new Date(0).toISOString(), open: true },
    ]);
    expect((await runTool('open_design', { id: 'p2' }, context(host))).result.isError).toBe(true);
    expect(jsonOf(await runTool('open_design', { id: 'p1' }, context(host))).name).toBe('Plate');
  });

  it('reads the design: parameters and the timeline with statuses', async () => {
    const { host, model, store } = plateHost();
    const [sketch, extrude] = store.getState().doc.features;
    model.getState().computed({
      features: {
        [sketch?.id as never]: { status: 'ok' },
        [extrude?.id as never]: { status: 'error', message: 'No profile.' },
      },
      bodies: {},
    });
    const design = jsonOf(await runTool('get_design', {}, context(host)));
    expect(design.parameters).toEqual([
      expect.objectContaining({ name: 'thickness', expression: '5 mm' }),
    ]);
    expect(design.timeline).toEqual([
      { id: sketch?.id, type: 'sketch', name: 'Sketch1', status: 'ok', suppressed: false },
      {
        id: extrude?.id,
        type: 'extrude',
        name: 'Extrude1',
        status: 'error',
        message: 'No profile.',
        suppressed: false,
      },
    ]);
  });

  it("gives a feature's inputs as the API's plain values, and a sketch's profiles", async () => {
    const { host, store } = plateHost();
    const [sketch, extrude] = store.getState().doc.features;
    const detail = jsonOf(await runTool('get_feature', { id: extrude?.id }, context(host)));
    expect(detail.inputs.distance).toBe('thickness');
    expect(detail.inputs.profiles).toMatchObject({ kind: 'profile' });
    const sketchDetail = jsonOf(await runTool('get_feature', { id: sketch?.id }, context(host)));
    expect(sketchDetail.profiles).toHaveLength(1);
    expect(plainInput({ kind: 'bool', value: true })).toBe(true);
  });

  it("gives a Mesh to Solid's report with the feature, as its status has it", async () => {
    const { host, store, model } = plateHost();
    const [sketch, extrude] = store.getState().doc.features;
    const report = {
      method: 'prismatic' as const,
      faces: 7,
      planes: 6,
      cylinders: 1,
      cones: 0,
      spheres: 0,
      tori: 0,
      unfit: { regions: 0, triangles: 0, fraction: 0 },
      rebuild: 'exact' as const,
      facets: 0,
    };
    model.getState().computed({
      features: {
        [sketch?.id as never]: { status: 'ok' },
        [extrude?.id as never]: { status: 'ok', meshToSolid: report },
      },
      bodies: {},
    });
    const detail = jsonOf(await runTool('get_feature', { id: extrude?.id }, context(host)));
    expect(detail.meshToSolid).toEqual(report);
    const sketchDetail = jsonOf(await runTool('get_feature', { id: sketch?.id }, context(host)));
    expect(sketchDetail.meshToSolid).toBeUndefined();
  });

  it('sets a parameter through apply as one undo step named Agent: …', async () => {
    const { host, store, applied } = plateHost();
    const reply = await runTool(
      'set_parameter',
      { name: 'thickness', expression: '8 mm' },
      context(host),
    );
    expect(reply.result.isError).toBeUndefined();
    expect(jsonOf(reply).done).toBe('Agent: Set thickness');
    expect(applied).toHaveLength(1);
    expect(store.getState().doc.parameters[0]?.expression).toBe('8 mm');
    expect(store.getState().undoLabel).toBe('Agent: Set thickness');
    store.getState().undo();
    expect(store.getState().doc.parameters[0]?.expression).toBe('5 mm');
  });

  it('creates a parameter that does not exist', async () => {
    const { host, store } = plateHost();
    await runTool('set_parameter', { name: 'width', expression: '40 mm' }, context(host));
    expect(store.getState().doc.parameters.map((p) => p.name)).toEqual(['thickness', 'width']);
  });

  it('adds a sketch and an extrude of its profile: two steps, Ctrl+Z undoes the extrude', async () => {
    const { host, store } = plateHost();
    const sketch = jsonOf(
      await runTool(
        'add_sketch',
        {
          plane: 'xz',
          shapes: [{ shape: 'circle', center: [0, 0], diameter: '10 mm' }],
          name: 'Peg',
        },
        context(host),
      ),
    ).result;
    expect(sketch.name).toBe('Peg');
    expect(sketch.profiles).toHaveLength(1);
    const added = await runTool(
      'add_feature',
      { type: 'extrude', inputs: { profiles: sketch.profiles, distance: '12 mm' } },
      context(host),
    );
    expect(added.result.isError).toBeUndefined();
    const [extrude] = jsonOf(added).result;
    const features = store.getState().doc.features;
    expect(features).toHaveLength(4);
    expect(features[3]).toMatchObject({ id: extrude.id, type: 'extrude', name: 'Extrude2' });
    // The profile reference names the reminted sketch.
    expect(JSON.stringify(features[3]?.inputs)).toContain(sketch.id);
    expect(store.getState().undoLabel).toBe('Agent: Add extrude');
    store.getState().undo();
    expect(store.getState().doc.features).toHaveLength(3);
    expect(store.getState().undoLabel).toBe('Agent: Add Peg');
  });

  it('keeps a sketch coordinate given as an expression as a dimension from a fixed origin (#103)', async () => {
    const { host, store } = plateHost();
    const sketch = jsonOf(
      await runTool(
        'add_sketch',
        {
          plane: 'xy',
          shapes: [
            { shape: 'line', from: ['-thickness', 0], to: [10, '2 * thickness'] },
            { shape: 'line', from: ['-thickness', 5], to: [10, 5] },
          ],
        },
        context(host),
      ),
    ).result;
    const added = store.getState().doc.features.find((f) => f.id === sketch.id);
    const data = (added?.inputs.sketch as { sketch: SketchData } | undefined)?.sketch;
    const dims = Object.values(data?.dimensions ?? {}).map((d) => ({
      orientation: (d as { orientation: string }).orientation,
      expr: d.expr,
    }));
    // A negative coordinate is kept as its distance, on the side it is drawn.
    expect(dims).toEqual([
      { orientation: 'horizontal', expr: '-(-thickness)' },
      { orientation: 'vertical', expr: '2 * thickness' },
      { orientation: 'horizontal', expr: '-(-thickness)' },
    ]);
    // One fixed point at the origin serves every shape.
    const fixed = Object.values(data?.constraints ?? {}).filter((c) => c.type === 'fix');
    expect(fixed).toHaveLength(1);
  });

  it('refuses a sketch coordinate it cannot evaluate with its path and changes nothing', async () => {
    const { host, store } = plateHost();
    const before = store.getState().doc;
    const reply = await runTool(
      'add_sketch',
      { plane: 'xy', shapes: [{ shape: 'circle', center: [0, 'nothing / 2'], diameter: 4 }] },
      context(host),
    );
    expect(reply.result.isError).toBe(true);
    expect(textOf(reply)).toMatch(/^shapes\.0\.center\.1: .*nothing/);
    expect(store.getState().doc).toBe(before);
  });

  it('renames the open design in one step and saves it (#105)', async () => {
    const { host, store } = plateHost();
    let saved = 0;
    host.save = async () => {
      saved++;
    };
    const reply = jsonOf(await runTool('rename_design', { name: ' House ' }, context(host)));
    expect(reply.result).toEqual({ name: 'House' });
    expect(store.getState().doc.name).toBe('House');
    expect(store.getState().undoLabel).toBe('Agent: Rename design');
    expect(saved).toBe(1);
    expect(jsonOf(await runTool('get_design', {}, context(host))).name).toBe('House');
    const empty = await runTool('rename_design', { name: '  ' }, context(host));
    expect(empty.result.isError).toBe(true);
    expect(saved).toBe(1);
  });

  it('refuses a bad feature input with its path and changes nothing', async () => {
    const { host, store } = plateHost();
    const before = store.getState().doc;
    const reply = await runTool(
      'add_feature',
      { type: 'extrude', inputs: { profiles: [], distance: true } },
      context(host),
    );
    expect(reply.result.isError).toBe(true);
    expect(textOf(reply)).toMatch(/^distance: /);
    expect(store.getState().doc).toBe(before);
    expect(store.getState().canUndo).toBe(false);
    const unknown = await runTool('add_feature', { type: 'wobble' }, context(host));
    expect(textOf(unknown)).toBe('type: There is no feature type "wobble".');
  });

  it('edits some inputs and keeps the rest', async () => {
    const { host, store } = plateHost();
    const extrude = store.getState().doc.features[1];
    const reply = await runTool(
      'edit_feature',
      { id: extrude?.id, inputs: { distance: '2 * thickness' } },
      context(host),
    );
    expect(reply.result.isError).toBeUndefined();
    const after = store.getState().doc.features[1];
    expect(after?.inputs.distance).toMatchObject({ kind: 'expr', expr: '2 * thickness' });
    expect(after?.inputs.profiles).toEqual(extrude?.inputs.profiles);
    expect(store.getState().undoLabel).toBe('Agent: Edit Extrude1');
  });

  it('keeps the model-parameter name of an expression it edits', async () => {
    const doc = plate();
    const extrude = doc.features[1];
    const named = {
      ...doc,
      features: doc.features.map((f) =>
        f.id === extrude?.id
          ? {
              ...f,
              inputs: {
                ...f.inputs,
                distance: { kind: 'expr' as const, expr: '5 mm', paramName: 'd7' },
              },
            }
          : f,
      ),
    } as ExtrudoDocument;
    const { host, store } = plateHost(named);
    await runTool(
      'edit_feature',
      { id: extrude?.id, inputs: { distance: '15 mm' } },
      context(host),
    );
    expect(store.getState().doc.features[1]?.inputs.distance).toMatchObject({
      kind: 'expr',
      expr: '15 mm',
      paramName: 'd7',
    });
  });

  it('leaves undo and redo to their own tools in run_command', async () => {
    const { host } = plateHost();
    const commands = host.commands;
    host.commands = () => [
      ...commands(),
      { id: 'undo', label: 'Undo', group: 'Edit', run: () => {} },
    ];
    expect(textOf(await runTool('run_command', { id: 'undo' }, context(host)))).toBe(
      'Use the undo tool for that.',
    );
  });

  it("runs a command that opens a dialog outside the agent's step", async () => {
    const { host, store } = plateHost();
    const extrude = store.getState().doc.features[1];
    const commands = host.commands;
    host.commands = () => [
      ...commands(),
      {
        id: 'extrude',
        label: 'Extrude',
        group: 'Solid',
        // A feature dialog: it begins its own step and leaves it open.
        run: () => {
          store.getState().beginTransaction('Edit Extrude1');
          store.getState().dispatch(renameFeature({ id: extrude?.id as never, name: 'Draft' }));
        },
      },
    ];
    const reply = await runTool('run_command', { id: 'extrude' }, context(host));
    expect(reply.result.isError).toBeUndefined();
    expect(jsonOf(reply)).toMatchObject({ command: 'extrude', opened: 'Extrude' });
    expect(jsonOf(reply).message).toBe(
      'Extrude opened in the app: finish it there, or ask the person to; change tools are refused until then.',
    );
    // Only the dialog's own level is open, and change tools wait for it.
    expect(store.getState().transactionDepth).toBe(1);
    expect(textOf(await runTool('rename', { id: 'Draft', name: 'x' }, context(host)))).toBe(BUSY);
    store.getState().commitTransaction();
    expect(store.getState().transactionDepth).toBe(0);
    expect(store.getState().undoLabel).toBe('Edit Extrude1');
  });

  it('keeps app-level commands from agents', async () => {
    const { host, ran } = plateHost();
    const commands = host.commands;
    host.commands = () => [
      ...commands(),
      { id: 'quit', label: 'Quit', group: 'App', run: () => ran.push('quit') },
      { id: 'openRecent:0', label: 'a.extrudo', group: 'Recent', run: () => ran.push('recent') },
      { id: 'openSettings', label: 'Settings…', group: 'App', run: () => ran.push('settings') },
    ];
    const listed = jsonOf(await runTool('list_commands', {}, context(host))).map(
      (c: { id: string }) => c.id,
    );
    expect(listed).toEqual(['fitView', 'shell']);
    for (const id of ['quit', 'openRecent:0', 'openSettings', 'clearRecent']) {
      expect(textOf(await runTool('run_command', { id }, context(host)))).toBe(NOT_FOR_AGENTS);
    }
    expect(ran).toEqual([]);
  });

  it('suppresses, renames and removes, each one step', async () => {
    const { host, store } = plateHost();
    const extrude = store.getState().doc.features[1];
    await runTool('suppress', { id: extrude?.id, on: true }, context(host));
    expect(store.getState().doc.features[1]?.suppressed).toBe(true);
    await runTool('rename', { id: extrude?.id, name: 'Base' }, context(host));
    expect(store.getState().doc.features[1]?.name).toBe('Base');
    const sketchId = store.getState().doc.features[0]?.id;
    const refused = await runTool('remove', { id: sketchId }, context(host));
    expect(refused.result.isError).toBe(true);
    await runTool('remove', { id: 'Base' }, context(host));
    expect(store.getState().doc.features).toHaveLength(1);
    await runTool('undo', {}, context(host));
    expect(store.getState().doc.features).toHaveLength(2);
    await runTool('redo', {}, context(host));
    expect(store.getState().doc.features).toHaveLength(1);
  });

  it('refuses a change while a sketch or dialog is open', async () => {
    const { host, store } = plateHost();
    store.getState().beginTransaction('Edit Extrude1');
    const reply = await runTool('rename', { id: 'Extrude1', name: 'x' }, context(host));
    expect(textOf(reply)).toBe(BUSY);
    store.getState().cancelTransaction();
  });

  it('applies a configuration by name', async () => {
    const d = Design.from(plate());
    d.configuration('Thick', { thickness: '9 mm' });
    const { host, store } = plateHost(d.toJSON());
    const reply = await runTool('apply_configuration', { configuration: 'Thick' }, context(host));
    expect(jsonOf(reply).result).toEqual({ configuration: 'Thick', changed: 1 });
    expect(store.getState().doc.parameters[0]?.expression).toBe('9 mm');
  });

  it('runs a command, refusing an unavailable one with its reason', async () => {
    const { host, ran } = plateHost();
    await runTool('run_command', { id: 'fitView' }, context(host));
    expect(ran).toEqual(['fitView']);
    expect(textOf(await runTool('run_command', { id: 'shell' }, context(host)))).toBe(
      'Shell: Select a face first.',
    );
    expect(jsonOf(await runTool('list_commands', {}, context(host)))).toHaveLength(2);
  });

  it('reads bodies, selection, a screenshot and exports with the file', async () => {
    const { host, session } = plateHost();
    expect(jsonOf(await runTool('get_bodies', {}, context(host)))[0].volume).toBe(4000);
    session.getState().select([{ kind: 'face', id: 'b1:2' }]);
    expect(jsonOf(await runTool('get_selection', {}, context(host)))).toEqual([
      { kind: 'face', id: 'b1:2' },
    ]);
    const shot = await runTool('screenshot', {}, context(host));
    expect(shot.result.content[0]).toEqual({
      type: 'image',
      data: 'iVBORw==',
      mimeType: 'image/png',
    });
    const exported = await runTool('export', { format: 'stl' }, context(host));
    expect(exported.file).toEqual({
      design: 'Plate',
      format: 'stl',
      bytes: new Uint8Array([1, 2, 3]),
    });
  });
});

describe('the agent tools, the rest (coverage)', () => {
  it('makes a new design and opens it, and gives the whole document', async () => {
    const ctx = context(undefined);
    const made = jsonOf(await runTool('new_design', { name: 'Fresh' }, ctx));
    expect(made).toMatchObject({ name: 'Fresh', timeline: [], parameters: [] });
    expect(ctx.current()?.designId).toBe(made.id);
    const doc = jsonOf(await runTool('get_document', {}, ctx));
    expect(doc.name).toBe('Fresh');
    expect(doc.features).toEqual([]);
  });

  it('saves, and answers that undo and redo have nothing to do', async () => {
    const { host } = plateHost();
    expect(textOf(await runTool('save', {}, context(host)))).toBe('Saved Plate.');
    expect(textOf(await runTool('undo', {}, context(host)))).toBe('There is nothing to undo.');
    expect(textOf(await runTool('redo', {}, context(host)))).toBe('There is nothing to redo.');
  });

  it('leaves get_skill to the desktop app', async () => {
    const reply = await runTool('get_skill', {}, context(undefined));
    expect(reply.result.isError).toBe(true);
  });

  it('expands { edgeBetween } anywhere in the inputs, and nothing else', () => {
    const faces = ['box:B:cap:end', 'box:B:side:front'];
    const expanded = expandShorthands({ edges: [{ edgeBetween: faces }], distance: '1 mm' });
    expect(expanded).toEqual({
      edges: [{ kind: 'edge', id: expect.stringContaining('box:B:cap:end') }],
      distance: '1 mm',
    });
    expect(expandShorthands({ edgeBetween: ['one'] })).toEqual({ edgeBetween: ['one'] });
    expect(expandShorthands({ edgeBetween: faces, other: 1 })).toEqual({
      edgeBetween: faces,
      other: 1,
    });
  });

  it('resolves body references by the bodies the model has (#84)', () => {
    const doc = plate();
    const [, extrude] = doc.features;
    const id = extrude?.id as string;
    const live = new Set([`${id}:0`, 'other:0', 'other:1']);
    // Kept as given, a bare feature id or name for its one body, and refusals with paths.
    expect(resolveBodyRefs({ kind: 'body', id: 'other:1' }, live, doc)).toEqual({
      kind: 'body',
      id: 'other:1',
    });
    expect(resolveBodyRefs([{ kind: 'body', id }], live, doc)).toEqual([
      { kind: 'body', id: `${id}:0` },
    ]);
    expect(resolveBodyRefs({ target: { kind: 'body', id: 'Extrude1' } }, live, doc)).toEqual({
      target: { kind: 'body', id: `${id}:0` },
    });
    expect(() => resolveBodyRefs({ a: [{ kind: 'body', id: 'gone:0' }] }, live, doc)).toThrow(
      /^a\.0: There is no body "gone:0"/,
    );
    // Other references pass through.
    expect(resolveBodyRefs({ kind: 'face', id: 'x' }, live, doc)).toEqual({
      kind: 'face',
      id: 'x',
    });
  });

  it('passes body references unchecked while the model is not computed', async () => {
    const { host, store } = plateHost();
    const reply = await runTool(
      'add_feature',
      {
        type: 'shell',
        inputs: { bodies: [{ kind: 'body', id: 'unknown:0' }], thickness: '1 mm' },
      },
      context(host),
    );
    expect(reply.result.isError).toBeUndefined();
    expect(store.getState().doc.features.at(-1)?.type).toBe('shell');
  });

  it('refuses body tools while the model is not computed', async () => {
    const { host } = plateHost();
    for (const [tool, args] of [
      ['set_body_appearance', { id: 'b1', color: '#000000' }],
      ['check_interference', {}],
      ['measure', { items: [{ body: 'b1' }] }],
      ['get_topology', { body: 'b1' }],
      ['screenshot', { bodies: [{ kind: 'body', id: 'b1' }] }],
    ] as const) {
      const reply = await runTool(tool, args, context(host));
      expect(reply.result.isError, tool).toBe(true);
      expect(textOf(reply)).toMatch(/isn't computed/);
    }
  });

  it('checks the interference of the visible bodies once computed', async () => {
    const { host, model, store } = plateHost();
    const [, extrude] = store.getState().doc.features;
    const body = `${extrude?.id}:0`;
    model.getState().computed({
      features: {},
      bodies: { [body]: {}, 'x:0': {} } as Record<BodyId, unknown>,
      doc: store.getState().doc,
    });
    const asked: string[][] = [];
    host.interference = async (ids) => {
      asked.push([...ids]);
      return [
        { a: body, b: 'x:0', volume: 12.34567, box: { min: [0, 0, 0], max: [1, 2, 3.00004] } },
      ];
    };
    expect(jsonOf(await runTool('check_interference', {}, context(host)))).toEqual({
      checked: [body, 'x:0'],
      interferences: [
        { a: body, b: 'x:0', volume: 12.346, box: { min: [0, 0, 0], max: [1, 2, 3] } },
      ],
    });
    expect(asked).toEqual([[body, 'x:0']]);
  });

  it('says which bodies it checked and left out, and refuses fewer than two (ADR-0171 §3)', async () => {
    const { host, model, store } = plateHost();
    const [, extrude] = store.getState().doc.features;
    const body = `${extrude?.id}:0`;
    const computed = (bodies: string[]) =>
      model.getState().computed({
        features: {},
        bodies: Object.fromEntries(bodies.map((b) => [b, {}])) as Record<BodyId, unknown>,
        doc: store.getState().doc,
      });
    const check = (args: Record<string, unknown> = {}) =>
      runTool('check_interference', args, context(host));
    computed([]);
    expect(textOf(await check())).toBe('No body to check.');
    computed([body]);
    const one = await check();
    expect(one.result.isError).toBe(true);
    expect(textOf(one)).toBe(`Only one body to check (${body} Body1): interference needs two.`);
    // Two bodies, one hidden: one is left to check, and the hidden one is named.
    store
      .getState()
      .dispatch(updateBody({ id: 'x:0' as BodyId, changes: { name: 'Lid', visible: false } }));
    computed([body, 'x:0']);
    expect(textOf(await check())).toBe(
      `Only one body to check (${body} Body1): interference needs two. Hidden: x:0. Pass \`bodies\` to check hidden ones.`,
    );
    host.interference = async () => [];
    const named = jsonOf(
      await check({
        bodies: [
          { kind: 'body', id: body },
          { kind: 'body', id: 'x:0' },
        ],
      }),
    );
    expect(named).toEqual({ checked: [body, 'x:0'], interferences: [] });
  });
});

describe('createPacer', () => {
  it('spaces calls by the interval', async () => {
    let time = 0;
    const pace = createPacer(1000, () => time);
    await pace();
    const second = pace();
    let done = false;
    void second.then(() => {
      done = true;
    });
    await Promise.resolve();
    expect(done).toBe(false);
    time = 1000;
    await new Promise((resolve) => setTimeout(resolve, 1050));
    expect(done).toBe(true);
  });
});

describe('annotations (ADR-0126 §8)', () => {
  /** The plate with its model computed: one body, `<extrude id>:0`. */
  function computedPlate() {
    const fake = plateHost();
    const { model, store } = fake;
    const [sketch, extrude] = store.getState().doc.features;
    const body = `${extrude?.id}:0`;
    const ready = () =>
      model.getState().computed({
        features: {},
        bodies: { [body]: {} } as Record<BodyId, unknown>,
        doc: store.getState().doc,
      });
    ready();
    // Every document change is "recomputed" at once, as the kernel would.
    store.subscribe((s, p) => {
      if (s.doc !== p.doc) ready();
    });
    return { ...fake, sketch: sketch?.id as string, extrude: extrude?.id as string, body };
  }
  const top = (extrude: string) => `extrude:${extrude}:cap:end`;

  it('adds a free note and a sketch note with running numbers, and lists them', async () => {
    const { host, store, sketch } = computedPlate();
    const first = jsonOf(
      await runTool(
        'add_annotation',
        { text: 'Logo here', anchor: { at: [1, 2, 3] } },
        context(host),
      ),
    );
    expect(first.done).toBe('Agent: Annotate #1');
    expect(first.result.number).toBe(1);
    const second = jsonOf(
      await runTool(
        'add_annotation',
        { text: 'Round this\ncorner', anchor: { sketch, at: [40, 20] } },
        context(host),
      ),
    );
    expect(second.result.number).toBe(2);
    expect(store.getState().undoLabel).toBe('Agent: Annotate #2');
    expect(jsonOf(await runTool('list_annotations', {}, context(host)))).toEqual([
      {
        number: 1,
        text: 'Logo here',
        done: false,
        hidden: false,
        anchor: { kind: 'free', status: 'ok', at: [1, 2, 3] },
      },
      {
        number: 2,
        text: 'Round this\ncorner',
        done: false,
        hidden: false,
        anchor: { kind: 'sketch', status: 'ok', at: [40, 20], sketch },
      },
    ]);
    const design = jsonOf(await runTool('get_design', {}, context(host)));
    expect(design.annotations).toEqual([
      { number: 1, text: 'Logo here', status: 'ok' },
      { number: 2, text: 'Round this', status: 'ok' },
    ]);
  });

  it('stores a face by its resolved name and fingerprint, and lists it agent-readably', async () => {
    const { host, model, extrude, body } = computedPlate();
    const fingerprint: GeomFingerprint = {
      type: 'plane',
      at: [20, 10, 5],
      dir: [0, 0, 1],
      size: 800,
    };
    const asked: unknown[] = [];
    host.resolveAnnotation = async (annotation) => {
      asked.push(annotation.anchor);
      return {
        id: annotation.id,
        status: 'ok',
        at: [20, 10, 5],
        normal: [0, 0, 1],
        resolved: {
          ref: { kind: 'face', id: top(extrude), fingerprint: { ...fingerprint, at: [20, 10, 5] } },
          body: body as BodyId,
        },
      };
    };
    const reply = jsonOf(
      await runTool(
        'add_annotation',
        { text: 'Make this hole M4', anchor: { face: top(extrude), at: [5, 5, 5] } },
        context(host),
      ),
    );
    expect(reply.result.number).toBe(1);
    expect(asked).toEqual([
      { kind: 'model', ref: { kind: 'face', id: top(extrude) }, at: [0, 0, 0] },
    ]);
    const stored = host.store.getState().doc.annotations?.[0];
    expect(stored?.anchor).toEqual({
      kind: 'model',
      ref: { kind: 'face', id: top(extrude), fingerprint: { ...fingerprint, at: [20, 10, 5] } },
      at: [5, 5, 5],
    });
    // What the kernel reports after the recompute is what list_annotations reads.
    model.setState({
      annotations: {
        [stored?.id as AnnotationId]: {
          id: stored?.id as AnnotationId,
          status: 'moved',
          at: [5, 5, 7],
          normal: [0, 0, 1],
          resolved: { ref: { kind: 'face', id: top(extrude) }, body: body as BodyId },
        },
      },
    });
    const [listed] = jsonOf(await runTool('list_annotations', {}, context(host)));
    expect(listed.anchor).toEqual({
      kind: 'model',
      status: 'moved',
      at: [5, 5, 7],
      normal: [0, 0, 1],
      face: top(extrude),
      body,
      feature: extrude,
    });
    // Without `at`, the note sits at the face's centre.
    await runTool(
      'add_annotation',
      { text: 'Centre', anchor: { face: top(extrude) } },
      context(host),
    );
    expect(host.store.getState().doc.annotations?.[1]?.anchor).toMatchObject({ at: [20, 10, 5] });
  });

  it('turns edgeBetween into an edge name and a bare feature id into its body', async () => {
    const { host, extrude, body } = computedPlate();
    const asked: GeomRef[] = [];
    host.resolveAnnotation = async (annotation) => {
      const ref = (annotation.anchor as { ref: GeomRef }).ref;
      asked.push(ref);
      return {
        id: annotation.id,
        status: 'ok',
        resolved: { ref: { ...ref, fingerprint: { type: 'line', at: [0, 0, 0] } } },
      };
    };
    await runTool(
      'add_annotation',
      { text: 'Chamfer', anchor: { edgeBetween: ['b:f:side', 'a:f:cap'] } },
      context(host),
    );
    await runTool(
      'add_annotation',
      { text: 'Whole part', anchor: { body: extrude } },
      context(host),
    );
    expect(asked).toEqual([
      { kind: 'edge', id: 'e[a:f:cap|b:f:side]' },
      { kind: 'body', id: body },
    ]);
  });

  it('refuses what does not resolve, with the input path, and changes nothing', async () => {
    const { host, store, extrude } = computedPlate();
    const before = store.getState().doc;
    const refused = async (args: Record<string, unknown>) => {
      const reply = await runTool('add_annotation', args, context(host));
      expect(reply.result.isError).toBe(true);
      expect(store.getState().doc).toBe(before);
      return textOf(reply);
    };
    // The kernel can't say yet.
    expect(await refused({ text: 'x', anchor: { face: top(extrude) } })).toBe(
      "The model isn't computed: check get_design's problems first.",
    );
    host.resolveAnnotation = async (annotation) => ({ id: annotation.id, status: 'detached' });
    expect(await refused({ text: 'x', anchor: { face: 'extrude:nope:cap:end' } })).toBe(
      'anchor.face: There is no face "extrude:nope:cap:end" in the model at the timeline marker: get_feature and list_annotations give names.',
    );
    expect(await refused({ text: 'x', anchor: { body: 'nope' } })).toBe(
      'anchor.body: There is no body "nope": bodies are named <feature id>:<n>, and get_bodies lists them.',
    );
    expect(await refused({ text: 'x', anchor: { sketch: 'nope', at: [0, 0] } })).toBe(
      'anchor.sketch: There is no sketch "nope".',
    );
    expect(
      await refused({ text: 'x', anchor: { sketch: 'Sketch1', at: [0, 0], entity: 'zz' } }),
    ).toBe('anchor.entity: The sketch has no entity "zz".');
    expect(await refused({ text: '   ', anchor: { at: [0, 0, 0] } })).toMatch(/^text: /);
    expect(await refused({ text: 'x', anchor: { face: top(extrude), at: [0, 0] } })).toMatch(
      /^anchor/,
    );
  });

  it('edits text, done, hidden and anchor by number, and answers the note', async () => {
    const { host, store, sketch } = computedPlate();
    await runTool('add_annotation', { text: 'a', anchor: { at: [0, 0, 0] } }, context(host));
    const edited = jsonOf(
      await runTool(
        'edit_annotation',
        {
          number: 1,
          text: 'Thicker wall',
          done: true,
          hidden: true,
          anchor: { sketch, at: [1, 1] },
        },
        context(host),
      ),
    );
    expect(edited.done).toBe('Agent: Edit #1');
    expect(edited.result).toEqual({
      number: 1,
      text: 'Thicker wall',
      done: true,
      hidden: true,
      anchor: { kind: 'sketch', status: 'ok', at: [1, 1], sketch },
    });
    // One undo step takes it all back.
    await runTool('undo', {}, context(host));
    expect(store.getState().doc.annotations?.[0]).toMatchObject({
      text: 'a',
      anchor: { kind: 'free' },
    });
    expect(
      (await runTool('edit_annotation', { number: 7, done: true }, context(host))).result,
    ).toEqual({
      content: [{ type: 'text', text: 'There is no annotation #7: list_annotations lists them.' }],
      isError: true,
    });
    expect(textOf(await runTool('edit_annotation', { number: 1 }, context(host)))).toBe(
      'Give text, done, hidden or anchor to change.',
    );
    // Ticked-off notes are listed last, and can be left out.
    await runTool('add_annotation', { text: 'b', anchor: { at: [0, 0, 0] } }, context(host));
    await runTool('edit_annotation', { number: 1, done: true }, context(host));
    const listed = jsonOf(await runTool('list_annotations', {}, context(host)));
    expect(listed.map((a: { number: number }) => a.number)).toEqual([2, 1]);
    const open = jsonOf(await runTool('list_annotations', { includeDone: false }, context(host)));
    expect(open.map((a: { number: number }) => a.number)).toEqual([2]);
  });

  it('removes by number, never gives a number again, and refuses an unknown one', async () => {
    const { host, store } = computedPlate();
    for (const text of ['a', 'b', 'c']) {
      await runTool('add_annotation', { text, anchor: { at: [0, 0, 0] } }, context(host));
    }
    const removed = jsonOf(await runTool('remove_annotation', { numbers: [3, 1] }, context(host)));
    expect(removed.done).toBe('Agent: Delete #3, #1');
    expect(removed.result).toEqual({ removed: [3, 1] });
    expect(store.getState().doc.annotations?.map((a) => a.number)).toEqual([2]);
    const next = jsonOf(
      await runTool('add_annotation', { text: 'd', anchor: { at: [0, 0, 0] } }, context(host)),
    );
    expect(next.result.number).toBe(4);
    expect(textOf(await runTool('remove_annotation', { numbers: [1, 9] }, context(host)))).toBe(
      'There is no annotation #1, #9: list_annotations lists them.',
    );
  });

  it('takes a plane, axis or point without the bodies, and refuses a body until they are', async () => {
    // A design whose model isn't computed: no bodies to check names against.
    const { host, store } = plateHost();
    const asked: GeomRef[] = [];
    host.resolveAnnotation = async (annotation) => {
      const ref = (annotation.anchor as { ref: GeomRef }).ref;
      asked.push(ref);
      return {
        id: annotation.id,
        status: 'ok',
        resolved: { ref: { ...ref, fingerprint: { type: ref.kind, at: [0, 0, 0] } } },
      };
    };
    for (const anchor of [
      { plane: 'origin:xy', at: [1, 2, 0] },
      { axis: 'origin:z' },
      { point: 'origin:point' },
    ]) {
      const reply = await runTool('add_annotation', { text: 'x', anchor }, context(host));
      expect(reply.result.isError, textOf(reply)).toBeUndefined();
    }
    expect(asked.map((r) => r.kind)).toEqual(['plane', 'axis', 'point']);
    expect(store.getState().doc.annotations?.map((a) => a.anchor)).toEqual([
      {
        kind: 'model',
        ref: { kind: 'plane', id: 'origin:xy', fingerprint: { type: 'plane', at: [0, 0, 0] } },
        at: [1, 2, 0],
      },
      {
        kind: 'model',
        ref: { kind: 'axis', id: 'origin:z', fingerprint: { type: 'axis', at: [0, 0, 0] } },
        at: [0, 0, 0],
      },
      {
        kind: 'model',
        ref: { kind: 'point', id: 'origin:point', fingerprint: { type: 'point', at: [0, 0, 0] } },
        at: [0, 0, 0],
      },
    ]);
    const body = await runTool(
      'add_annotation',
      { text: 'x', anchor: { body: 'b' } },
      context(host),
    );
    expect(textOf(body)).toBe("The model isn't computed: check get_design's problems first.");
  });

  it('names the step and answers the number given as the step begins', async () => {
    const { host, store } = computedPlate();
    // A person's note lands while the agent's change waits for the solver.
    host.ready = async () => {
      store.getState().dispatch(
        addAnnotation({
          id: 'p1' as AnnotationId,
          text: 'Mine',
          anchor: { kind: 'free', at: [0, 0, 0] },
        }),
      );
    };
    const reply = jsonOf(
      await runTool('add_annotation', { text: 'Agent', anchor: { at: [0, 0, 0] } }, context(host)),
    );
    expect(reply.done).toBe('Agent: Annotate #2');
    expect(reply.result.number).toBe(2);
  });

  it("screenshot { annotations } hands the notes' badges to the snapshot, hidden ones left out (marks.test.ts draws them)", async () => {
    const { host } = computedPlate();
    for (const text of ['a', 'b', 'c']) {
      await runTool('add_annotation', { text, anchor: { at: [1, 2, 3] } }, context(host));
    }
    await runTool('edit_annotation', { number: 2, done: true }, context(host));
    await runTool('edit_annotation', { number: 3, hidden: true }, context(host));
    const asked: (SnapshotOptions | undefined)[] = [];
    host.snapshot = async (_size, options) => {
      asked.push(options);
      return new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });
    };
    await runTool('screenshot', {}, context(host));
    const marked = await runTool('screenshot', { annotations: true }, context(host));
    expect(asked[0]).toBeUndefined();
    expect(asked[1]?.marks).toEqual([
      { at: [1, 2, 3], number: 1, look: 'solid' },
      { at: [1, 2, 3], number: 2, look: 'muted' },
    ]);
    expect(marked.result.content[0]).toMatchObject({ type: 'image', mimeType: 'image/png' });
  });

  it('refuses a change while a sketch is open', async () => {
    const { host, session } = computedPlate();
    session.setState({ mode: 'sketch' } as never);
    expect(
      textOf(
        await runTool('add_annotation', { text: 'x', anchor: { at: [0, 0, 0] } }, context(host)),
      ),
    ).toBe(BUSY);
    expect(textOf(await runTool('remove_annotation', { numbers: [1] }, context(host)))).toMatch(
      /There is no annotation/,
    );
  });
});

describe('the sheet tools (P6-24 S6) and the drawing mode', () => {
  it('adds an empty sheet in one step, answers it, and undo takes it back', async () => {
    const { host, store, session } = plateHost();
    const added = jsonOf(
      await runTool('add_sheet', { name: 'Notes', start: 'empty', size: 'A4' }, context(host)),
    );
    expect(added.done).toBe('Agent: Add sheet Notes');
    expect(added.result).toMatchObject({
      name: 'Notes',
      paper: { size: 'A4', orientation: 'landscape', width: 297, height: 210 },
      scale: '1:1',
      views: [],
      items: [],
    });
    // The API's defaults: the design's name and units, no date and no author.
    expect(store.getState().doc.sheets?.[0]?.titleBlock?.fields).toEqual({
      title: 'Plate',
      units: 'mm',
    });
    expect(session.getState().mode).toBe('model');
    expect(store.getState().undoLabel).toBe('Agent: Add sheet Notes');
    await runTool('undo', {}, context(host));
    expect(store.getState().doc.sheets ?? []).toEqual([]);
  });

  it('refuses a name in use, a standard start without the kernel, and an unknown sheet', async () => {
    const { host, store } = plateHost();
    await runTool('add_sheet', { name: 'Notes', start: 'empty' }, context(host));
    const before = store.getState().doc;
    expect(
      textOf(await runTool('add_sheet', { name: 'notes', start: 'empty' }, context(host))),
    ).toBe('name: There is a sheet named "Notes" already: pick another name.');
    expect(textOf(await runTool('add_sheet', { name: 'Plate' }, context(host)))).toBe(
      NO_SHEET_KERNEL,
    );
    expect(
      textOf(await runTool('add_note', { sheet: 'Other', text: 'x', at: [1, 1] }, context(host))),
    ).toBe('sheet: There is no sheet "Other": list_sheets lists them.');
    expect(textOf(await runTool('export_sheet', { format: 'pdf' }, context(host)))).toBe(
      NO_SHEET_KERNEL,
    );
    expect(store.getState().doc).toBe(before);
  });

  it('works with the drawing open and leaves it open; a screenshot finishes it first', async () => {
    const { host, store, session } = plateHost();
    await runTool('add_sheet', { name: 'Notes', start: 'empty' }, context(host));
    const id = store.getState().doc.sheets?.[0]?.id;
    session.getState().enterMode('sheet', { activeSheetId: id });
    const note = jsonOf(
      await runTool('add_note', { sheet: 'Notes', text: 'Deburr', at: [20, 20] }, context(host)),
    );
    expect(note.result.kind).toBe('text');
    expect(session.getState().mode).toBe('sheet');
    expect(jsonOf(await runTool('list_sheets', {}, context(host))).open).toBe('Notes');
    const shot = await runTool('screenshot', {}, context(host));
    expect(session.getState().mode).toBe('model');
    expect(shot.result.content.map((c) => c.type)).toEqual(['image', 'text']);
    expect((shot.result.content[1] as { text: string }).text).toMatch(/drawing was open/);
    // In the model already: the screenshot says nothing of the drawing.
    const again = await runTool('screenshot', {}, context(host));
    expect(again.result.content.map((c) => c.type)).toEqual(['image']);
  });

  it('refuses a sheet change while a sketch is open', async () => {
    const { host, session } = plateHost();
    session.setState({ mode: 'sketch' } as never);
    expect(textOf(await runTool('add_sheet', { start: 'empty' }, context(host)))).toBe(BUSY);
  });
});

describe('agent tools, round two: parameters (ADR-0171 §1)', () => {
  const run = (host: AgentHost, tool: string, args: Record<string, unknown>) =>
    runTool(tool, args, context(host));
  const doc = (store: { getState(): { doc: ExtrudoDocument } }) => store.getState().doc;

  it('removes an unused parameter in one step, and refuses a used one with its users', async () => {
    const { host, store } = plateHost();
    await run(host, 'set_parameter', { name: 'spare', expression: '1 mm' });
    await run(host, 'set_parameter', { name: 'double', expression: 'thickness * 2' });
    const removed = await run(host, 'remove_parameter', { name: 'spare' });
    expect(jsonOf(removed).done).toBe('Agent: Remove spare');
    expect(doc(store).parameters.map((p) => p.name)).toEqual(['thickness', 'double']);
    store.getState().undo();
    expect(doc(store).parameters.map((p) => p.name)).toContain('spare');
    const before = doc(store);
    const refused = await run(host, 'remove_parameter', { name: 'thickness' });
    expect(refused.result.isError).toBe(true);
    expect(textOf(refused)).toMatch(
      /`thickness` is used by .*`double`.*Extrude1.*Change those first/,
    );
    expect(doc(store)).toBe(before);
    const unknown = await run(host, 'remove_parameter', { name: 'nope' });
    expect(textOf(unknown)).toMatch(/There is no parameter "nope"/);
    expect(textOf(await run(host, 'remove_parameter', { name: 'd3' }))).toMatch(/model parameter/);
  });

  it('renames a user parameter and the expressions that use it', async () => {
    const { host, store } = plateHost();
    await run(host, 'set_parameter', { name: 'double', expression: 'thickness * 2' });
    const reply = await run(host, 'rename_parameter', { name: 'thickness', newName: 'plate_t' });
    expect(jsonOf(reply).done).toBe('Agent: Rename thickness to plate_t');
    const names = doc(store).parameters.map((p) => [p.name, p.expression]);
    expect(names).toEqual([
      ['plate_t', '5 mm'],
      ['double', 'plate_t * 2'],
    ]);
    const extrude = doc(store).features.find((f) => f.type === 'extrude');
    expect(JSON.stringify(extrude?.inputs)).toContain('plate_t');
    expect(store.getState().undoLabel).toBe('Agent: Rename thickness to plate_t');
  });

  it('renames a model parameter (d1) through renameModelParameter, and refuses bad names', async () => {
    const d = Design.create({ name: 'Dims' });
    const sketch = d.sketch(d.origin.xy, (k) => {
      const r = k.rectangle([0, 0], [40, 20]);
      k.dimension(r.bottom, '40 mm');
    });
    d.extrude({ profiles: sketch.profileAt([10, 10]), distance: '5 mm' });
    const { host, store } = fakeHost(d.toJSON(), 'd1');
    const json = JSON.stringify(doc(store));
    const model = /"paramName":"(d\d+)"/.exec(json)?.[1] as string;
    expect(model).toBeDefined();
    const ok = await run(host, 'rename_parameter', { name: model, newName: 'span' });
    expect(ok.result.isError).toBeUndefined();
    expect(JSON.stringify(doc(store))).toContain('"paramName":"span"');
    const missing = await run(host, 'rename_parameter', { name: 'zz9', newName: 'q' });
    expect(textOf(missing)).toMatch(/There is no model parameter named "zz9"/);
    await run(host, 'set_parameter', { name: 'wall', expression: '2 mm' });
    const before = doc(store);
    const taken = await run(host, 'rename_parameter', { name: 'wall', newName: 'span' });
    expect(textOf(taken)).toMatch(/already exists/);
    const reserved = await run(host, 'rename_parameter', { name: 'wall', newName: 'mm' });
    expect(reserved.result.isError).toBe(true);
    expect(doc(store)).toBe(before);
  });

  it('sets a comment and a group, clears them, and get_design lists the group', async () => {
    const { host, store } = plateHost();
    await run(host, 'set_parameter', {
      name: 'thickness',
      comment: 'Plate thickness',
      group: 'Plate',
    });
    expect(doc(store).parameters[0]).toMatchObject({
      expression: '5 mm',
      comment: 'Plate thickness',
      group: 'Plate',
    });
    expect(jsonOf(await run(host, 'get_design', {})).parameters[0]).toMatchObject({
      group: 'Plate',
      comment: 'Plate thickness',
    });
    await run(host, 'set_parameter', { name: 'thickness', comment: '', group: '' });
    const cleared = doc(store).parameters[0];
    expect(cleared?.comment).toBeUndefined();
    expect(cleared?.group).toBeUndefined();
    expect(cleared?.expression).toBe('5 mm');
  });

  it('needs an expression only for a new parameter', async () => {
    const { host, store } = plateHost();
    const before = doc(store);
    const refused = await run(host, 'set_parameter', { name: 'fresh', group: 'X' });
    expect(refused.result.isError).toBe(true);
    expect(textOf(refused)).toMatch(/^expression: .*new/);
    expect(doc(store)).toBe(before);
    const made = await run(host, 'set_parameter', {
      name: 'fresh',
      expression: '3 mm',
      group: 'X',
    });
    expect(jsonOf(made).result).toMatchObject({ parameter: 'fresh', created: true, group: 'X' });
  });

  it('sets and creates many parameters in one apply and one undo step', async () => {
    const { host, store, applied } = plateHost();
    const reply = await run(host, 'set_parameters', {
      parameters: [
        { name: 'thickness', expression: '6 mm', group: 'Plate' },
        { name: 'wall', expression: '2 mm', comment: 'Side wall', group: 'Box' },
        { name: 'inner', expression: 'wall * 3' },
      ],
    });
    expect(reply.result.isError).toBeUndefined();
    expect(jsonOf(reply).done).toBe('Agent: Set 3 parameters');
    expect(jsonOf(reply).result).toEqual([
      { parameter: 'thickness', expression: '6 mm', group: 'Plate' },
      { parameter: 'wall', expression: '2 mm', comment: 'Side wall', group: 'Box', created: true },
      { parameter: 'inner', expression: 'wall * 3', created: true },
    ]);
    // New parameters came first in the one apply, then the changes.
    expect(applied.slice(0, 5)).toEqual([
      'Add parameter',
      'Change group',
      'Add parameter',
      'Edit parameter',
      'Change group',
    ]);
    expect(store.getState().undoLabel).toBe('Agent: Set 3 parameters');
    store.getState().undo();
    expect(doc(store).parameters.map((p) => [p.name, p.expression, p.group])).toEqual([
      ['thickness', '5 mm', undefined],
    ]);
  });

  it('refuses all of set_parameters on one bad entry, with its path', async () => {
    const { host, store } = plateHost();
    const before = doc(store);
    for (const [entry, pattern] of [
      [{ name: '1bad', expression: '1 mm' }, /^parameters\.2\.name: /],
      [{ name: 'fresh' }, /^parameters\.2\.expression: /],
      [{ name: 'fresh', expression: '1 mm', group: 'x'.repeat(41) }, /^parameters\.2\.group: /],
      [{ name: 'a' }, /^parameters\.2\.name: "a" is listed twice/],
    ] as const) {
      const reply = await run(host, 'set_parameters', {
        parameters: [
          { name: 'a', expression: '1 mm' },
          { name: 'thickness', expression: '9 mm' },
          entry,
        ],
      });
      expect(reply.result.isError).toBe(true);
      expect(textOf(reply)).toMatch(pattern);
      expect(doc(store)).toBe(before);
    }
  });
});

describe('agent tools, round two: the timeline (ADR-0171 §2)', () => {
  const run = (host: AgentHost, tool: string, args: Record<string, unknown>) =>
    runTool(tool, args, context(host));
  const order = (store: { getState(): { doc: ExtrudoDocument } }) =>
    store.getState().doc.features.map((f) => f.name);
  const square = [{ shape: 'rectangle', from: [0, 0], to: [10, 10] }];

  it('puts a sketch and a feature after or before another, in the timeline order', async () => {
    const { host, store } = plateHost();
    const [sketch, extrude] = store.getState().doc.features;
    const a = jsonOf(
      await run(host, 'add_sketch', { plane: 'xy', shapes: square, after: sketch?.id }),
    );
    expect(order(store)).toEqual(['Sketch1', 'Sketch2', 'Extrude1']);
    expect(a.result.rolledBack).toBeUndefined();
    expect(store.getState().doc.timelineMarker).toBe(3);
    await run(host, 'add_sketch', { plane: 'xy', shapes: square, before: extrude?.id, name: 'B' });
    expect(order(store)).toEqual(['Sketch1', 'Sketch2', 'B', 'Extrude1']);
    const sketch2 = store.getState().doc.features[1];
    const ok = jsonOf(
      await run(host, 'add_feature', {
        type: 'extrude',
        inputs: { profiles: a.result.profiles, distance: '2 mm' },
        after: sketch2?.id,
      }),
    );
    expect(ok.result[0].name).toMatch(/^Extrude/);
    expect(order(store).slice(0, 3)).toEqual(['Sketch1', 'Sketch2', ok.result[0].name]);
    expect(store.getState().undoLabel).toBe('Agent: Add extrude');
  });

  it('refuses both after and before, an unknown id, and a position before what it uses', async () => {
    const { host, store } = plateHost();
    const [sketch, extrude] = store.getState().doc.features;
    const before = store.getState().doc;
    const both = await run(host, 'add_sketch', {
      plane: 'xy',
      shapes: square,
      after: sketch?.id,
      before: extrude?.id,
    });
    expect(textOf(both)).toBe('Give after or before, not both.');
    const unknown = await run(host, 'add_feature', {
      type: 'box',
      inputs: { length: '1 mm', width: '1 mm', height: '1 mm' },
      after: 'nope',
    });
    expect(textOf(unknown)).toBe('There is no feature "nope".');
    const profiles = jsonOf(await run(host, 'get_feature', { id: sketch?.id })).profiles;
    const early = await run(host, 'add_feature', {
      type: 'extrude',
      inputs: { profiles, distance: '2 mm' },
      before: sketch?.id,
    });
    expect(early.result.isError).toBe(true);
    expect(textOf(early)).toMatch(/can't use geometry of Sketch1, which comes after it/);
    expect(store.getState().doc).toBe(before);
  });

  it('says a feature put after a rolled-back one is rolled back too', async () => {
    const { host, store } = plateHost();
    const [sketch, extrude] = store.getState().doc.features;
    await run(host, 'move_marker', { before: extrude?.id });
    expect(store.getState().doc.timelineMarker).toBe(1);
    const late = jsonOf(
      await run(host, 'add_sketch', { plane: 'xy', shapes: square, after: extrude?.id }),
    );
    expect(late.result.rolledBack).toBe(true);
    expect(order(store)).toEqual(['Sketch1', 'Extrude1', 'Sketch2']);
    expect(store.getState().doc.timelineMarker).toBe(1);
    // After the last active feature it is active, and the marker moves past it.
    const active = jsonOf(
      await run(host, 'add_sketch', { plane: 'xy', shapes: square, after: sketch?.id }),
    );
    expect(active.result.rolledBack).toBeUndefined();
    expect(store.getState().doc.timelineMarker).toBe(2);
  });

  it('moves a feature, refuses a move that breaks a reference with its reason', async () => {
    const { host, store } = plateHost();
    const [sketch, extrude] = store.getState().doc.features;
    const added = jsonOf(await run(host, 'add_sketch', { plane: 'xy', shapes: square }));
    expect(order(store)).toEqual(['Sketch1', 'Extrude1', 'Sketch2']);
    const moved = await run(host, 'move_feature', { id: added.result.id, before: sketch?.id });
    expect(jsonOf(moved).done).toBe('Agent: Move Sketch2');
    expect(jsonOf(moved).result).toMatchObject({ name: 'Sketch2', index: 0 });
    expect(order(store)).toEqual(['Sketch2', 'Sketch1', 'Extrude1']);
    expect(store.getState().undoLabel).toBe('Agent: Move Sketch2');
    await run(host, 'move_feature', { id: added.result.id, after: extrude?.id });
    expect(order(store)).toEqual(['Sketch1', 'Extrude1', 'Sketch2']);
    const before = store.getState().doc;
    const refused = await run(host, 'move_feature', { id: extrude?.id, before: sketch?.id });
    expect(textOf(refused)).toBe("Can't move Extrude1 before Sketch1: Extrude1 uses Sketch1.");
    expect(store.getState().doc).toBe(before);
    expect(textOf(await run(host, 'move_feature', { id: extrude?.id }))).toBe(
      'Give after or before.',
    );
    expect(
      textOf(await run(host, 'move_feature', { id: extrude?.id, after: extrude?.id })),
    ).toMatch(/next to itself/);
  });

  it('moves the marker after or before a feature and answers what is rolled back', async () => {
    const { host, store } = plateHost();
    const [sketch, extrude] = store.getState().doc.features;
    const back = jsonOf(await run(host, 'move_marker', { after: sketch?.id }));
    expect(back.done).toBe('Agent: Move marker');
    expect(back.result).toEqual({ marker: 1, rolledBack: [extrude?.id] });
    expect(store.getState().doc.timelineMarker).toBe(1);
    const all = jsonOf(await run(host, 'move_marker', { before: sketch?.id }));
    expect(all.result).toEqual({ marker: 0, rolledBack: [sketch?.id, extrude?.id] });
    const end = jsonOf(await run(host, 'move_marker', { after: extrude?.id }));
    expect(end.result).toEqual({ marker: 2, rolledBack: [] });
    expect(textOf(await run(host, 'move_marker', {}))).toBe('Give after or before.');
    expect(textOf(await run(host, 'move_marker', { after: 'x' }))).toBe('There is no feature "x".');
  });
});

describe('agent tools, round two: answers that say more (ADR-0171 §4-6)', () => {
  const run = (host: AgentHost, tool: string, args: Record<string, unknown> = {}, extra = {}) =>
    runTool(tool, args, context(host, extra));
  const noteOf = (reply: AgentReply) =>
    reply.result.content
      .slice(1)
      .map((c) => (c as { text: string }).text)
      .find((t) => t.startsWith('Changed in the app since your last call: '));
  const parsedNote = (reply: AgentReply) =>
    JSON.parse(
      (noteOf(reply) as string).replace(/^[^{]*/, '').replace(/\. Read get_design.*$/, ''),
    );

  it('numbers the revision: up after a change, in get_design, the answers, undo and redo', async () => {
    const { host } = plateHost();
    const first = jsonOf(await run(host, 'get_design')).revision;
    expect(first).toBe(0);
    const changed = jsonOf(await run(host, 'set_parameter', { name: 'w', expression: '1 mm' }));
    expect(changed.revision).toBeGreaterThan(first);
    expect(jsonOf(await run(host, 'get_design')).revision).toBe(changed.revision);
    const undone = jsonOf(await run(host, 'undo'));
    expect(undone.revision).toBeGreaterThan(changed.revision);
    expect(jsonOf(await run(host, 'redo')).revision).toBeGreaterThan(undone.revision);
  });

  it('adds a note when the app changed the design between two calls: once, on any tool', async () => {
    const { host, store } = plateHost();
    const [sketch] = store.getState().doc.features;
    // The first call has nothing to compare with.
    const first = await run(host, 'get_design');
    expect(first.result.content).toHaveLength(1);
    expect(noteOf(await run(host, 'get_design'))).toBeUndefined();
    // The person works in the app.
    store.getState().dispatch(renameFeature({ id: sketch?.id as never, name: 'Outline' }));
    const read = await run(host, 'list_commands');
    expect(read.result.content).toHaveLength(2);
    expect(noteOf(read)).toMatch(/Read get_design before you rely on what you knew\.$/);
    expect(parsedNote(read)).toEqual({
      revision: { from: 0, to: 1 },
      features: { changed: [{ id: sketch?.id, name: 'Outline' }] },
    });
    // Seen now: the next call says nothing.
    expect(noteOf(await run(host, 'list_commands'))).toBeUndefined();
  });

  it('puts the note on a call that fails and on a change, and lists parameters and the marker', async () => {
    const { host, store } = plateHost();
    await run(host, 'get_design');
    const { dispatch } = store.getState();
    const thickness = store.getState().doc.parameters[0];
    dispatch(updateParameter({ id: thickness?.id as never, changes: { expression: '9 mm' } }));
    dispatch(moveTimelineMarker({ index: 1 }));
    const failed = await run(host, 'get_feature', { id: 'nope' });
    expect(failed.result.isError).toBe(true);
    expect(parsedNote(failed)).toMatchObject({
      parameters: { changed: ['thickness'] },
      marker: { from: 'end', to: 1 },
    });
    expect(noteOf(await run(host, 'get_feature', { id: 'nope' }))).toBeUndefined();
    dispatch(
      addParameterCommand({
        parameter: { id: 'pq' as never, name: 'q', expression: '1 mm', unit: 'length' },
      }),
    );
    const change = await run(host, 'set_parameter', { name: 'q', expression: '2 mm' });
    expect(change.result.content.length).toBe(2);
    expect(parsedNote(change).parameters).toEqual({ added: ['q'] });
    // The call's own change is not news to the next one.
    expect(noteOf(await run(host, 'get_design'))).toBeUndefined();
  });

  it('exports the bodies named, hidden ones included, and names them in the answer', async () => {
    const { host, model, store } = plateHost();
    const [, extrude] = store.getState().doc.features;
    const body = `${extrude?.id}:0`;
    store
      .getState()
      .dispatch(updateBody({ id: 'x:0' as BodyId, changes: { name: 'Lid', visible: false } }));
    model.getState().computed({
      features: {},
      bodies: { [body]: {}, 'x:0': {} } as Record<BodyId, unknown>,
      doc: store.getState().doc,
    });
    const asked: unknown[][] = [];
    host.exportModel = async (...args) => {
      asked.push(args);
      return new Uint8Array([1]);
    };
    const all = await run(host, 'export', { format: 'step' });
    expect(textOf(all)).toBe('Exported Plate as STEP: Body1.');
    expect(asked[0]).toEqual(['step', undefined]);
    const some = await run(host, 'export', {
      format: 'stl',
      bodies: [
        { kind: 'body', id: 'x:0' },
        { kind: 'body', id: body },
      ],
    });
    expect(textOf(some)).toBe('Exported Plate as STL: Body1, Lid.');
    expect(asked[1]).toEqual(['stl', ['x:0', body]]);
    expect(some.file?.format).toBe('stl');
    const missing = await run(host, 'export', {
      format: 'stl',
      bodies: [{ kind: 'body', id: 'zz' }],
    });
    expect(textOf(missing)).toMatch(/^bodies\.0: There is no body "zz"/);
  });

  it('waits for the 3D view: null twice then a picture, and an error after the wait', async () => {
    const { host } = plateHost();
    let calls = 0;
    host.snapshot = async () => (++calls <= 2 ? null : new Blob([new Uint8Array([137])]));
    const quick = { drawWaitMs: 100, drawRetryMs: 1 };
    const ok = await run(host, 'screenshot', {}, quick);
    expect(ok.result.isError).toBeUndefined();
    expect(ok.result.content[0]?.type).toBe('image');
    expect(calls).toBe(3);

    host.snapshot = async () => {
      calls += 1;
      return null;
    };
    vi.useFakeTimers();
    try {
      const pending = run(host, 'screenshot', {});
      await vi.advanceTimersByTimeAsync(5200);
      const failed = await pending;
      expect(failed.result.isError).toBe(true);
      expect(textOf(failed)).toBe("The 3D view still isn't drawn after 5 s: try again.");
    } finally {
      vi.useRealTimers();
    }
  });

  it('refuses bodies that are all hidden at once, without asking the view', async () => {
    const { host, model, store } = plateHost();
    store
      .getState()
      .dispatch(updateBody({ id: 'x:0' as BodyId, changes: { name: 'Lid', visible: false } }));
    model.getState().computed({
      features: {},
      bodies: { 'x:0': {} } as Record<BodyId, unknown>,
      doc: store.getState().doc,
    });
    let asked = 0;
    host.snapshot = async () => {
      asked += 1;
      return null;
    };
    const reply = await run(host, 'screenshot', { bodies: [{ kind: 'body', id: 'x:0' }] });
    expect(textOf(reply)).toMatch(/^None of those bodies is shown/);
    expect(asked).toBe(0);
  });
});

describe('edit_sketch and freedom (ADR-0171 slice 3)', () => {
  /** A sketch with a rectangle (width dimensioned), a circle and a spline, and its ids. */
  function drawn() {
    const d = Design.create({ name: 'Edit' });
    let ids = { lines: [] as string[], circle: '', spline: '', width: '' };
    const sketch = d.sketch(d.origin.xy, (k) => {
      const r = k.rectangle([0, 0], [40, 20]);
      const c = k.circle([10, 10], 2);
      const s = k.spline([
        [50, 0],
        [60, 10],
        [70, 0],
      ]);
      const width = k.dimension(r.bottom, '40 mm');
      ids = { lines: r.edges.map((e) => e.id), circle: c.id, spline: s.id, width: width.id };
    });
    const { host, store, applied } = fakeHost(d.toJSON(), 'p1');
    // A solver that keeps every move (set never stores unsolved moves).
    host.solveSketch = () => ({
      ok: true,
      points: {},
      radii: {},
      status: { dof: 0, entities: {}, over: [] },
    });
    const call = (args: Record<string, unknown>) =>
      runTool('edit_sketch', { id: sketch.id, ...args }, context(host));
    const data = () =>
      (
        store.getState().doc.features.find((f) => f.id === sketch.id)?.inputs.sketch as
          | { sketch: SketchData }
          | undefined
      )?.sketch as SketchData;
    return { host, store, applied, call, data, sketch: sketch.id, ids };
  }

  /** Every refusal changes nothing: the document is the same object afterwards. */
  async function refuses(
    fixture: ReturnType<typeof drawn>,
    args: Record<string, unknown>,
    message: string,
  ) {
    const before = fixture.store.getState().doc;
    const reply = await fixture.call(args);
    expect(reply.result.isError).toBe(true);
    expect(textOf(reply)).toBe(message);
    expect(fixture.store.getState().doc).toBe(before);
  }

  it('refuses what is no sketch, an empty edit and a sketch open in the app', async () => {
    const f = drawn();
    const { host } = f;
    expect(textOf(await runTool('edit_sketch', { id: 'nope', add: [] }, context(host)))).toBe(
      'There is no feature "nope".',
    );
    await refuses(f, {}, 'Give remove, set, dimensions or add.');
    host.openSketch = () => ({ id: f.sketch, frame: {} }) as never;
    await refuses(
      f,
      { remove: [f.ids.circle] },
      'Sketch1 is open in the app: finish the sketch there first.',
    );
  });

  it('refuses ids, curves and keys it does not have, with their paths', async () => {
    const f = drawn();
    await refuses(
      f,
      { remove: [f.ids.circle, 'nope'] },
      'remove.1: The sketch has no curve or dimension "nope".',
    );
    await refuses(
      f,
      { set: [{ curve: 'nope', to: [1, 1] }] },
      'set.0.curve: The sketch has no curve "nope".',
    );
    await refuses(
      f,
      { set: [{ curve: f.ids.lines[0], radius: 3 }] },
      'set.0.radius: A line has no radius.',
    );
    await refuses(
      f,
      { set: [{ curve: f.ids.circle, from: [1, 1] }] },
      'set.0.from: A circle has no from.',
    );
    await refuses(
      f,
      { set: [{ curve: f.ids.spline, from: [1, 1] }] },
      "set.0.curve: A spline can't be set: remove it and add it again.",
    );
    await refuses(
      f,
      { dimensions: [{ id: 'nope', expression: '3 mm' }] },
      'dimensions.0.id: The sketch has no dimension "nope".',
    );
    const bad = await f.call({ dimensions: [{ id: f.ids.width, expression: 'nope_param' }] });
    expect(textOf(bad)).toMatch(/^dimensions\.0\.expression: /);
    const badAdd = await f.call({
      add: [{ shape: 'circle', center: [0, 0], diameter: 'nope_param' }],
    });
    expect(textOf(badAdd)).toMatch(/^add\.0\.diameter: /);
    // A later part's refusal undoes the earlier parts too: the cancelled step leaves an
    // equal document (the history replays its inverse) and no undo step.
    const before = f.store.getState().doc;
    const late = await f.call({
      remove: [f.ids.circle],
      dimensions: [{ id: 'nope', expression: '3 mm' }],
    });
    expect(textOf(late)).toBe('dimensions.0.id: The sketch has no dimension "nope".');
    expect(f.store.getState().doc).toEqual(before);
    expect(f.store.getState().canUndo).toBe(false);
  });

  it('refuses __proto__ and constructor as ids, and leaves Object alone', async () => {
    const f = drawn();
    for (const id of ['__proto__', 'constructor']) {
      await refuses(
        f,
        { dimensions: [{ id, expression: '3 mm' }] },
        `dimensions.0.id: The sketch has no dimension "${id}".`,
      );
      await refuses(f, { remove: [id] }, `remove.0: The sketch has no curve or dimension "${id}".`);
      await refuses(
        f,
        { set: [{ curve: id, to: [1, 1] }] },
        `set.0.curve: The sketch has no curve "${id}".`,
      );
    }
    expect(({} as { expr?: unknown }).expr).toBeUndefined();
    expect(Object.hasOwn(Object, 'expr')).toBe(false);
  });

  it('refuses a projected curve', async () => {
    const f = drawn();
    const doc = f.store.getState().doc;
    const sketch = doc.features.find((x) => x.id === f.sketch);
    const input = sketch?.inputs.sketch as { kind: 'sketchData'; sketch: SketchData };
    const projected = {
      ...doc,
      features: doc.features.map((x) =>
        x.id === f.sketch
          ? {
              ...x,
              inputs: {
                ...x.inputs,
                sketch: {
                  ...input,
                  sketch: {
                    ...input.sketch,
                    projections: { pr1: { curves: { e1: f.ids.lines[0] } } },
                  },
                },
              },
            }
          : x,
      ),
    } as ExtrudoDocument;
    f.store.setState({ doc: projected });
    await refuses(
      f,
      { set: [{ curve: f.ids.lines[0], to: [45, 0] }] },
      `set.0.curve: ${f.ids.lines[0]} is projected from the model and follows it.`,
    );
  });

  it('refuses moves the constraints refuse, unless the sketch did not solve before', async () => {
    const f = drawn();
    const status = { dof: 0, entities: {}, over: [] };
    f.host.solveSketch = (_feature, data) => ({
      ok: data === undefined,
      points: {},
      radii: {},
      status,
    });
    await refuses(
      f,
      { set: [{ curve: f.ids.lines[0], to: [45, 0] }] },
      "Sketch1 can't take those moves: its constraints and dimensions don't solve with them.",
    );
    // Stored sketch doesn't solve either: the moves go in as given.
    f.host.solveSketch = () => ({ ok: false, points: {}, radii: {}, status });
    const reply = jsonOf(await f.call({ set: [{ curve: f.ids.lines[0], to: [45, 1] }] }));
    expect(reply.result.unmet).toBeUndefined();
    const bottom = f.data().entities[f.ids.lines[0] as never] as { end: string };
    expect(f.data().entities[bottom.end as never]).toMatchObject({ x: 45, y: 1 });
  });

  it('refuses set while the solver is not in', async () => {
    const f = drawn();
    f.host.solveSketch = () => undefined;
    await refuses(
      f,
      { set: [{ curve: f.ids.lines[0], to: [45, 0] }] },
      "The sketch solver isn't ready: try again.",
    );
  });

  it('moves joined points along with a curve and keeps its ids', async () => {
    const f = drawn();
    const [bottom, right] = f.ids.lines.map(
      (id) => f.data().entities[id as never] as { start: string; end: string },
    );
    const reply = jsonOf(
      await f.call({
        set: [
          { curve: f.ids.lines[0], to: [50, 0] },
          { curve: f.ids.circle, center: [12, 11], radius: 3 },
        ],
      }),
    );
    expect(reply.done).toBe('Agent: Edit Sketch1');
    expect(f.data().entities[bottom?.end as never]).toMatchObject({ x: 50, y: 0 });
    // The right side's start is joined to that corner: it came along.
    expect(f.data().entities[right?.start as never]).toMatchObject({ x: 50, y: 0 });
    expect(f.data().entities[f.ids.circle as never]).toMatchObject({ radius: 3 });
    expect(reply.result.curves.map((c: { id: string }) => c.id)).toEqual(
      Object.keys(f.data().entities).filter(
        (id) => f.data().entities[id as never]?.type !== 'point',
      ),
    );
    expect(f.store.getState().undoLabel).toBe('Agent: Edit Sketch1');
  });

  it('runs remove, set, dimensions, add in that order, each through apply', async () => {
    const f = drawn();
    const reply = jsonOf(
      await f.call({
        add: [{ shape: 'circle', center: [30, 10], diameter: '5 mm' }],
        dimensions: [{ id: f.ids.width, expression: '45 mm' }],
        set: [{ curve: f.ids.lines[1], from: [40, 0], to: [40, 25] }],
        remove: [f.ids.circle],
      }),
    );
    expect(reply.result.isError).toBeUndefined();
    expect(f.applied).toEqual(['Delete', 'Solve sketch', 'Edit dimension', 'Draw']);
    const added = reply.result.curves.filter((c: { shape?: number }) => c.shape === 0);
    expect(added).toHaveLength(1);
    expect(added[0].id).not.toBe(f.ids.circle);
    expect(f.data().entities[f.ids.circle as never]).toBeUndefined();
    expect(reply.result.dimensions.map((d: { expression: string }) => d.expression)).toEqual([
      '45 mm',
      '5 mm',
    ]);
    // The new diameter got the next model parameter name.
    expect(reply.result.dimensions[1].parameter).toMatch(/^d\d+$/);
    // One undo step.
    expect(f.store.getState().undoLabel).toBe('Agent: Edit Sketch1');
  });

  it('answers freedom from the host solve, and leaves it out without a solver', async () => {
    const f = drawn();
    f.host.solveSketch = () => undefined;
    expect(
      jsonOf(await runTool('get_feature', { id: f.sketch }, context(f.host))),
    ).not.toHaveProperty('freedom');
    const bottom = f.data().entities[f.ids.lines[0] as never] as { start: string };
    f.host.solveSketch = () => ({
      ok: true,
      points: {},
      radii: {},
      // The bottom line through a free point, the circle itself, a conflict.
      status: {
        dof: 5,
        entities: { [bottom.start]: 'free', [f.ids.circle]: 'free' },
        over: ['k1'],
      },
    });
    const feature = jsonOf(await runTool('get_feature', { id: f.sketch }, context(f.host)));
    expect(feature.freedom).toEqual({ dof: 5, free: [f.ids.lines[0], f.ids.circle], over: ['k1'] });
    expect(feature.dimensions).toEqual([
      { id: f.ids.width, parameter: 'd1', expression: '40 mm', value: 40, on: [f.ids.lines[0]] },
    ]);
  });

  it('names edit_sketch when edit_feature is asked to change a sketch', async () => {
    const f = drawn();
    const reply = await runTool('edit_feature', { id: f.sketch, inputs: {} }, context(f.host));
    expect(textOf(reply)).toBe('Use edit_sketch to change a sketch.');
  });
});

describe('agent tools, round two: measuring (ADR-0171 slice 2)', () => {
  const run = (host: AgentHost, tool: string, args: Record<string, unknown> = {}) =>
    runTool(tool, args, context(host));

  /** A plate host whose model says it has bodies `b1:0` and `b2:0`, computed. */
  function computedHost(statuses: Record<string, unknown> = {}) {
    const fake = plateHost();
    fake.model.getState().computed({
      features: statuses as never,
      bodies: { 'b1:0': {}, 'b2:0': {} } as Record<BodyId, unknown>,
      doc: fake.store.getState().doc,
    });
    return fake;
  }
  const box = { min: [0, 0, 0], max: [1, 1, 1] } as const;
  const face = (area: number) => ({
    kind: 'face' as const,
    area,
    centroid: [1.00004, 2, 3] as [number, number, number],
    bbox: box,
    surface: 'plane' as const,
    normal: [0, 0, 1] as [number, number, number],
  });

  it('measure refuses no item, three, a target with two geometry keys, and an unknown body', async () => {
    const { host } = computedHost();
    const none = await run(host, 'measure', { items: [] });
    expect(none.result.isError).toBe(true);
    expect(textOf(none)).toMatch(/^items: /);
    const three = await run(host, 'measure', {
      items: [{ body: 'b1:0' }, { body: 'b1:0' }, { body: 'b2:0' }],
    });
    expect(three.result.isError).toBe(true);
    expect(textOf(three)).toMatch(/^items: /);
    const both = await run(host, 'measure', { items: [{ body: 'b1:0', face: 'f', edge: 'e' }] });
    expect(textOf(both)).toBe(
      'items.0: give at most one of face, edge, edgeBetween and vertex, not face and edge.',
    );
    const unknown = await run(host, 'measure', { items: [{ body: 'b1:0' }, { body: 'gone:0' }] });
    expect(unknown.result.isError).toBe(true);
    expect(textOf(unknown)).toMatch(/^items\.1\.body: There is no body "gone:0"/);
  });

  it('measure answers the model is not computed before one is', async () => {
    const { host } = plateHost();
    const reply = await run(host, 'measure', { items: [{ body: 'b1:0' }] });
    expect(textOf(reply)).toBe("The model isn't computed: check get_design's problems first.");
  });

  it('measure passes an edgeBetween on as the edge name, and answers each item with its target', async () => {
    const { host } = computedHost();
    const asked: unknown[] = [];
    host.measure = async (targets) => {
      asked.push(targets);
      return {
        items: [
          {
            kind: 'edge',
            length: 40.12349,
            centroid: [0, 0, 0],
            bbox: box,
            curve: 'line',
            closed: false,
          },
          { kind: 'body', volume: 12.34567, area: 2, centroid: [0, 0, 0], bbox: box },
        ],
        bbox: box,
        pair: { distance: 0.1000004, from: [0, 0, 0], to: [0.1, 0, 0], angle: 90.12349 },
      };
    };
    const answer = jsonOf(
      await run(host, 'measure', {
        items: [{ body: 'b1:0', edgeBetween: ['top', 'front'] }, { body: 'b2:0' }],
      }),
    );
    expect(asked).toEqual([
      [
        { kind: 'edge', body: 'b1:0', name: 'e[front|top]' },
        { kind: 'body', body: 'b2:0' },
      ],
    ]);
    expect(answer.items[0]).toMatchObject({
      body: 'b1:0',
      edge: 'e[front|top]',
      edgeBetween: ['top', 'front'],
      kind: 'edge',
      length: 40.123,
    });
    expect(answer.items[1]).toMatchObject({ body: 'b2:0', kind: 'body', volume: 12.346 });
    expect(answer.pair).toEqual({
      distance: 0.1,
      from: [0, 0, 0],
      to: [0.1, 0, 0],
      angle: 90.123,
    });
  });

  it('measure resolves a feature id to the body it made', async () => {
    const { host, store } = plateHost();
    const [, extrude] = store.getState().doc.features;
    host.model.getState().computed({
      features: {},
      bodies: { [`${extrude?.id}:0`]: {} } as Record<BodyId, unknown>,
      doc: store.getState().doc,
    });
    const asked: unknown[] = [];
    host.measure = async (targets) => {
      asked.push(targets);
      return { items: [face(1)] };
    };
    const answer = jsonOf(
      await run(host, 'measure', { items: [{ body: extrude?.id, face: 'top' }] }),
    );
    expect(asked).toEqual([[{ kind: 'face', body: `${extrude?.id}:0`, name: 'top' }]]);
    expect(answer.items[0]).toMatchObject({
      body: `${extrude?.id}:0`,
      face: 'top',
      centroid: [1, 2, 3],
    });
  });

  it('measure prefixes the kernel refusal with the path and points at get_topology', async () => {
    const { host } = computedHost();
    host.measure = async (targets) => {
      const bad = targets.find((t) => t.kind !== 'body' && t.name === 'nope');
      if (bad) throw new Error(`${bad.body} has no ${bad.kind} named nope.`);
      return { items: targets.map(() => face(1)) };
    };
    const reply = await run(host, 'measure', {
      items: [
        { body: 'b1:0', face: 'top' },
        { body: 'b2:0', face: 'nope' },
      ],
    });
    expect(reply.result.isError).toBe(true);
    expect(textOf(reply)).toBe(
      "items.1.face: b2:0 has no face named nope. get_topology lists a body's face and edge names.",
    );
    // Any other failure keeps its own message.
    host.measure = async () => {
      throw new Error("The geometry kernel isn't ready yet.");
    };
    expect(textOf(await run(host, 'measure', { items: [{ body: 'b1:0' }] }))).toBe(
      "The geometry kernel isn't ready yet.",
    );
  });

  it('get_topology turns a two-face edge into edgeBetween, keeps faces for the rest, rounds', async () => {
    const { host } = computedHost();
    const asked: unknown[] = [];
    host.topology = async (body, options) => {
      asked.push([body, options]);
      const edge = (name: string, faces: string[]) => ({
        kind: 'edge' as const,
        name,
        faces,
        length: 10.12349,
        centroid: [0, 0, 0] as [number, number, number],
        bbox: box,
        curve: 'line' as const,
        closed: false,
      });
      return {
        counts: { faces: 2, edges: 3, vertices: 0 },
        faces: [{ ...face(2.34567), name: 'top' }],
        edges: [
          edge('e[front|top]', ['front', 'top']),
          edge('e[top]', ['top']),
          // Several edges between the same two faces: the name carries @n, edgeBetween can't say it.
          edge('e[front|top]@2', ['front', 'top']),
        ],
      };
    };
    const answer = jsonOf(await run(host, 'get_topology', { body: 'b1:0', edges: true }));
    expect(asked).toEqual([['b1:0', { edges: true }]]);
    expect(answer.body).toBe('b1:0');
    expect(answer.counts).toEqual({ faces: 2, edges: 3, vertices: 0 });
    expect(answer.faces[0]).toMatchObject({ name: 'top', area: 2.346, surface: 'plane' });
    expect(answer.edges[0]).toMatchObject({
      name: 'e[front|top]',
      edgeBetween: ['front', 'top'],
      length: 10.123,
    });
    expect(answer.edges[0].faces).toBeUndefined();
    expect(answer.edges[1]).toMatchObject({ name: 'e[top]', faces: ['top'] });
    expect(answer.edges[1].edgeBetween).toBeUndefined();
    expect(answer.edges[2]).toMatchObject({ name: 'e[front|top]@2', faces: ['front', 'top'] });
    expect(answer.edges[2].edgeBetween).toBeUndefined();
  });

  it('get_topology without edges asks for faces only, and answers over as counts', async () => {
    const { host } = computedHost();
    const asked: unknown[] = [];
    host.topology = async (body, options) => {
      asked.push([body, options]);
      return { counts: { faces: 3000, edges: 9000, vertices: 6000 }, over: true, limit: 2000 };
    };
    expect(jsonOf(await run(host, 'get_topology', { body: 'b1:0' }))).toEqual({
      body: 'b1:0',
      counts: { faces: 3000, edges: 9000, vertices: 6000 },
      over: true,
      limit: 2000,
    });
    expect(asked).toEqual([['b1:0', undefined]]);
    const unknown = await run(host, 'get_topology', { body: 'gone:0' });
    expect(textOf(unknown)).toMatch(/^body: There is no body "gone:0"/);
  });

  it('shows the edges a failed feature blames in get_design, get_feature and a change answer', async () => {
    const fake = plateHost();
    const { host, model, store } = fake;
    const [, extrude] = store.getState().doc.features;
    const id = extrude?.id as string;
    const statuses = {
      [id]: {
        status: 'error',
        message: 'Edge 13 is too short.',
        edges: [
          { body: 'b1:0', name: 'e[front|top]', faces: ['front', 'top'], at: [1.00004, 2, 3] },
          { body: 'b1:0', name: 'e[top]', faces: ['top'], at: [0, 0, 0] },
        ],
      },
    };
    model.getState().computed({
      features: statuses as never,
      bodies: {},
      doc: store.getState().doc,
    });
    const blamed = [
      { body: 'b1:0', edge: 'e[front|top]', edgeBetween: ['front', 'top'], at: [1, 2, 3] },
      { body: 'b1:0', edge: 'e[top]', at: [0, 0, 0] },
    ];
    const design = jsonOf(await run(host, 'get_design'));
    const entry = design.timeline.find((f: { id: string }) => f.id === id);
    expect(entry).toMatchObject({ message: 'Edge 13 is too short.', edges: blamed });
    expect(jsonOf(await run(host, 'get_feature', { id }))).toMatchObject({
      message: 'Edge 13 is too short.',
      edges: blamed,
    });
    const changed = jsonOf(await run(host, 'set_parameter', { name: 'w', expression: '1 mm' }));
    expect(changed.problems).toEqual([expect.objectContaining({ id, edges: blamed })]);
    // A feature that isn't failing shows none, even if its status still has them.
    model.getState().computed({
      features: { [id]: { ...statuses[id], status: 'ok' } } as never,
      bodies: {},
      doc: store.getState().doc,
    });
    const ok = jsonOf(await run(host, 'get_design'));
    expect(ok.timeline.find((f: { id: string }) => f.id === id).edges).toBeUndefined();
  });

  it('measure and get_topology are read tools: no undo step, no new revision', async () => {
    const { host, store } = computedHost();
    host.topology = async () => ({ counts: { faces: 0, edges: 0, vertices: 0 }, faces: [] });
    const before = jsonOf(await run(host, 'get_design')).revision;
    const undo = store.getState().undoLabel;
    await run(host, 'get_topology', { body: 'b1:0' });
    await run(host, 'measure', { items: [{ body: 'b1:0' }] });
    expect(store.getState().undoLabel).toBe(undo);
    expect(jsonOf(await run(host, 'get_design')).revision).toBe(before);
  });
});
