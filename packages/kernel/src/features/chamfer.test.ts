// The chamfer feature (P3-02, ADR-0043) through the recompute engine with
// real OCCT: edge sets with their own type (equal distance, two distances,
// distance and angle), tangent chains, the names chamfer faces get
// (ADR-0005), lost references, and the messages of failed chamfers with the
// suggested maximum distance (FR-UX-06).
// `golden/chamfer-options.json` is a golden table of cases (a Vitest file
// snapshot); rewrite it with `pnpm vitest run -u packages/kernel/src/features/chamfer`
// and review the diff.
import {
  type ChamferSetSpec,
  chamferInputs,
  chamferSets,
  type ExtrudoDocument,
  extrudeInputs,
  type Feature,
  type FeatureId,
  FeatureRegistry,
  type FeatureStatus,
  filletInputs,
  type GeomRef,
  originPlaneRef,
  type SketchData,
  sketchInputs,
} from '@extrudo/core';
import { SketchBuilder } from '@extrudo/sketch/fixtures';
import { detectProfiles } from '@extrudo/sketch/profiles';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { SubShapeKind } from '../history';
import { Kernel, type ShapeHandle } from '../kernel';
import { edgeName } from '../naming';
import { loadOcct } from '../occt/load';
import { RecomputeEngine } from '../recompute/engine';
import { testDocument, testFeature, testFeatures } from '../recompute/testing';
import type { KernelFeatureDefinition, RecomputeResult } from '../recompute/types';

let kernel: Kernel;
let engine: RecomputeEngine;

beforeAll(async () => {
  kernel = new Kernel(await loadOcct());
});

beforeEach(() => {
  engine?.clear();
  expect(kernel.stats().liveShapes).toBe(0);
  const registry = new FeatureRegistry<KernelFeatureDefinition>();
  for (const definition of testFeatures().registry.list()) registry.register(definition);
  engine = new RecomputeEngine(kernel, registry, { strictLeaks: true });
});

afterAll(() => {
  engine.clear();
  expect(kernel.stats().liveShapes).toBe(0);
});

type Done = Extract<RecomputeResult, { status: 'done' }>;

// ------------------------------------------------------------------ helpers

function rect(b: SketchBuilder, x: number, y: number, w: number, h: number) {
  return {
    bottom: b.line(x, y, x + w, y).id,
    right: b.line(x + w, y, x + w, y + h).id,
    top: b.line(x + w, y + h, x, y + h).id,
    left: b.line(x, y + h, x, y).id,
  };
}

function sketch(id: string, data: SketchData): Feature {
  return { ...testFeature(id, 'sketch'), inputs: sketchInputs(originPlaneRef('origin:xy'), data) };
}

function extrude(id: string, sketchId: string, data: SketchData, distance: string): Feature {
  const found = detectProfiles(data)[0];
  if (!found) throw new Error('no profile');
  const ref: GeomRef = { kind: 'profile', id: `${sketchId}/${found.id}` };
  return { ...testFeature(id, 'extrude'), inputs: extrudeInputs([ref], { distance }) };
}

function chamfer(id: string, sets: ChamferSetSpec[]): Feature {
  return { ...testFeature(id, 'chamfer'), inputs: chamferInputs(sets) };
}

async function run(doc: ExtrudoDocument): Promise<Done> {
  const result = await engine.recompute({ doc });
  if (result.status !== 'done') throw new Error('cancelled');
  return result;
}

const status = (result: Done, id: string): FeatureStatus =>
  result.features[id as FeatureId] ?? { status: 'ok' };

function ok(result: Done): Done {
  for (const [id, s] of Object.entries(result.features)) {
    if (s.status !== 'ok') throw new Error(`${id}: ${s.status} ${s.message ?? ''}`);
  }
  return result;
}

/** A reference, with its fingerprint, to the sub-shape named `id` in the last recompute. */
function refTo(result: Done, kind: SubShapeKind, id: string): GeomRef {
  for (const body of result.bodies) {
    const list =
      kind === 'face'
        ? body.mesh?.faceIds
        : kind === 'edge'
          ? body.mesh?.edgeIds
          : body.mesh?.vertexIds;
    const index = list?.indexOf(id) ?? -1;
    if (index < 0) continue;
    const ref = engine.reference(body.id, kind, index);
    if (ref) return ref;
  }
  throw new Error(`no ${kind} named ${id}`);
}

/** The body shapes of the last `runWithShapes`. */
let bodyShapes = new Map<string, ShapeHandle>();

/** A recompute that also captures the body shapes (through a spy on the kernel's mesh call). */
async function runWithShapes(doc: ExtrudoDocument): Promise<Done> {
  bodyShapes = new Map();
  const shapes: ShapeHandle[] = [];
  const mesh = kernel.mesh.bind(kernel);
  kernel.mesh = (shape, options) => {
    shapes.push(shape);
    return mesh(shape, options);
  };
  try {
    const result = await run(doc);
    result.bodies.forEach((b, i) => {
      const shape = shapes[i];
      if (shape !== undefined) bodyShapes.set(b.id, shape);
    });
    return result;
  } finally {
    kernel.mesh = mesh;
  }
}

function measure(body: string) {
  const shape = bodyShapes.get(body) as ShapeHandle;
  return {
    volume: kernel.measure(shape).volume,
    faces: kernel.count(shape, 'face'),
    valid: kernel.isValid(shape),
  };
}

const round = (x: number, digits = 3) => {
  const r = Number(x.toFixed(digits));
  return Object.is(r, -0) ? 0 : r;
};

const BOX = { w: 40, d: 30, h: 20 };
const BOX_VOLUME = BOX.w * BOX.d * BOX.h;

/** A 40 × 30 × 20 mm block (body `B:0`) on XY from z = 0 up. */
function block() {
  const b = new SketchBuilder();
  const lines = rect(b, 0, 0, BOX.w, BOX.d);
  return {
    lines,
    features: [sketch('SB', b.sketch), extrude('B', 'SB', b.sketch, `${BOX.h} mm`)],
  };
}

/** The name of the edge between two faces of block B. */
const between = (a: string, b: string) => edgeName([a, b]);
const cap = 'extrude:B:cap:end';
const side = (line: string) => `extrude:B:side:${line}`;

/** The area of the face named `name` in the last recompute's first body, from its mesh. */
function faceArea(result: Done, name: string): number {
  const mesh = result.bodies[0]?.mesh;
  const at = mesh?.faceIds?.indexOf(name) ?? -1;
  if (!mesh || at < 0) throw new Error(`no face named ${name}`);
  const first = mesh.faceRanges[2 * at] as number;
  const count = mesh.faceRanges[2 * at + 1] as number;
  let area = 0;
  for (let t = first; t < first + count; t++) {
    const p = [0, 1, 2].map((k) => {
      const i = (mesh.indices[3 * t + k] as number) * 3;
      return [mesh.positions[i], mesh.positions[i + 1], mesh.positions[i + 2]] as number[];
    }) as [number[], number[], number[]];
    const u = [0, 1, 2].map((k) => (p[1][k] as number) - (p[0][k] as number));
    const v = [0, 1, 2].map((k) => (p[2][k] as number) - (p[0][k] as number));
    const cross = [
      (u[1] as number) * (v[2] as number) - (u[2] as number) * (v[1] as number),
      (u[2] as number) * (v[0] as number) - (u[0] as number) * (v[2] as number),
      (u[0] as number) * (v[1] as number) - (u[1] as number) * (v[0] as number),
    ];
    area += 0.5 * Math.hypot(...(cross as [number, number, number]));
  }
  return area;
}

const CAP_AREA = BOX.w * BOX.d;

/** A block, its front top edge as a reference and the chain-making helpers. */
async function withFrontEdge() {
  const base = block();
  const edge = between(cap, side(base.lines.bottom));
  const first = ok(await run(testDocument(base.features)));
  return { base, edge, ref: refTo(first, 'edge', edge), first };
}

/**
 * A 24-sided prism 10 mm tall on XY (body `P:0`), whose 24 vertical edges
 * give room for more sets than P4-12 allows. `edges` finds them in a
 * recompute of its features.
 */
function polygonPrism(sides = 24, radius = 20, height = 10) {
  const b = new SketchBuilder();
  const at = (k: number) => {
    const a = (2 * Math.PI * k) / sides;
    return [radius * Math.cos(a), radius * Math.sin(a)] as const;
  };
  const lines = Array.from(
    { length: sides },
    (_, k) => b.line(...at(k), ...at((k + 1) % sides)).id,
  );
  const features = [sketch('SP', b.sketch), extrude('P', 'SP', b.sketch, `${height} mm`)];
  const edges = (result: Done) =>
    lines.map((line, k) =>
      refTo(
        result,
        'edge',
        between(`extrude:P:side:${line}`, `extrude:P:side:${lines[(k + 1) % sides]}`),
      ),
    );
  return { features, edges };
}

describe('chamfer', { timeout: 120_000 }, () => {
  it('equal distance on one edge: a chamfer face named after it, the body a little smaller', async () => {
    const { base, edge, ref } = await withFrontEdge();
    const result = ok(
      await runWithShapes(
        testDocument([...base.features, chamfer('F', [{ edges: [ref], distance: '3 mm' }])]),
      ),
    );
    const m = measure('B:0');
    expect(m.faces).toBe(7);
    expect(m.valid).toBe(true);
    // A right triangle with 3 mm legs off the edge's 40 mm length.
    expect(m.volume).toBeCloseTo(BOX_VOLUME - 0.5 * 9 * 40, 2);
    expect(result.bodies[0]?.mesh?.faceIds).toContain(`chamfer:F:from:(${edge})`);
    // The cap loses 3 mm along the edge.
    expect(faceArea(result, cap)).toBeCloseTo(CAP_AREA - 3 * 40, 2);
  });

  it('two distances: distance 1 on one face, distance 2 on the other, and Flip swaps them', async () => {
    const { base, ref } = await withFrontEdge();
    const at = async (flip: boolean) =>
      ok(
        await runWithShapes(
          testDocument([
            ...base.features,
            chamfer('F', [
              { edges: [ref], mode: 'two-distances', distance: '2 mm', distanceB: '6 mm', flip },
            ]),
          ]),
        ),
      );
    const plain = await at(false);
    expect(measure('B:0').volume).toBeCloseTo(BOX_VOLUME - 0.5 * 2 * 6 * 40, 2);
    expect(measure('B:0').valid).toBe(true);
    const flipped = await at(true);
    expect(measure('B:0').volume).toBeCloseTo(BOX_VOLUME - 0.5 * 2 * 6 * 40, 2);
    // The cap gives up 2 mm along the edge one way, 6 mm the other.
    const areas = [faceArea(plain, cap), faceArea(flipped, cap)].sort((a, b) => a - b);
    expect(areas[0]).toBeCloseTo(CAP_AREA - 6 * 40, 2);
    expect(areas[1]).toBeCloseTo(CAP_AREA - 2 * 40, 2);
  });

  it('distance and angle: the angle is measured to the face that takes the distance', async () => {
    const { base, ref } = await withFrontEdge();
    const at = async (angle: string, flip: boolean) =>
      ok(
        await runWithShapes(
          testDocument([
            ...base.features,
            chamfer('F', [{ edges: [ref], mode: 'distance-angle', distance: '4 mm', angle, flip }]),
          ]),
        ),
      );
    // 45° is the equal-distance chamfer.
    await at('45 deg', false);
    expect(measure('B:0').volume).toBeCloseTo(BOX_VOLUME - 0.5 * 16 * 40, 2);
    // 30°: legs 4 mm and 4·tan 30° on the other face.
    const other = 4 * Math.tan(Math.PI / 6);
    const plain = await at('30 deg', false);
    expect(measure('B:0').volume).toBeCloseTo(BOX_VOLUME - 0.5 * 4 * other * 40, 2);
    expect(measure('B:0').valid).toBe(true);
    const flipped = await at('30 deg', true);
    const areas = [faceArea(plain, cap), faceArea(flipped, cap)].sort((a, b) => a - b);
    expect(areas[0]).toBeCloseTo(CAP_AREA - 4 * 40, 2);
    expect(areas[1]).toBeCloseTo(CAP_AREA - other * 40, 2);
  });

  it('two edge sets, each with its own type', async () => {
    const base = block();
    const a = between(cap, side(base.lines.bottom));
    const b = between(cap, side(base.lines.top));
    const c = between(cap, side(base.lines.left));
    const first = ok(await run(testDocument(base.features)));
    const doc = testDocument([
      ...base.features,
      chamfer('F', [
        { edges: [refTo(first, 'edge', a)], distance: '1 mm' },
        {
          edges: [refTo(first, 'edge', b)],
          mode: 'two-distances',
          distance: '3 mm',
          distanceB: '2 mm',
        },
        {
          edges: [refTo(first, 'edge', c)],
          mode: 'distance-angle',
          distance: '2 mm',
          angle: '45 deg',
        },
      ]),
    ]);
    const result = ok(await runWithShapes(doc));
    expect(measure('B:0').faces).toBe(9);
    expect(measure('B:0').valid).toBe(true);
    // Two 40 mm edges (1 mm and 3 × 2 mm legs) and one 30 mm edge (2 mm).
    const off = 0.5 * 1 * 40 + 0.5 * 3 * 2 * 40 + 0.5 * 4 * 30;
    // The chamfers meet at corners and share a little of that volume: within 2 %.
    expect(Math.abs(measure('B:0').volume - (BOX_VOLUME - off))).toBeLessThan(0.02 * off);
    for (const edge of [a, b, c]) {
      expect(result.bodies[0]?.mesh?.faceIds).toContain(`chamfer:F:from:(${edge})`);
    }
  });

  it('a picked reference face is the same chamfer as the flip that makes it the reference', async () => {
    const base = block();
    const edge = between(cap, side(base.lines.bottom));
    const first = ok(await runWithShapes(testDocument(base.features)));
    const pick = refTo(first, 'edge', edge);
    // Every reference comes from the block alone: `reference` reads the last
    // finished recompute, which the chamfers below replace.
    const topRef = refTo(first, 'face', cap);
    const frontRef = refTo(first, 'face', side(base.lines.bottom));
    const at = async (set: Omit<ChamferSetSpec, 'edges'>) =>
      runWithShapes(testDocument([...base.features, chamfer('F', [{ ...set, edges: [pick] }])]));
    /** Whether the cap took `distance` (it gives up 2 mm along the edge). */
    const capTookDistance = (result: Done) =>
      Math.abs(faceArea(result, cap) - (CAP_AREA - 2 * 40)) < 1e-3;
    const plain = ok(await at({ mode: 'two-distances', distance: '2 mm', distanceB: '6 mm' }));
    const flip = ok(
      await at({ mode: 'two-distances', distance: '2 mm', distanceB: '6 mm', flip: true }),
    );
    // The flip that puts `distance` on the cap (or the other one, if this block has it already).
    const expected = capTookDistance(plain) ? plain : flip;

    // The top face as the reference: the same shape as the flip that makes it so.
    const withTop = ok(
      await at({
        mode: 'two-distances',
        distance: '2 mm',
        distanceB: '6 mm',
        face: topRef,
      }),
    );
    expect(capTookDistance(withTop)).toBe(capTookDistance(expected));
    expect(faceArea(withTop, cap)).toBeCloseTo(faceArea(expected, cap), 3);
    expect(measure('B:0').volume).toBeCloseTo(BOX_VOLUME - 0.5 * 2 * 6 * 40, 2);
    expect(measure('B:0').valid).toBe(true);

    // The front face instead: the other way round, and the same volume.
    const withFront = ok(
      await at({
        mode: 'two-distances',
        distance: '2 mm',
        distanceB: '6 mm',
        face: frontRef,
      }),
    );
    expect(capTookDistance(withFront)).toBe(!capTookDistance(expected));
    expect(measure('B:0').volume).toBeCloseTo(BOX_VOLUME - 0.5 * 2 * 6 * 40, 2);
  });

  it('a picked reference face also decides the distance-angle mode', async () => {
    const base = block();
    const edge = between(cap, side(base.lines.bottom));
    const first = ok(await run(testDocument(base.features)));
    const pick = refTo(first, 'edge', edge);
    // Every reference comes from the block alone: `reference` reads the last
    // finished recompute, which the chamfers below replace.
    const top = refTo(first, 'face', cap);
    const frontRef = refTo(first, 'face', side(base.lines.bottom));
    const at = async (set: Omit<ChamferSetSpec, 'edges'>) =>
      ok(
        await runWithShapes(
          testDocument([...base.features, chamfer('F', [{ ...set, edges: [pick] }])]),
        ),
      );
    // 4 mm on the top face at 30°: the chamfer is 4·tan 30° long on the front face.
    const withTop = await at({
      mode: 'distance-angle',
      distance: '4 mm',
      angle: '30 deg',
      face: top,
    });
    expect(faceArea(withTop, cap)).toBeCloseTo(CAP_AREA - 4 * 40, 2);
    expect(measure('B:0').volume).toBeCloseTo(
      BOX_VOLUME - 0.5 * 4 * (4 * Math.tan(Math.PI / 6)) * 40,
      2,
    );
    // The front face instead: 4·tan 30° on the cap.
    const withFront = await at({
      mode: 'distance-angle',
      distance: '4 mm',
      angle: '30 deg',
      face: frontRef,
    });
    expect(faceArea(withFront, cap)).toBeCloseTo(CAP_AREA - 4 * Math.tan(Math.PI / 6) * 40, 2);
  });

  it('a reference face that doesn’t touch an edge of the set says so', async () => {
    const base = block();
    const first = ok(await run(testDocument(base.features)));
    const front = refTo(first, 'edge', between(cap, side(base.lines.bottom)));
    // The back face touches neither of the front edge's two faces.
    const back = refTo(first, 'face', side(base.lines.top));
    // Nothing has recomputed yet, so this is the block's own face order.
    const result = await run(
      testDocument([
        ...base.features,
        chamfer('F', [
          {
            edges: [front],
            mode: 'two-distances',
            distance: '2 mm',
            distanceB: '6 mm',
            face: back,
          },
        ]),
      ]),
    );
    expect(status(result, 'F')).toMatchObject({
      status: 'error',
      message: expect.stringMatching(
        /^The reference face of edge set 1 doesn't touch edge \d+: pick a face next to every edge in the set\.$/,
      ),
    });
    // An equal-distance set ignores the face, and the body is built as usual.
    ok(
      await runWithShapes(
        testDocument([
          ...base.features,
          chamfer('F', [{ edges: [front], distance: '2 mm', face: back }]),
        ]),
      ),
    );
    expect(measure('B:0').volume).toBeCloseTo(BOX_VOLUME - 0.5 * 4 * 40, 2);
  });

  it('twenty edge sets (P4-12): the same body as one set with the same edges', async () => {
    const prism = polygonPrism();
    ok(await runWithShapes(testDocument(prism.features)));
    const prismVolume = measure('P:0').volume;
    const twentySets = prism
      .edges(ok(await runWithShapes(testDocument(prism.features))))
      .slice(0, 20);
    // One set with the same 20 edges: the reference shape.
    ok(
      await runWithShapes(
        testDocument([
          ...prism.features,
          chamfer('A', [{ edges: twentySets, distance: '0.5 mm' }]),
        ]),
      ),
    );
    const oneSet = { faces: measure('P:0').faces, volume: measure('P:0').volume };
    // The same 20 edges, one per set (set 20 fits: the maximum went from 8 to 32).
    const many = chamferInputs(twentySets.map((edge) => ({ edges: [edge], distance: '0.5 mm' })));
    expect(chamferSets(many)).toHaveLength(20);
    ok(
      await runWithShapes(
        testDocument([...prism.features, { ...testFeature('B', 'chamfer'), inputs: many }]),
      ),
    );
    expect(measure('P:0').faces).toBe(oneSet.faces);
    expect(measure('P:0').volume).toBeCloseTo(oneSet.volume, 6);
    expect(measure('P:0').valid).toBe(true);
    expect(measure('P:0').volume).toBeLessThan(prismVolume);
  });

  it('keeps its face names when a distance changes', async () => {
    const { base, ref } = await withFrontEdge();
    const at = (distance: string) =>
      run(testDocument([...base.features, chamfer('F', [{ edges: [ref], distance }])]));
    const small = ok(await at('1 mm'));
    const large = ok(await at('4 mm'));
    expect(large.bodies[0]?.mesh?.faceIds).toEqual(small.bodies[0]?.mesh?.faceIds);
  });

  it('bevels the whole tangent chain of a picked edge', async () => {
    const base = block();
    // Round the four vertical edges first: the top outline becomes a chain of 8 tangent edges.
    const l = base.lines;
    const corners = [
      between(side(l.bottom), side(l.right)),
      between(side(l.right), side(l.top)),
      between(side(l.top), side(l.left)),
      between(side(l.left), side(l.bottom)),
    ];
    const first = ok(await run(testDocument(base.features)));
    const rounded: Feature = {
      ...testFeature('R', 'fillet'),
      inputs: {
        edges: { kind: 'ref', refs: corners.map((name) => refTo(first, 'edge', name)) },
        radius: { kind: 'expr', expr: '5 mm', unit: 'length' },
      },
    };
    const second = ok(await run(testDocument([...base.features, rounded])));
    const rim = refTo(second, 'edge', between(cap, side(l.bottom)));
    for (const set of [
      { edges: [rim], distance: '1 mm' },
      { edges: [rim], mode: 'two-distances', distance: '1 mm', distanceB: '2 mm' },
      { edges: [rim], mode: 'distance-angle', distance: '1 mm', angle: '30 deg' },
    ] satisfies ChamferSetSpec[]) {
      const result = ok(
        await runWithShapes(testDocument([...base.features, rounded, chamfer('F', [set])])),
      );
      const names = result.bodies[0]?.mesh?.faceIds ?? [];
      // 8 chamfer faces along the whole rim.
      expect(
        names.filter((n) => n.startsWith('chamfer:F:from:')),
        set.mode,
      ).toHaveLength(8);
      expect(measure('B:0').valid).toBe(true);
    }
  });

  it('chamfers each body on its own', async () => {
    const one = block();
    const b = new SketchBuilder();
    const l = rect(b, 100, 0, 10, 10);
    const features = [
      ...one.features,
      sketch('SC', b.sketch),
      extrude('C', 'SC', b.sketch, '10 mm'),
    ];
    const first = ok(await run(testDocument(features)));
    const inB = refTo(first, 'edge', between(cap, side(one.lines.bottom)));
    const inC = refTo(first, 'edge', between('extrude:C:cap:end', `extrude:C:side:${l.bottom}`));
    const result = ok(
      await runWithShapes(
        testDocument([...features, chamfer('F', [{ edges: [inB, inC], distance: '1 mm' }])]),
      ),
    );
    expect(result.bodies.map((body) => body.id)).toEqual(['B:0', 'C:0']);
    expect(measure('B:0').faces).toBe(7);
    expect(measure('C:0').faces).toBe(7);
  });

  it('too large a distance says which edge and how large it may be, and that maximum works', async () => {
    const { base, ref } = await withFrontEdge();
    const failed = await run(
      testDocument([...base.features, chamfer('F', [{ edges: [ref], distance: '50 mm' }])]),
    );
    const st = status(failed, 'F');
    expect(st.status).toBe('error');
    const match = /^Distance 50 mm is too large for edge (\d+) \(max ≈ ([\d.]+) mm\)\.$/.exec(
      st.message ?? '',
    );
    expect(match, st.message).not.toBeNull();
    const max = Number(match?.[2]);
    // The block's edge is bounded by its 20 mm side: a bit under.
    expect(max).toBeGreaterThan(15);
    expect(max).toBeLessThanOrEqual(20);
    const again = await run(
      testDocument([...base.features, chamfer('F', [{ edges: [ref], distance: `${max} mm` }])]),
    );
    expect(status(again, 'F').status).toBe('ok');
  });

  it('two distances and distance and angle say their maximum too, and it works', async () => {
    const { base, ref } = await withFrontEdge();
    const two = await run(
      testDocument([
        ...base.features,
        chamfer('F', [
          { edges: [ref], mode: 'two-distances', distance: '50 mm', distanceB: '10 mm' },
        ]),
      ]),
    );
    const m2 =
      /^Distances 50 mm and 10 mm are too large for edge \d+\. Try up to ([\d.]+) mm and ([\d.]+) mm\.$/.exec(
        status(two, 'F').message ?? '',
      );
    expect(m2, status(two, 'F').message).not.toBeNull();
    const fits = await run(
      testDocument([
        ...base.features,
        chamfer('F', [
          {
            edges: [ref],
            mode: 'two-distances',
            distance: `${m2?.[1]} mm`,
            distanceB: `${m2?.[2]} mm`,
          },
        ]),
      ]),
    );
    expect(status(fits, 'F').status).toBe('ok');

    const angled = await run(
      testDocument([
        ...base.features,
        chamfer('F', [
          { edges: [ref], mode: 'distance-angle', distance: '60 mm', angle: '30 deg' },
        ]),
      ]),
    );
    const m3 = /^Distance 60 mm at 30° is too large for edge \d+ \(max ≈ ([\d.]+) mm\)\.$/.exec(
      status(angled, 'F').message ?? '',
    );
    expect(m3, status(angled, 'F').message).not.toBeNull();
    const angledFits = await run(
      testDocument([
        ...base.features,
        chamfer('F', [
          {
            edges: [ref],
            mode: 'distance-angle',
            distance: `${m3?.[1]} mm`,
            angle: '30 deg',
          },
        ]),
      ]),
    );
    expect(status(angledFits, 'F').status).toBe('ok');
  });

  it('edges of one tangent chain with two settings: says they take one', async () => {
    const base = block();
    const l = base.lines;
    const corners = [
      between(side(l.bottom), side(l.right)),
      between(side(l.right), side(l.top)),
      between(side(l.top), side(l.left)),
      between(side(l.left), side(l.bottom)),
    ];
    const first = ok(await run(testDocument(base.features)));
    const rounded: Feature = {
      ...testFeature('R', 'fillet'),
      inputs: {
        edges: { kind: 'ref', refs: corners.map((name) => refTo(first, 'edge', name)) },
        radius: { kind: 'expr', expr: '5 mm', unit: 'length' },
      },
    };
    const second = ok(await run(testDocument([...base.features, rounded])));
    const a = refTo(second, 'edge', between(cap, side(l.bottom)));
    const b = refTo(second, 'edge', between(cap, side(l.top)));
    const result = await run(
      testDocument([
        ...base.features,
        rounded,
        chamfer('F', [
          { edges: [a], distance: '1 mm' },
          { edges: [b], distance: '2 mm' },
        ]),
      ]),
    );
    const st = status(result, 'F');
    expect(st.status).toBe('error');
    expect(st.message).toMatch(/one chain of tangent edges, so they take one setting/);
  });

  it('the same edge in two sets with different settings is refused', async () => {
    const { base, ref } = await withFrontEdge();
    const result = await run(
      testDocument([
        ...base.features,
        chamfer('F', [
          { edges: [ref], distance: '1 mm' },
          { edges: [ref], distance: '2 mm' },
        ]),
      ]),
    );
    expect(status(result, 'F').message).toMatch(/is in edge sets 1 and 2 with different settings/);
  });

  it('asks for edges, for values above zero and for what the type needs', async () => {
    const { base, ref } = await withFrontEdge();
    const messageOf = async (sets: ChamferSetSpec[]) =>
      status(await run(testDocument([...base.features, chamfer('F', sets)])), 'F').message;
    expect(await messageOf([])).toBe('Pick at least one edge to chamfer.');
    expect(await messageOf([{ edges: [ref], distance: '0 mm' }])).toBe(
      'The distance of edge set 1 is 0 mm. Enter one greater than 0.',
    );
    expect(await messageOf([{ edges: [ref], mode: 'two-distances', distance: '1 mm' }])).toBe(
      'Enter a second distance for edge set 1.',
    );
    expect(await messageOf([{ edges: [ref], mode: 'distance-angle', distance: '1 mm' }])).toBe(
      'Enter an angle for edge set 1.',
    );
    expect(
      await messageOf([
        { edges: [ref], mode: 'distance-angle', distance: '1 mm', angle: '90 deg' },
      ]),
    ).toBe('The angle of edge set 1 is 90°. Enter an angle between 0° and 90°.');
  });

  it('a lost edge is a lost reference the timeline can fix', async () => {
    const base = block();
    const gone: GeomRef = { kind: 'edge', id: 'e[nothing:here|nor:there]' };
    const result = await run(
      testDocument([...base.features, chamfer('F', [{ edges: [gone], distance: '1 mm' }])]),
    );
    const st = status(result, 'F');
    expect(st.status).toBe('error');
    expect(st.message).toMatch(/Can't find an edge to chamfer any more/);
    expect(st.refs).toEqual([{ ref: { kind: 'edge', id: gone.id }, state: 'lost' }]);
  });

  describe('skipLostEdges (ADR-0043 amendment, 2026-10-11)', () => {
    const gone: GeomRef = { kind: 'edge', id: 'e[nothing:here|nor:there]' };
    const lostFace: GeomRef = { kind: 'face', id: 'nothing:here' };
    const skipping = (id: string, sets: ChamferSetSpec[]): Feature => ({
      ...testFeature(id, 'chamfer'),
      inputs: { ...chamferInputs(sets), skipLostEdges: { kind: 'bool', value: true } },
    });

    it('builds with the edges found and leaves out a set none of whose edges is found, face and all', async () => {
      const { base, ref } = await withFrontEdge();
      ok(
        await runWithShapes(
          testDocument([...base.features, chamfer('F', [{ edges: [ref], distance: '2 mm' }])]),
        ),
      );
      const expected = measure('B:0');
      const result = await runWithShapes(
        testDocument([
          ...base.features,
          skipping('F', [
            { edges: [gone, ref], distance: '2 mm' },
            // Its reference face is lost too, but never looked for.
            {
              edges: [gone],
              mode: 'two-distances',
              distance: '1 mm',
              distanceB: '2 mm',
              face: lostFace,
            },
          ]),
        ]),
      );
      const st = status(result, 'F');
      expect(st.status).toBe('warning');
      expect(st.message).toBe(
        "2 of 3 edges can't be found and are left out of the chamfer. Use Fix References to pick them again.",
      );
      expect(st.refs).toEqual([{ ref: { kind: 'edge', id: gone.id }, state: 'lost' }]);
      expect(measure('B:0').volume).toBeCloseTo(expected.volume, 6);
    });

    it('builds a chamfer at its limit a hair under its distance, with a warning (ADR-0043 amendment, 2026-10-14)', async () => {
      const { base, ref } = await withFrontEdge();
      const asked = `${BOX.h} mm`;
      const plain = await run(
        testDocument([...base.features, chamfer('F', [{ edges: [ref], distance: asked }])]),
      );
      expect(status(plain, 'F').status).toBe('error');
      ok(
        await runWithShapes(
          testDocument([
            ...base.features,
            chamfer('F', [{ edges: [ref], distance: `${BOX.h * (1 - 1e-4)} mm` }]),
          ]),
        ),
      );
      const expected = measure('B:0');
      const result = await runWithShapes(
        testDocument([...base.features, skipping('F', [{ edges: [ref], distance: asked }])]),
      );
      const st = status(result, 'F');
      expect(st.status).toBe('warning');
      expect(st.message).toMatch(
        /^Chamfer built at distance 19\.998 mm, a hair under the 20 mm asked for, which is just too large for edge \d+\.$/,
      );
      expect(measure('B:0').volume).toBeCloseTo(expected.volume, 6);
      expect(measure('B:0').faces).toBe(expected.faces);
    });

    it('two chamfers that between them eat a face are built a hair under their distance (ADR-0043 amendment, 2026-10-14)', async () => {
      const base = block();
      const first = ok(await run(testDocument(base.features)));
      const top = refTo(first, 'edge', between(cap, side(base.lines.bottom)));
      const bottom = refTo(first, 'edge', between('extrude:B:cap:start', side(base.lines.bottom)));
      const asked = `${BOX.h / 2} mm`;
      const plain = await run(
        testDocument([...base.features, chamfer('F', [{ edges: [top, bottom], distance: asked }])]),
      );
      expect(status(plain, 'F').message).toMatch(
        /^These chamfers can't all be built where they meet/,
      );
      ok(
        await runWithShapes(
          testDocument([
            ...base.features,
            chamfer('F', [{ edges: [top, bottom], distance: `${(BOX.h / 2) * (1 - 1e-4)} mm` }]),
          ]),
        ),
      );
      const expected = measure('B:0');
      const result = await runWithShapes(
        testDocument([
          ...base.features,
          skipping('F', [{ edges: [top, bottom], distance: asked }]),
        ]),
      );
      const st = status(result, 'F');
      expect(st.status).toBe('warning');
      expect(st.message).toBe(
        'Chamfer built at distance 9.999 mm, a hair under the 10 mm asked for, which is just too large where its edges meet.',
      );
      expect(measure('B:0').volume).toBeCloseTo(expected.volume, 6);
    });

    it('leaves out edges no chamfer can take (smooth ones), however many (ADR-0043 amendment, 2026-10-14)', async () => {
      const base = block();
      const corner = between(side(base.lines.left), side(base.lines.bottom));
      const first = ok(await run(testDocument(base.features)));
      const rounded = [
        ...base.features,
        {
          ...testFeature('R', 'fillet'),
          inputs: filletInputs([{ edges: [refTo(first, 'edge', corner)], radius: '5 mm' }]),
        },
      ];
      const second = ok(await run(testDocument(rounded)));
      const face = `fillet:R:from:(${corner})`;
      const top = refTo(second, 'edge', between(cap, side(base.lines.bottom)));
      const smooth = [
        refTo(second, 'edge', between(face, side(base.lines.bottom))),
        refTo(second, 'edge', between(face, side(base.lines.left))),
      ];
      ok(
        await runWithShapes(
          testDocument([...rounded, chamfer('F', [{ edges: [top], distance: '2 mm' }])]),
        ),
      );
      const expected = measure('B:0');
      const result = await runWithShapes(
        testDocument([...rounded, skipping('F', [{ edges: [top, ...smooth], distance: '2 mm' }])]),
      );
      const st = status(result, 'F');
      expect(st.status).toBe('warning');
      expect(st.message).toMatch(
        /^2 of 3 edges left out of the chamfer: Edge \d+ can't be chamfered: it isn't a sharp edge between two faces of the body\./,
      );
      expect(measure('B:0').volume).toBeCloseTo(expected.volume, 6);
    });

    it('a lost reference face of a set that keeps edges still fails', async () => {
      const { base, ref } = await withFrontEdge();
      const result = await run(
        testDocument([
          ...base.features,
          skipping('F', [
            {
              edges: [ref, gone],
              mode: 'two-distances',
              distance: '1 mm',
              distanceB: '2 mm',
              face: lostFace,
            },
          ]),
        ]),
      );
      const st = status(result, 'F');
      expect(st.status).toBe('error');
      expect(st.refs).toContainEqual({ ref: { kind: 'face', id: lostFace.id }, state: 'lost' });
    });

    it('with no edge found it fails, and without the option one lost edge fails', async () => {
      const { base, ref } = await withFrontEdge();
      const none = await run(
        testDocument([...base.features, skipping('F', [{ edges: [gone], distance: '1 mm' }])]),
      );
      expect(status(none, 'F').status).toBe('error');
      expect(status(none, 'F').message).toMatch(/Can't find an edge to chamfer any more/);
      const plain = await run(
        testDocument([...base.features, chamfer('F', [{ edges: [ref, gone], distance: '1 mm' }])]),
      );
      expect(status(plain, 'F').status).toBe('error');
      expect(status(plain, 'F').refs).toEqual([
        { ref: { kind: 'edge', id: gone.id }, state: 'lost' },
      ]);
    });
  });

  it('golden table of cases', async () => {
    const base = block();
    const l = base.lines;
    const first = ok(await run(testDocument(base.features)));
    const edges = {
      front: refTo(first, 'edge', between(cap, side(l.bottom))),
      back: refTo(first, 'edge', between(cap, side(l.top))),
      left: refTo(first, 'edge', between(cap, side(l.left))),
      corner: refTo(first, 'edge', between(side(l.bottom), side(l.right))),
    };
    type Case = Omit<ChamferSetSpec, 'edges'> & { edges: (keyof typeof edges)[] };
    const cases: Record<string, Case[]> = {
      'equal 0.5': [{ edges: ['front'], distance: '0.5 mm' }],
      'equal 5': [{ edges: ['front'], distance: '5 mm' }],
      'equal 18': [{ edges: ['front'], distance: '18 mm' }],
      'equal 25 too large': [{ edges: ['front'], distance: '25 mm' }],
      'two 2 and 6': [
        { edges: ['front'], mode: 'two-distances', distance: '2 mm', distanceB: '6 mm' },
      ],
      'two 2 and 6 flipped': [
        {
          edges: ['front'],
          mode: 'two-distances',
          distance: '2 mm',
          distanceB: '6 mm',
          flip: true,
        },
      ],
      'two 30 and 1 too large': [
        { edges: ['front'], mode: 'two-distances', distance: '30 mm', distanceB: '1 mm' },
      ],
      'angle 5 at 30': [
        { edges: ['front'], mode: 'distance-angle', distance: '5 mm', angle: '30 deg' },
      ],
      'angle 5 at 60 flipped': [
        {
          edges: ['front'],
          mode: 'distance-angle',
          distance: '5 mm',
          angle: '60 deg',
          flip: true,
        },
      ],
      'angle 5 at 89': [
        { edges: ['front'], mode: 'distance-angle', distance: '5 mm', angle: '89 deg' },
      ],
      'angle 40 at 30 too large': [
        { edges: ['front'], mode: 'distance-angle', distance: '40 mm', angle: '30 deg' },
      ],
      'vertical corner 8': [{ edges: ['corner'], distance: '8 mm' }],
      'two edges one set': [{ edges: ['front', 'back'], distance: '2 mm' }],
      'two sets, two types': [
        { edges: ['front'], distance: '1 mm' },
        {
          edges: ['back', 'left'],
          mode: 'two-distances',
          distance: '2 mm',
          distanceB: '3 mm',
        },
      ],
      'three edges meet at a corner': [{ edges: ['front', 'left', 'corner'], distance: '2 mm' }],
      'three edges meet 16': [{ edges: ['front', 'left', 'corner'], distance: '16 mm' }],
      'three edges meet, too large': [{ edges: ['front', 'left', 'corner'], distance: '25 mm' }],
    };
    const table: Record<string, unknown> = {};
    for (const [key, sets] of Object.entries(cases)) {
      const feature = chamfer(
        'F',
        sets.map(({ edges: names, ...rest }) => ({
          ...rest,
          edges: names.map((name) => edges[name]),
        })),
      );
      const result = await runWithShapes(testDocument([...base.features, feature]));
      const st = status(result, 'F');
      if (st.status === 'error') {
        table[key] = { error: st.message };
        continue;
      }
      const m = measure('B:0');
      table[key] = {
        volume: round(m.volume, 2),
        faces: m.faces,
        valid: m.valid,
        chamferFaces: (result.bodies[0]?.mesh?.faceIds ?? [])
          .filter((n) => n.startsWith('chamfer:F:'))
          .sort(),
      };
    }
    await expect(`${JSON.stringify(table, null, 1)}\n`).toMatchFileSnapshot(
      './golden/chamfer-options.json',
    );
  });
});

describe('the edges a failure blames, by name (ADR-0171, slice 2)', { timeout: 120_000 }, () => {
  /** The edges of a status, without the midpoints. */
  const named = (st: FeatureStatus) =>
    (st.edges ?? []).map((e) => ({ body: e.body, name: e.name, faces: [...e.faces].sort() }));

  it('too large: the picked edge with its two faces and its midpoint; the message as before', async () => {
    const { base, edge, ref } = await withFrontEdge();
    const failed = await run(
      testDocument([...base.features, chamfer('F', [{ edges: [ref], distance: '50 mm' }])]),
    );
    const st = status(failed, 'F');
    expect(st.status).toBe('error');
    expect(st.message).toMatch(/^Distance 50 mm is too large for edge \d+ \(max ≈ [\d.]+ mm\)\.$/);
    expect(named(st)).toEqual([
      { body: 'B:0', name: edge, faces: [cap, side(base.lines.bottom)].sort() },
    ]);
    // The front top edge runs along x at y = 0, z = 20: its middle.
    const at = st.edges?.[0]?.at ?? [];
    expect(at.map((v) => round(v, 6))).toEqual([20, 0, 20]);
    const fine = await run(
      testDocument([...base.features, chamfer('F', [{ edges: [ref], distance: '2 mm' }])]),
    );
    expect(status(fine, 'F')).toEqual({ status: 'ok' });
  });

  it('an edge no chamfer can take, failed or left out with a warning', async () => {
    const base = block();
    const corner = between(side(base.lines.left), side(base.lines.bottom));
    const first = ok(await run(testDocument(base.features)));
    const rounded = [
      ...base.features,
      {
        ...testFeature('R', 'fillet'),
        inputs: filletInputs([{ edges: [refTo(first, 'edge', corner)], radius: '5 mm' }]),
      },
    ];
    const second = ok(await run(testDocument(rounded)));
    const face = `fillet:R:from:(${corner})`;
    const smoothName = between(face, side(base.lines.bottom));
    const smooth = refTo(second, 'edge', smoothName);
    const top = refTo(second, 'edge', between(cap, side(base.lines.bottom)));
    const failed = await run(
      testDocument([...rounded, chamfer('F', [{ edges: [smooth], distance: '2 mm' }])]),
    );
    const st = status(failed, 'F');
    expect(st.status).toBe('error');
    expect(st.message).toMatch(
      /^Edge \d+ can't be chamfered: it isn't a sharp edge between two faces of the body\.$/,
    );
    expect(named(st)).toEqual([
      { body: 'B:0', name: smoothName, faces: [face, side(base.lines.bottom)].sort() },
    ]);
    // With skipLostEdges the edge is left out and the warning names it.
    const skipped = await run(
      testDocument([
        ...rounded,
        {
          ...chamfer('F', [{ edges: [top, smooth], distance: '2 mm' }]),
          inputs: {
            ...chamferInputs([{ edges: [top, smooth], distance: '2 mm' }]),
            skipLostEdges: { kind: 'bool', value: true },
          },
        },
      ]),
    );
    const warned = status(skipped, 'F');
    expect(warned.status).toBe('warning');
    expect(warned.message).toMatch(/^1 of 2 edges left out of the chamfer: Edge \d+ can't/);
    expect(named(warned).map((e) => e.name)).toEqual([smoothName]);
  });

  it('one tangent chain with two settings: both picked edges, the first one named first', async () => {
    const base = block();
    const l = base.lines;
    const corners = [
      between(side(l.bottom), side(l.right)),
      between(side(l.right), side(l.top)),
      between(side(l.top), side(l.left)),
      between(side(l.left), side(l.bottom)),
    ];
    const first = ok(await run(testDocument(base.features)));
    const rounded = {
      ...testFeature('R', 'fillet'),
      inputs: filletInputs([
        { edges: corners.map((name) => refTo(first, 'edge', name)), radius: '5 mm' },
      ]),
    };
    const second = ok(await run(testDocument([...base.features, rounded])));
    const a = refTo(second, 'edge', between(cap, side(l.bottom)));
    const b = refTo(second, 'edge', between(cap, side(l.top)));
    const result = await run(
      testDocument([
        ...base.features,
        rounded,
        chamfer('F', [
          { edges: [a], distance: '1 mm' },
          { edges: [b], distance: '2 mm' },
        ]),
      ]),
    );
    const st = status(result, 'F');
    expect(st.status).toBe('error');
    expect(st.message).toMatch(/one chain of tangent edges, so they take one setting/);
    const names = named(st).map((e) => e.name);
    expect(names).toContain(a.id);
    expect(names).toContain(b.id);
    expect([a.id, b.id]).toContain(names[0]);
    // The whole chain around the cap: every edge between the cap and a side or a round.
    expect(named(st).every((e) => e.faces.length === 2 && e.faces.includes(cap))).toBe(true);
  });
});
