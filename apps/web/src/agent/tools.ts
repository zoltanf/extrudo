/**
 * The agent tools (P6-08, ADR-0087 §5): what an MCP client may do with the app,
 * one function per tool over the open design's `AgentHost`. Main forwards each
 * call here (`runTool`); nothing in this file knows about MCP's wire.
 *
 * Rules kept: every change is **one undo transaction named `Agent: <what>`**
 * (the timeline and Ctrl+Z show it); parameter writes go through the shell's
 * `apply`, so sketches re-solve; features come from `@extrudo/api`'s methods
 * run on `Design.from(document)` (no kernel, ADR-0068) and go in at the marker
 * after `remintFeatures`, as a plugin command's do (ADR-0077); a bad input
 * answers `ApiError`'s path and changes nothing. A change waits for the
 * recompute and answers what failed, so an agent sees a broken feature at once.
 */
import {
  ApiError,
  Design,
  edgeName,
  type FeatureHandle,
  inferUnit,
  type PointHandle,
  type RectangleHandle,
  SketchBuilder,
  type SketchHandle,
  type Vec2,
} from '@extrudo/api';
import {
  type Annotation,
  type AnnotationAnchor,
  type AnnotationId,
  addAnnotation,
  addParameter,
  addToSketch,
  annotationAnchorProblem,
  annotationByNumber,
  annotationEntityPoint,
  type BodyId,
  type ClearableBodyField,
  type Command,
  CommandError,
  type ConfigurationId,
  checkNewReferences,
  configurationChanges,
  createDocumentStore,
  type DimensionId,
  dimensionRefs,
  dimensionUnit,
  type ExtrudoDocument,
  entityPoints,
  evaluateParameters,
  type Feature,
  type FeatureId,
  type FeatureInputs,
  type GeomRef,
  insertFeature,
  isReservedName,
  measureDimension,
  moveAnnotation,
  moveFeature,
  moveProblem,
  moveTimelineMarker,
  newId,
  nextAnnotationNumber,
  nextModelParameterName,
  type Parameter,
  type ParameterId,
  parameterNames,
  planeFrame,
  readSketch,
  remintFeatures,
  removeAnnotation,
  removeFeature,
  removeFromSketch,
  removeParameter,
  renameDocument,
  renameFeature,
  renameModelParameter,
  type SketchData,
  type SketchEntity,
  type SketchEntityId,
  setFeatureSuppressed,
  setParameterExpressions,
  setParameterGroup,
  setSketchGeometry,
  sketchEntityRefId,
  storedRefs,
  updateAnnotation,
  updateBody,
  updateFeatureInputs,
  updateParameter,
  updateSketchDimension,
} from '@extrudo/core';
import type { NamedTarget } from '@extrudo/kernel';
import { emptyAdd } from '@extrudo/sketch/build';
import { collapses } from '@extrudo/sketch/inference';
import { profilesRefusal } from '@extrudo/sketch/profiles';
import {
  type AnnotationRef,
  fingerprintedAnchor,
  placedNow,
  type Vec3,
} from '../annotations/anchor';
import { withActiveComponent } from '../components/active';
import type { AgentExportFormat, AgentReply } from '../platform/agent';
import { bodyEntries } from '../shell/bodies';
import type { SnapshotOptions } from '../viewport/snapshotView';
import {
  type AgentContext,
  BUSY,
  change,
  edgeBetweenOf,
  failure,
  json,
  liveBodies,
  refusal,
  resolveBodyRefs,
  round3,
  roundDeep,
  text,
  timeline,
} from './change';
import { type AgentHost, exportedEntries, settled } from './host';
import { markSeen, noteChanges, revisionOf } from './revision';
import {
  type SketchSet,
  type SketchShape,
  TOOL_SCHEMAS,
  type ToolInput,
  type ToolName,
} from './schemas';
import { SHEET_HANDLERS } from './sheetTools';

/** Commands `run_command` leaves to their own tools. */
const UNDO_COMMANDS: ReadonlySet<string> = new Set(['undo', 'redo']);

/**
 * App-level commands an agent may not run or see (ADR-0087 §5): what quits,
 * shows a native dialog or a file picker, opens a page outside the app, or
 * changes the app's own settings. Ids from the command registry
 * (`shell/commands.tsx`, `FILE_COMMANDS`); Open Recent's entries are a prefix.
 */
export const AGENT_DENIED_COMMANDS: ReadonlySet<string> = new Set([
  'quit',
  'clearRecent',
  'openFile',
  'saveAs',
  'saveToLinkedFolder',
  'exportProject',
  'exportScript',
  'exportSketch',
  'importProject',
  'importBody',
  'importDrawing',
  'insertDesign',
  'checkForUpdates',
  'openSettings',
  'customizeMarkingMenu',
  'plugins',
  'about',
  'whatsNew',
  'help',
  'docsGuide',
  'docsTools',
  'docsTutorials',
  'docsExamples',
]);

export const NOT_FOR_AGENTS = 'Not available to agents.';

/** Whether an agent may see and run the command `id`. */
export const agentMayRun = (id: string): boolean =>
  !AGENT_DENIED_COMMANDS.has(id) && !id.startsWith('openRecent');

export const NO_DESIGN = 'No design is open: call open_design first.';
export { type AgentContext, BUSY, resolveBodyRefs, timeline } from './change';

/** A pacer: each call resolves no sooner than `ms` after the previous one did. */
export function createPacer(ms: number, now = () => Date.now()): () => Promise<void> {
  let next = 0;
  return () => {
    const at = Math.max(now(), next);
    next = at + ms;
    const wait = at - now();
    return wait <= 0 ? Promise.resolve() : new Promise((resolve) => setTimeout(resolve, wait));
  };
}

// --- Reading -----------------------------------------------------------------

function designSummary(host: AgentHost) {
  const { doc } = host.store.getState();
  return {
    id: host.designId,
    name: doc.name,
    revision: revisionOf(host.store),
    parameters: doc.parameters.map(({ id, name, expression, comment, group }) => ({
      id,
      name,
      expression,
      ...(comment && { comment }),
      ...(group && { group }),
    })),
    configurations: (doc.configurations ?? []).map(({ id, name, values }) => ({
      id,
      name,
      values: Object.fromEntries(
        Object.entries(values).map(([parameter, value]) => [
          doc.parameters.find((p) => p.id === parameter)?.name ?? parameter,
          value,
        ]),
      ),
    })),
    timeline: timeline(host),
    marker: doc.timelineMarker ?? doc.features.length,
    canUndo: host.store.getState().undoLabel ?? null,
    ...((doc.annotations ?? []).length > 0 && {
      annotations: annotationsInOrder(doc).map((a) => {
        const line = a.text.split('\n')[0] ?? '';
        return {
          number: a.number,
          text: line.length > 80 ? `${line.slice(0, 79)}…` : line,
          status: readableAnchor(host, a).status,
          ...(a.done && { done: true }),
        };
      }),
    }),
  };
}

/** A stored input as the API's plain value (what `add_feature` takes back). */
export function plainInput(input: FeatureInputs[string]): unknown {
  switch (input.kind) {
    case 'expr':
      return input.expr;
    case 'enum':
    case 'bool':
    case 'code':
      return input.value;
    case 'labels':
      return input.labels;
    case 'ref':
      return input.refs.length === 1 ? input.refs[0] : input.refs;
    case 'file':
      return input.id;
    default:
      return input;
  }
}

/**
 * A sketch's profiles and regions (`regionsOf`); none, and `problem` saying
 * why, when its curves cross too often, lie too far out or are too many for
 * them to be found (ADR-0020's amendments of 2026-11-15). The sketch itself is described as ever.
 */
function profilesOf(sketch: SketchHandle, shapeCurves?: readonly (readonly string[])[]) {
  try {
    return { profiles: sketch.profiles(), regions: regionsOf(sketch, shapeCurves) };
  } catch (error) {
    const refusal = profilesRefusal(error);
    if (!refusal) throw error;
    return { profiles: [], regions: [], problem: refusal.message };
  }
}

/**
 * Each of a sketch's profiles as an agent tells them apart (#85), in the order
 * of `profiles()`: its reference, area (mm²), box and centroid in sketch
 * coordinates, the curves of its outer loop and of each hole, and, for a sketch
 * `add_sketch` just drew, the indices of the shapes whose curves bound it.
 */
export function regionsOf(sketch: SketchHandle, shapeCurves?: readonly (readonly string[])[]) {
  const refs = sketch.profiles();
  return sketch.regions.map((region, i) => {
    const xs = region.outer.polygon.map((p) => p[0]);
    const ys = region.outer.polygon.map((p) => p[1]);
    // The centroid of the outer loop less the holes: their signed areas weigh them.
    let area = 0;
    let cx = 0;
    let cy = 0;
    for (const loop of [region.outer, ...region.holes]) {
      const pts = loop.polygon;
      for (let j = 0; j < pts.length; j++) {
        const [x0, y0] = pts[j] as readonly [number, number];
        const [x1, y1] = pts[(j + 1) % pts.length] as readonly [number, number];
        const cross = x0 * y1 - x1 * y0;
        area += cross / 2;
        cx += ((x0 + x1) * cross) / 6;
        cy += ((y0 + y1) * cross) / 6;
      }
    }
    const curvesOf = (loop: typeof region.outer) => [...new Set(loop.edges.map((e) => e.curve))];
    const outer = curvesOf(region.outer);
    const holes = region.holes.map(curvesOf);
    const bounding = new Set<string>([...outer, ...holes.flat()]);
    const shapes = shapeCurves
      ?.map((curves, index) => (curves.some((c) => bounding.has(c)) ? index : -1))
      .filter((index) => index >= 0);
    return {
      profile: refs[i] as GeomRef,
      area: round3(region.area),
      box: {
        min: [round3(Math.min(...xs)), round3(Math.min(...ys))],
        max: [round3(Math.max(...xs)), round3(Math.max(...ys))],
      },
      ...(area !== 0 && { centroid: [round3(cx / area), round3(cy / area)] }),
      outer,
      holes,
      ...(shapes && { shapes }),
    };
  });
}

/**
 * A sketch's frame in world coordinates (mm), as the kernel reported it on the
 * last recompute (a face's frame follows the face), or the plane's own frame
 * when it can be known without the kernel; `undefined` while neither is (#86).
 */
function sketchFrame(host: AgentHost, id: FeatureId, plane: GeomRef | undefined) {
  const model = host.model.getState();
  const frame =
    model.sketches[id]?.frame ?? (plane ? planeFrame(plane, model.construction) : undefined);
  if (!frame) return undefined;
  const r = (v: readonly number[]) => v.map(round3);
  return { origin: r(frame.origin), xDir: r(frame.x), yDir: r(frame.y), normal: r(frame.normal) };
}

/**
 * A sketch's curves with their geometry, in sketch mm (ADR-0171 §7): `from` and `to` for
 * anything with two ends (lines, arcs, splines), `center` and `radius` for circles and
 * arcs (an ellipse gives its centre, `major` and `minor` points), `construction` when it
 * is, and, for the sketch `add_sketch` just drew, the index of the input shape that drew
 * each. Both `get_feature` and `add_sketch` answer them.
 */
function curvesOf(
  sketch: SketchHandle,
  feature: FeatureId,
  shapeCurves?: readonly (readonly string[])[],
) {
  const { entities } = sketch.data;
  const point = (id: string): [number, number] | undefined => {
    const p = entities[id as SketchEntityId];
    return p?.type === 'point' ? [round3(p.x), round3(p.y)] : undefined;
  };
  const shapeOf = new Map<string, number>();
  for (const [index, curves] of (shapeCurves ?? []).entries()) {
    for (const curve of curves) shapeOf.set(curve, index);
  }
  return Object.entries(entities).flatMap(([curve, entity]) => {
    if (entity.type === 'point') return [];
    const center = 'center' in entity ? point(entity.center) : undefined;
    const start = 'start' in entity ? point(entity.start) : undefined;
    const end = 'end' in entity ? point(entity.end) : undefined;
    const ends =
      entity.type === 'spline' && !entity.closed
        ? { from: point(entity.points[0] ?? ''), to: point(entity.points.at(-1) ?? '') }
        : { from: start, to: end };
    const radius =
      entity.type === 'circle'
        ? entity.radius
        : entity.type === 'arc' && center && start
          ? Math.hypot(start[0] - center[0], start[1] - center[1])
          : undefined;
    return [
      {
        id: curve,
        type: entity.type,
        // What a revolve's axis or any curve input takes.
        ref: { kind: 'sketchEntity', id: sketchEntityRefId(feature, curve as SketchEntityId) },
        ...(shapeOf.has(curve) && { shape: shapeOf.get(curve) }),
        ...(ends.from && { from: ends.from }),
        ...(ends.to && { to: ends.to }),
        ...(center && { center }),
        ...(radius !== undefined && { radius: round3(radius) }),
        ...(entity.type === 'ellipse' && {
          major: point(entity.major),
          minor: point(entity.minor),
        }),
        ...('construction' in entity && entity.construction && { construction: true }),
      },
    ];
  });
}

function featureDetail(host: AgentHost, id: string) {
  const { doc } = host.store.getState();
  const feature = doc.features.find((f) => f.id === id);
  if (!feature) return undefined;
  const status = timeline(host).find((f) => f.id === id);
  // A Mesh to Solid's report (ADR-0097 §4) goes out as the status has it.
  const meshToSolid = host.model.getState().features[feature.id]?.meshToSolid;
  const base = {
    id: feature.id,
    type: feature.type,
    name: feature.name,
    status: status?.status,
    ...(status?.message && { message: status.message }),
    ...(status?.edges && { edges: status.edges }),
    ...(meshToSolid && { meshToSolid }),
    suppressed: feature.suppressed,
  };
  if (feature.type === 'sketch') {
    const sketch = Design.from(doc).feature(feature.id) as SketchHandle;
    const curves = curvesOf(sketch, feature.id);
    const frame = sketchFrame(host, feature.id, sketch.plane);
    const freedom = freedomOf(host, feature.id);
    return {
      ...base,
      plane: sketch.plane,
      ...(frame && { frame }),
      ...profilesOf(sketch),
      curves,
      dimensions: dimensionsOf(doc, feature.id, sketch.data),
      ...(freedom && { freedom }),
    };
  }
  return {
    ...base,
    inputs: Object.fromEntries(
      Object.entries(feature.inputs).map(([name, input]) => [name, plainInput(input)]),
    ),
  };
}

// --- Sketch dimensions and freedom (ADR-0171 slice 3) ------------------------

/** The sketch's fixed point at (0, 0) that coordinate dimensions measure from, if it has one. */
function sketchOrigin(data: SketchData): SketchEntityId | undefined {
  const fixed = new Set(
    Object.values(data.constraints).flatMap((c) => (c.type === 'fix' ? [c.entity] : [])),
  );
  const owned = new Set(Object.values(data.entities).flatMap(entityPoints));
  return Object.entries(data.entities).find(
    ([id, e]) =>
      e.type === 'point' &&
      e.x === 0 &&
      e.y === 0 &&
      fixed.has(id as SketchEntityId) &&
      !owned.has(id as SketchEntityId),
  )?.[0] as SketchEntityId | undefined;
}

/** Each point's curve (a curve's own points stand for it). */
function curveOfPoints(data: SketchData): Map<string, string> {
  const owner = new Map<string, string>();
  for (const [id, e] of Object.entries(data.entities)) {
    for (const p of entityPoints(e)) owner.set(p, id);
  }
  return owner;
}

/**
 * A sketch's dimensions as `get_feature` and `edit_sketch` answer them: the id, the model
 * parameter it is (`d3`), its expression, its value (mm or degrees; a driven one's is what
 * it measures) and the curves it measures (`on`; a point stands for its curve, the origin
 * point is left out).
 */
function dimensionsOf(doc: ExtrudoDocument, feature: FeatureId, data: SketchData) {
  const evaluation = evaluateParameters(doc);
  const known = evaluation.dimensions.get(feature);
  const owner = curveOfPoints(data);
  const origin = sketchOrigin(data);
  return Object.entries(data.dimensions).map(([id, d]) => {
    const result = d.driven
      ? undefined
      : (known?.get(id) ?? evaluation.evaluate(d.expr, dimensionUnit(d)));
    const value = d.driven ? measureDimension(data, d) : result?.ok ? result.value : undefined;
    const on = [
      ...new Set(
        dimensionRefs(d)
          .filter((ref) => ref !== origin)
          .map((ref) => owner.get(ref) ?? ref),
      ),
    ];
    return {
      id,
      ...(!d.driven && d.paramName !== undefined && { parameter: d.paramName }),
      expression: d.expr,
      ...(value !== undefined && { value: round3(value) }),
      ...(d.driven && { driven: true }),
      on,
    };
  });
}

/**
 * What of a sketch can still move, from the shell's solver (ADR-0171 slice 3): the degrees
 * of freedom left, the curves that are free (a curve whose own status or one of whose
 * points' is free) and what over-constrains it. Undefined while the solver isn't in.
 */
function freedomOf(host: AgentHost, feature: FeatureId) {
  const solved = host.solveSketch(feature);
  const found = host.store.getState().doc.features.find((f) => f.id === feature);
  const data = found && readSketch(found)?.data;
  if (!solved || !data) return undefined;
  const { entities } = solved.status;
  const free = Object.entries(data.entities)
    .filter(
      ([id, e]) =>
        e.type !== 'point' &&
        (entities[id] === 'free' || entityPoints(e).some((p) => entities[p] === 'free')),
    )
    .map(([id]) => id);
  return {
    dof: solved.status.dof,
    ...(free.length > 0 && { free }),
    ...(solved.status.over.length > 0 && { over: [...solved.status.over] }),
  };
}

/** How long a screenshot waits for the 3D view to be drawn, and between tries (ms). */
const DRAW_WAIT_MS = 5000;
const DRAW_RETRY_MS = 200;

async function screenshot(
  ctx: AgentContext,
  host: AgentHost,
  size = 768,
  options?: SnapshotOptions,
): Promise<AgentReply> {
  if (options?.bodies) {
    const { doc } = host.store.getState();
    const model = host.model.getState();
    const shown = bodyEntries(doc, model.bodies, model.origins).some(
      (e) => options.bodies?.includes(e.id) && e.display !== 'hidden',
    );
    if (!shown) return failure('None of those bodies is shown: get_bodies says which are visible.');
  }
  // A null snapshot means the view isn't drawn yet (just opened, or a recompute): wait for it.
  const wait = ctx.drawWaitMs ?? DRAW_WAIT_MS;
  const retry = ctx.drawRetryMs ?? DRAW_RETRY_MS;
  let png = await host.snapshot(size, options);
  for (let waited = 0; !png && waited < wait; waited += retry) {
    await new Promise((resolve) => setTimeout(resolve, retry));
    png = await host.snapshot(size, options);
  }
  if (!png) return failure(`The 3D view still isn't drawn after ${wait / 1000} s: try again.`);
  const bytes = new Uint8Array(await png.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return { result: { content: [{ type: 'image', data: btoa(binary), mimeType: 'image/png' }] } };
}

// --- Annotations (ADR-0126 §8) ---------------------------------------------------

/** Open notes by number, then the ticked-off ones. */
function annotationsInOrder(doc: ExtrudoDocument): Annotation[] {
  return [...(doc.annotations ?? [])].sort(
    (a, b) => Number(a.done ?? false) - Number(b.done ?? false) || a.number - b.number,
  );
}

const round3s = (v: readonly number[]) => v.map(round3);

/**
 * Where an annotation is, as an agent reads it: its status and point, and the
 * names of what it is on, ready to paste into a feature's references.
 */
function readableAnchor(host: AgentHost, annotation: Annotation) {
  const { anchor } = annotation;
  if (anchor.kind === 'free') return { kind: 'free', status: 'ok', at: round3s(anchor.at) };
  const { doc } = host.store.getState();
  if (anchor.kind === 'sketch') {
    const feature = doc.features.find((f) => f.id === anchor.sketch);
    const data = feature ? readSketch(feature)?.data : undefined;
    const base =
      anchor.entity === undefined || !data ? undefined : annotationEntityPoint(data, anchor.entity);
    return {
      kind: 'sketch',
      status: 'ok',
      at: round3s(base ? [base[0] + anchor.at[0], base[1] + anchor.at[1]] : anchor.at),
      sketch: anchor.sketch,
      ...(anchor.entity !== undefined && {
        sketchEntity: sketchEntityRefId(anchor.sketch, anchor.entity),
      }),
    };
  }
  const model = host.model.getState();
  const report = model.annotations[annotation.id];
  const ref = report?.resolved?.ref ?? anchor.ref;
  const maker = ref.kind === 'face' ? ref.id.split(':')[1] : undefined;
  return {
    kind: 'model',
    status: report?.status ?? 'pending',
    at: round3s(report?.at ?? anchor.at),
    ...(report?.normal && { normal: round3s(report.normal) }),
    [ref.kind]: ref.id,
    ...(report?.resolved?.body !== undefined && { body: report.resolved.body }),
    ...(maker !== undefined && doc.features.some((f) => f.id === maker) && { feature: maker }),
  };
}

/** An annotation as list_annotations answers it. */
function readableAnnotation(host: AgentHost, annotation: Annotation) {
  return {
    number: annotation.number,
    text: annotation.text,
    done: annotation.done ?? false,
    hidden: annotation.hidden ?? false,
    anchor: readableAnchor(host, annotation),
  };
}

type AgentAnchor = ToolInput<'add_annotation'>['anchor'];

/** The geometry keys of an agent's anchor and the reference kind each names. */
const ANCHOR_KINDS = {
  face: 'face',
  edge: 'edge',
  edgeBetween: 'edge',
  vertex: 'vertex',
  body: 'body',
  sketchEntity: 'sketchEntity',
  plane: 'plane',
  axis: 'axis',
  point: 'point',
} as const;

/** The anchors that need the bodies at the marker (the others are origin, construction or sketch geometry). */
const ON_BODIES: ReadonlySet<string> = new Set(['face', 'edge', 'edgeBetween', 'vertex', 'body']);

/**
 * An agent's anchor as stored (ADR-0126 §8): a name resolved in the model at
 * the marker, kept with its current name and fingerprint, or a sketch or free
 * point checked against the document. Anything that doesn't resolve is refused
 * with its input path before anything changes.
 */
async function storedAnchor(
  ctx: AgentContext,
  host: AgentHost,
  anchor: AgentAnchor,
): Promise<AnnotationAnchor> {
  const { doc } = host.store.getState();
  if ('sketch' in anchor) {
    const feature = doc.features.find(
      (f) => f.type === 'sketch' && (f.id === anchor.sketch || f.name === anchor.sketch),
    );
    if (!feature) throw new CommandError(`anchor.sketch: There is no sketch "${anchor.sketch}".`);
    const stored: AnnotationAnchor = {
      kind: 'sketch',
      sketch: feature.id,
      at: anchor.at,
      ...(anchor.entity !== undefined && { entity: anchor.entity as SketchEntityId }),
    };
    const problem = annotationAnchorProblem(doc, stored);
    if (problem) throw new CommandError(`anchor.entity: ${problem}`);
    return stored;
  }
  const key = (Object.keys(ANCHOR_KINDS) as (keyof typeof ANCHOR_KINDS)[]).find((k) => k in anchor);
  if (key === undefined) return { kind: 'free', at: (anchor as { at: Vec3 }).at };
  const given = (anchor as Record<string, unknown>)[key];
  const at = (anchor as { at?: Vec3 }).at;
  await settled(host, ctx.settleMs);
  const live = liveBodies(host);
  if (!live && ON_BODIES.has(key)) {
    throw new CommandError("The model isn't computed: check get_design's problems first.");
  }
  let ref: AnnotationRef =
    key === 'edgeBetween'
      ? { kind: 'edge', id: edgeName(given as string[]) }
      : { kind: ANCHOR_KINDS[key], id: given as string };
  if (key === 'body' && live) {
    ref = (resolveBodyRefs({ body: ref }, live, doc, ['anchor']) as { body: AnnotationRef }).body;
  }
  const stored = await fingerprintedAnchor((a) => host.resolveAnnotation(a), ref, at);
  if (!stored)
    throw new CommandError("The model isn't computed: check get_design's problems first.");
  if (stored === 'detached') {
    const what = key === 'edgeBetween' ? 'edge between' : key;
    const named = key === 'edgeBetween' ? (given as string[]).join(' and ') : `"${given}"`;
    // The input's path, built so it never reads as a preference key (settings inventory).
    const path = ['anchor', key].join('.');
    throw new CommandError(
      `${path}: There is no ${what} ${named} in the model at the timeline marker: get_feature and list_annotations give names.`,
    );
  }
  return stored;
}

// --- Changing ----------------------------------------------------------------

/** The feature `id`, or a refusal naming it. */
function featureOf(doc: ExtrudoDocument, id: string): Feature {
  const feature = doc.features.find((f) => f.id === id || f.name === id);
  if (!feature) throw new CommandError(`There is no feature "${id}".`);
  return feature;
}

/**
 * The timeline index `after` or `before` names (ADR-0171 §2): the new feature's
 * position, or `undefined` when neither is given (the marker). At most one of the two.
 */
export function positionIndex(
  doc: ExtrudoDocument,
  { after, before }: { after?: string | undefined; before?: string | undefined },
): number | undefined {
  if (after !== undefined && before !== undefined) {
    throw new CommandError('Give after or before, not both.');
  }
  const target = after ?? before;
  if (target === undefined) return undefined;
  const found = doc.features.findIndex((f) => f.id === target || f.name === target);
  if (found < 0) throw new CommandError(`There is no feature "${target}".`);
  return after !== undefined ? found + 1 : found;
}

/** Whether a feature inserted at `index` lands after the marker (rolled back). */
const rolledBack = (doc: ExtrudoDocument, index: number | undefined): boolean =>
  index !== undefined && index > (doc.timelineMarker ?? doc.features.length);

/** A length given as a number of mm or '<n> mm'; undefined for anything else. */
function millimetres(value: string | number): number | undefined {
  if (typeof value === 'number') return value;
  const plain = /^\s*(-?\d+(?:\.\d+)?)\s*(mm)?\s*$/.exec(value);
  return plain?.[1] ? Number(plain[1]) : undefined;
}

/**
 * Draws `add_sketch`'s shapes. A coordinate or size given as an expression is
 * evaluated to draw, then kept as a dimension, so it follows its parameters
 * (#103): a coordinate as a horizontal or vertical distance from a fixed point
 * at the sketch origin, added with the first one. Plain numbers stay as drawn.
 */
function shapeDrawer(
  k: SketchBuilder,
  doc: ExtrudoDocument,
  /** The input that holds the shapes, for a refusal's path (`edit_sketch`'s is `add`). */
  input = 'shapes',
  /** The sketch's own fixed point at the origin, when it has one (`edit_sketch`). */
  existingOrigin?: SketchEntityId,
) {
  const evaluation = evaluateParameters(doc);
  let origin: PointHandle | SketchEntityId | undefined = existingOrigin;
  const length = (value: string | number, path: string): number => {
    const plain = millimetres(value);
    if (plain !== undefined) return plain;
    const result = evaluation.evaluate(String(value), 'length');
    if (!result.ok) throw new ApiError(result.error.message, { path });
    return result.value;
  };
  return (shape: SketchShape, index: number): void => {
    // An input's path for a refusal, e.g. shapes.0.from.1.
    const path = (...parts: (string | number)[]) => [input, index, ...parts].join('.');
    const kept: { at: Vec2; axis: 0 | 1; expr: string }[] = [];
    /** A point to draw at; `keep` keeps its expressions as dimensions. */
    const at = (p: SketchPoint, name: Name, keep = true): Vec2 => {
      const point: Vec2 = [
        length(p[0], path(...[name].flat(), 0)),
        length(p[1], path(...[name].flat(), 1)),
      ];
      for (const axis of [0, 1] as const) {
        if (keep && millimetres(p[axis]) === undefined) {
          kept.push({ at: point, axis, expr: String(p[axis]) });
        }
      }
      return point;
    };
    const before = new Set(Object.keys(k.data.entities));
    drawShape(k, shape, at, (value, name) => length(value, path(name)));
    // Each kept coordinate dimensions the shape's first new point drawn there.
    const done = new Set<string>();
    for (const { at: p, axis, expr } of kept) {
      const point = Object.entries(k.data.entities).find(
        ([id, e]) =>
          !before.has(id) &&
          e.type === 'point' &&
          Math.abs(e.x - p[0]) < 1e-6 &&
          Math.abs(e.y - p[1]) < 1e-6,
      )?.[0];
      if (!point || done.has(`${point}:${axis}`)) continue;
      done.add(`${point}:${axis}`);
      if (!origin) {
        origin = k.point([0, 0]);
        k.fix(origin);
      }
      // Dimensions are unsigned: the side comes from where the point is drawn.
      k.distance([origin, point], p[axis] < 0 ? `-(${expr})` : expr, {
        orientation: axis === 0 ? 'horizontal' : 'vertical',
      });
    }
  };
}

type SketchPoint = readonly [string | number, string | number];
/** Where an input sits in a shape: `'from'`, or `['points', 2]`. */
type Name = string | readonly (string | number)[];

function drawShape(
  k: SketchBuilder,
  shape: SketchShape,
  at: (p: SketchPoint, name: Name, keep?: boolean) => Vec2,
  length: (value: string | number, name: string) => number,
): void {
  const dimensionRect = (r: RectangleHandle, width?: string | number, height?: string | number) => {
    if (width !== undefined) k.dimension(r.bottom, width);
    if (height !== undefined) k.dimension(r.edges[1], height);
  };
  switch (shape.shape) {
    case 'rectangle':
      dimensionRect(
        k.rectangle(at(shape.from, 'from'), at(shape.to, 'to')),
        shape.width,
        shape.height,
      );
      return;
    case 'centeredRectangle':
      dimensionRect(
        k.rectangleCentered(at(shape.center, 'center'), at(shape.corner, 'corner')),
        shape.width,
        shape.height,
      );
      return;
    case 'circle': {
      const circle = k.circle(at(shape.center, 'center'), length(shape.diameter, 'diameter') / 2);
      k.dimension(circle, shape.diameter);
      return;
    }
    case 'line':
      k.line(at(shape.from, 'from'), at(shape.to, 'to'));
      return;
    case 'polyline': {
      const points = shape.points.map((p, i) => at(p, ['points', i]));
      const chain = k.polyline(shape.closed ? [...points, points[0] as Vec2] : points);
      // Closed for good: the last end stays on the first start when they move.
      if (shape.closed) {
        k.coincident(chain.lines.at(-1)?.end as PointHandle, chain.points[0] as PointHandle);
      }
      return;
    }
    case 'arc': {
      const arc = k.arc(
        at(shape.start, 'start'),
        at(shape.end, 'end'),
        at(shape.through, 'through', false),
      );
      // Its radius as a dimension (ADR-0171 slice 3), so an arc can be fully dimensioned.
      if (shape.radius !== undefined) {
        length(shape.radius, 'radius');
        k.radius(arc, shape.radius);
      }
      return;
    }
    case 'slot': {
      const slot = k.slot(at(shape.from, 'from'), at(shape.to, 'to'), length(shape.width, 'width'));
      if (millimetres(shape.width) === undefined) k.distance(slot.lines, shape.width);
    }
  }
}

/**
 * What `build` adds to a design of the open document goes into the open
 * design: new parameters first, then the features re-minted (fresh IDs, the
 * app's names, references among them rewritten) at the marker, through the
 * shell's `apply` so the sketches among them are solved. Returns the new IDs
 * in the order `build` made the features.
 */
function insertFromApi(
  host: AgentHost,
  build: (d: Design) => void,
  name?: string,
  /** Where the features go (the first; the next ones follow it); default: the marker. */
  index?: number,
): FeatureId[] {
  const { doc } = host.store.getState();
  const d = Design.from(doc);
  build(d);
  const after = d.toJSON();
  const oldFeatures = new Set(doc.features.map((f) => f.id));
  const oldParameters = new Set(doc.parameters.map((p) => p.id));
  const added = after.features.filter((f) => !oldFeatures.has(f.id));
  const parameters = after.parameters.filter((p) => !oldParameters.has(p.id));
  const fresh = added.map(() => newId<FeatureId>());
  // Re-minting gives the app's names; a name the agent asked for stays when it is free.
  const taken = new Set(doc.features.map((f) => f.name));
  const features = remintFeatures(added, doc, fresh).map((f, i) =>
    withActiveComponent(
      name !== undefined && added[i]?.name === name && !taken.has(name) ? { ...f, name } : f,
      host.session,
    ),
  );
  if (index !== undefined) {
    // A feature can only use what comes before it: refuse a position before what it uses.
    const draft = { features: doc.features.toSpliced(index, 0, ...features) };
    for (const [i, feature] of features.entries()) {
      checkNewReferences(
        draft as never,
        index + i,
        storedRefs(feature).map((r) => r.ref),
      );
    }
  }
  const commands: Command<unknown>[] = [
    ...parameters.map((parameter) => addParameter({ parameter }) as Command<unknown>),
    ...features.map(
      (feature, i) =>
        insertFeature({
          feature,
          ...(index !== undefined && { index: index + i }),
        }) as Command<unknown>,
    ),
  ];
  if (commands.length > 0) host.apply(commands);
  return fresh;
}

/**
 * The one shorthand inputs may use: `{ edgeBetween: [face, face] }` is the edge
 * between two faces by their persistent names, `{ kind: 'edge', id: 'e[…]' }`
 * with the names sorted as the kernel names it (ADR-0005).
 */
export function expandShorthands(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(expandShorthands);
  if (value === null || typeof value !== 'object') return value;
  const entries = Object.entries(value);
  const [first] = entries;
  if (entries.length === 1 && first?.[0] === 'edgeBetween' && Array.isArray(first[1])) {
    const faces = first[1];
    if (faces.length >= 2 && faces.every((f) => typeof f === 'string')) {
      return { kind: 'edge', id: edgeName(faces as string[]) };
    }
  }
  return Object.fromEntries(entries.map(([key, inner]) => [key, expandShorthands(inner)]));
}

/** An agent's inputs as the API takes them: shorthands expanded, body references checked. */
function agentInputs(host: AgentHost, inputs: Record<string, unknown>): Record<string, unknown> {
  const expanded = expandShorthands(inputs) as Record<string, unknown>;
  const live = liveBodies(host);
  return live
    ? (resolveBodyRefs(expanded, live, host.store.getState().doc) as Record<string, unknown>)
    : expanded;
}

type ParameterEntry = ToolInput<'set_parameter'>;

/**
 * The commands that set or create `entries` (ADR-0171 §1): new parameters first, so an
 * expression may use one made in the same call, then the changes. Each runs on a scratch
 * store first, so a refusal names the entry (`at(i)` is its input path) before anything
 * changes. A new parameter's unit is the API's (`inferUnit`), as `d.parameter` gives it.
 */
function parameterCommands(
  host: AgentHost,
  entries: readonly ParameterEntry[],
  at: (index: number) => string,
): Command<unknown>[] {
  const { doc } = host.store.getState();
  const scratch = createDocumentStore(doc);
  const commands: Command<unknown>[] = [];
  const run = (index: number, key: string, command: Command<unknown>) => {
    try {
      scratch.getState().dispatch(command);
    } catch (error) {
      if (error instanceof CommandError) {
        throw new CommandError(`${at(index)}${key}: ${error.message}`);
      }
      throw error;
    }
    commands.push(command);
  };
  const names = new Set<string>();
  for (const [i, { name }] of entries.entries()) {
    if (names.has(name)) throw new CommandError(`${at(i)}name: "${name}" is listed twice.`);
    names.add(name);
  }
  const existing = new Map(doc.parameters.map((p) => [p.name, p]));
  for (const [i, entry] of entries.entries()) {
    if (existing.has(entry.name)) continue;
    const { name, expression, comment, group } = entry;
    if (expression === undefined) {
      throw new CommandError(`${at(i)}expression: "${name}" is new: give its expression.`);
    }
    const parameter: Parameter = {
      id: newId<ParameterId>(),
      name,
      expression,
      unit: inferUnit(expression),
      ...(comment && { comment }),
    };
    run(i, 'name', addParameter({ parameter }) as Command<unknown>);
    if (group) run(i, 'group', setParameterGroup({ id: parameter.id, group }) as Command<unknown>);
  }
  for (const [i, entry] of entries.entries()) {
    const found = existing.get(entry.name);
    if (!found) continue;
    const { expression, comment, group } = entry;
    if (expression !== undefined && expression !== found.expression) {
      run(
        i,
        'expression',
        updateParameter({ id: found.id, changes: { expression } }) as Command<unknown>,
      );
    }
    if (comment !== undefined && (comment || undefined) !== found.comment) {
      run(
        i,
        'comment',
        updateParameter({
          id: found.id,
          changes: { comment: comment || undefined },
        }) as Command<unknown>,
      );
    }
    if (group !== undefined) {
      run(i, 'group', setParameterGroup({ id: found.id, group }) as Command<unknown>);
    }
  }
  return commands;
}

/** What `set_parameter` and `set_parameters` answer for one entry, read once it is applied. */
function parameterAnswer(host: AgentHost, entry: ParameterEntry, created: boolean) {
  const found = host.store.getState().doc.parameters.find((p) => p.name === entry.name);
  return {
    parameter: entry.name,
    expression: found?.expression,
    ...(found?.comment && { comment: found.comment }),
    ...(found?.group && { group: found.group }),
    ...(created && { created: true }),
  };
}

const parameterOf = (host: AgentHost, name: string) =>
  host.store.getState().doc.parameters.find((p) => p.name === name);

const nameOf = (host: AgentHost, id: FeatureId) =>
  host.store.getState().doc.features.find((f) => f.id === id)?.name;

// --- Editing a sketch (ADR-0171 slice 3) ---------------------------------------

/**
 * An input path, `set.0.curve`: built with `join` so the settings inventory doesn't read
 * it as a preference key.
 */
const inputPath = (...parts: (string | number)[]) => parts.join('.');

/**
 * `record[id]` when `id` is an own key, else undefined: ids from an agent are looked up as own
 * keys only, so `__proto__` or `constructor` reach nothing but the ordinary refusal.
 */
function own<T>(record: Readonly<Record<string, T>>, id: string): T | undefined {
  return Object.hasOwn(record, id) ? record[id] : undefined;
}

/** How far (mm) a value `set` asked for may be from the stored one before it is unmet. */
const SET_TOLERANCE = 1e-4;

/** The stored content of sketch `feature`. */
function sketchDataOf(host: AgentHost, feature: FeatureId): SketchData {
  const found = host.store.getState().doc.features.find((f) => f.id === feature);
  const data = found && readSketch(found)?.data;
  if (!data) throw new CommandError(`There's no sketch "${feature}".`);
  return data;
}

/** The curves projected from the model and their points: they follow the model only. */
function projectedIds(data: SketchData): Set<string> {
  const ids = new Set<string>();
  for (const projection of Object.values(data.projections ?? {})) {
    for (const id of Object.values(projection.curves)) {
      const e = id === null ? undefined : data.entities[id];
      if (!e || id === null) continue;
      ids.add(id);
      for (const p of entityPoints(e)) ids.add(p);
    }
  }
  return ids;
}

/** The keys `set` takes for each curve type; other types can't be set. */
const SET_KEYS: Partial<Record<string, readonly string[]>> = {
  line: ['from', 'to'],
  arc: ['from', 'to', 'center', 'radius'],
  circle: ['center', 'radius'],
  ellipse: ['center'],
};
const A_TYPE: Record<string, string> = { arc: 'An arc', ellipse: 'An ellipse' };
const aType = (type: string) => A_TYPE[type] ?? `A ${type}`;

/** `remove`: one `removeFromSketch` of the curves and dimensions named. */
function removeFromSketchByIds(host: AgentHost, feature: FeatureId, ids: readonly string[]) {
  const data = sketchDataOf(host, feature);
  const entities: SketchEntityId[] = [];
  const dimensions: DimensionId[] = [];
  for (const [i, id] of ids.entries()) {
    const e = own(data.entities, id);
    if (e && e.type !== 'point') entities.push(id as SketchEntityId);
    else if (own(data.dimensions, id)) dimensions.push(id as DimensionId);
    else
      throw new CommandError(
        `${inputPath('remove', i)}: The sketch has no curve or dimension "${id}".`,
      );
  }
  host.apply([removeFromSketch({ feature, entities, dimensions }) as Command<unknown>]);
}

/** What one `set` entry asked for, to tell afterwards whether the solve kept it. */
interface SetAsk {
  index: number;
  check: (data: SketchData) => boolean;
}

/**
 * `set`: the curves' points moved where asked (with every point joined to one through
 * `coincident` constraints), solved once with the shell's solver, then stored with one
 * `setSketchGeometry`: the settle rule solves no geometry-only move, so this part solves
 * itself. A point held by a `fix` constraint or by the model (a projection) doesn't move,
 * nor does anything joined to it. Returns what each entry asked for.
 */
function setSketchCurves(
  host: AgentHost,
  feature: FeatureId,
  name: string,
  entries: readonly SketchSet[],
): SetAsk[] {
  const data = sketchDataOf(host, feature);
  const projected = projectedIds(data);
  const fixed = new Set<string>(projected);
  for (const c of Object.values(data.constraints)) if (c.type === 'fix') fixed.add(c.entity);
  // Points joined through coincident constraints, transitively.
  const joined = new Map<string, Set<string>>();
  const groupOf = (id: string) => {
    let group = joined.get(id);
    if (!group) {
      group = new Set([id]);
      joined.set(id, group);
    }
    return group;
  };
  for (const c of Object.values(data.constraints)) {
    if (c.type !== 'coincident') continue;
    const a = groupOf(c.a);
    const b = groupOf(c.b);
    if (a === b) continue;
    for (const id of b) {
      a.add(id);
      joined.set(id, a);
    }
  }
  const pointAt = (id: string) => {
    const p = data.entities[id as SketchEntityId];
    return p?.type === 'point' ? p : undefined;
  };
  const points = new Map<string, { x: number; y: number }>();
  const radii: Record<string, number> = {};
  const now = (id: string) => points.get(id) ?? pointAt(id);
  const move = (id: string, x: number, y: number) => {
    const group = groupOf(id);
    if ([...group].some((p) => fixed.has(p))) return;
    for (const p of group) points.set(p, { x, y });
  };
  const asks: SetAsk[] = [];
  const near = (a: number, b: number) => Math.abs(a - b) <= SET_TOLERANCE;
  const pointIs =
    (id: string, [x, y]: readonly [number, number]) =>
    (d: SketchData) => {
      const p = d.entities[id as SketchEntityId];
      return p?.type === 'point' && near(p.x, x) && near(p.y, y);
    };
  for (const [i, entry] of entries.entries()) {
    const e = own(data.entities, entry.curve);
    if (!e || e.type === 'point') {
      throw new CommandError(
        `${inputPath('set', i, 'curve')}: The sketch has no curve "${entry.curve}".`,
      );
    }
    if (projected.has(entry.curve)) {
      throw new CommandError(
        `${inputPath('set', i, 'curve')}: ${entry.curve} is projected from the model and follows it.`,
      );
    }
    const allowed = SET_KEYS[e.type];
    if (!allowed) {
      throw new CommandError(
        `${inputPath('set', i, 'curve')}: ${aType(e.type)} can't be set: remove it and add it again.`,
      );
    }
    const given = (['from', 'to', 'center', 'radius'] as const).filter(
      (key) => entry[key] !== undefined,
    );
    for (const key of given) {
      if (!allowed.includes(key)) {
        throw new CommandError(`${inputPath('set', i, key)}: ${aType(e.type)} has no ${key}.`);
      }
    }
    if (given.length === 0) {
      throw new CommandError(`${inputPath('set', i)}: Give ${allowed.join(', ')}.`);
    }
    const checks: ((d: SketchData) => boolean)[] = [];
    const { from, to, center, radius } = entry;
    switch (e.type) {
      case 'line':
        if (from) move(e.start, from[0], from[1]);
        if (to) move(e.end, to[0], to[1]);
        if (from) checks.push(pointIs(e.start, from));
        if (to) checks.push(pointIs(e.end, to));
        break;
      case 'circle':
        if (center) move(e.center, center[0], center[1]);
        if (radius !== undefined) radii[entry.curve] = radius;
        if (center) checks.push(pointIs(e.center, center));
        if (radius !== undefined) {
          checks.push((d) => {
            const c = own(d.entities, entry.curve);
            return c?.type === 'circle' && near(c.radius, radius);
          });
        }
        break;
      case 'ellipse': {
        if (!center) break;
        // The whole ellipse goes along: its major and minor points with its centre.
        const old = now(e.center);
        if (!old) break;
        const [dx, dy] = [center[0] - old.x, center[1] - old.y];
        for (const id of [e.major, e.minor]) {
          const p = now(id);
          if (p) move(id, p.x + dx, p.y + dy);
        }
        move(e.center, center[0], center[1]);
        checks.push(pointIs(e.center, center));
        break;
      }
      case 'arc': {
        const old = now(e.center);
        const start = now(e.start);
        const end = now(e.end);
        if (!old || !start || !end) break;
        const c = center ?? [old.x, old.y];
        // An end not given goes along with the centre, along its ray when the radius changes.
        const end2 = (p: { x: number; y: number }): [number, number] => {
          const r = radius ?? Math.hypot(p.x - old.x, p.y - old.y);
          const a = Math.atan2(p.y - old.y, p.x - old.x);
          return [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)];
        };
        const s2 = from ?? end2(start);
        const e2 = to ?? end2(end);
        if (center) move(e.center, c[0], c[1]);
        move(e.start, s2[0], s2[1]);
        move(e.end, e2[0], e2[1]);
        if (center) checks.push(pointIs(e.center, center));
        if (from) checks.push(pointIs(e.start, from));
        if (to) checks.push(pointIs(e.end, to));
        if (radius !== undefined) {
          checks.push((d) => {
            const at = (id: string) => {
              const p = d.entities[id as SketchEntityId];
              return p?.type === 'point' ? p : undefined;
            };
            const [m, s1] = [at(e.center), at(e.start)];
            return !!m && !!s1 && near(Math.hypot(s1.x - m.x, s1.y - m.y), radius);
          });
        }
        break;
      }
    }
    asks.push({ index: i, check: (d) => checks.every((check) => check(d)) });
  }
  // The sketch with the moves, solved: what it can keep of them, it keeps.
  const entities = { ...data.entities } as Record<string, SketchEntity>;
  for (const [id, p] of points) {
    const e = entities[id];
    if (e?.type === 'point') entities[id] = { ...e, x: p.x, y: p.y };
  }
  for (const [id, r] of Object.entries(radii)) {
    const e = entities[id];
    if (e?.type === 'circle') entities[id] = { ...e, radius: r };
  }
  const moved = { ...data, entities } as SketchData;
  const solved = host.solveSketch(feature, moved);
  // Moves are never stored unsolved.
  if (!solved) throw new CommandError("The sketch solver isn't ready: try again.");
  const solution = { points: solved.points, radii: solved.radii };
  // A solve that fails, or keeps its equations by shrinking a curve to nothing, takes none.
  const fails = !solved.ok || collapses(moved, solution);
  if (fails && host.solveSketch(feature)?.ok) {
    throw new CommandError(
      `${name} can't take those moves: its constraints and dimensions don't solve with them.`,
    );
  }
  // A sketch that didn't solve before either takes the moves as given.
  const keep = fails ? { points: {}, radii: {} } : solution;
  const store: { points: Record<string, { x: number; y: number }>; radii: Record<string, number> } =
    { points: {}, radii: {} };
  for (const [id, e] of Object.entries(entities)) {
    const was = data.entities[id as SketchEntityId];
    if (e.type === 'point' && was?.type === 'point') {
      const p = keep.points[id] ?? { x: e.x, y: e.y };
      if (p.x !== was.x || p.y !== was.y) store.points[id] = { x: p.x, y: p.y };
    } else if (e.type === 'circle' && was?.type === 'circle') {
      const r = keep.radii[id] ?? e.radius;
      if (r !== was.radius) store.radii[id] = r;
    }
  }
  if (Object.keys(store.points).length > 0 || Object.keys(store.radii).length > 0) {
    host.apply([
      setSketchGeometry({
        feature,
        points: store.points as Record<SketchEntityId, { x: number; y: number }>,
        radii: store.radii as Record<SketchEntityId, number>,
      }) as Command<unknown>,
    ]);
  }
  return asks;
}

/** `dimensions`: each expression checked as `add_sketch` checks one, then one apply. */
function setSketchDimensions(
  host: AgentHost,
  feature: FeatureId,
  entries: readonly { id: string; expression: string | number }[],
) {
  const data = sketchDataOf(host, feature);
  const evaluation = evaluateParameters(host.store.getState().doc);
  const commands = entries.map(({ id, expression }, i) => {
    const d = own(data.dimensions, id);
    if (!d)
      throw new CommandError(
        `${inputPath('dimensions', i, 'id')}: The sketch has no dimension "${id}".`,
      );
    if (d.driven) {
      throw new CommandError(
        `${inputPath('dimensions', i, 'id')}: ${id} is a reference dimension: it measures the sketch.`,
      );
    }
    const expr = String(expression);
    const result = evaluation.evaluate(expr, dimensionUnit(d));
    if (!result.ok) {
      throw new ApiError(result.error.message, { path: inputPath('dimensions', i, 'expression') });
    }
    return updateSketchDimension({
      feature,
      id: id as DimensionId,
      changes: { expr },
    }) as Command<unknown>;
  });
  if (commands.length > 0) host.apply(commands);
}

/**
 * `add`: the shapes drawn as `add_sketch` draws them, into the existing sketch with one
 * `addToSketch` (new driving dimensions named `d<n>` as the API names them). Answers the
 * curves each shape drew.
 */
function addToSketchShapes(
  host: AgentHost,
  feature: FeatureId,
  shapes: readonly SketchShape[],
): string[][] {
  const { doc } = host.store.getState();
  const handle = Design.from(doc).feature(feature) as SketchHandle;
  const existing = sketchDataOf(host, feature);
  const edit = emptyAdd();
  const k = new SketchBuilder(handle, edit, {
    newId: () => newId<SketchEntityId>(),
    construction: () => false,
  });
  // What a dimension reads to tell a line from a circle: the sketch with what is drawn.
  handle.collect(() => ({
    ...existing,
    entities: { ...existing.entities, ...edit.entities },
    constraints: { ...existing.constraints, ...edit.constraints },
    dimensions: { ...existing.dimensions, ...edit.dimensions },
  }));
  const shapeCurves: string[][] = [];
  try {
    const drawOne = shapeDrawer(k, doc, 'add', sketchOrigin(existing));
    for (const [index, shape] of shapes.entries()) {
      const before = new Set(Object.keys(k.data.entities));
      drawOne(shape, index);
      shapeCurves.push(
        Object.entries(k.data.entities)
          .filter(([curve, entity]) => !before.has(curve) && entity.type !== 'point')
          .map(([curve]) => curve),
      );
    }
  } finally {
    handle.collect(undefined);
  }
  // New driving dimensions take the next free model parameter names, as the API's do.
  const taken = parameterNames(doc);
  let next = Number(nextModelParameterName(doc).slice(1));
  const free = () => {
    let name = `d${next++}`;
    while (taken.has(name) || isReservedName(name)) name = `d${next++}`;
    taken.add(name);
    return name;
  };
  const dimensions = Object.fromEntries(
    Object.entries(edit.dimensions).map(([id, d]) => [
      id,
      d.driven || d.paramName !== undefined ? d : { ...d, paramName: free() },
    ]),
  ) as typeof edit.dimensions;
  host.apply([
    addToSketch({
      feature,
      entities: edit.entities,
      constraints: edit.constraints,
      dimensions,
    }) as Command<unknown>,
  ]);
  return shapeCurves;
}

// --- The tools -----------------------------------------------------------------

type Handler<T extends ToolName> = (
  input: ToolInput<T>,
  ctx: AgentContext,
  host: AgentHost | undefined,
) => Promise<AgentReply> | AgentReply;

const NO_MODEL = "The model isn't computed: check get_design's problems first.";

/** A body reference (id, or the feature that made one body) as the id the kernel knows. */
function bodyId(
  host: AgentHost,
  live: ReadonlySet<string>,
  body: string,
  /** The path to the object that holds the body, for a refusal (it adds `.body`). */
  prefix: readonly (string | number)[] = [],
): string {
  const { doc } = host.store.getState();
  const wrapped = { body: { kind: 'body', id: body } };
  const resolved = resolveBodyRefs(wrapped, live, doc, prefix) as typeof wrapped;
  return resolved.body.id;
}

/** The input path of a `measure` item (built with `join`, so the settings inventory never reads it as a preference key). */
const itemPath = (...parts: (string | number)[]) => ['items', ...parts].join('.');

/** One of `measure`'s items as the kernel's target, with the names its answer carries. */
function measureTarget(
  host: AgentHost,
  live: ReadonlySet<string>,
  item: ToolInput<'measure'>['items'][number],
  index: number,
): { target: NamedTarget; key: string; answers: Record<string, unknown> } {
  const keys = (['face', 'edge', 'edgeBetween', 'vertex'] as const).filter(
    (k) => item[k] !== undefined,
  );
  if (keys.length > 1) {
    throw new CommandError(
      `${itemPath(index)}: give at most one of face, edge, edgeBetween and vertex, not ${keys.join(' and ')}.`,
    );
  }
  const body = bodyId(host, live, item.body, ['items', index]) as BodyId;
  const key = keys[0];
  if (key === undefined) return { target: { kind: 'body', body }, key: 'body', answers: { body } };
  if (key === 'edgeBetween') {
    const faces = item.edgeBetween as [string, string];
    const name = edgeName(faces);
    return {
      target: { kind: 'edge', body, name },
      key,
      answers: { body, edge: name, edgeBetween: faces },
    };
  }
  const name = item[key] as string;
  return { target: { kind: key, body, name }, key, answers: { body, [key]: name } };
}

/** `host` is defined for every tool but list_designs, new_design, open_design and get_skill. */
const need = (host: AgentHost | undefined): AgentHost => host as AgentHost;

const HANDLERS: { [T in ToolName]: Handler<T> } = {
  // The sheet tools (P6-24 S6) need the open design, as every tool but four.
  ...(Object.fromEntries(
    Object.entries(SHEET_HANDLERS).map(([name, handler]) => [
      name,
      (input: never, ctx: AgentContext, host: AgentHost | undefined) =>
        (handler as Handler<ToolName>)(input, ctx, need(host)),
    ]),
  ) as { [T in keyof typeof SHEET_HANDLERS]: Handler<T> }),
  list_designs: async (_input, ctx, host) =>
    json(
      (await ctx.designs())
        .filter((p) => !p.trashed)
        .map((p) => ({
          id: p.id,
          name: p.name,
          modified: new Date(p.modified).toISOString(),
          ...(p.id === host?.designId && { open: true }),
        })),
    ),
  new_design: async ({ name }, ctx) => json(designSummary(await ctx.open(await ctx.create(name)))),
  open_design: async ({ id }, ctx) => {
    const designs = await ctx.designs();
    if (!designs.some((p) => p.id === id && !p.trashed)) {
      return failure(`There is no design "${id}": list_designs lists them.`);
    }
    const host = await ctx.open(id);
    return json(designSummary(host));
  },
  rename_design: async ({ name }, ctx, host) => {
    const h = need(host);
    const reply = await change(ctx, h, 'Rename design', () => {
      h.store.getState().dispatch(renameDocument({ name }));
      return { name: h.store.getState().doc.name };
    });
    // Saved now, so list_designs (the saved designs) shows the new name.
    if (!reply.result.isError) await h.save();
    return reply;
  },
  get_design: (_input, _ctx, host) => json(designSummary(need(host))),
  get_document: (_input, _ctx, host) => json(need(host).store.getState().doc),
  get_feature: ({ id }, _ctx, host) => {
    const found = featureDetail(need(host), id);
    return found ? json(found) : failure(`There is no feature "${id}".`);
  },
  get_bodies: async (_input, ctx, host) => {
    await settled(need(host), ctx.settleMs);
    return json(await need(host).bodies());
  },
  check_interference: async ({ bodies }, ctx, host) => {
    const h = need(host);
    await settled(h, ctx.settleMs);
    const live = liveBodies(h);
    if (!live) return failure(NO_MODEL);
    const { doc } = h.store.getState();
    const model = h.model.getState();
    const entries = bodyEntries(doc, model.bodies, model.origins);
    const hidden = bodies ? [] : entries.filter((e) => e.display === 'hidden').map((e) => e.id);
    const ids = bodies
      ? (resolveBodyRefs({ bodies }, live, doc) as { bodies: GeomRef[] }).bodies.map((b) => b.id)
      : entries.filter((e) => e.display !== 'hidden').map((e) => e.id);
    const checked = [...new Set(ids)];
    if (checked.length < 2) {
      const only = entries.find((e) => e.id === checked[0]);
      const left =
        hidden.length > 0
          ? ` Hidden: ${hidden.join(', ')}. Pass \`bodies\` to check hidden ones.`
          : '';
      return failure(
        only
          ? `Only one body to check (${only.id} ${only.meta.name}): interference needs two.${left}`
          : `No body to check.${left}`,
      );
    }
    const found = await h.interference(checked);
    const r = (v: readonly number[]) => v.map(round3);
    return json({
      checked,
      ...(hidden.length > 0 && { hidden }),
      interferences: found.map(({ a, b, volume, box }) => ({
        a,
        b,
        volume: round3(volume),
        box: { min: r(box.min), max: r(box.max) },
      })),
    });
  },
  get_topology: async ({ body, edges }, ctx, host) => {
    const h = need(host);
    await settled(h, ctx.settleMs);
    const live = liveBodies(h);
    if (!live) return failure(NO_MODEL);
    const id = bodyId(h, live, body);
    const found = await h.topology(id as BodyId, edges ? { edges: true } : undefined);
    if (found.over) {
      return json({ body: id, counts: found.counts, over: true, limit: found.limit });
    }
    return json(
      roundDeep({
        body: id,
        counts: found.counts,
        faces: found.faces,
        ...(found.edges && {
          edges: found.edges.map(({ faces, ...edge }) => {
            const between = edgeBetweenOf(edge.name, faces);
            return { ...edge, ...(between ? { edgeBetween: between } : { faces }) };
          }),
        }),
      }),
    );
  },
  measure: async ({ items }, ctx, host) => {
    const h = need(host);
    await settled(h, ctx.settleMs);
    const live = liveBodies(h);
    if (!live) return failure(NO_MODEL);
    const given = items.map((item, i) => measureTarget(h, live, item, i));
    let inspection: Awaited<ReturnType<AgentHost['measure']>>;
    try {
      inspection = await h.measure(given.map((g) => g.target));
    } catch (error) {
      // Which target the kernel refused, so the refusal can say where.
      for (const [i, g] of given.entries()) {
        const refused = await h.measure([g.target]).then(
          () => undefined,
          (e: unknown) => e,
        );
        if (refused === undefined) continue;
        const message = refused instanceof Error ? refused.message : String(refused);
        if (!/ has no (face|edge|vertex) named /.test(message)) break;
        throw new CommandError(
          `${itemPath(i, g.key)}: ${message} get_topology lists a body's face and edge names.`,
        );
      }
      throw error;
    }
    return json(
      roundDeep({
        ...inspection,
        items: inspection.items.map((measure, i) => ({ ...given[i]?.answers, ...measure })),
      }),
    );
  },
  get_selection: (_input, _ctx, host) => json(need(host).session.getState().selection),
  screenshot: async ({ view, bodies, section, overlays, annotations, size }, ctx, host) => {
    const h = need(host);
    await ctx.screenshotTurn();
    // A picture of the model is of the 3D view: an open drawing is finished first, as
    // Finish Drawing does (plan §8), so the view the person sees is the one drawn.
    const closed = h.session.getState().mode === 'sheet';
    if (closed) h.finishDrawing();
    await settled(h, ctx.settleMs);
    const options: SnapshotOptions = {
      ...(view !== undefined && { view }),
      ...(overlays !== undefined && { overlays }),
    };
    if (bodies) {
      const live = liveBodies(h);
      if (!live) return failure("The model isn't computed: check get_design's problems first.");
      const { doc } = h.store.getState();
      options.bodies = (resolveBodyRefs({ bodies }, live, doc) as { bodies: GeomRef[] }).bodies.map(
        (b) => b.id,
      );
    }
    if (section) {
      const ref: GeomRef =
        typeof section.plane === 'string'
          ? { kind: 'plane', id: `origin:${section.plane}` }
          : (section.plane as GeomRef);
      const frame = planeFrame(ref, h.model.getState().construction);
      if (!frame) return failure('section.plane: give an origin plane or a construction plane.');
      const offset = millimetres(section.offset ?? 0);
      if (offset === undefined) return failure("section.offset: a number of mm or '10 mm'.");
      const n = frame.normal;
      options.section = {
        origin: [
          frame.origin[0] + n[0] * offset,
          frame.origin[1] + n[1] * offset,
          frame.origin[2] + n[2] * offset,
        ],
        normal: n,
      };
    }
    if (annotations) {
      // Every note that isn't hidden, whatever the person's eye says: the agent asked.
      const { doc } = h.store.getState();
      options.marks = placedNow(doc, h.model.getState(), h.openSketch?.())
        .filter((p) => !p.annotation.hidden)
        .map((p) => ({
          at: p.at,
          number: p.annotation.number,
          look: p.status === 'detached' ? 'hollow' : p.annotation.done ? 'muted' : 'solid',
        }));
    }
    const plain = Object.keys(options).length === 0;
    const shot = await screenshot(ctx, h, size, plain ? undefined : options);
    if (!closed || shot.result.isError) return shot;
    const note = 'The drawing was open: it was finished first (back to the model).';
    return { result: { content: [...shot.result.content, { type: 'text', text: note }] } };
  },
  list_commands: (_input, _ctx, host) =>
    json(
      need(host)
        .commands()
        .filter(({ id }) => agentMayRun(id))
        .map(({ id, label, group, unavailable }) => ({
          id,
          label,
          group,
          ...(unavailable && { unavailable }),
        })),
    ),
  set_parameter: (input, ctx, host) => {
    const h = need(host);
    return change(ctx, h, `Set ${input.name}`, () => {
      const created = !parameterOf(h, input.name);
      const commands = parameterCommands(h, [input], () => '');
      if (commands.length > 0) h.apply(commands);
      return parameterAnswer(h, input, created);
    });
  },
  set_parameters: ({ parameters }, ctx, host) => {
    const h = need(host);
    const label =
      parameters.length === 1
        ? `Set ${parameters[0]?.name}`
        : `Set ${parameters.length} parameters`;
    return change(ctx, h, label, () => {
      const created = parameters.map((p) => !parameterOf(h, p.name));
      const commands = parameterCommands(h, parameters, (i) => `${['parameters', i].join('.')}.`);
      if (commands.length > 0) h.apply(commands);
      return parameters.map((p, i) => parameterAnswer(h, p, created[i] as boolean));
    });
  },
  remove_parameter: ({ name }, ctx, host) => {
    const h = need(host);
    return change(ctx, h, `Remove ${name}`, () => {
      const found = parameterOf(h, name);
      if (!found) {
        const model = /^d\d+$/.test(name)
          ? ' A model parameter belongs to its dimension and is not removed this way.'
          : '';
        throw new CommandError(`There is no parameter "${name}": get_design lists them.${model}`);
      }
      h.apply([removeParameter({ id: found.id }) as Command<unknown>]);
      return { removed: name };
    });
  },
  rename_parameter: ({ name, newName }, ctx, host) => {
    const h = need(host);
    return change(ctx, h, `Rename ${name} to ${newName}`, () => {
      const found = parameterOf(h, name);
      h.apply([
        (found
          ? updateParameter({ id: found.id, changes: { name: newName } })
          : renameModelParameter({ name, newName })) as Command<unknown>,
      ]);
      return { renamed: name, to: newName };
    });
  },
  apply_configuration: ({ configuration }, ctx, host) => {
    const h = need(host);
    const { doc } = h.store.getState();
    const found = (doc.configurations ?? []).find(
      (c) => c.id === configuration || c.name === configuration,
    );
    if (!found) return failure(`There is no configuration "${configuration}".`);
    return change(ctx, h, `Apply ${found.name}`, () => {
      const changes = configurationChanges(doc, found.id as ConfigurationId);
      if (changes.length > 0) h.apply([setParameterExpressions({ changes }) as Command<unknown>]);
      return { configuration: found.name, changed: changes.length };
    });
  },
  add_sketch: ({ plane, shapes, name, after, before }, ctx, host) => {
    const h = need(host);
    return change(
      ctx,
      h,
      `Add ${name ?? 'sketch'}`,
      () => {
        // The curves each shape drew, to say which shapes bound each profile.
        const shapeCurves: string[][] = [];
        const { doc } = h.store.getState();
        const index = positionIndex(doc, { after, before });
        const [id] = insertFromApi(
          h,
          (d) => {
            const on = typeof plane === 'string' ? d.origin[plane] : (plane as GeomRef);
            const draw = (k: SketchBuilder) => {
              const drawOne = shapeDrawer(k, doc);
              for (const [index, shape] of shapes.entries()) {
                const before = new Set(Object.keys(k.data.entities));
                drawOne(shape, index);
                shapeCurves.push(
                  Object.entries(k.data.entities)
                    .filter(([curve, entity]) => !before.has(curve) && entity.type !== 'point')
                    .map(([curve]) => curve),
                );
              }
            };
            d.sketch(on, draw, name ? { name } : {});
          },
          name,
          index,
        );
        const sketch = Design.from(h.store.getState().doc).feature(id as FeatureId) as SketchHandle;
        return {
          id,
          name: nameOf(h, id as FeatureId),
          ...(rolledBack(doc, index) && { rolledBack: true }),
          ...profilesOf(sketch, shapeCurves),
          curves: curvesOf(sketch, id as FeatureId, shapeCurves),
        };
      },
      (summary) => {
        // The frame, from the recompute: where sketch x and y go in the world.
        const { id } = summary as { id: FeatureId };
        const sketch = Design.from(h.store.getState().doc).feature(id) as SketchHandle;
        const frame = sketchFrame(h, id, sketch.plane);
        const freedom = freedomOf(h, id);
        return { ...(summary as object), ...(frame && { frame }), ...(freedom && { freedom }) };
      },
    );
  },
  edit_sketch: ({ id, remove, set, dimensions, add }, ctx, host) => {
    const h = need(host);
    const { doc } = h.store.getState();
    const feature = doc.features.find((f) => f.id === id || f.name === id);
    if (!feature) return failure(`There is no feature "${id}".`);
    if (feature.type !== 'sketch') {
      return failure(`${feature.name} isn't a sketch: edit_feature changes it.`);
    }
    if (![remove, set, dimensions, add].some((part) => part && part.length > 0)) {
      return failure('Give remove, set, dimensions or add.');
    }
    if (h.openSketch?.()?.id === feature.id) {
      return failure(`${feature.name} is open in the app: finish the sketch there first.`);
    }
    const fid = feature.id;
    return change(
      ctx,
      h,
      `Edit ${feature.name}`,
      () => {
        // Each part reads the document the part before left.
        if (remove?.length) removeFromSketchByIds(h, fid, remove);
        const asks = set?.length ? setSketchCurves(h, fid, feature.name, set) : [];
        if (dimensions?.length) setSketchDimensions(h, fid, dimensions);
        const shapeCurves = add?.length ? addToSketchShapes(h, fid, add) : undefined;
        const now = h.store.getState().doc;
        const sketch = Design.from(now).feature(fid) as SketchHandle;
        const unmet = asks.filter((ask) => !ask.check(sketch.data)).map((ask) => ask.index);
        return {
          id: fid,
          name: feature.name,
          curves: curvesOf(sketch, fid, shapeCurves),
          dimensions: dimensionsOf(now, fid, sketch.data),
          ...profilesOf(sketch, shapeCurves),
          ...(unmet.length > 0 && { unmet }),
        };
      },
      (summary) => {
        // Freedom, read once the step is stored; unmet stays last.
        const { unmet, ...rest } = summary as { unmet?: number[] };
        const freedom = freedomOf(h, fid);
        return { ...rest, ...(freedom && { freedom }), ...(unmet && { unmet }) };
      },
    );
  },
  add_feature: async ({ type, inputs, name, after, before }, ctx, host) => {
    const h = need(host);
    if (type === 'sketch') return failure('Use add_sketch to add a sketch.');
    // Body references are checked against the bodies the model has now.
    await settled(h, ctx.settleMs);
    return change(ctx, h, `Add ${type}`, () => {
      const { doc } = h.store.getState();
      const index = positionIndex(doc, { after, before });
      const ids = insertFromApi(
        h,
        (d) => {
          d.add(type, agentInputs(h, inputs) as never, name ? { name } : {});
        },
        name,
        index,
      );
      const late = rolledBack(doc, index);
      return ids.map((id) => ({ id, name: nameOf(h, id), ...(late && { rolledBack: true }) }));
    });
  },
  edit_feature: async ({ id, inputs }, ctx, host) => {
    const h = need(host);
    await settled(h, ctx.settleMs);
    const { doc } = h.store.getState();
    const feature = doc.features.find((f) => f.id === id);
    if (!feature) return failure(`There is no feature "${id}".`);
    if (feature.type === 'sketch') {
      return failure('Use edit_sketch to change a sketch.');
    }
    return change(ctx, h, `Edit ${feature.name}`, () => {
      // The feature's own schema checks the merged inputs on a scratch copy.
      const scratch = Design.from(doc);
      // An expression input that names a model parameter (`d17`) keeps the name, so
      // whatever reads it still resolves.
      const changed = agentInputs(h, inputs);
      const merged: Record<string, unknown> = { ...feature.inputs, ...changed };
      for (const [key, value] of Object.entries(changed)) {
        const old = feature.inputs[key];
        if (old?.kind === 'expr' && old.paramName !== undefined && typeof value !== 'object') {
          merged[key] = { expr: String(value), paramName: old.paramName };
        }
      }
      const handle: FeatureHandle = scratch.add(feature.type, merged as never, {
        name: feature.name,
      });
      const checked = scratch.find(handle.id)?.inputs;
      if (!checked) throw new CommandError(`Couldn't edit ${feature.name}.`);
      h.apply([
        updateFeatureInputs({ id: feature.id, inputs: checked, replace: true }) as Command<unknown>,
      ]);
      return { id: feature.id, name: feature.name };
    });
  },
  move_feature: ({ id, after, before }, ctx, host) => {
    const h = need(host);
    return change(
      ctx,
      h,
      () => `Move ${featureOf(h.store.getState().doc, id).name}`,
      () => {
        const { doc } = h.store.getState();
        const feature = featureOf(doc, id);
        // `moveFeature`'s index is where the feature ends up: count without it.
        const rest = { ...doc, features: doc.features.filter((f) => f.id !== feature.id) };
        if ([after, before].some((t) => t === feature.id || t === feature.name)) {
          throw new CommandError(`${feature.name} can't be moved next to itself.`);
        }
        const index = positionIndex(rest, { after, before });
        if (index === undefined) throw new CommandError('Give after or before.');
        const problem = moveProblem(doc, feature.id, index);
        if (problem) throw new CommandError(problem);
        h.store.getState().dispatch(moveFeature({ id: feature.id, index }));
        const now = h.store.getState().doc;
        const at = now.features.findIndex((f) => f.id === feature.id);
        return {
          id: feature.id,
          name: feature.name,
          index: at,
          ...(at >= (now.timelineMarker ?? now.features.length) && { rolledBack: true }),
        };
      },
    );
  },
  move_marker: ({ after, before }, ctx, host) => {
    const h = need(host);
    return change(ctx, h, 'Move marker', () => {
      const { doc } = h.store.getState();
      const index = positionIndex(doc, { after, before });
      if (index === undefined) throw new CommandError('Give after or before.');
      h.store.getState().dispatch(moveTimelineMarker({ index }));
      return {
        marker: index,
        rolledBack: h.store
          .getState()
          .doc.features.slice(index)
          .map((f) => f.id),
      };
    });
  },
  set_body_appearance: async ({ id, color, opacity, name, visible }, ctx, host) => {
    const h = need(host);
    await settled(h, ctx.settleMs);
    const live = liveBodies(h);
    if (!live) return failure("The model isn't computed: check get_design's problems first.");
    const { doc } = h.store.getState();
    // Keyed `id`, so a refusal reads "id: There is no body …".
    const { id: body } = resolveBodyRefs({ id: { kind: 'body', id } }, live, doc) as {
      id: GeomRef;
    };
    const model = h.model.getState();
    const entry = bodyEntries(doc, model.bodies, model.origins).find((e) => e.id === body.id);
    if (!entry) return failure(`There is no body "${id}": get_bodies lists them.`);
    return change(ctx, h, `Change ${entry.meta.name}`, () => {
      const clear: ClearableBodyField[] = [];
      if (opacity !== undefined && opacity >= 1) clear.push('opacity');
      if (visible === false) clear.push('ghost');
      h.store.getState().dispatch(
        updateBody({
          id: entry.id,
          changes: {
            // A body with no stored metadata yet gets the name it shows.
            ...(!entry.stored && { name: entry.meta.name }),
            ...(name !== undefined && { name }),
            ...(color !== undefined && { color: color.toLowerCase() }),
            ...(opacity !== undefined && opacity < 1 && { opacity }),
            ...(visible !== undefined && { visible }),
          },
          clear,
        }),
      );
      const meta = h.store.getState().doc.bodies[entry.id];
      return { id: entry.id, ...meta };
    });
  },
  suppress: ({ id, on }, ctx, host) => {
    const h = need(host);
    return change(ctx, h, `${on ? 'Suppress' : 'Unsuppress'} ${id}`, () => {
      const feature = featureOf(h.store.getState().doc, id);
      h.store.getState().dispatch(setFeatureSuppressed({ id: feature.id, suppressed: on }));
      return { id: feature.id, name: feature.name, suppressed: on };
    });
  },
  rename: ({ id, name }, ctx, host) => {
    const h = need(host);
    return change(ctx, h, `Rename ${id}`, () => {
      const feature = featureOf(h.store.getState().doc, id);
      h.store.getState().dispatch(renameFeature({ id: feature.id, name }));
      return { id: feature.id, name };
    });
  },
  remove: ({ id }, ctx, host) => {
    const h = need(host);
    return change(ctx, h, `Delete ${id}`, () => {
      const feature = featureOf(h.store.getState().doc, id);
      h.store.getState().dispatch(removeFeature({ id: feature.id }));
      return { id: feature.id, name: feature.name };
    });
  },
  list_annotations: async ({ includeDone }, ctx, host) => {
    const h = need(host);
    await settled(h, ctx.settleMs);
    return json(
      annotationsInOrder(h.store.getState().doc)
        .filter((a) => includeDone || !a.done)
        .map((a) => readableAnnotation(h, a)),
    );
  },
  add_annotation: async ({ text, anchor }, ctx, host) => {
    const h = need(host);
    const stored = await storedAnchor(ctx, h, anchor);
    const id = newId<AnnotationId>();
    // The number is read as the step begins: another change may land while it waits.
    return change(
      ctx,
      h,
      () => `Annotate #${nextAnnotationNumber(h.store.getState().doc)}`,
      () => {
        h.store.getState().dispatch(addAnnotation({ id, text, anchor: stored }));
        const number = h.store.getState().doc.annotations?.find((a) => a.id === id)?.number;
        return { number, id };
      },
    );
  },
  edit_annotation: async ({ number, text, done, hidden, anchor }, ctx, host) => {
    const h = need(host);
    const found = annotationByNumber(h.store.getState().doc, number);
    if (!found) return failure(`There is no annotation #${number}: list_annotations lists them.`);
    if (text === undefined && done === undefined && hidden === undefined && !anchor) {
      return failure('Give text, done, hidden or anchor to change.');
    }
    const stored = anchor ? await storedAnchor(ctx, h, anchor) : undefined;
    return change(
      ctx,
      h,
      `Edit #${number}`,
      () => {
        const { dispatch } = h.store.getState();
        if (text !== undefined || done !== undefined || hidden !== undefined) {
          dispatch(
            updateAnnotation({
              id: found.id,
              changes: {
                ...(text !== undefined && { text }),
                ...(done !== undefined && { done }),
                ...(hidden !== undefined && { hidden }),
              },
            }),
          );
        }
        if (stored) dispatch(moveAnnotation({ id: found.id, anchor: stored }));
        return { number };
      },
      () => {
        const now = annotationByNumber(h.store.getState().doc, number);
        return now ? readableAnnotation(h, now) : { number };
      },
    );
  },
  remove_annotation: ({ numbers }, ctx, host) => {
    const h = need(host);
    const { doc } = h.store.getState();
    const unique = [...new Set(numbers)];
    const missing = unique.filter((n) => !annotationByNumber(doc, n));
    if (missing.length > 0) {
      return failure(
        `There is no annotation ${missing.map((n) => `#${n}`).join(', ')}: list_annotations lists them.`,
      );
    }
    return change(ctx, h, `Delete ${unique.map((n) => `#${n}`).join(', ')}`, () => {
      const ids = unique.map((n) => annotationByNumber(doc, n)?.id as AnnotationId);
      h.store.getState().dispatch(removeAnnotation({ ids }));
      return { removed: unique };
    });
  },
  run_command: async ({ id }, ctx, host) => {
    const h = need(host);
    if (!agentMayRun(id)) return failure(NOT_FOR_AGENTS);
    const command = h.commands().find((c) => c.id === id);
    if (!command) return failure(`There is no command "${id}": list_commands lists them.`);
    if (command.unavailable) return failure(`${command.label}: ${command.unavailable}`);
    // The agent's own step would undo nothing: the undo and redo tools do it.
    if (UNDO_COMMANDS.has(command.id)) return failure(`Use the ${command.id} tool for that.`);
    const { store, session } = h;
    if (store.getState().transactionDepth > 0 || session.getState().mode === 'sketch') {
      return failure(BUSY);
    }
    await h.ready();
    // Outside any agent transaction: a command is undoable on its own, and one that
    // opens a dialog or a sketch begins its own step, which an agent step around it
    // would swallow (UndoHistory commits the innermost level).
    command.run();
    if (store.getState().transactionDepth > 0 || session.getState().mode === 'sketch') {
      return json({
        command: command.id,
        opened: command.label,
        message: `${command.label} opened in the app: finish it there, or ask the person to; change tools are refused until then.`,
      });
    }
    await settled(h, ctx.settleMs);
    return json({
      done: command.label,
      problems: timeline(h).filter((f) => f.status === 'error' || f.status === 'warning'),
    });
  },
  undo: async (_input, ctx, host) => {
    const h = need(host);
    const label = h.store.getState().undoLabel;
    if (!label) return failure('There is nothing to undo.');
    if (h.store.getState().transactionDepth > 0 || h.session.getState().mode === 'sketch') {
      return failure(BUSY);
    }
    h.undo();
    await settled(h, ctx.settleMs);
    return json({
      undone: label,
      revision: revisionOf(h.store),
      problems: timeline(h).filter((f) => f.status === 'error'),
    });
  },
  redo: async (_input, ctx, host) => {
    const h = need(host);
    const label = h.store.getState().redoLabel;
    if (!label) return failure('There is nothing to redo.');
    if (h.store.getState().transactionDepth > 0 || h.session.getState().mode === 'sketch') {
      return failure(BUSY);
    }
    h.redo();
    await settled(h, ctx.settleMs);
    return json({
      redone: label,
      revision: revisionOf(h.store),
      problems: timeline(h).filter((f) => f.status === 'error'),
    });
  },
  save: async (_input, _ctx, host) => {
    await need(host).save();
    return text(`Saved ${need(host).store.getState().doc.name}.`);
  },
  export: async ({ format, bodies }, ctx, host) => {
    const h = need(host);
    await ctx.exportTurn();
    await settled(h, ctx.settleMs);
    let ids: string[] | undefined;
    if (bodies) {
      const live = liveBodies(h);
      if (!live) return failure("The model isn't computed: check get_design's problems first.");
      const { doc } = h.store.getState();
      ids = (resolveBodyRefs({ bodies }, live, doc) as { bodies: GeomRef[] }).bodies.map(
        (b) => b.id,
      );
    }
    const bytes = await h.exportModel(format as AgentExportFormat, ids);
    const { doc } = h.store.getState();
    const model = h.model.getState();
    // The bodies written: those asked for, else the shown ones (all when none is); STEP takes solids only.
    const written = exportedEntries(bodyEntries(doc, model.bodies, model.origins), ids)
      .filter((e) => format !== 'step' || !e.mesh)
      .map((e) => e.meta.name);
    const named = written.length > 0 ? `: ${written.join(', ')}` : '';
    return {
      result: {
        content: [
          { type: 'text', text: `Exported ${doc.name} as ${format.toUpperCase()}${named}.` },
        ],
      },
      file: { design: doc.name, format: format as AgentExportFormat, bytes },
    };
  },
  // Main answers get_skill from the skill it serves; this is the web's fallback.
  get_skill: () => failure('The skill is served by the desktop app.'),
};

/** Runs one tool call: checks its input, then the design, then the tool. */
export async function runTool(
  name: string,
  args: Record<string, unknown>,
  ctx: AgentContext,
): Promise<AgentReply> {
  if (!(name in TOOL_SCHEMAS)) return failure(`Unknown tool: ${name}`);
  const tool = name as ToolName;
  const parsed = TOOL_SCHEMAS[tool].input.safeParse(args);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path.length ? `${issue.path.join('.')}: ` : '';
    return failure(`${path}${issue?.message ?? 'Bad input.'}`);
  }
  const host = ctx.host();
  const needsDesign = !['list_designs', 'new_design', 'open_design', 'get_skill'].includes(tool);
  if (needsDesign && !host) {
    return failure(NO_DESIGN);
  }
  // What the person changed in the app since this agent's last call (ADR-0171 §4).
  const note = host ? noteChanges(host.store) : undefined;
  let reply: AgentReply;
  try {
    reply = await (HANDLERS[tool] as Handler<ToolName>)(parsed.data as never, ctx, host);
  } catch (error) {
    const message = refusal(error);
    reply = failure(message ?? (error instanceof Error ? error.message : String(error)));
  }
  // `open_design` and `new_design` change the host: mark the one open now.
  const now = ctx.host();
  if (now) markSeen(now.store);
  if (!note || now !== host) return reply;
  const said = `Changed in the app since your last call: ${JSON.stringify(note)}. Read get_design before you rely on what you knew.`;
  return {
    ...reply,
    result: { ...reply.result, content: [...reply.result.content, { type: 'text', text: said }] },
  };
}
