/**
 * One sketch solved for an agent tool and nothing stored (ADR-0171 slice 3): what
 * `AgentHost.solveSketch` answers, from whichever solver the host has (the sketch
 * tools' in the app, the test host's own). Pure: the solver comes in as an argument,
 * so this file never loads planegcs.
 */
import {
  type ExtrudoDocument,
  evaluateParameters,
  type FeatureId,
  readSketch,
  type SketchData,
} from '@extrudo/core';
import type { SketchSolver } from '@extrudo/sketch';
import { dimensionValues, sketchStatus } from '@extrudo/sketch/inference';
import type { AgentSketchSolve } from './host';

/** Solves `data` (default: the stored sketch `feature`) with `doc`'s dimension values. */
export function solveSketchWith(
  solver: Pick<SketchSolver, 'solve'>,
  doc: ExtrudoDocument,
  feature: FeatureId,
  data?: SketchData,
): AgentSketchSolve | undefined {
  const found = doc.features.find((f) => f.id === feature);
  const view = found && readSketch(found);
  if (!view) return undefined;
  const sketch = data ?? view.data;
  const values = dimensionValues(sketch, evaluateParameters(doc), feature);
  const result = solver.solve(sketch, values);
  return {
    ok: result.ok,
    points: Object.fromEntries(
      Object.entries(result.solution.points).map(([id, { x, y }]) => [id, { x, y }]),
    ),
    radii: { ...result.solution.radii },
    status: sketchStatus(sketch, result, values),
  };
}
