// Measuring by persistent name (ADR-0171's slice 2 amendment): `inspectNamed` and
// `topology` on the kernel service, with real OCCT, on the bodies of a recompute.
import {
  type AttachmentId,
  type BodyId,
  type ExtrudoDocument,
  extrudeInputs,
  type Feature,
  filletInputs,
  type GeomRef,
  importInputs,
  originPlaneRef,
  type SketchData,
  sketchInputs,
} from '@extrudo/core';
import { SketchBuilder } from '@extrudo/sketch/fixtures';
import { detectProfiles } from '@extrudo/sketch/profiles';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import cubeStl from '../../../fixtures/imports/cube.stl?url&inline';
import { bodyTopology, type ItemMeasure } from './inspect';
import { Kernel } from './kernel';
import { loadOcct } from './occt/load';
import { testDocument, testFeature } from './recompute/testing';
import { KernelService } from './service';

let service: KernelService;

beforeAll(async () => {
  service = new KernelService(() => loadOcct());
  await service.init();
});

afterAll(async () => {
  expect((await service.dispose()).liveShapes).toBe(0);
});

function sketch(id: string, data: SketchData): Feature {
  return { ...testFeature(id, 'sketch'), inputs: sketchInputs(originPlaneRef('origin:xy'), data) };
}

/** Extrudes the sketch's profile with the most holes (the plate, not the disc in it). */
function extrude(id: string, sketchId: string, data: SketchData, distance: string): Feature {
  const found = detectProfiles(data).sort((a, b) => b.holes.length - a.holes.length)[0];
  if (!found) throw new Error('no profile');
  const ref: GeomRef = { kind: 'profile', id: `${sketchId}/${found.id}` };
  return { ...testFeature(id, 'extrude'), inputs: extrudeInputs([ref], { distance }) };
}

/** A `w` × `d` × 10 mm block on XY at x = `x`, with a hole of radius `hole` at its middle. */
function block(id: string, x: number, w: number, d: number, hole?: number): Feature[] {
  const b = new SketchBuilder();
  b.line(x, 0, x + w, 0);
  b.line(x + w, 0, x + w, d);
  b.line(x + w, d, x, d);
  b.line(x, d, x, 0);
  if (hole) b.circle(x + w / 2, d / 2, hole);
  return [sketch(`S${id}`, b.sketch), extrude(id, `S${id}`, b.sketch, '10 mm')];
}

async function recompute(doc: ExtrudoDocument) {
  const result = await service.recompute({ doc });
  if (result.status !== 'done') throw new Error('not done');
  for (const [id, s] of Object.entries(result.features)) {
    if (s.status !== 'ok') throw new Error(`${id}: ${s.status} ${s.message ?? ''}`);
  }
  return result;
}

const live = async () => (await service.stats()).liveShapes;
const dot = (a: readonly number[], b: readonly number[]) =>
  (a[0] ?? 0) * (b[0] ?? 0) + (a[1] ?? 0) * (b[1] ?? 0) + (a[2] ?? 0) * (b[2] ?? 0);

type Face = Extract<ItemMeasure, { kind: 'face' }> & { name: string };

describe('inspectNamed', { timeout: 60_000 }, () => {
  const BOX = 'B:0' as BodyId;

  it('measures faces and edges of a 40 × 30 × 10 box by name', async () => {
    await recompute(testDocument(block('B', 0, 40, 30)));
    const before = await live();
    const { faces = [], edges = [] } = await service.topology(BOX, { edges: true });
    const facing = (x: number) =>
      faces.find((f) => f.kind === 'face' && f.normal && dot(f.normal, [x, 0, 0]) > 0.999);
    const left = facing(-1);
    const right = facing(1);
    if (!left || !right) throw new Error('no side faces');
    const sides = await service.inspectNamed([
      { kind: 'face', body: BOX, name: left.name },
      { kind: 'face', body: BOX, name: right.name },
    ]);
    expect(sides.pair?.distance).toBeCloseTo(40, 9);
    expect(sides.pair?.angle).toBeCloseTo(0, 9);
    const [face] = (await service.inspectNamed([{ kind: 'face', body: BOX, name: right.name }]))
      .items as Face[];
    expect(face?.surface).toBe('plane');
    expect(face?.normal?.map((v) => Math.round(v * 1e9) / 1e9 + 0)).toEqual([1, 0, 0]);
    expect(face?.area).toBeCloseTo(300, 9);
    // An edge by name: one along y (30 mm), one along x (40 mm).
    const along = edges.find((e) => e.kind === 'edge' && Math.abs(e.length - 30) < 1e-9);
    if (!along) throw new Error('no 30 mm edge');
    const [edge] = (await service.inspectNamed([{ kind: 'edge', body: BOX, name: along.name }]))
      .items;
    expect(edge?.kind === 'edge' && edge.length).toBeCloseTo(30, 9);
    expect(edge?.kind === 'edge' && edge.curve).toBe('line');
    // The body itself.
    const [body] = (await service.inspectNamed([{ kind: 'body', body: BOX }])).items;
    expect(body?.kind === 'body' && body.volume).toBeCloseTo(12_000, 6);
    expect(await live()).toBe(before);
  });

  it('refuses a name or a body the model has not got, and leaves nothing', async () => {
    await recompute(testDocument(block('B', 0, 40, 30)));
    const before = await live();
    await expect(
      service.inspectNamed([{ kind: 'face', body: BOX, name: 'extrude:B:nothing' }]),
    ).rejects.toThrow('B:0 has no face named extrude:B:nothing.');
    await expect(
      service.inspectNamed([{ kind: 'vertex', body: BOX, name: 'v[nothing]' }]),
    ).rejects.toThrow('B:0 has no vertex named v[nothing].');
    await expect(service.inspectNamed([{ kind: 'body', body: 'X:0' as BodyId }])).rejects.toThrow(
      'There is no body X:0.',
    );
    await expect(service.topology('X:0' as BodyId)).rejects.toThrow('There is no body X:0.');
    expect(await live()).toBe(before);
  });

  it('gives the clearance between two bodies 0.1 mm apart', async () => {
    await recompute(testDocument([...block('A', 0, 40, 30), ...block('C', 40.1, 10, 30)]));
    const before = await live();
    const { pair } = await service.inspectNamed([
      { kind: 'body', body: 'A:0' as BodyId },
      { kind: 'body', body: 'C:0' as BodyId },
    ]);
    expect(Math.abs((pair?.distance ?? 0) - 0.1)).toBeLessThan(1e-6);
    expect(await live()).toBe(before);
  });
});

describe('topology', { timeout: 60_000 }, () => {
  const BODY = 'H:0' as BodyId;

  it('lists a hole as a cylinder face; every edge names faces it lists, as reference names it', async () => {
    await recompute(testDocument(block('H', 0, 40, 30, 3)));
    const before = await live();
    const plain = await service.topology(BODY);
    expect(plain.edges).toBeUndefined();
    const all = await service.topology(BODY, { edges: true });
    const { faces = [], edges = [], counts } = all;
    expect(plain.faces).toEqual(faces);
    expect(counts.faces).toBe(faces.length);
    expect(counts.edges).toBe(edges.length);
    expect(counts.vertices).toBeGreaterThan(0);
    expect(all.over).toBeUndefined();
    const hole = faces.filter((f): f is Face => f.kind === 'face' && f.surface === 'cylinder');
    expect(hole.length).toBeGreaterThan(0);
    for (const f of hole) {
      expect(f.radius).toBeCloseTo(3, 9);
      expect(f.axis?.origin[0]).toBeCloseTo(20, 9);
      expect(f.axis?.origin[1]).toBeCloseTo(15, 9);
      expect(Math.abs(f.axis?.direction[2] ?? 0)).toBeCloseTo(1, 9);
    }
    const names = new Set(faces.map((f) => f.name));
    expect(names.size).toBe(faces.length);
    for (const [index, edge] of edges.entries()) {
      // A seam lies on one face (the hole's), every other edge between two.
      const seam = edge.kind === 'edge' && edge.curve === 'line' && edge.faces.length === 1;
      expect(edge.faces.length, edge.name).toBe(seam ? 1 : 2);
      for (const face of edge.faces) expect(names.has(face), face).toBe(true);
      expect((await service.reference(BODY, 'edge', index))?.id).toBe(edge.name);
    }
    for (const [index, face] of faces.entries()) {
      expect((await service.reference(BODY, 'face', index))?.id).toBe(face.name);
    }
    expect(await live()).toBe(before);
  });

  it('names what a feature resolves: a fillet on an edge it listed rounds that edge', async () => {
    const features = block('H', 0, 40, 30, 3);
    await recompute(testDocument(features));
    const { faces = [], edges = [] } = await service.topology(BODY, { edges: true });
    // The top edge along y at x = 0.
    const top = faces.find((f) => f.kind === 'face' && (f.normal?.[2] ?? 0) > 0.999);
    const target = edges.find(
      (e) =>
        e.kind === 'edge' &&
        e.curve === 'line' &&
        top &&
        e.faces.includes(top.name) &&
        Math.abs(e.centroid[0]) < 1e-9,
    );
    if (!target) throw new Error('no edge');
    const fillet: Feature = {
      ...testFeature('F', 'fillet'),
      inputs: filletInputs([{ edges: [{ kind: 'edge', id: target.name }], radius: '2 mm' }]),
    };
    await recompute(testDocument([...features, fillet]));
    const after = await service.topology(BODY, { edges: true });
    const round = after.faces?.find((f) => f.name === `fillet:F:from:(${target.name})`);
    expect(round?.kind === 'face' && round.surface).toBe('cylinder');
    expect(round?.kind === 'face' && round.radius).toBeCloseTo(2, 9);
    expect(after.edges?.some((e) => e.name === target.name)).toBe(false);
    expect(after.counts.faces).toBe(faces.length + 1);
  });

  it('answers the counts only past its limit', async () => {
    const kernel = new Kernel(await loadOcct());
    using scope = kernel.scope();
    const box = scope.track(kernel.box([1, 2, 3]));
    const description = kernel.describe(box);
    const names = {
      faces: description.faces.map((_, i) => `f${i}`),
      edges: description.edges.map((_, i) => `e${i}`),
      vertices: description.vertices.map((_, i) => `v${i}`),
    };
    const id = 'b' as BodyId;
    const counts = { faces: 6, edges: 12, vertices: 8 };
    // Six faces fit in 10; with the edges, 18 don't.
    expect(bodyTopology(kernel, id, box, names, description, { limit: 10 }).faces).toHaveLength(6);
    expect(bodyTopology(kernel, id, box, names, description, { edges: true, limit: 10 })).toEqual({
      counts,
      over: true,
      limit: 10,
    });
    const full = bodyTopology(kernel, id, box, names, description, { edges: true, limit: 18 });
    expect(full.edges?.map((e) => e.name)).toEqual(names.edges);
    expect(full.edges?.every((e) => e.faces.every((f) => names.faces.includes(f)))).toBe(true);
    expect(kernel.stats().liveShapes).toBe(1);
  });

  it('gives a mesh body one face', async () => {
    const data = cubeStl.slice(cubeStl.indexOf(',') + 1);
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0)).buffer as ArrayBuffer;
    const file = 'cube' as AttachmentId;
    await service.enableMeshes();
    await service.addFile(file, bytes, 'model/stl', 'cube.stl');
    const doc: ExtrudoDocument = {
      ...testDocument([{ ...testFeature('Import1', 'import'), inputs: importInputs({ file }) }]),
      attachments: {
        [file]: {
          name: 'cube',
          fileName: 'cube.stl',
          mediaType: 'model/stl',
          sha256: 'c'.repeat(64),
          size: bytes.byteLength,
        },
      },
    };
    const result = await recompute(doc);
    const body = result.bodies[0]?.id as BodyId;
    const before = await live();
    const topology = await service.topology(body, { edges: true });
    expect(topology.counts).toEqual({ faces: 1, edges: 0, vertices: 0 });
    expect(topology.faces).toHaveLength(1);
    expect(topology.edges).toEqual([]);
    const face = topology.faces?.[0];
    expect(face?.kind === 'face' && face.surface).toBe('other');
    if (!face) throw new Error('no face');
    // One at a time: a pair with a mesh in it has no exact closest points (refused, as `inspect`).
    const { name, ...measure } = face;
    const [byName] = (await service.inspectNamed([{ kind: 'face', body, name }])).items;
    expect(byName).toEqual(measure);
    await expect(
      service.inspectNamed([
        { kind: 'face', body, name },
        { kind: 'body', body },
      ]),
    ).rejects.toThrow(/needs a solid body/);
    expect(await live()).toBe(before);
  });
});
