/**
 * Picking in model mode (P2-03, FR-VP-05, architecture §5.4, ADR-0026):
 * what lies under the pointer, and what a selection box takes. Pure
 * functions of the scene and the camera, in world mm and view pixels, so
 * they run in unit tests without WebGL.
 *
 * - **Faces** by a ray cast into each body's mesh (three-mesh-bvh: one BVH
 *   per mesh, built on first use and kept with the mesh).
 * - **Edges and vertices** by their screen distance from the pointer: the
 *   closest approach between the pick ray and each edge segment or vertex,
 *   in pixels at that depth.
 * - **Occlusion:** an item is hidden if a face lies between the camera and
 *   it (a second ray cast, towards its nearest point). Hidden items are only
 *   offered by "Select other…".
 * - **Sketch curves and profiles** where the ray meets their plane, with
 *   the sketch-mode rules (`pickEntity`, `profileAt`).
 */
import {
  type BodyId,
  type FeatureId,
  profileRefId,
  type SelectionItem,
  type SketchData,
  type SketchEntity,
  type SketchEntityId,
  type SketchFrame,
  sketchEntityRefId,
  sketchToWorld,
  type Vec2,
  worldToSketch,
} from '@extrudo/core';
import { type BodyMesh, EDGE_MESH, EDGE_SEAM } from '@extrudo/kernel';
import { Box3, BufferAttribute, BufferGeometry, DoubleSide, Ray, Vector3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { whenIdle } from '../idle';
import { clipDistance, isClipped, isClippedAny, type SectionClip } from '../section/clip';
import {
  boxWithin,
  type CurveLinesOf,
  curveLinesOf,
  flatPolylineDistance,
} from '../sketch/curveLines';
import { type FlatRegions, regionAt, regionOutline } from '../sketch/flatRegions';
import {
  basis,
  cameraPosition,
  orthographicDistance,
  type Projection,
  perspectiveDistance,
  rayPlane,
  shiftOf,
  type View,
  viewRay,
} from '../viewport/camera';
import type { FilterKind, SelectionFilter } from './filter';
import { topologyItem } from './items';

/** A vertex within this many pixels of the pointer wins over everything else. */
export const VERTEX_PX = 8;
/** An edge or a sketch curve within this many pixels is under the pointer. */
export const EDGE_PX = 6;
/** Occlusion slack, in pixels of depth: an edge on a face isn't hidden by that face. */
const OCCLUSION_PX = 1.5;
/** "Select other…" lists at most this many items. */
export const STACK_LIMIT = 24;

export interface PickCamera {
  view: View;
  projection: Projection;
  /** The view's size in CSS pixels. */
  width: number;
  height: number;
}

export interface PickBody {
  id: BodyId;
  mesh: BodyMesh;
}

export interface PickSketch {
  id: FeatureId;
  frame: SketchFrame;
  data: SketchData;
  /** Its regions, flat (ADR-0154); none while "Show profiles" is off or they aren't there yet. */
  regions?: FlatRegions;
}

/** A drawn origin axis (P2-07): picked like an edge, as `{ kind: 'axis', id }`. */
export interface PickAxis {
  /** The reference ID: `origin:x`, `origin:y`, `origin:z`. */
  id: string;
  /** Its centre (the origin) and unit direction, world mm. */
  origin: readonly [number, number, number];
  direction: readonly [number, number, number];
  /** How far it is drawn each way from `origin`, mm. */
  half: number;
}

/** A drawn construction plane (P3-05): picked where the ray meets its square. */
export interface PickPlane {
  /** The reference ID: the construction feature's ID. */
  id: string;
  frame: SketchFrame;
  /** The centre of the square drawn, a point of the plane. */
  anchor: readonly [number, number, number];
  /** Half the square's side, mm. */
  half: number;
}

/** A drawn construction point (P3-05): picked like a vertex, as `{ kind: 'point', id }`. */
export interface PickPoint {
  id: string;
  at: readonly [number, number, number];
}

export interface PickScene {
  /** Visible bodies. */
  bodies: readonly PickBody[];
  /** Drawn sketches. */
  sketches: readonly PickSketch[];
  /** Drawn origin axes and construction axes (the `construction` filter kind); none when absent. */
  axes?: readonly PickAxis[];
  /** Drawn construction planes and points (P3-05); none when absent. */
  planes?: readonly PickPlane[];
  points?: readonly PickPoint[];
  /** Faces are drawn (not wireframe), so they hide what is behind them. */
  occluding: boolean;
  /**
   * A section analysis (P3-09): what lies on the clipped side isn't drawn, so it is never
   * picked, and the caps drawn on the cut hide what is behind them.
   */
  clip?: readonly SectionClip[];
  /** The sketches' polylines, sampled once per data (ADR-0156); sampled on each pick without. */
  curves?: CurveLinesOf;
}

export interface PickHit {
  item: SelectionItem;
  /** Distance along the pick ray, mm. */
  depth: number;
  /** Screen distance from the pointer, px: 0 for faces, profiles and bodies under it. */
  px: number;
  /** Behind a face: only "Select other…" offers it. */
  occluded: boolean;
}

// Per-mesh caches ----------------------------------------------------------------

interface MeshIndex {
  bvh: MeshBVH;
  /** The face of each triangle. */
  triangleFace: Uint32Array;
}

const meshIndex = new WeakMap<BodyMesh, MeshIndex>();

/** The BVH and triangle → face map of a mesh, built once per mesh. */
function indexOf(mesh: BodyMesh): MeshIndex {
  let index = meshIndex.get(mesh);
  if (!index) {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(mesh.positions, 3));
    geometry.setIndex(new BufferAttribute(mesh.indices, 1));
    // Indirect: the BVH keeps its own triangle order and leaves the index (shared with
    // the rendered geometry) alone; hits still report the original triangle.
    const bvh = new MeshBVH(geometry, { indirect: true });
    index = { bvh, triangleFace: triangleFaces(mesh) };
    meshIndex.set(mesh, index);
  }
  return index;
}

/** Whether a mesh's picking index is built already. */
export function hasPickIndex(mesh: BodyMesh): boolean {
  return meshIndex.has(mesh);
}

/**
 * Builds the picking index of `meshes` in idle time, one mesh per idle
 * callback, so the first hover after a recompute doesn't pay for it
 * (ADR-0102 §2), and the box select's cull boxes with it. Stops when `signal` aborts (the meshes were replaced);
 * `indexOf` still builds on demand whatever is missing.
 */
export function warmPickIndex(
  meshes: Iterable<BodyMesh>,
  signal?: AbortSignal,
  idle: (run: () => void) => () => void = whenIdle,
): void {
  const queue = [...meshes].filter((mesh) => !meshIndex.has(mesh) || !cullBoxes.has(mesh));
  let cancel: (() => void) | undefined;
  const next = () => {
    cancel = undefined;
    if (signal?.aborted) return;
    const mesh = queue.shift();
    if (!mesh) return;
    indexOf(mesh);
    // And the boxes a box select culls with (ADR-0026's amendment "a box culls what it cannot
    // meet"), so the first box after a recompute doesn't build them.
    cullBoxesOf(mesh);
    if (queue.length > 0) cancel = idle(next);
  };
  if (queue.length === 0 || signal?.aborted) return;
  cancel = idle(next);
  signal?.addEventListener('abort', () => cancel?.(), { once: true });
}

/**
 * The picking BVH of a body's mesh (built once per mesh). The wall-thickness check (P5-06)
 * casts its rays against this same BVH rather than building a second one (ADR-0072 §1).
 */
export function meshBvh(mesh: BodyMesh): MeshBVH {
  return indexOf(mesh).bvh;
}

/**
 * The first face a ray meets in `mesh` (world mm): its index and how far along the ray, or
 * `undefined`. A drawing's leader note picks a face this way (P6-24 S4): the ray runs along
 * the view's direction through the point under the pointer.
 */
export function faceAlong(
  mesh: BodyMesh,
  origin: readonly [number, number, number],
  direction: readonly [number, number, number],
): { face: number; distance: number } | undefined {
  const index = indexOf(mesh);
  const ray = new Ray(new Vector3(...origin), new Vector3(...direction).normalize());
  const hit = index.bvh.raycastFirst(ray, DoubleSide);
  if (!hit || hit.faceIndex === undefined || hit.faceIndex === null) return undefined;
  const face = index.triangleFace[hit.faceIndex];
  return face === undefined ? undefined : { face, distance: hit.distance };
}

/** The face each triangle belongs to (`faceRanges`). */
export function triangleFaces(mesh: BodyMesh): Uint32Array {
  const out = new Uint32Array(mesh.indices.length / 3);
  for (let f = 0; f < mesh.faceRanges.length >> 1; f++) {
    const first = mesh.faceRanges[2 * f] ?? 0;
    const count = mesh.faceRanges[2 * f + 1] ?? 0;
    out.fill(f, first, Math.min(out.length, first + count));
  }
  return out;
}

// Camera helpers ------------------------------------------------------------------

interface Eye {
  camera: PickCamera;
  ray: Ray;
  /** World mm per pixel on the target plane. */
  perPixel: number;
  /** Camera position (perspective) and view direction. */
  eye: Vector3;
  forward: Vector3;
  focal: number;
}

function eyeFor(camera: PickCamera, at: readonly [number, number]): Eye {
  const { view, projection, width, height } = camera;
  const ndc: [number, number] = [(at[0] / width) * 2 - 1, 1 - (at[1] / height) * 2];
  const r = viewRay(view, projection, width / height, ndc);
  return {
    camera,
    ray: new Ray(r.origin, r.direction),
    perPixel: view.size / Math.max(1, height),
    eye: cameraPosition(view, projection),
    forward: basis(view).back.negate(),
    focal: perspectiveDistance(view.size),
  };
}

/** World mm per screen pixel at a point (grows with depth in perspective). */
function perPixelAt(e: Eye, x: number, y: number, z: number): number {
  if (e.camera.projection === 'orthographic') return e.perPixel;
  const depth =
    (x - e.eye.x) * e.forward.x + (y - e.eye.y) * e.forward.y + (z - e.eye.z) * e.forward.z;
  return (e.perPixel * Math.max(depth, 1e-6)) / e.focal;
}

const scratch = { origin: new Vector3(), direction: new Vector3(), ray: new Ray() };

/** Whether a drawn face lies between the camera and the point. */
function hidden(e: Eye, scene: PickScene, x: number, y: number, z: number): boolean {
  if (!scene.occluding) return false;
  const { ray } = scratch;
  let length: number;
  if (e.camera.projection === 'orthographic') {
    ray.direction.copy(e.forward);
    length = orthographicDistance(e.camera.view) * 2;
    ray.origin.set(x, y, z).addScaledVector(ray.direction, -length);
  } else {
    ray.origin.copy(e.eye);
    ray.direction.set(x - e.eye.x, y - e.eye.y, z - e.eye.z);
    length = ray.direction.length();
    if (length < 1e-9) return false;
    ray.direction.divideScalar(length);
  }
  const far = length - OCCLUSION_PX * perPixelAt(e, x, y, z);
  if (far <= 0) return false;
  for (const body of scene.bodies) {
    if (keptHit(indexOf(body.mesh).bvh, ray, far, scene.clip)) return true;
  }
  // A cap on the cut lies between the camera and the point.
  return scene.clip !== undefined && capDepth(scene, ray, far) !== undefined;
}

/**
 * Which of `points` (world mm) a drawn face hides from the camera, with the same slack
 * picking uses (ADR-0126 §6: an annotation behind the part is ghosted). One BVH ray per
 * point: ask after the camera settles, not every frame.
 */
export function occludedPoints(
  scene: PickScene,
  camera: PickCamera,
  points: readonly (readonly [number, number, number])[],
): boolean[] {
  if (camera.width <= 0 || camera.height <= 0) return points.map(() => false);
  const e = eyeFor(camera, [camera.width / 2, camera.height / 2]);
  return points.map(([x, y, z]) => hidden(e, scene, x, y, z));
}

/** Whether the ray meets a face within `far`, ignoring what a section clips away. */
function keptHit(
  bvh: MeshBVH,
  ray: Ray,
  far: number,
  clip: readonly SectionClip[] | undefined,
): boolean {
  if (!clip || clip.length === 0) return bvh.raycastFirst(ray, DoubleSide, 0, far) !== null;
  return bvh
    .raycast(ray, DoubleSide, 0, far)
    .some((hit) => !isClippedAny(clip, hit.point.x, hit.point.y, hit.point.z));
}

/**
 * Where the ray meets the cap of a section within `far`, if it does (P3-09): the ray runs from
 * the clipped side through a plane into a body, so the plane is covered there (the first face
 * behind it is one seen from the inside). With several planes (P4-12) a plane only has a cap
 * where the other planes keep the crossing point, as the drawn cap does. The nearest cap wins.
 * Undefined when nothing is capped along the ray.
 */
function capDepth(scene: PickScene, ray: Ray, far: number): number | undefined {
  const clips = scene.clip;
  if (!clips) return undefined;
  let nearest: number | undefined;
  for (const clip of clips) {
    const n = clip.normal;
    const slope = -(ray.direction.x * n[0] + ray.direction.y * n[1] + ray.direction.z * n[2]);
    const start = clipDistance(clip, ray.origin.x, ray.origin.y, ray.origin.z);
    // Only a ray that starts on the clipped side and heads for the plane crosses it there.
    if (start <= 0 || slope <= 1e-9) continue;
    const t = start / slope;
    if (t >= far || (nearest !== undefined && t >= nearest)) continue;
    const x = ray.origin.x + t * ray.direction.x;
    const y = ray.origin.y + t * ray.direction.y;
    const z = ray.origin.z + t * ray.direction.z;
    // Another plane cuts the crossing away: no cap on this plane there.
    if (clips.some((other) => other !== clip && isClipped(other, x, y, z))) continue;
    for (const body of scene.bodies) {
      const hit = indexOf(body.mesh).bvh.raycastFirst(ray, DoubleSide, t + 1e-7, Infinity);
      if (!hit || hit.faceIndex == null) continue;
      const { normals, indices } = body.mesh;
      const v = 3 * (indices[3 * hit.faceIndex] ?? 0);
      const facing =
        ray.direction.x * (normals[v] ?? 0) +
        ray.direction.y * (normals[v + 1] ?? 0) +
        ray.direction.z * (normals[v + 2] ?? 0);
      // Leaving the solid: the ray was inside it when it crossed the plane.
      if (facing > 0) {
        nearest = t;
        break;
      }
    }
  }
  return nearest;
}

/** How far along `ray` it first meets a drawn body: a face a section keeps, or the cap on its cut. */
function surfaceDepth(scene: PickScene, ray: Ray): number | undefined {
  let depth: number | undefined;
  for (const body of scene.bodies) {
    const { bvh } = indexOf(body.mesh);
    if (!scene.clip || scene.clip.length === 0) {
      const hit = bvh.raycastFirst(ray, DoubleSide, 0, depth ?? Infinity);
      if (hit) depth = hit.distance;
      continue;
    }
    for (const hit of bvh.raycast(ray, DoubleSide, 0, depth ?? Infinity)) {
      if (depth !== undefined && hit.distance >= depth) continue;
      if (!isClippedAny(scene.clip, hit.point.x, hit.point.y, hit.point.z)) depth = hit.distance;
    }
  }
  return capDepth(scene, ray, depth ?? Infinity) ?? depth;
}

const along = (ray: Ray, depth: number): [number, number, number] => [
  ray.origin.x + ray.direction.x * depth,
  ray.origin.y + ray.direction.y * depth,
  ray.origin.z + ray.direction.z * depth,
];

/**
 * Where the pointer's ray first meets a drawn body, world mm: a face that a section keeps, or
 * the cap on its cut. What a zoom closes in on (ADR-0008's amendment of 2026-12-13). Faces
 * count in wireframe too (`occluding` is not asked): the body is there to zoom onto.
 * `undefined` over empty space.
 */
export function surfacePoint(
  scene: PickScene,
  camera: PickCamera,
  at: readonly [number, number],
): [number, number, number] | undefined {
  if (camera.width <= 0 || camera.height <= 0) return undefined;
  const { ray } = eyeFor(camera, at);
  const depth = surfaceDepth(scene, ray);
  return depth === undefined ? undefined : along(ray, depth);
}

const boxScratch = new Box3();

/**
 * What an orbit that starts at `at` turns about, world mm (ADR-0008's amendment of
 * 2026-12-13): the body surface under the pointer; over empty space the surface in the middle
 * of the view (where the view's target shows), or, with nothing there either, the point of
 * that middle line nearest the centre of the bodies' box, so the view turns about what it
 * looks at, at the part's depth, wherever earlier zooms and pans left the target.
 * `undefined` without bodies, or with all of them behind the perspective camera: the caller
 * keeps the target.
 */
export function orbitPivot(
  scene: PickScene,
  camera: PickCamera,
  at: readonly [number, number],
): [number, number, number] | undefined {
  if (camera.width <= 0 || camera.height <= 0 || scene.bodies.length === 0) return undefined;
  const under = surfacePoint(scene, camera, at);
  if (under) return under;
  const middle: [number, number] = [
    ((shiftOf(camera.view) + 1) / 2) * camera.width,
    camera.height / 2,
  ];
  const { ray } = eyeFor(camera, middle);
  const depth = surfaceDepth(scene, ray);
  if (depth !== undefined) return along(ray, depth);
  const box = new Box3();
  for (const body of scene.bodies) box.union(indexOf(body.mesh).bvh.getBoundingBox(boxScratch));
  if (box.isEmpty()) return undefined;
  const centre = box.getCenter(new Vector3());
  const nearest = centre.sub(ray.origin).dot(ray.direction);
  return nearest > 1e-6 ? along(ray, nearest) : undefined;
}

// Pointer picking -----------------------------------------------------------------

interface Near {
  item: SelectionItem;
  px: number;
  depth: number;
  at: [number, number, number];
}

/** Every face the ray passes through: the nearest hit per face. */
function faceHits(e: Eye, scene: PickScene) {
  const out: { body: BodyId; face: number; depth: number }[] = [];
  for (const body of scene.bodies) {
    const { bvh, triangleFace } = indexOf(body.mesh);
    const nearest = new Map<number, number>();
    for (const hit of bvh.raycast(e.ray, DoubleSide)) {
      if (isClippedAny(scene.clip, hit.point.x, hit.point.y, hit.point.z)) continue;
      const face = triangleFace[hit.faceIndex ?? 0] ?? 0;
      const seen = nearest.get(face);
      if (seen === undefined || hit.distance < seen) nearest.set(face, hit.distance);
    }
    for (const [face, depth] of nearest) out.push({ body: body.id, face, depth });
  }
  return out.sort((a, b) => a.depth - b.depth);
}

/**
 * Edges the pointer can't pick (P4-06, ADR-0066 §3): a seam isn't there to
 * pick, and a mesh body's creases are drawn but have no B-rep edge to name.
 */
const UNPICKABLE = EDGE_SEAM | EDGE_MESH;

/** Edges near the pointer: the closest approach of the ray to each edge's polyline. */
function nearEdges(e: Eye, scene: PickScene): Near[] {
  const out: Near[] = [];
  const { origin: o, direction: d } = e.ray;
  for (const body of scene.bodies) {
    const { edgePoints: p, edgeRanges, edgeFlags } = body.mesh;
    for (let edge = 0; edge < edgeRanges.length >> 1; edge++) {
      if (((edgeFlags[edge] ?? 0) & UNPICKABLE) !== 0) continue;
      const first = edgeRanges[2 * edge] ?? 0;
      const count = edgeRanges[2 * edge + 1] ?? 0;
      let best: Near | undefined;
      for (let i = first; i + 1 < first + count; i++) {
        const ax = p[3 * i] ?? 0;
        const ay = p[3 * i + 1] ?? 0;
        const az = p[3 * i + 2] ?? 0;
        const vx = (p[3 * i + 3] ?? 0) - ax;
        const vy = (p[3 * i + 4] ?? 0) - ay;
        const vz = (p[3 * i + 5] ?? 0) - az;
        const wx = o.x - ax;
        const wy = o.y - ay;
        const wz = o.z - az;
        const b = d.x * vx + d.y * vy + d.z * vz;
        const c = vx * vx + vy * vy + vz * vz;
        const dw = d.x * wx + d.y * wy + d.z * wz;
        const vw = vx * wx + vy * wy + vz * wz;
        const denom = c - b * b;
        let u = denom > 1e-12 * Math.max(c, 1) ? (vw - b * dw) / denom : 0;
        u = Math.min(1, Math.max(0, u));
        let s = u * b - dw;
        if (s < 0) {
          s = 0;
          u = c > 0 ? Math.min(1, Math.max(0, vw / c)) : 0;
        }
        const qx = ax + u * vx;
        const qy = ay + u * vy;
        const qz = az + u * vz;
        const dist = Math.hypot(o.x + s * d.x - qx, o.y + s * d.y - qy, o.z + s * d.z - qz);
        const px = dist / perPixelAt(e, qx, qy, qz);
        if (isClippedAny(scene.clip, qx, qy, qz)) continue;
        if (px <= EDGE_PX && (!best || px < best.px)) {
          best = {
            item: topologyItem({ kind: 'edge', body: body.id, index: edge }),
            px,
            depth: s,
            at: [qx, qy, qz],
          };
        }
      }
      if (best) out.push(best);
    }
  }
  return out;
}

/** B-rep vertices near the pointer. */
function nearVertices(e: Eye, scene: PickScene): Near[] {
  const out: Near[] = [];
  const { origin: o, direction: d } = e.ray;
  for (const body of scene.bodies) {
    const v = body.mesh.vertices;
    for (let i = 0; i + 2 < v.length; i += 3) {
      const x = v[i] ?? 0;
      const y = v[i + 1] ?? 0;
      const z = v[i + 2] ?? 0;
      const s = (x - o.x) * d.x + (y - o.y) * d.y + (z - o.z) * d.z;
      if (s < 0 || isClippedAny(scene.clip, x, y, z)) continue;
      const dist = Math.hypot(o.x + s * d.x - x, o.y + s * d.y - y, o.z + s * d.z - z);
      const px = dist / perPixelAt(e, x, y, z);
      if (px <= VERTEX_PX) {
        out.push({
          item: topologyItem({ kind: 'vertex', body: body.id, index: i / 3 }),
          px,
          depth: s,
          at: [x, y, z],
        });
      }
    }
  }
  return out;
}

/** Origin axes near the pointer: the closest approach of the ray to each drawn axis. */
function nearAxes(e: Eye, scene: PickScene): Near[] {
  const out: Near[] = [];
  const { origin: o, direction: d } = e.ray;
  for (const axis of scene.axes ?? []) {
    const [ox, oy, oz] = axis.origin;
    const [ux, uy, uz] = axis.direction;
    // Closest points of the ray o + s·d and the axis p + t·u, t within ±half.
    const wx = o.x - ox;
    const wy = o.y - oy;
    const wz = o.z - oz;
    const b = d.x * ux + d.y * uy + d.z * uz;
    const dw = d.x * wx + d.y * wy + d.z * wz;
    const uw = ux * wx + uy * wy + uz * wz;
    const denom = 1 - b * b;
    let t = denom > 1e-12 ? (uw - b * dw) / denom : uw;
    t = Math.max(-axis.half, Math.min(axis.half, t));
    const qx = ox + t * ux;
    const qy = oy + t * uy;
    const qz = oz + t * uz;
    const s = Math.max(0, (qx - o.x) * d.x + (qy - o.y) * d.y + (qz - o.z) * d.z);
    const dist = Math.hypot(o.x + s * d.x - qx, o.y + s * d.y - qy, o.z + s * d.z - qz);
    const px = dist / perPixelAt(e, qx, qy, qz);
    if (px <= EDGE_PX) {
      out.push({ item: { kind: 'axis', id: axis.id }, px, depth: s, at: [qx, qy, qz] });
    }
  }
  return out;
}

/** Construction points near the pointer, like vertices. */
function nearPoints(e: Eye, scene: PickScene): Near[] {
  const out: Near[] = [];
  const { origin: o, direction: d } = e.ray;
  for (const point of scene.points ?? []) {
    const [x, y, z] = point.at;
    const s = (x - o.x) * d.x + (y - o.y) * d.y + (z - o.z) * d.z;
    if (s < 0) continue;
    const dist = Math.hypot(o.x + s * d.x - x, o.y + s * d.y - y, o.z + s * d.z - z);
    const px = dist / perPixelAt(e, x, y, z);
    if (px <= VERTEX_PX)
      out.push({ item: { kind: 'point', id: point.id }, px, depth: s, at: [x, y, z] });
  }
  return out;
}

/** Construction planes under the pointer: where the ray meets each drawn square. */
function planeHits(e: Eye, scene: PickScene): { item: SelectionItem; depth: number }[] {
  const out: { item: SelectionItem; depth: number }[] = [];
  const ray = { origin: e.ray.origin, direction: e.ray.direction };
  for (const plane of scene.planes ?? []) {
    const hit = rayPlane(ray, plane.frame.origin, plane.frame.normal);
    if (!hit) continue;
    const u =
      (hit.x - plane.anchor[0]) * plane.frame.x[0] +
      (hit.y - plane.anchor[1]) * plane.frame.x[1] +
      (hit.z - plane.anchor[2]) * plane.frame.x[2];
    const v =
      (hit.x - plane.anchor[0]) * plane.frame.y[0] +
      (hit.y - plane.anchor[1]) * plane.frame.y[1] +
      (hit.z - plane.anchor[2]) * plane.frame.y[2];
    if (Math.abs(u) > plane.half || Math.abs(v) > plane.half) continue;
    out.push({ item: { kind: 'plane', id: plane.id }, depth: hit.distanceTo(e.ray.origin) });
  }
  return out.sort((a, b) => a.depth - b.depth);
}

/**
 * Whether a sketch entity may be picked with this filter: curves through
 * `sketches` (construction ones through `construction`), points only while
 * a dialog's field asks for them (`sketchPoints`, P3-04).
 */
function acceptsEntity(filter: SelectionFilter) {
  return (entity: SketchEntity) =>
    entity.type === 'point'
      ? filter.sketchPoints
      : filter.sketches && (!entity.construction || filter.construction);
}

/** Sketch curves and profiles where the ray meets each sketch's plane. */
function sketchHits(e: Eye, scene: PickScene, filter: SelectionFilter) {
  const curves: Near[] = [];
  const profiles: Near[] = [];
  /** The whole texts under the pointer, one pick each however many letters (P4-03). */
  const texts: Near[] = [];
  const taken = new Set<string>();
  const linesOf = scene.curves ?? curveLinesOf;
  for (const sketch of scene.sketches) {
    const hit = rayPlane(
      { origin: e.ray.origin, direction: e.ray.direction },
      sketch.frame.origin,
      sketch.frame.normal,
    );
    if (!hit) continue;
    const depth = hit.distanceTo(e.ray.origin);
    const at: [number, number, number] = [hit.x, hit.y, hit.z];
    const point = worldToSketch(sketch.frame, at);
    const perPixel = perPixelAt(e, ...at);
    if (filter.sketches || filter.sketchPoints) {
      const reach = (filter.sketchPoints ? VERTEX_PX : EDGE_PX) * perPixel;
      const id = nearestEntity(sketch.data, point, reach, acceptsEntity(filter), linesOf);
      if (id) {
        const px = curveDistance(sketch.data, id, point, linesOf) / perPixel;
        curves.push({
          item: { kind: 'sketchEntity', id: sketchEntityRefId(sketch.id, id) },
          px,
          depth,
          at,
        });
      }
    }
    const found = filter.profiles && sketch.regions ? regionAt(sketch.regions, point) : undefined;
    if (sketch.regions && found !== undefined) {
      const profile = {
        id: sketch.regions.ids[found] as string,
        text: sketch.regions.texts[found] as SketchEntityId | '',
      };
      profiles.push({
        item: { kind: 'profile', id: profileRefId(sketch.id, profile.id) },
        px: 0,
        depth,
        at,
      });
      // Ink belongs to a text (P4-03, ADR-0058 §5): a click takes the whole
      // text, and "Select other…" still offers the single letter.
      if (profile.text && !taken.has(profile.text)) {
        taken.add(profile.text);
        texts.push({
          item: { kind: 'sketchEntity', id: sketchEntityRefId(sketch.id, profile.text) },
          px: 0,
          depth,
          at,
        });
      }
    }
  }
  return { curves, profiles, texts };
}

/**
 * `pickEntity` (`@extrudo/sketch/inference`) on polylines from `linesOf`: the
 * nearest accepted point within `tolerance`, else the nearest accepted curve,
 * with its arithmetic and its order, so it picks the same entity. A curve whose
 * box lies further than `tolerance` is skipped without measuring (ADR-0156).
 */
export function nearestEntity(
  data: SketchData,
  cursor: Vec2,
  tolerance: number,
  accept: (entity: SketchEntity) => boolean,
  linesOf: CurveLinesOf,
): SketchEntityId | undefined {
  let point: { id: SketchEntityId; d: number } | undefined;
  let curve: { id: SketchEntityId; d: number } | undefined;
  const [x, y] = cursor;
  for (const key in data.entities) {
    const id = key as SketchEntityId;
    const entity = data.entities[id] as SketchEntity;
    if (!accept(entity)) continue;
    if (entity.type === 'point') {
      const d = Math.hypot(x - entity.x, y - entity.y);
      if (d <= tolerance && (!point || d < point.d)) point = { id, d };
      continue;
    }
    const { lines, box } = linesOf(data, entity, id);
    if (lines.length === 0 || !boxWithin(box, x, y, tolerance)) continue;
    let d = Infinity;
    for (const line of lines) d = Math.min(d, flatPolylineDistance(line, x, y));
    if (d <= tolerance && (!curve || d < curve.d)) curve = { id, d };
  }
  return (point ?? curve)?.id;
}

/** How far `p` is from a sketch entity: the nearest of its polylines (P4-03 gives a text many). */
function curveDistance(
  data: SketchData,
  id: SketchEntityId,
  p: Vec2,
  linesOf: CurveLinesOf,
): number {
  const entity = data.entities[id];
  if (!entity) return 0;
  if (entity.type === 'point') return Math.hypot(p[0] - entity.x, p[1] - entity.y);
  const { lines } = linesOf(data, entity, id);
  if (lines.length === 0) return 0;
  let best = Infinity;
  for (const line of lines) {
    for (let i = 2; i + 1 < line.length; i += 2) {
      const ax = line[i - 2] as number;
      const ay = line[i - 1] as number;
      const bx = line[i] as number;
      const by = line[i + 1] as number;
      const vx = bx - ax;
      const vy = by - ay;
      const len2 = vx * vx + vy * vy;
      const t =
        len2 === 0 ? 0 : Math.min(1, Math.max(0, ((p[0] - ax) * vx + (p[1] - ay) * vy) / len2));
      best = Math.min(best, Math.hypot(p[0] - ax - t * vx, p[1] - ay - t * vy));
    }
  }
  return best;
}

/**
 * Everything under the pointer at `at` (view px) that the filter allows,
 * in "Select other…" order: vertices, edges and sketch curves near the
 * pointer (nearest first, visible before hidden), then profiles and faces
 * front to back (a profile before a face it lies on), then origin axes
 * near the pointer (they run through the model, so a face or profile under
 * the pointer wins; P2-07), then bodies front to back. At most
 * `STACK_LIMIT` items.
 */
export function pickStack(
  scene: PickScene,
  camera: PickCamera,
  at: readonly [number, number],
  filter: SelectionFilter,
): PickHit[] {
  if (camera.width <= 0 || camera.height <= 0) return [];
  const e = eyeFor(camera, at);
  const faces = faceHits(e, scene);
  // A cap on the cut hides what lies behind it, as a face does.
  const cap = scene.occluding ? capDepth(scene, e.ray, Infinity) : undefined;
  const nearest = faces[0]?.depth;
  const front =
    scene.occluding && (nearest !== undefined || cap !== undefined)
      ? Math.min(nearest ?? Infinity, cap ?? Infinity)
      : undefined;
  const slack = (depth: number) => {
    const p = e.ray.at(depth, new Vector3());
    return OCCLUSION_PX * perPixelAt(e, p.x, p.y, p.z);
  };
  const behind = (depth: number) => front !== undefined && depth > front + slack(front);

  const near = (items: Near[]): PickHit[] =>
    items
      .map((n) => ({
        item: n.item,
        depth: n.depth,
        px: n.px,
        occluded: hidden(e, scene, ...n.at),
      }))
      .sort((a, b) => Number(a.occluded) - Number(b.occluded) || a.px - b.px || a.depth - b.depth);

  const small: PickHit[] = [
    ...(filter.vertices ? near(nearVertices(e, scene)) : []),
    ...(filter.edges ? near(nearEdges(e, scene)) : []),
    // Construction points are picked like vertices (P3-05).
    ...(filter.construction ? near(nearPoints(e, scene)) : []),
  ];
  const sketches = sketchHits(e, scene, filter);
  small.push(...near(sketches.curves));
  // Origin axes run through the model: they come after profiles and faces (P2-07).
  const axes = filter.construction ? near(nearAxes(e, scene)) : [];
  // Construction planes: only where nothing but empty space or a body lies in front (P3-05).
  const planes: PickHit[] = filter.construction
    ? planeHits(e, scene).map((p) => ({ ...p, px: 0, occluded: behind(p.depth) }))
    : [];

  const areas: (PickHit & { rank: number })[] = [];
  // A whole text comes before the letter under the pointer (P4-03): it is what a
  // click takes, the letter region is what "Select other…" offers.
  for (const p of sketches.texts) {
    areas.push({ item: p.item, depth: p.depth, px: 0, occluded: behind(p.depth), rank: -1 });
  }
  for (const p of sketches.profiles) {
    areas.push({ item: p.item, depth: p.depth, px: 0, occluded: behind(p.depth), rank: 0 });
  }
  if (filter.faces) {
    for (const f of faces) {
      const item = topologyItem({ kind: 'face', body: f.body, index: f.face });
      areas.push({ item, depth: f.depth, px: 0, occluded: behind(f.depth), rank: 1 });
    }
  }
  // Coplanar (within the slack): the profile, drawn over the face, comes first.
  areas.sort((a, b) =>
    Math.abs(a.depth - b.depth) <= slack(Math.min(a.depth, b.depth))
      ? a.rank - b.rank
      : a.depth - b.depth,
  );

  const bodies: PickHit[] = [];
  if (filter.bodies) {
    const seen = new Set<BodyId>();
    for (const f of faces) {
      if (seen.has(f.body)) continue;
      seen.add(f.body);
      bodies.push({
        item: topologyItem({ kind: 'body', body: f.body, index: 0 }),
        depth: f.depth,
        px: 0,
        occluded: behind(f.depth),
      });
    }
  }

  // Visible small items first; hidden ones after the areas and bodies.
  const stack = [
    ...small.filter((h) => !h.occluded),
    ...areas.map(({ rank: _, ...hit }) => hit),
    ...axes.filter((h) => !h.occluded),
    ...planes.filter((h) => !h.occluded),
    ...bodies,
    ...small.filter((h) => h.occluded),
    ...axes.filter((h) => h.occluded),
    ...planes.filter((h) => h.occluded),
  ];
  return stack.slice(0, STACK_LIMIT);
}

/**
 * What a click at `at` takes (FR-VP-05): a vertex within `VERTEX_PX`, else
 * an edge or sketch curve within `EDGE_PX` (nearest first), else the front
 * profile or face, else the front body (when faces are filtered out).
 * Hidden items never; `undefined` over empty space.
 */
export function pickTop(
  scene: PickScene,
  camera: PickCamera,
  at: readonly [number, number],
  filter: SelectionFilter,
): SelectionItem | undefined {
  return pickStack(scene, camera, at, filter).find((h) => !h.occluded)?.item;
}

// Box selection -------------------------------------------------------------------

export type BoxMode = 'window' | 'crossing';

interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Projects world points to view pixels; `undefined` behind a perspective camera. */
function projector(camera: PickCamera) {
  const { view, projection, width, height } = camera;
  const { right, up, back } = basis(view);
  const half = view.size / 2;
  const aspect = width / height;
  const eye = cameraPosition(view, projection);
  const focal = perspectiveDistance(view.size);
  const [tx, ty, tz] = view.target;
  const shift = shiftOf(view);
  return (x: number, y: number, z: number): [number, number] | undefined => {
    let nx: number;
    let ny: number;
    if (projection === 'orthographic') {
      const rx = x - tx;
      const ry = y - ty;
      const rz = z - tz;
      nx = (rx * right.x + ry * right.y + rz * right.z) / (half * aspect);
      ny = (rx * up.x + ry * up.y + rz * up.z) / half;
    } else {
      const rx = x - eye.x;
      const ry = y - eye.y;
      const rz = z - eye.z;
      const depth = -(rx * back.x + ry * back.y + rz * back.z);
      if (depth <= 1e-9) return undefined;
      const scale = (depth * half) / focal;
      nx = (rx * right.x + ry * right.y + rz * right.z) / (scale * aspect);
      ny = (rx * up.x + ry * up.y + rz * up.z) / scale;
    }
    return [((nx + shift + 1) / 2) * width, ((1 - ny) / 2) * height];
  };
}

/** Where a world point shows in the view, in px; `undefined` behind a perspective camera. */
export function projectPoint(
  camera: PickCamera,
  [x, y, z]: readonly [number, number, number],
): [number, number] | undefined {
  return projector(camera)(x, y, z);
}

const inside = (r: Rect, p: readonly [number, number]) =>
  p[0] >= r.x0 && p[0] <= r.x1 && p[1] >= r.y0 && p[1] <= r.y1;

/** Whether the segment a–b meets the rectangle (Liang–Barsky clipping). */
export function segmentMeetsRect(
  a: readonly [number, number],
  b: readonly [number, number],
  r: Rect,
): boolean {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  let t0 = 0;
  let t1 = 1;
  const clip = (p: number, q: number) => {
    if (p === 0) return q >= 0;
    const t = q / p;
    if (p < 0) {
      if (t > t1) return false;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return false;
      if (t < t1) t1 = t;
    }
    return true;
  };
  return (
    clip(-dx, a[0] - r.x0) &&
    clip(dx, r.x1 - a[0]) &&
    clip(-dy, a[1] - r.y0) &&
    clip(dy, r.y1 - a[1])
  );
}

/** Twice the signed area of a triangle of view points; exactly 0 when it has none on screen. */
function doubleArea(
  a: readonly [number, number],
  b: readonly [number, number],
  c: readonly [number, number],
): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function insideTriangle(
  p: readonly [number, number],
  a: readonly [number, number],
  b: readonly [number, number],
  c: readonly [number, number],
): boolean {
  const cross = (u: readonly [number, number], v: readonly [number, number]) =>
    (v[0] - u[0]) * (p[1] - u[1]) - (v[1] - u[1]) * (p[0] - u[0]);
  const d1 = cross(a, b);
  const d2 = cross(b, c);
  const d3 = cross(c, a);
  const neg = d1 < 0 || d2 < 0 || d3 < 0;
  const pos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(neg && pos);
}

/** Whether a polygon (closed or not) of view points lies wholly inside, or meets, the box. */
function polylineIn(points: readonly ([number, number] | undefined)[], r: Rect, mode: BoxMode) {
  if (points.length === 0) return false;
  if (mode === 'window') return points.every((p) => p !== undefined && inside(r, p));
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p && inside(r, p)) return true;
    const q = points[i + 1];
    if (p && q && segmentMeetsRect(p, q, r)) return true;
  }
  return false;
}

/** Projected mesh nodes of a body, two numbers per node (NaN behind the camera). */
function projectNodes(mesh: BodyMesh, project: ReturnType<typeof projector>) {
  const n = mesh.positions.length / 3;
  const out = new Float64Array(2 * n);
  const p = mesh.positions;
  for (let i = 0; i < n; i++) {
    const s = project(p[3 * i] ?? 0, p[3 * i + 1] ?? 0, p[3 * i + 2] ?? 0);
    out[2 * i] = s ? s[0] : Number.NaN;
    out[2 * i + 1] = s ? s[1] : Number.NaN;
  }
  return out;
}

/** Whether every node of a face is on the side a section clips away: nothing of it is drawn. */
function faceClipped(mesh: BodyMesh, face: number, clip: readonly SectionClip[]): boolean {
  const first = mesh.faceRanges[2 * face] ?? 0;
  const count = mesh.faceRanges[2 * face + 1] ?? 0;
  const p = mesh.positions;
  for (let t = first; t < first + count; t++) {
    for (let k = 0; k < 3; k++) {
      const i = 3 * (mesh.indices[3 * t + k] ?? 0);
      if (!isClippedAny(clip, p[i] ?? 0, p[i + 1] ?? 0, p[i + 2] ?? 0)) return false;
    }
  }
  return true;
}

/** Whether every point of an edge (`count` points from `first`) is on the clipped side. */
function edgeClipped(
  mesh: BodyMesh,
  first: number,
  count: number,
  clip: readonly SectionClip[],
): boolean {
  const p = mesh.edgePoints;
  for (let k = first; k < first + count; k++) {
    if (!isClippedAny(clip, p[3 * k] ?? 0, p[3 * k + 1] ?? 0, p[3 * k + 2] ?? 0)) return false;
  }
  return count > 0;
}

/** Whether a face (its triangles) lies wholly inside the box (window) or meets it (crossing). */
function faceIn(mesh: BodyMesh, nodes: Float64Array, face: number, r: Rect, mode: BoxMode) {
  const first = mesh.faceRanges[2 * face] ?? 0;
  const count = mesh.faceRanges[2 * face + 1] ?? 0;
  if (count === 0) return false;
  const center: [number, number] = [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2];
  const at = (node: number): [number, number] | undefined => {
    const x = nodes[2 * node] ?? Number.NaN;
    return Number.isNaN(x) ? undefined : [x, nodes[2 * node + 1] ?? 0];
  };
  for (let t = first; t < first + count; t++) {
    const tri = [0, 1, 2].map((k) => at(mesh.indices[3 * t + k] ?? 0));
    if (mode === 'window') {
      if (!tri.every((p) => p !== undefined && inside(r, p))) return false;
      continue;
    }
    const [a, b, c] = tri;
    if (!a || !b || !c) continue;
    if (
      inside(r, a) ||
      segmentMeetsRect(a, b, r) ||
      segmentMeetsRect(b, c, r) ||
      segmentMeetsRect(c, a, r) ||
      // A box wholly inside the triangle. Not for a triangle of no area on screen (seen
      // edge-on, or all three nodes on one point): every point on its line passes the test,
      // so a box far along that line took it (ADR-0026's amendment of 2026-11-24); the
      // segment tests above take it where the box meets it.
      (doubleArea(a, b, c) !== 0 && insideTriangle(center, a, b, c))
    ) {
      return true;
    }
  }
  return mode === 'window';
}

// Box culling (ADR-0026's amendment "a box culls what it cannot meet") --------------

/**
 * World boxes of a mesh, min xyz then max xyz: its faces' together, each face's (the nodes its
 * triangles use) and its edges' points. A box test rejects what lies wholly outside the box on
 * screen before the exact test, which still decides everything else.
 */
interface CullBoxes {
  nodes: Float64Array;
  faces: Float64Array;
  edges: Float64Array;
}

const cullBoxes = new WeakMap<BodyMesh, CullBoxes>();

/** An empty box (`Infinity` mins, `-Infinity` maxes) at `o`. */
function emptyBox(out: Float64Array, o: number) {
  out[o] = out[o + 1] = out[o + 2] = Infinity;
  out[o + 3] = out[o + 4] = out[o + 5] = -Infinity;
}

/** Grows the box at `o` by the point at `i` of `p` (xyz); a NaN makes the box NaN (no cull). */
function grow(out: Float64Array, o: number, p: ArrayLike<number>, i: number) {
  for (let k = 0; k < 3; k++) {
    const v = p[i + k] ?? 0;
    out[o + k] = Math.min(out[o + k] as number, v);
    out[o + 3 + k] = Math.max(out[o + 3 + k] as number, v);
  }
}

function cullBoxesOf(mesh: BodyMesh): CullBoxes {
  let boxes = cullBoxes.get(mesh);
  if (boxes) return boxes;
  // Each box holds exactly the points the exact test reads (a missing number read as 0).
  const { positions: p, indices, faceRanges, edgePoints: e, edgeRanges } = mesh;
  const nodes = new Float64Array(6);
  emptyBox(nodes, 0);
  const count = faceRanges.length >> 1;
  const faces = new Float64Array(6 * count);
  for (let f = 0; f < count; f++) {
    const o = 6 * f;
    emptyBox(faces, o);
    const first = 3 * (faceRanges[2 * f] ?? 0);
    const end = first + 3 * (faceRanges[2 * f + 1] ?? 0);
    for (let t = first; t < end; t++) grow(faces, o, p, 3 * (indices[t] ?? 0));
    if (end > first) {
      grow(nodes, 0, faces, o);
      grow(nodes, 0, faces, o + 3);
    }
  }
  const edges = new Float64Array(6);
  emptyBox(edges, 0);
  for (let i = 0; i < edgeRanges.length >> 1; i++) {
    const first = edgeRanges[2 * i] ?? 0;
    const n = edgeRanges[2 * i + 1] ?? 0;
    for (let k = first; k < first + n; k++) grow(edges, 0, e, 3 * k);
  }
  boxes = { nodes, faces, edges };
  cullBoxes.set(mesh, boxes);
  return boxes;
}

/**
 * Whether a world box lies wholly outside the box `r` on screen, so that nothing in it can be
 * inside or meet `r`. Its eight corners are projected: the projection is affine (orthographic)
 * or projective with every corner in front of the eye (perspective), so everything in the box
 * shows within the corners' screen box. Never true for a box with a corner behind or at the eye,
 * a corner too far out to compare (1e7 px), an empty box or a non-finite one; the corners' screen
 * box is widened by a millionth of its size against rounding.
 */
function missesOnScreen(
  box: Float64Array,
  o: number,
  project: ReturnType<typeof projector>,
  r: Rect,
): boolean {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let c = 0; c < 8; c++) {
    const s = project(
      box[o + (c & 1 ? 3 : 0)] as number,
      box[o + 1 + (c & 2 ? 3 : 0)] as number,
      box[o + 2 + (c & 4 ? 3 : 0)] as number,
    );
    if (!s || !(Math.abs(s[0]) < 1e7) || !(Math.abs(s[1]) < 1e7)) return false;
    x0 = Math.min(x0, s[0]);
    y0 = Math.min(y0, s[1]);
    x1 = Math.max(x1, s[0]);
    y1 = Math.max(y1, s[1]);
  }
  const m = 1e-6 * (1 + Math.max(Math.abs(x0), Math.abs(x1), Math.abs(y0), Math.abs(y1)));
  return x1 + m < r.x0 || x0 - m > r.x1 || y1 + m < r.y0 || y0 - m > r.y1;
}

/** The kinds a box tries, in order: it takes the first kind it finds anything of. */
export const BOX_ORDER: readonly FilterKind[] = [
  'bodies',
  'faces',
  'edges',
  'vertices',
  'profiles',
  'sketches',
  'construction',
];

/**
 * Box selection in model mode (UI spec §3.2): the box from `from` to `to`
 * (view px) is a **window** when dragged left to right (what lies wholly
 * inside) and **crossing** right to left (what it touches). It takes one
 * kind, the first in `BOX_ORDER` that the filter allows and the box finds
 * anything of, so a box around a part selects the part, and with bodies
 * filtered out, its faces. The box sees through faces, as in sketch mode.
 */
export function pickBox(
  scene: PickScene,
  camera: PickCamera,
  from: readonly [number, number],
  to: readonly [number, number],
  filter: SelectionFilter,
): SelectionItem[] {
  return pickBoxWith(scene, camera, from, to, filter, true);
}

/**
 * `pickBox`, with (`cull`) or without the box culling; the tests compare the two. Culling
 * rejects a body, a face or a body's edges only when its world box shows wholly outside the box
 * on screen (`missesOnScreen`); the exact test decides everything it doesn't reject.
 */
export function pickBoxWith(
  scene: PickScene,
  camera: PickCamera,
  from: readonly [number, number],
  to: readonly [number, number],
  filter: SelectionFilter,
  cull: boolean,
): SelectionItem[] {
  if (camera.width <= 0 || camera.height <= 0) return [];
  const mode: BoxMode = to[0] >= from[0] ? 'window' : 'crossing';
  const r: Rect = {
    x0: Math.min(from[0], to[0]),
    y0: Math.min(from[1], to[1]),
    x1: Math.max(from[0], to[0]),
    y1: Math.max(from[1], to[1]),
  };
  const project = projector(camera);
  const nodes = new Map<BodyMesh, Float64Array>();
  const nodesOf = (mesh: BodyMesh) => {
    let n = nodes.get(mesh);
    if (!n) {
      n = projectNodes(mesh, project);
      nodes.set(mesh, n);
    }
    return n;
  };
  const faceCount = (mesh: BodyMesh) => mesh.faceRanges.length >> 1;
  // Whether a body's nodes, one of its faces or its edges show wholly outside the box.
  const bodyMisses = (mesh: BodyMesh) =>
    cull && missesOnScreen(cullBoxesOf(mesh).nodes, 0, project, r);
  const faceMisses = (mesh: BodyMesh, f: number) =>
    cull && missesOnScreen(cullBoxesOf(mesh).faces, 6 * f, project, r);
  const edgesMiss = (mesh: BodyMesh) =>
    cull && missesOnScreen(cullBoxesOf(mesh).edges, 0, project, r);

  const kinds: Record<string, () => SelectionItem[]> = {
    bodies: () =>
      scene.bodies
        .filter(({ mesh }) => {
          const n = faceCount(mesh);
          if (n === 0 || bodyMisses(mesh)) return false;
          const faces = Array.from({ length: n }, (_, f) => f);
          // A face that shows outside the box is in neither a window nor a crossing box.
          const faceIsIn = (f: number) =>
            !faceMisses(mesh, f) && faceIn(mesh, nodesOf(mesh), f, r, mode);
          return mode === 'window' ? faces.every(faceIsIn) : faces.some(faceIsIn);
        })
        .map(({ id }) => topologyItem({ kind: 'body', body: id, index: 0 })),
    faces: () =>
      scene.bodies.flatMap(({ id, mesh }) =>
        Array.from({ length: bodyMisses(mesh) ? 0 : faceCount(mesh) }, (_, f) => f)
          .filter((f) => !faceMisses(mesh, f))
          .filter((f) => !scene.clip || !faceClipped(mesh, f, scene.clip))
          .filter((f) => faceIn(mesh, nodesOf(mesh), f, r, mode))
          .map((f) => topologyItem({ kind: 'face', body: id, index: f })),
      ),
    edges: () =>
      scene.bodies.flatMap(({ id, mesh }) => {
        const out: SelectionItem[] = [];
        if (edgesMiss(mesh)) return out;
        const { edgePoints: p, edgeRanges, edgeFlags } = mesh;
        for (let e = 0; e < edgeRanges.length >> 1; e++) {
          if (((edgeFlags[e] ?? 0) & UNPICKABLE) !== 0) continue;
          const first = edgeRanges[2 * e] ?? 0;
          const count = edgeRanges[2 * e + 1] ?? 0;
          if (scene.clip && edgeClipped(mesh, first, count, scene.clip)) continue;
          const points = Array.from({ length: count }, (_, k) =>
            project(
              p[3 * (first + k)] ?? 0,
              p[3 * (first + k) + 1] ?? 0,
              p[3 * (first + k) + 2] ?? 0,
            ),
          );
          if (polylineIn(points, r, mode)) {
            out.push(topologyItem({ kind: 'edge', body: id, index: e }));
          }
        }
        return out;
      }),
    vertices: () =>
      scene.bodies.flatMap(({ id, mesh }) => {
        const out: SelectionItem[] = [];
        const v = mesh.vertices;
        for (let i = 0; i + 2 < v.length; i += 3) {
          if (isClippedAny(scene.clip, v[i] ?? 0, v[i + 1] ?? 0, v[i + 2] ?? 0)) continue;
          const s = project(v[i] ?? 0, v[i + 1] ?? 0, v[i + 2] ?? 0);
          if (s && inside(r, s)) out.push(topologyItem({ kind: 'vertex', body: id, index: i / 3 }));
        }
        return out;
      }),
    profiles: () => {
      const out: SelectionItem[] = [];
      const texts = new Set<string>();
      for (const sketch of scene.sketches) {
        const regions = sketch.regions;
        for (let i = 0; regions && i < regions.ids.length; i++) {
          const profile = {
            id: regions.ids[i] as string,
            text: regions.texts[i] as SketchEntityId | '',
          };
          const outline = regionOutline(regions, i).map((q) =>
            project(...sketchToWorld(sketch.frame, q)),
          );
          if (!polylineIn([...outline, outline[0]], r, mode)) continue;
          // Ink of a text (P4-03): the box takes the whole text, once.
          if (profile.text && !texts.has(profile.text)) {
            texts.add(profile.text);
            out.push({ kind: 'sketchEntity', id: sketchEntityRefId(sketch.id, profile.text) });
          }
          out.push({ kind: 'profile', id: profileRefId(sketch.id, profile.id) });
        }
      }
      return out;
    },
    sketches: () =>
      scene.sketches.flatMap((sketch) => {
        const accept = acceptsEntity(filter);
        const linesOf = scene.curves ?? curveLinesOf;
        const out: SelectionItem[] = [];
        for (const [key, entity] of Object.entries(sketch.data.entities)) {
          // A point has no lines: it never was hit here (and the cache keeps nothing for it).
          if (entity.type === 'point' || !accept(entity)) continue;
          const entityId = key as SketchEntityId;
          // A text (P4-03) is taken whole: any of its glyph curves in the box takes it.
          const hit = linesOf(sketch.data, entity, entityId).lines.some((line) => {
            const projected: ReturnType<typeof project>[] = [];
            for (let i = 0; i + 1 < line.length; i += 2) {
              projected.push(
                project(...sketchToWorld(sketch.frame, [line[i] as number, line[i + 1] as number])),
              );
            }
            return polylineIn(projected, r, mode);
          });
          if (hit) out.push({ kind: 'sketchEntity', id: sketchEntityRefId(sketch.id, entityId) });
        }
        return out;
      }),
    construction: () => {
      const out: SelectionItem[] = [];
      const world = (o: readonly [number, number, number], x: number, y: number, z: number) =>
        project(o[0] + x, o[1] + y, o[2] + z);
      // A plane: its drawn square, as a closed outline.
      for (const plane of scene.planes ?? []) {
        const { frame, anchor, half } = plane;
        const corner = (u: number, v: number) =>
          world(
            anchor,
            frame.x[0] * u + frame.y[0] * v,
            frame.x[1] * u + frame.y[1] * v,
            frame.x[2] * u + frame.y[2] * v,
          );
        const square = [
          corner(-half, -half),
          corner(half, -half),
          corner(half, half),
          corner(-half, half),
        ];
        if (polylineIn([...square, square[0]], r, mode)) {
          out.push({ kind: 'plane', id: plane.id });
        }
      }
      // An axis: its drawn line. Origin axes are picked by a click, never by a
      // box (they are long and would swallow every crossing box), so skip them
      // (P4-12 review L10).
      for (const axis of scene.axes ?? []) {
        if (axis.id.startsWith('origin:')) continue;
        const end = (k: number) =>
          project(
            axis.origin[0] + k * axis.half * axis.direction[0],
            axis.origin[1] + k * axis.half * axis.direction[1],
            axis.origin[2] + k * axis.half * axis.direction[2],
          );
        if (polylineIn([end(-1), end(1)], r, mode)) out.push({ kind: 'axis', id: axis.id });
      }
      // A point: its dot.
      for (const point of scene.points ?? []) {
        const s = project(...point.at);
        if (s && inside(r, s)) out.push({ kind: 'point', id: point.id });
      }
      return out;
    },
  };
  for (const kind of BOX_ORDER) {
    if (!filter[kind]) continue;
    const items = kinds[kind]?.() ?? [];
    if (items.length > 0) return items;
  }
  return [];
}
