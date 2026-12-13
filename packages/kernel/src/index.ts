/**
 * @extrudo/kernel: the OCCT geometry kernel (architecture §5, ADR-0001).
 *
 * This entry is safe to import on the UI thread: it doesn't load OCCT. The
 * kernel itself runs in a worker (spawnBrowserKernel) or, in Node, through
 * `@extrudo/kernel/node`.
 */

// First: Symbol.dispose for engines without it, before any disposer is defined.
import '@extrudo/core/polyfills';

/** An OpenSCAD file's customizer variables (P5-04, ADR-0071): the Import dialog's rows. */
export type { ScadParameter, ScadParametersResult } from '@extrudo/openscad';
export { connectKernelWorker, spawnBrowserKernel, spawnDebugKernel } from './browser';
export {
  KernelClient,
  type KernelClientOptions,
  type KernelConnection,
  type KernelStatus,
  type SpawnKernel,
} from './client';
export type { ExtrudeOutputData } from './features/extrude';
export { MAX_HOLES } from './features/hole';
export {
  isMeshToSolidReport,
  kernelMeshToSolid,
  type MeshToSolidFeatureReport,
} from './features/mesh-to-solid';
export type { SmoothFaces } from './features/offset-face';
export type { OperationReport } from './features/operation';
export type { PrimitiveOutputData } from './features/primitives';
export type { RevolveOutputData } from './features/revolve';
export {
  findSimplifyGroups,
  isSimplifyReport,
  type SimplifyFeatureReport,
} from './features/simplify-for-print';
export type { SketchOutputData, SketchProfileInfo } from './features/sketch';
export { MAX_TURNS } from './features/thread';
export {
  decodeHistory,
  type HistoryRecord,
  type HistoryRelation,
  SUB_SHAPE_KINDS,
  type SubShapeKind,
  type SubShapeRef,
} from './history';
export {
  type ImportRebuild,
  type ImportRebuilder,
  type ImportSubShape,
  importRebuilder,
  importReferences,
} from './import-rebuild';
export {
  type BodyTopology,
  type Box,
  type Inspection,
  type InspectKind,
  type InspectTarget,
  type ItemMeasure,
  itemBox,
  type Line3,
  type NamedTarget,
  type PairMeasure,
  pairMeasure,
  unionBox,
} from './inspect';
export { type Interference, interferences } from './interference';
export {
  CancelledError,
  isCheckCancelled,
  type JointCheck,
  type JointCheckRequest,
  jointMatrix,
  refusal as jointCheckRefusal,
} from './joints/check';
export {
  type Axis,
  type BooleanOptions,
  ChamferError,
  type ChamferProblem,
  type ChamferSpec,
  DraftError,
  type DraftProblem,
  FACETED_FACE_CAP,
  FilletError,
  type FilletProblem,
  type HeapUsage,
  type HlrEdge,
  type HlrKind,
  type HlrPiece,
  hexToRgb,
  Kernel,
  KernelError,
  type KernelStats,
  MAX_BREP_BYTES,
  MESH_HANDLE_BASE,
  MeshBodyError,
  MeshError,
  type MeshProblem,
  type MeshRegions,
  type MeshToSolidOptions,
  type MeshToSolidReport,
  type MeshToSolidResult,
  meshBodyMessage,
  OffsetFaceError,
  type OffsetFaceProblem,
  type OperationResult,
  PRISMATIC_SURFACE_CAP,
  RemoveFacesError,
  rgbToHex,
  type ShapeHandle,
  type ShapeProperties,
  ShapeScope,
  ShellError,
  type ShellProblem,
  type ShellSide,
  type ShellWall,
  type StepColors,
  type SurfaceGeometry,
  stepString,
  type Vec3,
  type WrapFrame,
} from './kernel';
export { loadManifold, type ManifoldLoadOptions, type ManifoldToplevel } from './manifold';
export {
  type BodyMesh,
  EDGE_MESH,
  EDGE_SEAM,
  type ExportMesh,
  type Measurements,
  type MeshOptions,
  meshBuffers,
} from './mesh';
export { CREASE, displayMesh, type MeshTriangles } from './mesh-body';
export {
  ANGLE_RANGE,
  componentAssemblies,
  DEFLECTION_RANGE,
  type ExportBody,
  formatBytes,
  type MeshedBodies,
  type ModelExporter,
  type ModelFormat,
  meshBodies,
  meshBytes,
  modelFileName,
  openBodies,
  RESOLUTIONS,
  type Resolution,
  type StepBody,
  safeFileName,
  stepBody,
  stepGroups,
  stlBytes,
} from './model-export';
export {
  type CurveType,
  compareGeometry,
  compoundSources,
  createdName,
  deriveNames,
  type EdgeInfo,
  edgeName,
  type FaceInfo,
  FINGERPRINT_THRESHOLD,
  faceEdgeSources,
  faceRelation,
  featuresOfName,
  fingerprintOf,
  fingerprintScore,
  indexOfName,
  LostReferenceError,
  type NamedBody,
  type NamedShape,
  namedBoolean,
  namedPrism,
  namedRevolve,
  nameRelation,
  nameSweep,
  namesOf,
  type ParsedCompound,
  type ParsedFace,
  parseCompound,
  parseFace,
  positionalNames,
  propagateNames,
  type ResolvedRef,
  type ResolveOptions,
  resolveRef,
  type ShapeDescription,
  type SurfaceType,
  type SweepSource,
  type TopoNames,
  type VertexInfo,
  vertexName,
  withHistory,
} from './naming';
export type {
  PlanarCurve,
  PlanarFace,
  PlanarFacesResult,
  PlanarFrame,
  PlanarLoopEdge,
} from './planar';
export {
  PLUGIN_COMMAND_OWNER,
  type PluginCommandRequest,
  type PluginCommandResult,
  pluginCommandFileId,
  runPluginCommand,
} from './plugin-command';
export type {
  BodyAccess,
  BodyResult,
  EvalContext,
  ExpandContext,
  Expansion,
  FeatureOutput,
  KernelFeatureDefinition,
  PreviewRequest,
  PreviewTool,
  PreviewToolMesh,
  PreviewToolStyle,
  ProgressListener,
  RecomputeRequest,
  RecomputeResult,
  RecomputeStats,
} from './recompute/types';
export { STOPPED_DRAFT_MESSAGE, STOPPED_MESSAGE } from './recompute/types';
export {
  type KernelStops,
  type KernelWaits,
  LONG_FEATURE_MS,
  type Preview,
  Recomputer,
  type RecomputerOptions,
  type StopState,
  type Wait,
  type WaitOptions,
} from './recomputer';
export type { CsgContext, CsgInput, CsgResult } from './scad-export/context';
export {
  fragmentSize,
  type ScadBody,
  type ScadExportOptions,
  scadIdentifier,
} from './scad-export/file';
export type { CsgNode, Matrix, ScadExpression, Scalar } from './scad-export/ir';
export { scadNumber } from './scad-export/number';
export {
  NO_SCRIPT_HOST,
  type ScriptHost,
  type ScriptHostLoader,
  ScriptRunError,
  type ScriptRunFailure,
  type ScriptRunRequest,
  type ScriptRunResult,
} from './script-host';
export {
  type BodyExportMesh,
  type CheckProgress,
  ExportCancelledError,
  type ExportProgress,
  isExportCancelled,
  isKernelCrash,
  type KernelApi,
  KernelCrashError,
  type KernelInfo,
} from './service';
export {
  baseViewOf,
  boundsOf,
  EXPORT_UNLISTED,
  EXPORT_UNMEASURED,
  exportAnchorsOf,
  exportPartsOf,
  isAnchored,
  isSheetViewsCancelled,
  pieceAt,
  pieceContour,
  pieceEnds,
  type SheetAnchorsKernel,
  type SheetModelKernel,
  type SheetModelNow,
  type SheetPartsKernel,
  type SheetViewProgress,
  type SheetViewRequest,
  type SheetViewResult,
  SheetViewsCancelledError,
  type SheetViewWant,
  type SkippedBody,
  sheetModelNow,
  sheetViewLines,
  sheetViewWant,
  sheetViewWants,
  shownBodies,
  shownCurves,
  type ViewBounds,
  type ViewCurve,
  type ViewCurveKind,
  type ViewGeometry,
  type ViewLines,
  type ViewLinesCurve,
  type ViewPiece,
} from './sheets';
export type {
  DetailNear,
  ElementEdge,
  ElementFace,
  ElementLimit,
  ElementRequest,
  ShapeElements,
  ShapePlacement,
  StoredShapeMeasure,
  StoredShapeOptions,
  StoredShapeStep,
} from './stored-shape';
export {
  MAX_ADJACENT,
  MAX_DESCRIBED_EDGES,
  MAX_DESCRIBED_FACES,
  MAX_DETAILED_EDGES,
} from './stored-shape';
export { TEST_PART, type TestPart } from './test-part';
