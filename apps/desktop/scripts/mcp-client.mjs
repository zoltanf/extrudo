#!/usr/bin/env node
/**
 * The MCP server's acceptance client (P6-08, ADR-0087). Connects to a running
 * Extrudo with the token, lists the tools, finds the skill (`skills/list`,
 * `skill://extrudo/SKILL.md`, `get_skill`), makes a design, adds a sketch and
 * an extrude of it, sets a parameter and reads the new body's volume, checks
 * the timeline, and undoes the parameter change. Then the round-two tools
 * (ADR-0171): parameters in groups, a feature put `before` another, moving
 * features and the marker, curves with their geometry, an export of named
 * bodies; and a sketch changed after it was drawn (`edit_sketch`, `freedom`).
 *
 *   node apps/desktop/scripts/mcp-client.mjs --url http://127.0.0.1:7474/mcp --token <hex>
 *   node apps/desktop/scripts/mcp-client.mjs --launch [--port 7491] [--keep]
 *
 * `--launch` starts the built app (`pnpm --filter @extrudo/desktop build`, and
 * Electron's binary: docs/desktop.md) with a throwaway data directory, the
 * port given and no sandbox, reads
 * the token main wrote there, runs the client and quits the app; `--keep`
 * leaves it running and prints the URL and token instead of quitting. It needs
 * a display: on a headless machine run it under `xvfb-run -a` (Chromium's
 * headless Ozone platform crashes Electron's main process).
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(join(appDir, 'package.json'));
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const {
  StreamableHTTPClientTransport,
} = require('@modelcontextprotocol/sdk/client/streamableHttp.js');
const { ResultSchema } = require('@modelcontextprotocol/sdk/types.js');

const arg = (name) => {
  const at = process.argv.indexOf(name);
  return at >= 0 ? process.argv[at + 1] : undefined;
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function check(condition, message) {
  if (!condition) throw new Error(`FAILED: ${message}`);
  console.log(`ok - ${message}`);
}

/** Starts the built app on `port` with a fresh data directory; resolves with its URL, token and process. */
async function launch(port) {
  if (!process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) {
    throw new Error('No display: run this under `xvfb-run -a`.');
  }
  if (!existsSync(join(appDir, 'out', 'main', 'index.cjs'))) {
    throw new Error('No build: run `pnpm --filter @extrudo/desktop build` first.');
  }
  const userData = mkdtempSync(join(tmpdir(), 'extrudo-mcp-'));
  writeFileSync(join(userData, 'preferences.json'), JSON.stringify({ 'mcp.port': port }));
  const electron = require('electron');
  const child = spawn(electron, [appDir, '--no-sandbox'], {
    env: { ...process.env, EXTRUDO_USER_DATA: userData, EXTRUDO_DISABLE_UPDATES: '1' },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  const tokenFile = join(userData, 'mcp-token');
  for (let i = 0; i < 120 && !existsSync(tokenFile); i++) await sleep(500);
  if (!existsSync(tokenFile)) {
    child.kill();
    throw new Error('The app wrote no token within 60 s.');
  }
  return {
    url: `http://127.0.0.1:${port}/mcp`,
    token: readFileSync(tokenFile, 'utf8').trim(),
    child,
    userData,
  };
}

async function connect(url, token) {
  const client = new Client({ name: 'extrudo-acceptance', version: '1.0.0' });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(url), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    }),
  );
  return client;
}

const textOf = (result) => result.content.find((c) => c.type === 'text')?.text ?? '';
async function call(client, name, args = {}) {
  const result = await client.callTool({ name, arguments: args });
  if (result.isError) throw new Error(`${name} failed: ${textOf(result)}`);
  return textOf(result);
}
const callJson = async (client, name, args) => JSON.parse(await call(client, name, args));

async function run(url, token) {
  // Refused without the token, and from a web page.
  const bare = await fetch(url, { method: 'POST', body: '{}' });
  check(bare.status === 401, `no token: ${bare.status}`);
  const page = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, Origin: 'https://example.com' },
    body: '{}',
  });
  check(page.status === 403, `a foreign Origin: ${page.status}`);

  const client = await connect(url, token);
  check(
    client.getInstructions() === 'Read skill://extrudo/SKILL.md before modelling.',
    'instructions point at the skill',
  );
  const { tools } = await client.listTools();
  const names = tools.map((t) => t.name);
  for (const name of [
    'get_design',
    'add_feature',
    'set_parameter',
    'set_parameters',
    'remove_parameter',
    'rename_parameter',
    'move_feature',
    'move_marker',
    'edit_sketch',
    'measure',
    'get_topology',
    'get_bodies',
    'list_annotations',
    'get_skill',
  ]) {
    check(names.includes(name), `tools/list has ${name}`);
  }

  const Any = ResultSchema;
  const { skills } = await client.request({ method: 'skills/list', params: {} }, Any);
  check(skills?.[0]?.uri === 'skill://extrudo/SKILL.md', 'skills/list finds the skill');
  const read = await client.readResource({ uri: 'skill://extrudo/SKILL.md' });
  const skillText = read.contents[0]?.text ?? '';
  check(skillText.startsWith('---\nname: extrudo'), 'SKILL.md reads as a resource');
  check((await call(client, 'get_skill')) === skillText, 'get_skill gives the same text');

  const design = await callJson(client, 'new_design', { name: 'MCP acceptance' });
  check(design.name === 'MCP acceptance', `new design ${design.id}`);
  await call(client, 'set_parameter', { name: 'depth', expression: '5 mm' });
  const sketch = (
    await callJson(client, 'add_sketch', {
      plane: 'xy',
      shapes: [{ shape: 'rectangle', from: [0, 0], to: [40, 20], width: '40 mm', height: '20 mm' }],
    })
  ).result;
  check(sketch.profiles.length === 1, `sketch ${sketch.name} has one profile`);
  const added = await callJson(client, 'add_feature', {
    type: 'extrude',
    inputs: { profiles: sketch.profiles, distance: 'depth' },
  });
  check(added.problems.length === 0, `extrude added: ${added.result[0].name}`);
  const bodies = await callJson(client, 'get_bodies');
  check(Math.abs(bodies[0].volume - 4000) < 0.01, `body volume ${bodies[0].volume} mm³`);

  await call(client, 'set_parameter', { name: 'depth', expression: '10 mm' });
  const after = await callJson(client, 'get_bodies');
  check(Math.abs(after[0].volume - 8000) < 0.01, `after depth = 10 mm: ${after[0].volume} mm³`);
  const { timeline } = await callJson(client, 'get_design');
  check(
    timeline.map((f) => `${f.type}:${f.status}`).join(' ') === 'sketch:ok extrude:ok',
    `timeline: ${timeline.map((f) => `${f.name} (${f.status})`).join(', ')}`,
  );
  const undone = await callJson(client, 'undo');
  check(undone.undone === 'Agent: Set depth', `undo took back "${undone.undone}"`);
  const back = await callJson(client, 'get_bodies');
  check(Math.abs(back[0].volume - 4000) < 0.01, `after undo: ${back[0].volume} mm³`);
  // A sketch whose size is a parameter is solved before the extrude reads it.
  await call(client, 'set_parameter', { name: 'dia', expression: '20 mm' });
  const peg = (
    await callJson(client, 'add_sketch', {
      plane: 'xy',
      shapes: [{ shape: 'circle', center: [100, 0], diameter: 'dia' }],
    })
  ).result;
  await callJson(client, 'add_feature', {
    type: 'extrude',
    inputs: { profiles: peg.profiles, distance: '10 mm' },
  });
  const pegs = await callJson(client, 'get_bodies');
  const pegVolume = pegs.find((b) => Math.abs(b.volume - 4000) > 1)?.volume;
  check(
    Math.abs(pegVolume - Math.PI * 100 * 10) < 1,
    `a 'dia' circle extruded 10 mm: ${pegVolume} mm³`,
  );
  const shot = await client.callTool({ name: 'screenshot', arguments: {} });
  check(shot.content[0]?.type === 'image', 'screenshot is a PNG image block');
  // A floor plan of the plate alone: from the top, cut at z = 2 mm, 1024 px (#88).
  const plate = `${added.result[0].id}:0`;
  await sleep(1000);
  const plan = await client.callTool({
    name: 'screenshot',
    arguments: {
      view: 'top',
      bodies: [{ kind: 'body', id: plate }],
      section: { plane: 'xy', offset: '2 mm' },
      overlays: false,
      size: 1024,
    },
  });
  check(plan.content[0]?.type === 'image', 'a top view of one body, cut, is a PNG image block');
  const shots = arg('--shots');
  if (shots) {
    writeFileSync(join(shots, 'default.png'), Buffer.from(shot.content[0].data, 'base64'));
    writeFileSync(join(shots, 'plan.png'), Buffer.from(plan.content[0].data, 'base64'));
  }
  // The peg and the plate don't overlap; a box through the plate does (#89).
  const clear = await callJson(client, 'check_interference');
  check(clear.interferences.length === 0 && clear.checked.length === 2, 'no bodies overlap');
  await callJson(client, 'add_feature', {
    type: 'box',
    inputs: { length: '10 mm', width: '10 mm', height: '10 mm', x: '20 mm', y: '10 mm' },
  });
  const overlaps = (await callJson(client, 'check_interference')).interferences;
  check(
    overlaps.length === 1 && Math.abs(overlaps[0].volume - 500) < 0.01,
    `a box through the plate overlaps it by ${overlaps[0]?.volume} mm³`,
  );
  // An agent colours a body (#83).
  const coloured = await callJson(client, 'set_body_appearance', { id: plate, color: '#d04020' });
  check(coloured.result.color === '#d04020', `${coloured.done}`);
  check(
    (await callJson(client, 'get_bodies')).find((b) => b.id === plate)?.color === '#d04020',
    'get_bodies shows the colour',
  );
  await roundTwo(client, plate);
  await sketchEdits(client);
  await measuring(client, plate);
  await client.close();
}

/** ADR-0171 slice 3: a sketch's freedom, and a dimension changed with edit_sketch. */
async function sketchEdits(client) {
  const sketch = (
    await callJson(client, 'add_sketch', {
      plane: 'xy',
      shapes: [{ shape: 'rectangle', from: [300, 0], to: [330, 10], width: '30 mm' }],
    })
  ).result;
  check(
    sketch.freedom?.dof > 0 && sketch.freedom.free?.length === 4,
    `add_sketch's freedom: dof ${sketch.freedom?.dof}, ${sketch.freedom?.free?.length} curves free`,
  );
  const extrude = await callJson(client, 'add_feature', {
    type: 'extrude',
    inputs: { profiles: sketch.profiles, distance: '5 mm' },
  });
  const body = `${extrude.result[0].id}:0`;
  const volume = async () =>
    (await callJson(client, 'get_bodies')).find((b) => b.id === body)?.volume ?? Number.NaN;
  check(Math.abs((await volume()) - 1500) < 0.01, `the new body: ${await volume()} mm³`);
  const { dimensions } = await callJson(client, 'get_feature', { id: sketch.id });
  check(dimensions[0]?.expression === '30 mm', `get_feature lists ${dimensions[0]?.id}`);
  const edited = await callJson(client, 'edit_sketch', {
    id: sketch.id,
    dimensions: [{ id: dimensions[0].id, expression: '45 mm' }],
  });
  check(edited.problems.length === 0, `${edited.done}`);
  check(
    edited.result.curves.map((c) => c.id).join() === sketch.curves.map((c) => c.id).join(),
    'the curves keep their ids',
  );
  check(Math.abs((await volume()) - 2250) < 0.01, `after width = 45 mm: ${await volume()} mm³`);
}

/** ADR-0171: what an agent building a larger model needs. */
async function roundTwo(client, plate) {
  // Parameters in groups, made in one step; one used by another.
  const made = await callJson(client, 'set_parameters', {
    parameters: [
      { name: 'rib', expression: '3 mm', group: 'Ribs', comment: 'Rib thickness' },
      { name: 'rib2', expression: 'rib * 2', group: 'Ribs' },
    ],
  });
  check(made.done === 'Agent: Set 2 parameters', `set_parameters: ${made.done}`);
  check(typeof made.revision === 'number', `the answer carries revision ${made.revision}`);
  const design = await callJson(client, 'get_design');
  check(
    design.parameters.find((p) => p.name === 'rib2')?.group === 'Ribs',
    'get_design lists the parameter group',
  );
  const refused = await client.callTool({ name: 'remove_parameter', arguments: { name: 'rib' } });
  check(
    refused.isError && /used by `rib2`/.test(textOf(refused)),
    `a used parameter: ${textOf(refused)}`,
  );
  await call(client, 'rename_parameter', { name: 'rib2', newName: 'rib_double' });
  await call(client, 'remove_parameter', { name: 'rib_double' });
  await call(client, 'remove_parameter', { name: 'rib' });
  // A sketch before the plate's sketch, then the order after a move.
  const first = design.timeline[0].id;
  const early = (
    await callJson(client, 'add_sketch', {
      plane: 'xy',
      shapes: [
        { shape: 'rectangle', from: [0, 0], to: [40, 20] },
        { shape: 'circle', center: [100, 5], diameter: 8 },
      ],
      before: first,
    })
  ).result;
  check(early.curves.filter((c) => c.shape === 0).length === 4, 'a rectangle has four curves');
  check(early.curves.find((c) => c.shape === 1)?.radius === 4, 'a circle has its radius');
  let order = (await callJson(client, 'get_design')).timeline;
  check(order[0].id === early.id, `before: ${order.map((f) => f.name).join(', ')}`);
  const moved = await callJson(client, 'move_feature', { id: early.id, after: first });
  check(moved.result.index === 1, `move_feature: now at ${moved.result.index}`);
  order = (await callJson(client, 'get_design')).timeline;
  const last = order.at(-1).id;
  const marker = await callJson(client, 'move_marker', { before: last });
  check(marker.result.rolledBack.length === 1, 'move_marker rolls the last feature back');
  await call(client, 'move_marker', { after: last });
  // Export of one named body: the answer names it.
  const exported = await call(client, 'export', {
    format: 'stl',
    bodies: [{ kind: 'body', id: plate }],
  });
  check(/^Exported .* as STL: /.test(exported), `export: ${exported.split('\n')[0]}`);
}

/** ADR-0171 slice 2: measuring by name. The plate is 40 × 20 × 5 mm. */
async function measuring(client, plate) {
  const topology = await callJson(client, 'get_topology', { body: plate, edges: true });
  check(topology.counts.faces === 6 && topology.faces.length === 6, 'get_topology: six faces');
  check(
    topology.edges.length === 12 && topology.edges.every((e) => e.edgeBetween?.length === 2),
    'get_topology: twelve edges, each between two faces',
  );
  const side = (x) => topology.faces.find((f) => f.normal?.[0] === x)?.name;
  const width = await callJson(client, 'measure', {
    items: [
      { body: plate, face: side(1) },
      { body: plate, face: side(-1) },
    ],
  });
  check(
    width.pair.distance === 40,
    `measure: the two end faces are ${width.pair.distance} mm apart`,
  );
  const length = await callJson(client, 'measure', {
    items: [{ body: plate, edgeBetween: topology.edges[0].edgeBetween }],
  });
  check(
    length.items[0].length > 0,
    `measure: an edge by its two faces is ${length.items[0].length} mm`,
  );
  const refused = await client.callTool({
    name: 'measure',
    arguments: { items: [{ body: plate, face: 'nope' }] },
  });
  check(
    refused.isError && /^items\.0\.face: .*get_topology lists/.test(textOf(refused)),
    `measure refuses an unknown face: ${textOf(refused)}`,
  );
}

/**
 * `--examples`: runs every call of the skill's worked examples in order, with
 * `<Name id>` replaced by the id of the feature named Name (`<Name curve n>` and
 * `<Name dimension n>` by a sketch's n-th curve or dimension), and fails on a tool
 * error or a feature left in error.
 */
async function runExamples(url, token) {
  const text = readFileSync(join(appDir, 'skill/extrudo/references/examples.md'), 'utf8');
  const calls = [...text.matchAll(/```json\n([\s\S]*?)```/g)].flatMap((m) =>
    m[1]
      .split('\n')
      .filter((line) => line.trim() !== '')
      .map((line) => JSON.parse(line)),
  );
  const client = await connect(url, token);
  for (const { tool, args } of calls) {
    let resolved = JSON.stringify(args);
    if (/ (id|curve \d+|dimension \d+)>/.test(resolved)) {
      const { timeline } = await callJson(client, 'get_design');
      const named = (name) => {
        const found = timeline.find((f) => f.name === name);
        if (!found) throw new Error(`No feature named ${name}.`);
        return found.id;
      };
      resolved = resolved.replace(/<([^<>]+) id>/g, (_, name) => named(name));
      // `<Name curve n>`, `<Name dimension n>`: the n-th that get_feature lists.
      for (const [whole, name, kind, n] of [
        ...resolved.matchAll(/<([^<>]+) (curve|dimension) (\d+)>/g),
      ]) {
        const sketch = await callJson(client, 'get_feature', { id: named(name) });
        const id = (kind === 'curve' ? sketch.curves : sketch.dimensions)[Number(n)]?.id;
        if (!id) throw new Error(`${name} has no ${kind} ${n}.`);
        resolved = resolved.replace(whole, id);
      }
    }
    const result = await client.callTool({ name: tool, arguments: JSON.parse(resolved) });
    if (result.isError) throw new Error(`${tool} failed: ${textOf(result)}`);
    const answer = result.content[0]?.type === 'text' ? textOf(result) : '(image)';
    let problems = [];
    try {
      problems = JSON.parse(answer).problems ?? [];
    } catch {}
    check(problems.length === 0, `${tool} ${resolved.slice(0, 90)}`);
    if (tool === 'get_bodies') console.log(answer);
  }
  await client.close();
}

const port = Number(arg('--port') ?? 7491);
let app;
try {
  if (process.argv.includes('--launch')) {
    app = await launch(port);
    console.log(`launched: ${app.url} (data in ${app.userData})`);
  }
  const url = app?.url ?? arg('--url');
  const token = app?.token ?? arg('--token');
  if (!url || !token) throw new Error('Give --url and --token, or --launch.');
  // The server listens before the window is up; wait for the renderer's tool list.
  for (let i = 0; i < 60; i++) {
    try {
      const probe = await connect(url, token);
      const { tools } = await probe.listTools();
      await probe.close();
      if (tools.length > 0) break;
    } catch {}
    await sleep(1000);
  }
  if (process.argv.includes('--examples')) await runExamples(url, token);
  else await run(url, token);
  console.log('All checks passed.');
  if (app && process.argv.includes('--keep')) {
    console.log(`Still running: ${app.url}\nToken: ${app.token}`);
    app = undefined;
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  app?.child.kill();
}
