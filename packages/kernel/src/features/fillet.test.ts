// The fillet feature (P3-01, ADR-0038) through the recompute engine with
// real OCCT: edge sets with their own radii, tangent chains, the names
// fillet faces get (ADR-0005), lost references, and the messages of failed
// fillets with the suggested maximum radius (FR-UX-06).
// `golden/fillet-options.json` is a golden table of cases (a Vitest file
// snapshot); rewrite it with `pnpm vitest run -u packages/kernel/src/features/fillet`
// and review the diff.
import {
  type ExtrudoDocument,
  extrudeInputs,
  type Feature,
  type FeatureId,
  FeatureRegistry,
  type FeatureStatus,
  filletInputs,
  filletSets,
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

function fillet(id: string, sets: { edges: GeomRef[]; radius: string }[]): Feature {
  return { ...testFeature(id, 'fillet'), inputs: filletInputs(sets) };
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

describe('fillet', { timeout: 120_000 }, () => {
  it('rounds one edge: a fillet face named after it, the body a little smaller', async () => {
    const base = block();
    const edge = between(cap, side(base.lines.bottom));
    const first = ok(await run(testDocument(base.features)));
    const ref = refTo(first, 'edge', edge);
    const result = ok(
      await runWithShapes(
        testDocument([...base.features, fillet('F', [{ edges: [ref], radius: '2 mm' }])]),
      ),
    );
    const m = measure('B:0');
    expect(m.faces).toBe(7);
    expect(m.valid).toBe(true);
    // A quarter of a 2 mm circle's area off the edge's 40 mm length.
    expect(m.volume).toBeCloseTo(BOX_VOLUME - (4 - Math.PI) * 40, 2);
    expect(result.bodies[0]?.mesh?.faceIds).toContain(`fillet:F:from:(${edge})`);
  });

  it('two edge sets, each with its own radius', async () => {
    const base = block();
    const a = between(cap, side(base.lines.bottom));
    const b = between(cap, side(base.lines.top));
    const first = ok(await run(testDocument(base.features)));
    const doc = testDocument([
      ...base.features,
      fillet('F', [
        { edges: [refTo(first, 'edge', a)], radius: '1 mm' },
        { edges: [refTo(first, 'edge', b)], radius: '3 mm' },
      ]),
    ]);
    const result = ok(await runWithShapes(doc));
    expect(measure('B:0').faces).toBe(8);
    expect(measure('B:0').valid).toBe(true);
    // (1 − π/4) r² off each 40 mm edge, for r = 1 and r = 3.
    const off = (1 - Math.PI / 4) * 40 * (1 + 9);
    expect(measure('B:0').volume).toBeCloseTo(BOX_VOLUME - off, 2);
    expect(result.bodies[0]?.mesh?.faceIds).toContain(`fillet:F:from:(${a})`);
    expect(result.bodies[0]?.mesh?.faceIds).toContain(`fillet:F:from:(${b})`);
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
        testDocument([...prism.features, fillet('A', [{ edges: twentySets, radius: '0.5 mm' }])]),
      ),
    );
    const oneSet = { faces: measure('P:0').faces, volume: measure('P:0').volume };
    // The same 20 edges, one per set (set 20 fits: the maximum went from 8 to 32).
    const many = filletInputs(twentySets.map((edge) => ({ edges: [edge], radius: '0.5 mm' })));
    expect(filletSets(many)).toHaveLength(20);
    ok(
      await runWithShapes(
        testDocument([...prism.features, { ...testFeature('B', 'fillet'), inputs: many }]),
      ),
    );
    expect(measure('P:0').faces).toBe(oneSet.faces);
    expect(measure('P:0').volume).toBeCloseTo(oneSet.volume, 6);
    expect(measure('P:0').valid).toBe(true);
    expect(measure('P:0').volume).toBeLessThan(prismVolume);
  });

  it('keeps its face names when the radius changes', async () => {
    const base = block();
    const edge = between(cap, side(base.lines.bottom));
    const first = ok(await run(testDocument(base.features)));
    const ref = refTo(first, 'edge', edge);
    const at = (radius: string) =>
      run(testDocument([...base.features, fillet('F', [{ edges: [ref], radius }])]));
    const small = ok(await at('1 mm'));
    const large = ok(await at('4 mm'));
    expect(large.bodies[0]?.mesh?.faceIds).toEqual(small.bodies[0]?.mesh?.faceIds);
  });

  it('rounds the whole tangent chain of a picked edge, and unites it with the arcs', async () => {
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
    const rounded = fillet('F1', [
      { edges: corners.map((name) => refTo(first, 'edge', name)), radius: '5 mm' },
    ]);
    const second = ok(await run(testDocument([...base.features, rounded])));
    const rim = refTo(second, 'edge', between(cap, side(l.bottom)));
    const result = ok(
      await runWithShapes(
        testDocument([...base.features, rounded, fillet('F2', [{ edges: [rim], radius: '1 mm' }])]),
      ),
    );
    const names = result.bodies[0]?.mesh?.faceIds ?? [];
    // 4 flat sides, 4 corners, the top and bottom, and 8 fillet faces along the whole rim.
    expect(names.filter((n) => n.startsWith('fillet:F2:from:'))).toHaveLength(8);
    expect(measure('B:0').faces).toBe(18);
    expect(measure('B:0').valid).toBe(true);
  });

  it('fillets each body on its own', async () => {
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
        testDocument([...features, fillet('F', [{ edges: [inB, inC], radius: '1 mm' }])]),
      ),
    );
    expect(result.bodies.map((body) => body.id)).toEqual(['B:0', 'C:0']);
    expect(measure('B:0').faces).toBe(7);
    expect(measure('C:0').faces).toBe(7);
  });

  it('a body that can not be filleted releases the others (strict leaks)', async () => {
    // B is rounded, then C fails (a 10 mm cube can't take a 6 mm round on every edge it is
    // asked for): the shape made for B must not outlive the failed evaluation.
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
    const result = await run(
      testDocument([
        ...features,
        fillet('F', [
          { edges: [inB], radius: '1 mm' },
          { edges: [inC], radius: '30 mm' },
        ]),
      ]),
    );
    expect(status(result, 'F').status).toBe('error');
    expect(kernel.stats().liveShapes).toBeGreaterThan(0);
  });

  it('too large a radius says which edge and how large it may be, and that maximum works', async () => {
    const base = block();
    const edge = between(cap, side(base.lines.bottom));
    const first = ok(await run(testDocument(base.features)));
    const ref = refTo(first, 'edge', edge);
    const failed = await run(
      testDocument([...base.features, fillet('F', [{ edges: [ref], radius: '50 mm' }])]),
    );
    const st = status(failed, 'F');
    expect(st.status).toBe('error');
    const match = /^Radius 50 mm is too large for edge (\d+) \(max ≈ ([\d.]+) mm\)\.$/.exec(
      st.message ?? '',
    );
    expect(match, st.message).not.toBeNull();
    const max = Number(match?.[2]);
    // The block's edge is bounded by its 20 mm side: a bit under.
    expect(max).toBeGreaterThan(15);
    expect(max).toBeLessThanOrEqual(20);
    const again = await run(
      testDocument([...base.features, fillet('F', [{ edges: [ref], radius: `${max} mm` }])]),
    );
    expect(status(again, 'F').status).toBe('ok');
  });

  it('edges of one tangent chain with two radii: says they take one', async () => {
    const base = block();
    const l = base.lines;
    const corners = [
      between(side(l.bottom), side(l.right)),
      between(side(l.right), side(l.top)),
      between(side(l.top), side(l.left)),
      between(side(l.left), side(l.bottom)),
    ];
    const first = ok(await run(testDocument(base.features)));
    const rounded = fillet('F1', [
      { edges: corners.map((name) => refTo(first, 'edge', name)), radius: '5 mm' },
    ]);
    const second = ok(await run(testDocument([...base.features, rounded])));
    const a = refTo(second, 'edge', between(cap, side(l.bottom)));
    const b = refTo(second, 'edge', between(cap, side(l.top)));
    const result = await run(
      testDocument([
        ...base.features,
        rounded,
        fillet('F2', [
          { edges: [a], radius: '1 mm' },
          { edges: [b], radius: '2 mm' },
        ]),
      ]),
    );
    const st = status(result, 'F2');
    expect(st.status).toBe('error');
    expect(st.message).toMatch(/one chain of tangent edges, so they take one radius/);
  });

  it('the same edge in two sets with different radii is refused', async () => {
    const base = block();
    const first = ok(await run(testDocument(base.features)));
    const ref = refTo(first, 'edge', between(cap, side(base.lines.bottom)));
    const result = await run(
      testDocument([
        ...base.features,
        fillet('F', [
          { edges: [ref], radius: '1 mm' },
          { edges: [ref], radius: '2 mm' },
        ]),
      ]),
    );
    expect(status(result, 'F').message).toMatch(/is in edge sets 1 and 2 with different radii/);
  });

  it('asks for edges and for a radius above zero', async () => {
    const base = block();
    const first = ok(await run(testDocument(base.features)));
    const ref = refTo(first, 'edge', between(cap, side(base.lines.bottom)));
    const none = await run(testDocument([...base.features, fillet('F', [])]));
    expect(status(none, 'F').message).toBe('Pick at least one edge to fillet.');
    const zero = await run(
      testDocument([...base.features, fillet('F', [{ edges: [ref], radius: '0 mm' }])]),
    );
    expect(status(zero, 'F').message).toBe(
      'The radius of edge set 1 is 0 mm. Enter a radius greater than 0.',
    );
  });

  it('a lost edge is a lost reference the timeline can fix', async () => {
    const base = block();
    const gone: GeomRef = { kind: 'edge', id: 'e[nothing:here|nor:there]' };
    const result = await run(
      testDocument([...base.features, fillet('F', [{ edges: [gone], radius: '1 mm' }])]),
    );
    const st = status(result, 'F');
    expect(st.status).toBe('error');
    expect(st.message).toMatch(/Can't find an edge to fillet any more/);
    expect(st.refs).toEqual([{ ref: { kind: 'edge', id: gone.id }, state: 'lost' }]);
  });

  describe('skipLostEdges (ADR-0038 amendment, 2026-10-11)', () => {
    const gone: GeomRef = { kind: 'edge', id: 'e[nothing:here|nor:there]' };
    const skipping = (id: string, sets: Parameters<typeof filletInputs>[0]): Feature => ({
      ...testFeature(id, 'fillet'),
      inputs: { ...filletInputs(sets), skipLostEdges: { kind: 'bool', value: true } },
    });

    it('builds with the edges found, warns about the lost one and keeps it for Fix References', async () => {
      const base = block();
      const first = ok(await run(testDocument(base.features)));
      const front = refTo(first, 'edge', between(cap, side(base.lines.bottom)));
      const alone = ok(
        await runWithShapes(
          testDocument([...base.features, fillet('F', [{ edges: [front], radius: '2 mm' }])]),
        ),
      );
      expect(alone.bodies).toHaveLength(1);
      const expected = measure('B:0');

      const result = await runWithShapes(
        testDocument([
          ...base.features,
          skipping('F', [
            { edges: [front, gone], radius: '2 mm' },
            { edges: [gone], radius: '3 mm' },
          ]),
        ]),
      );
      const st = status(result, 'F');
      expect(st.status).toBe('warning');
      expect(st.message).toBe(
        "2 of 3 edges can't be found and are left out of the fillet. Use Fix References to pick them again.",
      );
      expect(st.refs).toEqual([{ ref: { kind: 'edge', id: gone.id }, state: 'lost' }]);
      expect(measure('B:0').volume).toBeCloseTo(expected.volume, 6);
      expect(measure('B:0').faces).toBe(expected.faces);
      expect(result.bodies[0]?.mesh?.faceIds).toContain(
        `fillet:F:from:(${between(cap, side(base.lines.bottom))})`,
      );
    });

    it('a variable set takes the same path', async () => {
      const base = block();
      const first = ok(await run(testDocument(base.features)));
      const front = refTo(first, 'edge', between(cap, side(base.lines.bottom)));
      const result = await run(
        testDocument([
          ...base.features,
          skipping('F', [{ edges: [gone, front], radius: '1 mm', radiusEnd: '3 mm' }]),
        ]),
      );
      const st = status(result, 'F');
      expect(st.status).toBe('warning');
      expect(st.message).toMatch(/^1 of 2 edges can't be found and is left out of the fillet/);
    });

    it('builds the chains that work and leaves the rest out (ADR-0038 amendment, 2026-10-12)', async () => {
      const base = block();
      const first = ok(await run(testDocument(base.features)));
      const front = refTo(first, 'edge', between(cap, side(base.lines.bottom)));
      const right = refTo(first, 'edge', between(cap, side(base.lines.right)));
      const back = refTo(first, 'edge', between(cap, side(base.lines.top)));
      const alone = ok(
        await runWithShapes(
          testDocument([
            ...base.features,
            fillet('F', [
              { edges: [front], radius: '2 mm' },
              { edges: [right], radius: '2 mm' },
            ]),
          ]),
        ),
      );
      expect(alone.bodies).toHaveLength(1);
      const expected = measure('B:0');
      const result = await runWithShapes(
        testDocument([
          ...base.features,
          skipping('F', [
            { edges: [front], radius: '2 mm' },
            { edges: [right], radius: '2 mm' },
            // 25 mm is too large for the 20 mm body: that chain can't be built.
            { edges: [back], radius: '25 mm' },
          ]),
        ]),
      );
      const st = status(result, 'F');
      expect(st.status).toBe('warning');
      expect(st.message).toMatch(/^1 of 3 edges left out of the fillet:/);
      expect(st.message).toMatch(/too large for edge/);
      expect(measure('B:0').volume).toBeCloseTo(expected.volume, 6);
      expect(measure('B:0').faces).toBe(expected.faces);
      // Without the option the whole fillet fails, as before.
      const without = await run(
        testDocument([
          ...base.features,
          fillet('F', [
            { edges: [front], radius: '2 mm' },
            { edges: [right], radius: '2 mm' },
            { edges: [back], radius: '25 mm' },
          ]),
        ]),
      );
      expect(status(without, 'F').status).toBe('error');
    });

    it('builds a round at its limit a hair under its radius, with a warning (ADR-0038 amendment, 2026-10-14)', async () => {
      const base = block();
      const first = ok(await run(testDocument(base.features)));
      const front = refTo(first, 'edge', between(cap, side(base.lines.bottom)));
      // A radius of the block's whole height eats the front face: OCCT fails at
      // exactly that size and the diagnosis can only name 127/128 of it.
      const asked = `${BOX.h} mm`;
      const plain = await run(
        testDocument([...base.features, fillet('F', [{ edges: [front], radius: asked }])]),
      );
      expect(status(plain, 'F').status).toBe('error');
      expect(status(plain, 'F').message).toMatch(
        /^Radius 20 mm is too large for edge \d+ \(max ≈ 19 mm\)\.$/,
      );
      ok(
        await runWithShapes(
          testDocument([
            ...base.features,
            fillet('F', [{ edges: [front], radius: `${BOX.h * (1 - 1e-4)} mm` }]),
          ]),
        ),
      );
      const expected = measure('B:0');
      const result = await runWithShapes(
        testDocument([...base.features, skipping('F', [{ edges: [front], radius: asked }])]),
      );
      const st = status(result, 'F');
      expect(st.status).toBe('warning');
      expect(st.message).toMatch(
        /^Fillet built at radius 19\.998 mm, a hair under the 20 mm asked for, which is just too large for edge \d+\.$/,
      );
      expect(measure('B:0').volume).toBeCloseTo(expected.volume, 6);
      expect(measure('B:0').faces).toBe(expected.faces);
      expect(measure('B:0').valid).toBe(true);
    });

    it('a round whose limit lies just under its radius is built at the radius the diagnosis found working', async () => {
      const base = block();
      const first = ok(await run(testDocument(base.features)));
      const front = refTo(first, 'edge', between(cap, side(base.lines.bottom)));
      // 20.1 mm: 0.5 % over the 20 mm the front face allows, so 20.098 fails
      // too; the bisection's 127/128 of it (19.943 mm) works.
      const result = await runWithShapes(
        testDocument([...base.features, skipping('F', [{ edges: [front], radius: '20.1 mm' }])]),
      );
      const st = status(result, 'F');
      expect(st.status).toBe('warning');
      expect(st.message).toMatch(
        /^Fillet built at radius 19\.943 mm, just under the 20\.1 mm asked for, which is just too large for edge \d+\.$/,
      );
      expect(measure('B:0').valid).toBe(true);
    });

    it('a round far over its limit is not built smaller: the chain is left out or it fails', async () => {
      const base = block();
      const first = ok(await run(testDocument(base.features)));
      const front = refTo(first, 'edge', between(cap, side(base.lines.bottom)));
      const result = await run(
        testDocument([...base.features, skipping('F', [{ edges: [front], radius: '21 mm' }])]),
      );
      expect(status(result, 'F').status).toBe('error');
      expect(status(result, 'F').message).toMatch(/^Radius 21 mm is too large/);
    });

    it('two rounds that between them eat a face are built a hair under their radius (ADR-0038 amendment, 2026-10-14)', async () => {
      const base = block();
      const first = ok(await run(testDocument(base.features)));
      const top = refTo(first, 'edge', between(cap, side(base.lines.bottom)));
      const bottom = refTo(first, 'edge', between('extrude:B:cap:start', side(base.lines.bottom)));
      // Each alone works at half the block's height; together they meet in
      // the middle of the front face, which OCCT can't build at exactly that size.
      const asked = `${BOX.h / 2} mm`;
      const plain = await run(
        testDocument([...base.features, fillet('F', [{ edges: [top, bottom], radius: asked }])]),
      );
      expect(status(plain, 'F').status).toBe('error');
      expect(status(plain, 'F').message).toMatch(
        /^These fillets can't all be built where they meet/,
      );
      ok(
        await runWithShapes(
          testDocument([
            ...base.features,
            fillet('F', [{ edges: [top, bottom], radius: `${(BOX.h / 2) * (1 - 1e-4)} mm` }]),
          ]),
        ),
      );
      const expected = measure('B:0');
      const result = await runWithShapes(
        testDocument([...base.features, skipping('F', [{ edges: [top, bottom], radius: asked }])]),
      );
      const st = status(result, 'F');
      expect(st.status).toBe('warning');
      expect(st.message).toBe(
        'Fillet built at radius 9.999 mm, a hair under the 10 mm asked for, which is just too large where its edges meet.',
      );
      expect(measure('B:0').volume).toBeCloseTo(expected.volume, 6);
      expect(measure('B:0').faces).toBe(expected.faces);
      expect(measure('B:0').valid).toBe(true);
    });

    it('leaves out edges no round can take (smooth ones), however many (ADR-0038 amendment, 2026-10-14)', async () => {
      const base = block();
      const corner = between(side(base.lines.left), side(base.lines.bottom));
      const first = ok(await run(testDocument(base.features)));
      const rounded = [
        ...base.features,
        fillet('R', [{ edges: [refTo(first, 'edge', corner)], radius: '5 mm' }]),
      ];
      const second = ok(await run(testDocument(rounded)));
      const face = `fillet:R:from:(${corner})`;
      const top = refTo(second, 'edge', between(cap, side(base.lines.bottom)));
      // Where the corner round meets the two sides, its faces run into each other smoothly.
      const smooth = [
        refTo(second, 'edge', between(face, side(base.lines.bottom))),
        refTo(second, 'edge', between(face, side(base.lines.left))),
      ];
      ok(
        await runWithShapes(
          testDocument([...rounded, fillet('F', [{ edges: [top], radius: '2 mm' }])]),
        ),
      );
      const expected = measure('B:0');
      const without = await run(
        testDocument([...rounded, fillet('F', [{ edges: [top, ...smooth], radius: '2 mm' }])]),
      );
      expect(status(without, 'F').status).toBe('error');
      const result = await runWithShapes(
        testDocument([...rounded, skipping('F', [{ edges: [top, ...smooth], radius: '2 mm' }])]),
      );
      const st = status(result, 'F');
      expect(st.status).toBe('warning');
      // Two of three: more than the third a failing chain may take, but these change nothing.
      expect(st.message).toMatch(
        /^2 of 3 edges left out of the fillet: Edge \d+ can't be filleted: it isn't a sharp edge between two faces of the body\./,
      );
      expect(measure('B:0').volume).toBeCloseTo(expected.volume, 6);
      expect(measure('B:0').faces).toBe(expected.faces);
    });

    it('fails as before when more than a third of the edges would be left out (ADR-0038 amendment, 2026-10-12)', async () => {
      const base = block();
      const first = ok(await run(testDocument(base.features)));
      const front = refTo(first, 'edge', between(cap, side(base.lines.bottom)));
      const right = refTo(first, 'edge', between(cap, side(base.lines.right)));
      const back = refTo(first, 'edge', between(cap, side(base.lines.top)));
      const left = refTo(first, 'edge', between(cap, side(base.lines.left)));
      const result = await run(
        testDocument([
          ...base.features,
          skipping('F', [
            { edges: [front], radius: '2 mm' },
            { edges: [right], radius: '2 mm' },
            // Two of the four chains are too large: half, more than a third.
            { edges: [back], radius: '25 mm' },
            { edges: [left], radius: '25 mm' },
          ]),
        ]),
      );
      expect(status(result, 'F').status).toBe('error');
    });

    it('with no edge found it fails as without the option', async () => {
      const base = block();
      const result = await run(
        testDocument([...base.features, skipping('F', [{ edges: [gone], radius: '1 mm' }])]),
      );
      const st = status(result, 'F');
      expect(st.status).toBe('error');
      expect(st.message).toMatch(/Can't find an edge to fillet any more/);
      expect(st.refs).toEqual([{ ref: { kind: 'edge', id: gone.id }, state: 'lost' }]);
    });

    it('without the option one lost edge fails the whole fillet, as before', async () => {
      const base = block();
      const first = ok(await run(testDocument(base.features)));
      const front = refTo(first, 'edge', between(cap, side(base.lines.bottom)));
      const result = await run(
        testDocument([...base.features, fillet('F', [{ edges: [front, gone], radius: '2 mm' }])]),
      );
      const st = status(result, 'F');
      expect(st.status).toBe('error');
      expect(st.message).toMatch(/Can't find an edge to fillet any more/);
      expect(st.refs).toEqual([{ ref: { kind: 'edge', id: gone.id }, state: 'lost' }]);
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
    const cases: Record<string, { edges: (keyof typeof edges)[]; radius: string }[]> = {
      'one edge 0.5': [{ edges: ['front'], radius: '0.5 mm' }],
      'one edge 5': [{ edges: ['front'], radius: '5 mm' }],
      'one edge 18': [{ edges: ['front'], radius: '18 mm' }],
      'one edge 25 too large': [{ edges: ['front'], radius: '25 mm' }],
      'vertical corner 8': [{ edges: ['corner'], radius: '8 mm' }],
      'two edges one set': [{ edges: ['front', 'back'], radius: '2 mm' }],
      'two sets': [
        { edges: ['front'], radius: '1 mm' },
        { edges: ['back', 'left'], radius: '2 mm' },
      ],
      'three edges meet at a corner': [{ edges: ['front', 'left', 'corner'], radius: '2 mm' }],
      'three edges meet 16': [{ edges: ['front', 'left', 'corner'], radius: '16 mm' }],
      'three edges meet, too large': [{ edges: ['front', 'left', 'corner'], radius: '25 mm' }],
    };
    const table: Record<string, unknown> = {};
    for (const [key, sets] of Object.entries(cases)) {
      const feature = fillet(
        'F',
        sets.map(({ edges: names, radius }) => ({
          edges: names.map((name) => edges[name]),
          radius,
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
        filletFaces: (result.bodies[0]?.mesh?.faceIds ?? [])
          .filter((n) => n.startsWith('fillet:F:'))
          .sort(),
      };
    }
    await expect(`${JSON.stringify(table, null, 1)}\n`).toMatchFileSnapshot(
      './golden/fillet-options.json',
    );
  });
});

describe('the edges a failure blames, by name (ADR-0171, slice 2)', { timeout: 120_000 }, () => {
  /** The edges of a status, without the midpoints. */
  const named = (st: FeatureStatus) =>
    (st.edges ?? []).map((e) => ({ body: e.body, name: e.name, faces: [...e.faces].sort() }));
  const skipping = (id: string, sets: Parameters<typeof filletInputs>[0]): Feature => ({
    ...testFeature(id, 'fillet'),
    inputs: { ...filletInputs(sets), skipLostEdges: { kind: 'bool', value: true } },
  });

  it('too large: the picked edge with its two faces and its midpoint; the message as before', async () => {
    const base = block();
    const edge = between(cap, side(base.lines.bottom));
    const first = ok(await run(testDocument(base.features)));
    const ref = refTo(first, 'edge', edge);
    const failed = await run(
      testDocument([...base.features, fillet('F', [{ edges: [ref], radius: '50 mm' }])]),
    );
    const st = status(failed, 'F');
    expect(st.status).toBe('error');
    expect(st.message).toMatch(/^Radius 50 mm is too large for edge \d+ \(max ≈ [\d.]+ mm\)\.$/);
    expect(named(st)).toEqual([
      { body: 'B:0', name: edge, faces: [cap, side(base.lines.bottom)].sort() },
    ]);
    // The front top edge runs along x at y = 0, z = 20: its middle.
    const at = st.edges?.[0]?.at ?? [];
    expect(at.map((v) => round(v, 6))).toEqual([20, 0, 20]);
    const fine = await run(
      testDocument([...base.features, fillet('F', [{ edges: [ref], radius: '2 mm' }])]),
    );
    expect(status(fine, 'F')).toEqual({ status: 'ok' });
  });

  it('a chain left out with a warning is listed; the chains built are not', async () => {
    const base = block();
    const first = ok(await run(testDocument(base.features)));
    const backName = between(cap, side(base.lines.top));
    const front = refTo(first, 'edge', between(cap, side(base.lines.bottom)));
    const right = refTo(first, 'edge', between(cap, side(base.lines.right)));
    const back = refTo(first, 'edge', backName);
    const result = await run(
      testDocument([
        ...base.features,
        skipping('F', [
          { edges: [front], radius: '2 mm' },
          { edges: [right], radius: '2 mm' },
          { edges: [back], radius: '25 mm' },
        ]),
      ]),
    );
    const st = status(result, 'F');
    expect(st.status).toBe('warning');
    expect(st.message).toMatch(/^1 of 3 edges left out of the fillet:/);
    expect(named(st)).toEqual([
      { body: 'B:0', name: backName, faces: [cap, side(base.lines.top)].sort() },
    ]);
  });

  it('an edge no round can take: its name, failed', async () => {
    const base = block();
    const corner = between(side(base.lines.left), side(base.lines.bottom));
    const first = ok(await run(testDocument(base.features)));
    const rounded = [
      ...base.features,
      fillet('R', [{ edges: [refTo(first, 'edge', corner)], radius: '5 mm' }]),
    ];
    const second = ok(await run(testDocument(rounded)));
    const face = `fillet:R:from:(${corner})`;
    const smoothName = between(face, side(base.lines.bottom));
    const smooth = refTo(second, 'edge', smoothName);
    const failed = await run(
      testDocument([...rounded, fillet('F', [{ edges: [smooth], radius: '2 mm' }])]),
    );
    const st = status(failed, 'F');
    expect(st.status).toBe('error');
    expect(st.message).toMatch(
      /^Edge \d+ can't be filleted: it isn't a sharp edge between two faces of the body\.$/,
    );
    expect(named(st)).toEqual([
      { body: 'B:0', name: smoothName, faces: [face, side(base.lines.bottom)].sort() },
    ]);
  });

  it('one tangent chain with two radii: both picked edges, one of them first', async () => {
    const base = block();
    const l = base.lines;
    const corners = [
      between(side(l.bottom), side(l.right)),
      between(side(l.right), side(l.top)),
      between(side(l.top), side(l.left)),
      between(side(l.left), side(l.bottom)),
    ];
    const first = ok(await run(testDocument(base.features)));
    const rounded = fillet('F1', [
      { edges: corners.map((name) => refTo(first, 'edge', name)), radius: '5 mm' },
    ]);
    const second = ok(await run(testDocument([...base.features, rounded])));
    const a = refTo(second, 'edge', between(cap, side(l.bottom)));
    const b = refTo(second, 'edge', between(cap, side(l.top)));
    const result = await run(
      testDocument([
        ...base.features,
        rounded,
        fillet('F2', [
          { edges: [a], radius: '1 mm' },
          { edges: [b], radius: '2 mm' },
        ]),
      ]),
    );
    const st = status(result, 'F2');
    expect(st.status).toBe('error');
    expect(st.message).toMatch(/one chain of tangent edges, so they take one radius/);
    const names = named(st).map((e) => e.name);
    expect(names).toContain(a.id);
    expect(names).toContain(b.id);
    expect([a.id, b.id]).toContain(names[0]);
  });
});
