import type { BlamedEdge, BodyId } from '@extrudo/core';
import { KernelError, type ShapeHandle } from '../kernel';
import type { ShapeDescription } from '../naming/description';
import type { EvalContext } from '../recompute/types';

/**
 * Edges of a body a feature read, by persistent name (ADR-0171's slice 2
 * amendment): what `FeatureStatus.edges` lists for a failed or shortened
 * fillet or chamfer. Each edge's name and the names of its faces come from
 * the body's naming table (`ctx.names`), its midpoint from the body's
 * description. Indices once each, in the order given; one the table doesn't
 * have is left out, and none at all when the body can't be described (the
 * feature's own message must still stand).
 */
export function blamedEdges(
  ctx: Pick<EvalContext, 'names' | 'describe'>,
  body: BodyId,
  shape: ShapeHandle,
  indices: readonly number[],
): BlamedEdge[] {
  if (indices.length === 0) return [];
  const names = ctx.names(body);
  let edges: ShapeDescription['edges'];
  try {
    edges = ctx.describe(shape).edges;
  } catch (error) {
    if (error instanceof KernelError) return [];
    throw error;
  }
  const out: BlamedEdge[] = [];
  for (const index of new Set(indices)) {
    const name = names.edges[index];
    const edge = edges[index];
    if (name === undefined || !edge) continue;
    const faces = edge.faces.flatMap((f) => names.faces[f] ?? []);
    const [x, y, z] = edge.midpoint;
    out.push({ body, name, faces, at: [x, y, z] });
  }
  return out;
}

/**
 * `error` with the edges it blames attached (`KernelError.edges`), when there
 * are any: the engine copies them into the feature's status.
 */
export function withEdges<E extends { edges?: BlamedEdge[] }>(
  error: E,
  edges: readonly BlamedEdge[],
): E {
  if (edges.length > 0) error.edges = [...edges];
  return error;
}
