import {
  type BodyId,
  type BodyMeta,
  type FeatureId,
  ORIGIN_AXES,
  projectedEntities,
  type SelectionItem,
  type SketchEntityId,
  type SketchFrame,
  type Vec2,
  type Vec3,
  worldToSketch,
} from '@extrudo/core';
import type { BodyMesh } from '@extrudo/kernel';
import type { Matrix12 } from '@extrudo/kernel/matrix';
import type { ModelSnap } from '@extrudo/sketch/inference';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { DirectionalLight, Object3D, Scene as ThreeScene } from 'three';
import {
  Box3,
  DoubleSide,
  FrontSide,
  type Material,
  type Mesh,
  OrthographicCamera,
  PerspectiveCamera,
  type Plane,
  type Side,
  SRGBColorSpace,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { useStore } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { type AnnotationMark, drawMarks } from '../annotations/marks';
import { isEditable, useShortcuts } from '../commands/shortcuts';
import {
  Button,
  type MarkingEntry,
  MarkingMenu,
  MenuItem,
  MenuLabel,
  PointMenu,
} from '../design-system';
import { previewSummary, type ViewPreview } from '../features/preview';
import type { OverhangView } from '../print/overhang';
import { clipsSummary, type SectionBox, type SectionClip, sectionsSummary } from '../section/clip';
import { combineFilters } from '../selection/filter';
import { itemLabel, type LabelContext, selectionKey } from '../selection/items';
import {
  occludedPoints,
  orbitPivot,
  type PickAxis,
  type PickCamera,
  type PickHit,
  type PickScene,
  pickBox,
  pickStack,
  pickTop,
  surfacePoint,
  warmPickIndex,
} from '../selection/pick';
import { autoProjectSnap } from '../sketch/autoProject';
import { SketchCurves } from '../sketch/curveLines';
import { sketchTargetAt } from '../sketch/facePick';
import { holeCount } from '../sketch/flatRegions';
import { sketchRegions } from '../sketch/profiles';
import { tangentGrips } from '../sketch/splineEnds';
import { type PlanePointer, type SketchBox, SNAP_PIXELS } from '../sketch/tools/host';
import { applyView } from './applyView';
import { Bodies, clipPlanes } from './Bodies';
import { ghostBodiesSummary } from './bodyGhosts';
import { useBodyProps } from './bodyProps';
import { CameraRig } from './CameraRig';
import { CalibrationMarks, Canvases } from './Canvas';
import { Construction } from './Construction';
import {
  basis,
  FOV,
  orbit,
  orientationFor,
  type Projection,
  pan,
  rayPlane,
  type View,
  viewRay,
  worldPerPixel,
  zoomAt,
} from './camera';
import { type CanvasDrawing, canvasSummary } from './canvasGeometry';
import { canvasPixelsStore } from './canvasImages';
import { type Rgba, type SceneColors, useSceneColors } from './colors';
import {
  type ConstructionDrawing,
  constructionPick,
  constructionState,
  constructionSummary,
} from './constructionGeometry';
import { navCursor } from './cursors';
import { GhostBodies } from './GhostBodies';
import { Ghosts } from './Ghosts';
import { GRID_RADIUS, Grid, THUMBNAIL_HIDDEN, XY_FRAME } from './GridPlane';
import { type Ghost, ghostsSummary } from './ghostGeometry';
import { Joints } from './Joints';
import type { JointDrawing } from './jointGeometry';
import { meshSize } from './meshBounds';
import { type NamedViewEntries, NavBar } from './NavBar';
import { NoWebgl } from './NoWebgl';
import { dragAction, dragZoomFactor, type NavAction, ORBIT_RATE, wheelAction } from './navigation';
import { Origin } from './Origin';
import { PreviewShapes } from './Preview';
import {
  type PointerHandlers,
  type ScreenBox,
  type ScreenPointer,
  usePointerInput,
} from './pointer';
import { pickableBodies, posedSummary } from './posedBodies';
import { createRenderMeter } from './renderMeter';
import { SectionBoxWire } from './SectionBoxWire';
import { CarriedCurves, Sketches } from './Sketches';
import {
  carriedSegments,
  type SketchDrawing,
  sketchSegments,
  textBoundsSummary,
  unionBounds,
} from './sketchGeometry';
import {
  bodyObjectName,
  SNAPSHOT_OVERLAY,
  type SnapshotOptions,
  sectionPlane,
  snapshotDirection,
} from './snapshotView';
import { spaceMotion, spaceMouse } from './spaceMouse';
import {
  type Bounds,
  type OriginItem,
  shownOrigin,
  type ViewportStore,
  type VisualStyle,
} from './store';
import { thumbnailView } from './thumbnailFrame';
import { ViewCube } from './ViewCubeView';
import { namedDirection } from './viewcube';
import type { ViewMenu, ViewMenuContent, ViewMenuRequest } from './viewMenu';
import { noteContextLost, targetSamples, webglSupport } from './webglSupport';

export interface ViewportProps {
  viewport: ViewportStore;
  /** Body meshes from the model store. */
  bodies?: Record<BodyId, BodyMesh>;
  /** Body names, colours and visibility from the document. */
  meta?: Record<BodyId, BodyMeta>;
  /** The components and their bodies for tests (`data-components`, P6-05 S3). */
  components?: string | undefined;
  /** The joints and their verdicts for tests (`data-joints`, P6-05 J1). */
  joints?: string | undefined;
  /** Joint axes to draw (P6-05 J1): the hovered joint row's and the Joint dialog's. */
  jointAxes?: readonly JointDrawing[];
  /**
   * Bodies drawn through a joint's pose (P6-05 J2): not pickable, not in Fit.
   * `jointPose` is the pose's summary for tests (`data-joint-pose`, "Hinge=72").
   */
  posed?: Readonly<Record<BodyId, Matrix12>>;
  jointPose?: string | undefined;
  /** The bar at the top while a joint is posed: what it says and its Reset. */
  poseBar?: { text: string; onReset(): void };
  /** The active and the isolated component's names (P6-05 S4): `data-active-component`, `data-isolated`. */
  activeComponent?: string | undefined;
  isolatedComponent?: string | undefined;
  /** The isolation bar's Exit button. */
  onExitIsolation?: () => void;
  /** Sketches to draw (P1-01). */
  sketches?: readonly SketchDrawing[];
  /** The plane of the sketch being edited: the grid lies on it. */
  sketchPlane?: SketchFrame;
  /** Present while Create Sketch waits for a plane: the origin planes become pickable. */
  planePicker?: PlanePicker;
  /** Present while a sketch tool draws: the pointer on the sketch plane goes to it (P1-02). */
  sketchInput?: SketchInput;
  /** Drawn over the 3D view (the sketch tool overlay). */
  children?: ReactNode;
  /**
   * A command owns the pointer (a sketch tool, the plane pick), so the nav
   * bar's Select isn't the active mode; pressing Select calls `onStopCommand`.
   */
  commandRunning?: boolean;
  onStopCommand?(): void;
  /** The document's named views for the nav bar's menu (ADR-0008's amendment). */
  namedViews?: NamedViewEntries;
  /** The item under the pointer (session hover): bodies highlight it (P2-03). */
  hover?: SelectionItem;
  /** The session's selection: bodies highlight it (P2-03). */
  selection?: readonly SelectionItem[];
  /** Present in model mode while nothing else takes the pointer: picking selects (P2-03). */
  modelSelect?: ModelSelect;
  /** A feature dialog's live preview, drawn over the bodies (P2-05). */
  preview?: ViewPreview;
  /** Construction planes, axes and points to draw and pick (P3-05). */
  construction?: readonly ConstructionDrawing[];
  /** Where lost or guessed references' geometry was, drawn dashed in the error colour (P4-12). */
  ghosts?: readonly Ghost[];
  /**
   * Canvas images to draw (P4-06, ADR-0066 §5): view geometry from the
   * kernel's reports, never picked.
   */
  canvases?: readonly CanvasDrawing[];
  /** The two points a canvas calibration marked, in world mm (ADR-0066 §5). */
  calibration?: readonly (readonly number[])[];
  /**
   * The right-click marking menu (P3-11): present while the pointer is free to select (model
   * mode with no dialog or tool, sketch mode). Without it, a right click without movement
   * opens "Select other…" directly, as it did before.
   */
  viewMenu?: ViewMenu;
  /**
   * The section analysis' clipping planes while they are on (P3-09, ADR-0045; several and a
   * box since P4-12): bodies and their edges are clipped by all of them and capped, and picking
   * ignores what is clipped away.
   */
  sectionClips?: readonly SectionClip[];
  /** The section box in mm (P4-12) and whether it clips: its edges are drawn as a wire. */
  sectionBox?: { box: SectionBox; on: boolean };
  /**
   * The overhang analysis (P3-10, ADR-0048): `view` is what the bodies are shaded with (absent
   * while it is off), `summary` the counts for `data-overhang`.
   */
  overhang?: { view: OverhangView | undefined; summary: string };
  /**
   * The wall-thickness check (P5-06, ADR-0072): `thin` is the per-node flag per body the
   * bodies are shaded with (absent while the shading is off), `summary` the counts for
   * `data-thickness`.
   */
  thickness?: { thin: Record<BodyId, Float32Array> | undefined; summary: string };
  /**
   * A joint's clearance check (P6-05 J3, ADR-0081 §4): `summary` for `data-joint-check`, and
   * the faces of a collision at the pose shown, per body, tinted in the error colour.
   */
  jointCheck?: { summary: string; collisions?: Readonly<Record<BodyId, readonly number[]>> };
}

/**
 * Model-mode selection (P2-03, ADR-0026): the viewport picks, the owner
 * (the shell) changes the session. Items are session `SelectionItem`s
 * (topology items as `selection/items.ts` encodes them, profiles,
 * `<sketch>/<entity>` sketch curves).
 */
export interface ModelSelect {
  /** The item under the pointer, or `undefined` over empty space or when it leaves. */
  onHover(item: SelectionItem | undefined): void;
  /**
   * A click on an item (`undefined`: empty space). `toggle` with Shift, Ctrl or ⌘. `at`:
   * where the click met the item, world mm, or the grid plane (z = 0) under empty space.
   */
  onClick(item: SelectionItem | undefined, toggle: boolean, at?: Vec3): void;
  /** A box selected `items`; `add` with Shift, Ctrl or ⌘. */
  onBox(items: SelectionItem[], add: boolean): void;
}

export interface SketchInput {
  frame: SketchFrame;
  onMove(pointer: PlanePointer): void;
  /** A left click that didn't turn into a drag. */
  onClick(pointer: PlanePointer): void;
  /**
   * A left press that turned into a drag, at the press position. Returns
   * true if the drag is taken (it then ends with `onDragEnd`); one nobody
   * takes draws a selection box when there is `onBox`.
   */
  onDragStart?(pointer: PlanePointer): boolean;
  /** The end of that drag. */
  onDragEnd?(pointer: PlanePointer): void;
  /** A selection box was drawn (P1-09). */
  onBox?(box: SketchBox): void;
  onLeave(): void;
  /** The cursor over the view: a crosshair for drawing, the arrow for picking and selecting. */
  cursor?: 'crosshair' | 'default';
  /**
   * Auto-project (P6-07): offer the body edge or vertex under the pointer to
   * the running tool. The view only does this while a drawing, constraint or
   * dimension tool runs and the preference is on.
   */
  modelSnap?: boolean;
}

/**
 * Marks elements over the view that the camera moves through (the
 * constraint glyphs, P1-06): the wheel and the middle and right buttons
 * navigate over them; left clicks stay theirs.
 */
export const VIEW_PASSTHROUGH = 'data-view-passthrough';

/**
 * Picking a plane (and maybe a face). The plane under the pointer is the
 * view's `hover` when that is a plane: an origin plane (`origin:xy`) or a
 * construction plane (its feature's ID, P3-05).
 */
export interface PlanePicker {
  /** The planes already picked (a feature dialog's Plane field, P2-10): drawn highlighted. */
  selected?: readonly string[];
  onHover(plane: string): void;
  onLeave(plane: string): void;
  /** `at`: where the click met the plane, world mm (a hole's clicked point, P3-04). */
  onPick(plane: string, at?: Vec3): void;
  /**
   * Flat body faces can be picked too (P2-09): the view then picks origin
   * planes and faces itself, and the nearer one under the pointer wins
   * (`sketchTargetAt`). Items are session face items.
   */
  faces?: {
    /** Curved faces count too (P4-12: an extrude's To object), not only flat ones. */
    curved?: boolean;
    onHover(item: SelectionItem | undefined): void;
    /** `at`: where the click met the face, world mm. */
    onPick(item: SelectionItem, at?: Vec3): void;
  };
}

const NO_BODIES: Record<BodyId, BodyMesh> = {};
const NO_META: Record<BodyId, BodyMeta> = {};
const NO_SKETCHES: readonly SketchDrawing[] = [];
const NO_SELECTION: readonly SelectionItem[] = [];
const NO_CONSTRUCTION: readonly ConstructionDrawing[] = [];
const NO_GHOSTS: readonly Ghost[] = [];
const NO_JOINT_AXES: readonly JointDrawing[] = [];
const NO_CANVASES: readonly CanvasDrawing[] = [];
const NO_CALIBRATION: readonly (readonly number[])[] = [];

/**
 * The drawn bodies for tests (`data-bodies`): name, face count and the
 * bounding box's size in mm to 0.1 mm, "Body1:7:60,40,15 Body2:3:10,10,5";
 * hidden bodies are left out, unnamed ones show their ID. Each mesh's size is worked out once
 * (`meshSize`).
 */
export function bodiesSummary(
  bodies: Readonly<Record<BodyId, BodyMesh>>,
  meta: Readonly<Record<BodyId, BodyMeta>>,
): string | undefined {
  const drawn = (Object.entries(bodies) as [BodyId, BodyMesh][])
    .filter(([id]) => meta[id]?.visible ?? true)
    .map(
      ([id, mesh]) =>
        `${meta[id]?.name ?? id}:${mesh.faceRanges.length / 2}:${meshSize(mesh.positions)}`,
    );
  return drawn.length > 0 ? drawn.join(' ') : undefined;
}

/**
 * How the drawn bodies look, for tests (`data-body-appearance`): name,
 * colour (`default` for the theme's) and opacity, "Body1:#5b7cff:0.5
 * Body2:default:1"; hidden bodies are left out.
 */
export function bodyAppearanceSummary(
  bodies: Readonly<Record<BodyId, BodyMesh>>,
  meta: Readonly<Record<BodyId, BodyMeta>>,
): string | undefined {
  const drawn = (Object.keys(bodies) as BodyId[])
    .filter((id) => meta[id]?.visible ?? true)
    .map(
      (id) => `${meta[id]?.name ?? id}:${meta[id]?.color ?? 'default'}:${meta[id]?.opacity ?? 1}`,
    );
  return drawn.length > 0 ? drawn.join(' ') : undefined;
}

/** A middle double-click within this many ms fits the view. */
const DOUBLE_CLICK_MS = 400;

/**
 * The 3D viewport (P0-05, FR-VP-01..04): an R3F canvas over the brand's
 * glowing background, with the grid, the origin, bodies, the ViewCube and
 * the nav bar. Navigation input is handled here, on the canvas's wrapper,
 * and turned into view changes in the viewport store.
 */
/**
 * three.js's renderer with our attributes; creation is retried once without
 * antialiasing before the failure reaches the error boundary (ADR-0076). The
 * request never sets `failIfMajorPerformanceCaveat`, so a browser's software
 * WebGL is used. The stencil buffer stays: section caps need it.
 */
function createRenderer(props: Record<string, unknown>, antialias: boolean): WebGLRenderer {
  const attributes = { ...props, alpha: true, stencil: true };
  let renderer: WebGLRenderer;
  let granted: boolean | undefined;
  try {
    renderer = new WebGLRenderer({ ...attributes, antialias });
    granted = renderer.getContextAttributes()?.antialias;
  } catch (error) {
    if (!antialias) throw error;
    renderer = new WebGLRenderer({ ...attributes, antialias: false });
    granted = false;
  }
  offscreenSamples.set(renderer, targetSamples(antialias, granted));
  return renderer;
}

/** Per renderer, the samples of its offscreen targets (`targetSamples`, #259). */
const offscreenSamples = new WeakMap<WebGLRenderer, number>();

/** Shows the overlay while the context is lost; the browser may restore it. */
function watchContext(
  canvas: HTMLCanvasElement,
  setLost: (lost: boolean) => void,
  invalidate: () => void,
): void {
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    noteContextLost();
    setLost(true);
  });
  canvas.addEventListener('webglcontextrestored', () => {
    setLost(false);
    invalidate();
  });
}

export function Viewport({
  viewport,
  components,
  activeComponent,
  isolatedComponent,
  onExitIsolation,
  bodies = NO_BODIES,
  meta = NO_META,
  sketches = NO_SKETCHES,
  sketchPlane,
  planePicker,
  sketchInput,
  children,
  commandRunning = false,
  onStopCommand,
  namedViews,
  hover,
  selection = NO_SELECTION,
  modelSelect,
  preview,
  construction = NO_CONSTRUCTION,
  ghosts = NO_GHOSTS,
  joints,
  jointAxes = NO_JOINT_AXES,
  posed,
  jointPose,
  poseBar,
  canvases = NO_CANVASES,
  calibration = NO_CALIBRATION,
  viewMenu,
  sectionClips,
  sectionBox,
  overhang,
  thickness,
  jointCheck,
}: ViewportProps) {
  const section = useRef<HTMLElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const colors = useSceneColors();
  const tool = useStore(viewport, (s) => s.tool);
  const projection = useStore(viewport, (s) => s.projection);
  const sectionState = useStore(viewport, (s) => s.section);
  // The sketch palette's Slice (P4-12): the region says on or off while a sketch is open.
  const sketchSliceOn = useStore(viewport, (s) => s.sketchSlice);
  const sectionClip = sectionClips && sectionClips.length > 0 ? sectionClips : undefined;
  const [dragging, setDragging] = useState<NavAction>();
  const [ready, setReady] = useState(false);
  // WebGL 2 or none (ADR-0076); software rendering draws at dpr 1 without antialiasing.
  const [support, setSupport] = useState(() => webglSupport());
  const software = support.kind === 'software';
  // The canvas remounts on "Reload view"; `contextLost` shows the overlay.
  const [canvasKey, setCanvasKey] = useState(0);
  const [contextLost, setContextLost] = useState(false);

  useShortcuts(
    useMemo(
      // F6 (Fit) is a shell command (P1-14); Esc leaves a nav-bar tool.
      () => (tool ? [{ keys: 'Escape', run: () => viewport.getState().setTool(undefined) }] : []),
      [viewport, tool],
    ),
  );

  // Track the aspect ratio; the first measurement frames the home view.
  useLayoutEffect(() => {
    const el = surface.current;
    if (!el) return;
    let first = true;
    const measure = () => {
      const { width, height } = el.getBoundingClientRect();
      if (width <= 0 || height <= 0) return;
      viewport.getState().setAspect(width / height, width);
      if (first) viewport.getState().home(true);
      first = false;
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [viewport]);

  // The camera orientation as data attributes, for tests and debugging.
  useLayoutEffect(() => {
    const apply = (view: View) => {
      const el = section.current;
      if (!el) return;
      const { back, up } = basis(view);
      el.dataset.cameraDirection = fmt([-back.x, -back.y, -back.z]);
      el.dataset.cameraUp = fmt([up.x, up.y, up.z]);
      el.dataset.cameraTarget = fmt([...view.target]);
      el.dataset.cameraSize = fmt([view.size]);
      // Where the target shows across the view (NDC), when a floating panel shifted the fit.
      el.dataset.cameraShift = fmt([view.shift ?? 0]);
    };
    apply(viewport.getState().view);
    return viewport.subscribe((s, prev) => {
      if (s.view !== prev.view) apply(s.view);
    });
  }, [viewport]);

  useNavigation(section, surface, viewport, setDragging);
  useSpaceMouse(viewport);
  const [box, setBox] = useState<ScreenBox>();
  const [otherMenu, setOtherMenu] = useState<OtherMenu>();
  // Construction geometry, with a dialog's preview (P3-05); hover and selection highlight it.
  const drawnConstruction = useMemo(
    () => (preview?.construction ? [...construction, preview.construction] : construction),
    [construction, preview?.construction],
  );
  // The polylines of the sketches this view shows, sampled once (ADR-0156).
  const [curves] = useState(() => new SketchCurves());
  useEffect(
    () => curves.retain(sketches.filter((s) => !s.active).map((s) => s.data)),
    [curves, sketches],
  );
  const modelScene = useMemo(
    () => ({ bodies, meta, sketches, construction, clip: sectionClip, posed, curves }),
    [bodies, meta, sketches, construction, sectionClip, posed, curves],
  );
  // Annotations behind the part (ADR-0126 §6): the picking code's occlusion test on what the
  // view draws. Only what hides things (the bodies, a section, a pose, the style) makes a new
  // function, which tells the overlay to look again: a sketch dragged in an open sketch
  // changes the scene every step but hides nothing (ADR-0126 S3 review).
  const drawnStyle = useStore(viewport, (s) => s.visualStyle);
  const sceneRef = useRef(modelScene);
  sceneRef.current = modelScene;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the bodies, the clip, the pose and the style are what change occlusion; the function reads the latest scene and style itself.
  useEffect(() => {
    viewport.getState().setOccluded((points, { width, height }) => {
      const { view, projection, visualStyle } = viewport.getState();
      return occludedPoints(
        pickScene(sceneRef.current, visualStyle),
        { view, projection, width, height },
        points,
      );
    });
    return () => viewport.getState().setOccluded(undefined);
  }, [viewport, bodies, sectionClip, posed, drawnStyle]);
  // What navigation zooms onto and turns about (ADR-0008's amendment of 2026-12-13): the
  // bodies as drawn and a section's cut. An open sketch keeps the zoom on the target plane:
  // its plane is what is worked on, and the grid's step follows the view's size.
  useEffect(() => {
    const ask =
      (find: typeof surfacePoint, inSketch: boolean) =>
      (x: number, y: number, { width, height }: { width: number; height: number }) => {
        const { view, projection } = viewport.getState();
        const { bodies, meta, posed, clip, sketches } = sceneRef.current;
        if (!inSketch && sketches.some((s) => s.active)) return undefined;
        return find(
          {
            bodies: pickableBodies(bodies, meta, posed),
            sketches: [],
            occluding: true,
            ...(clip && { clip }),
          },
          { view, projection, width, height },
          [x, y],
        );
      };
    viewport.getState().setSurfaceAt(ask(surfacePoint, false));
    viewport.getState().setPivotAt(ask(orbitPivot, true));
    return () => {
      viewport.getState().setSurfaceAt(undefined);
      viewport.getState().setPivotAt(undefined);
    };
  }, [viewport]);
  // Auto-project (P6-07): the body edge or vertex under the pointer, or a face
  // centre near it (issue #140), while a tool runs. Off, the view offers
  // nothing and the tool never sees one. ADR-0125 adds an earlier sketch's
  // curves and points; only the sketches before the open one count.
  const earlierSketches = useMemo<ReadonlySet<FeatureId>>(() => {
    const index = modelScene.sketches.findIndex((s) => s.active);
    const before = index < 0 ? modelScene.sketches : modelScene.sketches.slice(0, index);
    return new Set(before.map((s) => s.id as FeatureId));
  }, [modelScene]);
  const modelSnapPicker = useMemo(
    () =>
      (
        pointer: ScreenPointer,
        frame: SketchFrame,
        cursor: Vec2,
        perPixel: number,
      ): ModelSnap | undefined => {
        const { view, projection, visualStyle } = viewport.getState();
        return autoProjectSnap(
          viewport,
          pickScene(modelScene, visualStyle),
          { view, projection, width: pointer.width, height: pointer.height },
          frame,
          [pointer.x, pointer.y],
          cursor,
          modelScene.bodies,
          SNAP_PIXELS * perPixel,
          earlierSketches,
        );
      },
    [viewport, modelScene, earlierSketches],
  );
  // Auto-project Sketches' preview (ADR-0125, amendment 1): while a drawing
  // tool runs, the earlier sketches' curves show faintly on the open sketch's plane.
  const autoProjectSketches = useStore(viewport, (s) => s.autoProjectSketches);
  const carried = useMemo(
    () =>
      sketchPlane && sketchInput?.modelSnap && autoProjectSketches
        ? carriedSegments(sketches, sketchPlane)
        : undefined,
    [sketches, sketchPlane, sketchInput?.modelSnap, autoProjectSketches],
  );
  // A dialog's preview of a canvas replaces the canvas it edits (P4-06).
  const drawnCanvases = useMemo(
    () => (preview?.canvas ? [...canvases, preview.canvas] : canvases),
    [canvases, preview?.canvas],
  );
  // The pixel sizes of the images the view has decoded: a canvas's height is
  // the picture's aspect, so `data-canvases` waits for the picture.
  const pixels = useStore(canvasPixelsStore, (s) => s.pixels);
  // The marking menu (P3-11): the shell fills it in when the view reports a right click.
  const [marking, setMarking] = useState<OpenViewMenu>();
  const viewMenuRef = useRef(viewMenu);
  viewMenuRef.current = viewMenu;
  const openViewMenu = useMemo(
    () => (at: { x: number; y: number }, request: ViewMenuRequest, hits: readonly PickHit[]) => {
      const content = viewMenuRef.current?.open(request, at);
      if (content) setMarking({ at, content, hits });
    },
    [],
  );
  const hasViewMenu = viewMenu !== undefined;
  useEffect(() => {
    if (!hasViewMenu) setMarking(undefined);
  }, [hasViewMenu]);
  useSketchInput(
    surface,
    viewport,
    sketchInput,
    setBox,
    hasViewMenu ? openViewMenu : undefined,
    modelSnapPicker,
    setDragging,
  );
  const bodiesKey = useMemo(() => bodiesSummary(bodies, meta), [bodies, meta]);
  const appearanceKey = useMemo(() => bodyAppearanceSummary(bodies, meta), [bodies, meta]);
  const ghostKey = useMemo(() => ghostBodiesSummary(bodies, meta), [bodies, meta]);
  const posedKey = useMemo(() => posedSummary(bodies, meta, posed), [bodies, meta, posed]);
  // Silhouette segments drawn per body (wireframe and hidden edges), summed into
  // `data-silhouettes` for tests; written straight to the element, it changes with the camera.
  const silhouettes = useMemo(() => new Map<BodyId, number>(), []);
  const onSilhouettes = useMemo(
    () => (body: BodyId, segments: number) => {
      if (segments > 0) silhouettes.set(body, segments);
      else silhouettes.delete(body);
      const el = section.current;
      if (!el) return;
      if (silhouettes.size === 0) delete el.dataset.silhouettes;
      else el.dataset.silhouettes = String([...silhouettes.values()].reduce((a, b) => a + b, 0));
    },
    [silhouettes],
  );
  useModelInput(
    surface,
    viewport,
    modelSelect,
    modelScene,
    setBox,
    setOtherMenu,
    hasViewMenu ? openViewMenu : undefined,
    setDragging,
  );
  useSketchTargetInput(surface, viewport, planePicker, hover, modelScene, setBox, setDragging);
  // The menu belongs to model mode: it closes when that ends (a sketch opens, a tool starts).
  useEffect(() => {
    if (!modelSelect) setOtherMenu(undefined);
  }, [modelSelect]);

  // The pointer says what a left-drag does: a nav tool's own cursor (also while any
  // navigation drag runs), a hand on a pickable plane, a crosshair while drawing.
  const cursor = dragging
    ? navCursor(dragging, true)
    : tool
      ? navCursor(tool, false)
      : (planePicker && hover?.kind === 'plane') || (planePicker?.faces && hover?.kind === 'face')
        ? 'pointer'
        : sketchInput && sketchInput.cursor !== 'default'
          ? 'crosshair'
          : undefined;

  return (
    <section
      ref={section}
      aria-label="Viewport"
      data-ready={ready || undefined}
      data-camera-projection={projection}
      data-sketch-status={sketchStatusSummary(sketches)}
      data-sketch-profiles={sketchProfilesSummary(sketches)}
      data-sketch-fills={sketchFillsSummary(sketches)}
      data-tangent-grips={tangentGripsSummary(sketches)}
      data-sketches={sketches.map((s) => s.id).join(' ')}
      data-sketch-frames={sketchFramesSummary(sketches)}
      data-sketch-projected={sketchProjectedSummary(sketches)}
      data-carried-curves={carried && carried.length > 0 ? carried.length / 6 : undefined}
      data-text-bounds={textBoundsSummary(sketches)}
      data-highlight={sketches.find((s) => s.highlight)?.id}
      data-model-selection={modelSelect ? selectionKey(selection) : undefined}
      data-model-hover={modelSelect ? selectionKey([hover]) : undefined}
      data-bodies={bodiesKey}
      data-body-appearance={appearanceKey}
      data-ghost-bodies={ghostKey}
      data-components={components}
      data-joints={joints}
      data-joint-pose={jointPose}
      data-posed-bodies={posedKey}
      data-active-component={activeComponent}
      data-isolated={isolatedComponent}
      data-construction={constructionSummary(drawnConstruction)}
      data-ghosts={ghostsSummary(ghosts)}
      data-canvases={canvasSummary(drawnCanvases, pixels)}
      data-section={sectionsSummary(sectionState, sectionBox)}
      data-section-clip={clipsSummary(sectionClip)}
      data-sketch-slice={
        sketches.some((s) => s.active) ? (sketchSliceOn ? 'on' : 'off') : undefined
      }
      data-overhang={overhang?.summary}
      data-thickness={thickness?.summary}
      data-joint-check={jointCheck?.summary}
      data-preview={previewSummary(preview)}
      data-preview-dimmed={preview?.dimmed || undefined}
      data-preview-regions={preview?.regions?.body}
      className="relative isolate min-w-0 flex-1 overflow-hidden"
      style={{ background: 'var(--x-viewport-glow)' }}
    >
      {poseBar && (
        <div
          role="status"
          data-pose-bar
          className="pointer-events-auto absolute left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-control border border-line bg-raised px-3 py-1 text-sm shadow"
          style={{ top: isolatedComponent !== undefined ? 44 : 8 }}
        >
          <span>{poseBar.text}</span>
          <button
            type="button"
            onClick={poseBar.onReset}
            className="rounded-input px-2 py-0.5 text-accent hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-accent"
          >
            Reset
          </button>
        </div>
      )}
      {isolatedComponent !== undefined && (
        <div
          role="status"
          data-isolation-bar
          className="pointer-events-auto absolute top-2 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-control border border-line bg-raised px-3 py-1 text-sm shadow"
        >
          <span>Showing {isolatedComponent} only</span>
          <button
            type="button"
            onClick={onExitIsolation}
            className="rounded-input px-2 py-0.5 text-accent hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-accent"
          >
            Exit isolation
          </button>
        </div>
      )}
      <div
        ref={surface}
        data-cursor={dragging ?? tool}
        className="absolute inset-0 touch-none"
        style={cursor ? { cursor } : undefined}
      >
        {support.kind === 'none' ? (
          <NoWebgl onRetry={() => setSupport(webglSupport(true))} detail={support.reason} />
        ) : (
          <Canvas
            key={canvasKey}
            frameloop="demand"
            flat
            dpr={software ? 1 : [1, 2]}
            // The stencil buffer caps a section analysis' cut (P3-09).
            gl={(props) => createRenderer(props, !software)}
            onCreated={({ gl, invalidate }) =>
              watchContext(gl.domElement, setContextLost, invalidate)
            }
            // A label needs a role (axe, P3-13): the canvas is a picture of the model.
            role="img"
            aria-label="3D view"
          >
            <Scene
              viewport={viewport}
              colors={colors}
              bodies={bodies}
              meta={meta}
              sketches={sketches}
              curves={curves}
              sketchPlane={sketchPlane}
              carried={carried}
              planePicker={planePicker}
              hover={hover}
              selection={selection}
              preview={preview}
              construction={drawnConstruction}
              canvases={drawnCanvases}
              calibration={calibration}
              ghosts={ghosts}
              jointAxes={jointAxes}
              posed={posed}
              sectionClip={sectionClip}
              sectionBox={sectionBox?.on ? sectionBox.box : undefined}
              overhang={overhang?.view}
              thin={thickness?.thin}
              collisions={jointCheck?.collisions}
              onSilhouettes={onSilhouettes}
              onFirstFrame={() => setReady(true)}
            />
            <RenderMeterProbe viewport={viewport} />
          </Canvas>
        )}
      </div>
      {contextLost && (
        <div
          role="alert"
          data-webgl="lost"
          className="absolute top-1/2 left-1/2 z-10 flex max-w-sm -translate-x-1/2 -translate-y-1/2 flex-col items-start gap-2 rounded-dialog border border-line bg-raised p-4 text-ink"
        >
          <p className="font-semibold">The graphics driver reset the 3D view</p>
          <p className="text-muted">
            Your design is safe. The view comes back by itself if the browser can restore it;
            otherwise reload the view.
          </p>
          <Button
            variant="primary"
            onClick={() => {
              setContextLost(false);
              setCanvasKey((k) => k + 1);
            }}
          >
            Reload view
          </Button>
        </div>
      )}
      {children}
      {box && <SelectionBox box={box} />}
      <SelectOtherMenu
        menu={otherMenu}
        scene={modelScene}
        select={modelSelect}
        onClose={() => setOtherMenu(undefined)}
      />
      <ViewMarkingMenu
        menu={marking}
        onClose={() => setMarking(undefined)}
        onSelectOther={(hits, at) => setOtherMenu({ hits: [...hits], at, toggle: false })}
      />
      <ViewCube store={viewport} />
      <NavBar
        store={viewport}
        commandRunning={commandRunning}
        onStopCommand={onStopCommand}
        {...(namedViews && { namedViews })}
      />
      <ViewStatus viewport={viewport} />
    </section>
  );
}

/**
 * The selection box (UI spec §3.2): solid for a window (dragged left to
 * right), dashed for a crossing box.
 */
function SelectionBox({ box: { from, to } }: { box: ScreenBox }) {
  const crossing = to[0] < from[0];
  return (
    <div
      data-selection-box={crossing ? 'crossing' : 'window'}
      className="pointer-events-none absolute z-[6] border border-accent"
      style={{
        left: Math.min(from[0], to[0]),
        top: Math.min(from[1], to[1]),
        width: Math.abs(to[0] - from[0]),
        height: Math.abs(to[1] - from[1]),
        borderStyle: crossing ? 'dashed' : 'solid',
        background: 'color-mix(in srgb, var(--x-accent) 10%, transparent)',
      }}
    />
  );
}

const fmt = (v: number[]) => v.map((c) => `${Math.round(c * 1000) / 1000 + 0}`).join(',');

/** Tells screen readers which view is showing once the camera comes to rest. */
function ViewStatus({ viewport }: { viewport: ViewportStore }) {
  const name = useStore(viewport, (s) => {
    if (s.transition) return undefined;
    const b = basis(s.view).back;
    return namedDirection([b.x, b.y, b.z])?.name ?? 'Custom';
  });
  return (
    <div role="status" aria-label="Current view" className="sr-only">
      {name && `${name} view`}
    </div>
  );
}

/**
 * Set by `e2e/perf.spec.ts` (ADR-0100 §4): every render call's `{ start, ms }`
 * so the spec can subtract the renderer's time from its long-task budgets.
 * Never set in a normal visit.
 */
declare global {
  interface Window {
    __extrudoRenderLog?: { start: number; ms: number }[];
  }
}

/**
 * Counts and times the frames the renderer draws (every `renderer.render`
 * call, wrapped while mounted) and publishes the stats to the viewport store
 * twice a second, only when they change, for the status bar.
 */
function RenderMeterProbe({ viewport }: { viewport: ViewportStore }) {
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    const meter = createRenderMeter();
    const render = gl.render;
    gl.render = (scene, camera) => {
      const start = performance.now();
      render.call(gl, scene, camera);
      const ms = performance.now() - start;
      meter.frame(start, ms);
      if (Array.isArray(window.__extrudoRenderLog)) window.__extrudoRenderLog.push({ start, ms });
    };
    const timer = setInterval(() => {
      const next = meter.sample(performance.now());
      const current = viewport.getState().renderStats;
      if (
        next &&
        (current?.fps !== next.fps || Math.abs((current?.frameMs ?? 0) - next.frameMs) >= 0.05)
      ) {
        viewport.getState().setRenderStats(next);
      }
    }, 500);
    return () => {
      clearInterval(timer);
      gl.render = render;
      viewport.getState().setRenderStats(undefined);
    };
  }, [gl, viewport]);
  return null;
}

function Scene({
  viewport,
  colors,
  bodies,
  meta,
  sketches,
  curves,
  sketchPlane,
  carried,
  planePicker,
  hover,
  selection,
  preview,
  construction,
  ghosts,
  jointAxes,
  posed,
  canvases,
  calibration,
  sectionClip,
  sectionBox,
  overhang,
  thin,
  collisions,
  onSilhouettes,
  onFirstFrame,
}: {
  viewport: ViewportStore;
  colors: SceneColors;
  bodies: Record<BodyId, BodyMesh>;
  meta: Record<BodyId, BodyMeta>;
  sketches: readonly SketchDrawing[];
  curves: SketchCurves;
  sketchPlane: SketchFrame | undefined;
  carried: Float32Array | undefined;
  planePicker: PlanePicker | undefined;
  hover: SelectionItem | undefined;
  selection: readonly SelectionItem[];
  preview: ViewPreview | undefined;
  construction: readonly ConstructionDrawing[];
  ghosts: readonly Ghost[];
  jointAxes: readonly JointDrawing[];
  posed: Readonly<Record<BodyId, Matrix12>> | undefined;
  canvases: readonly CanvasDrawing[];
  calibration: readonly (readonly number[])[];
  sectionClip: readonly SectionClip[] | undefined;
  sectionBox: SectionBox | undefined;
  overhang: OverhangView | undefined;
  /** The wall-thickness check's per-node flags per body (P5-06), while it shades. */
  thin: Record<BodyId, Float32Array> | undefined;
  /** A clearance check's colliding faces per body (P6-05 J3), at the pose shown. */
  collisions: Readonly<Record<BodyId, readonly number[]>> | undefined;
  onSilhouettes(body: BodyId, segments: number): void;
  onFirstFrame(): void;
}) {
  const {
    projection,
    visualStyle,
    grid,
    origin: chosenOrigin,
    pickAxes,
    sketchPoints,
  } = useStore(
    viewport,
    useShallow(({ projection, visualStyle, grid, origin, pickAxes, sketchPoints }) => ({
      projection,
      visualStyle,
      grid,
      origin,
      pickAxes,
      sketchPoints,
    })),
  );
  const origin = useMemo(() => shownOrigin(chosenOrigin, pickAxes), [chosenOrigin, pickAxes]);
  const invalidate = useThree((s) => s.invalidate);
  const get = useThree((s) => s.get);
  // Clipping planes on materials (a section analysis, P3-09) need this switched on.
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    gl.localClippingEnabled = sectionClip !== undefined;
  }, [gl, sectionClip]);
  const previewPlanes = useMemo(() => clipPlanes(sectionClip) ?? null, [sectionClip]);
  // Uniforms change during render, which R3F doesn't see: ask for a frame after every render.
  useEffect(() => invalidate());

  // "Fit" frames the bodies and the sketches.
  const [bodyBounds, setBodyBounds] = useState<Bounds>();
  const sketchBounds = useMemo(
    () =>
      sketches.reduce<Bounds | undefined>(
        (bounds, s) =>
          unionBounds(bounds, sketchBoundsOf(s.data, s.frame, s.active ? undefined : curves)),
        undefined,
      ),
    [sketches, curves],
  );
  useEffect(
    () => viewport.getState().setBounds(unionBounds(bodyBounds, sketchBounds)),
    [viewport, bodyBounds, sketchBounds],
  );

  // The thumbnail is framed for itself (ADR-0009's amendment, 2026-10-09): bodies,
  // else the sketches, else the canvas's middle.
  const thumbnailBox = (bodyBounds?.box ?? sketchBounds?.box) as Bounds['box'];
  const thumbnailBoxRef = useRef(thumbnailBox);
  thumbnailBoxRef.current = thumbnailBox;
  useEffect(() => {
    viewport.getState().setSnapshot((size = THUMBNAIL_SIZE, options: SnapshotOptions = {}) => {
      const { gl, scene, camera } = get();
      const plain =
        options.view === undefined &&
        options.bodies === undefined &&
        options.section === undefined &&
        options.marks === undefined &&
        options.overlays !== false;
      if (!plain)
        return snapshotWith(gl, scene, viewport.getState(), thumbnailBoxRef.current, size, options);
      const box = thumbnailBoxRef.current;
      if (!box) {
        // Draw now: without preserveDrawingBuffer the canvas is only readable
        // in the task that rendered it.
        gl.render(scene, camera);
        return thumbnailOf(gl.domElement, size);
      }
      const { view, projection } = viewport.getState();
      return thumbnailFromBox(gl, scene, thumbnailView(view, box, projection), projection, size);
    });
    return () => viewport.getState().setSnapshot(undefined);
  }, [viewport, get]);

  const sketchColors = useMemo(
    () => ({ free: colors.sketch, fixed: colors.sketchFixed, conflict: colors.sketchConflict }),
    [colors],
  );
  // The accent and the analyses for the bodies: the same objects while unchanged (ADR-0159 §5).
  const look = useBodyProps({
    colors,
    overhang,
    thin,
    collisions,
    sectionClip,
    regions: preview?.regions,
  });
  // Fills are big: the accent goes lighter than on curves (ADR-0020).
  const profileColors = useMemo(
    () => ({
      normal: colors.profile,
      hover: { ...colors.preselect, a: 0.22 },
      selected: { ...colors.preselect, a: 0.4 },
    }),
    [colors],
  );

  const constructionStates = useMemo(() => {
    const out = new Map<string, 'hover' | 'selected'>();
    for (const item of construction) {
      const state = constructionState(item, hover, selection);
      if (state) out.set(item.id, state);
    }
    return out;
  }, [construction, hover, selection]);

  const gridFrame = sketchPlane ?? XY_FRAME;
  const gridAxes = [gridFrame.x, gridFrame.y].map((axis) => worldAxis(axis, colors, origin));

  const first = useRef(true);
  useFrame(() => {
    if (!first.current) return;
    first.current = false;
    // The frame is drawn after this callback; report on the next one.
    requestAnimationFrame(onFirstFrame);
  });

  return (
    <>
      <CameraRig store={viewport} projection={projection} />
      <hemisphereLight args={['#ffffff', '#8a93a6', 1.4]} position={[0, 0, 1]} />
      <Headlight viewport={viewport} />
      <Bodies
        bodies={bodies}
        meta={meta}
        style={visualStyle}
        body={colors.body}
        edge={colors.edge}
        highlight={look.accent}
        hover={hover}
        selection={selection}
        onBounds={setBodyBounds}
        onSilhouettes={onSilhouettes}
        {...(posed && { posed })}
        {...(look.overhang && { overhang: look.overhang })}
        {...(look.thickness && { thickness: look.thickness })}
        {...(look.collisions && { collisions: look.collisions })}
        {...(look.section && { section: look.section })}
        {...(look.regions && { regions: look.regions })}
      />
      {/* Ghost bodies (ADR-0030's amendment): a vague grey shape, no picking or analysis. */}
      <GhostBodies
        bodies={bodies}
        meta={meta}
        color={colors.ghostBody}
        {...(posed && { posed })}
        {...(sectionClip && { section: { clips: sectionClip } })}
      />
      {/* Canvases lie on the model (P4-06): under the bodies and the sketches. */}
      <Canvases items={canvases} />
      {sectionBox && <SectionBoxWire box={sectionBox} color={colors.section} />}
      <CalibrationMarks points={calibration} color={{ ...colors.preselect, a: 1 }} />
      <PreviewShapes preview={preview} colors={colors} planes={previewPlanes} />
      <group name={SNAPSHOT_OVERLAY}>
        <Sketches
          store={viewport}
          sketches={sketches}
          curves={curves}
          colors={sketchColors}
          construction={colors.sketchConstruction}
          showPoints={sketchPoints}
          profileColors={profileColors}
          highlight={colors.preselect}
          projected={colors.sketchProjected}
          clip={previewPlanes}
        />
        {carried && (
          <CarriedCurves
            store={viewport}
            positions={carried}
            color={{ ...colors.sketchProjected, a: colors.sketchProjected.a * 0.5 }}
          />
        )}
      </group>
      <Grid
        store={viewport}
        frame={gridFrame}
        grid={colors.grid}
        axisX={gridAxes[0]?.color ?? colors.axisX}
        axisY={gridAxes[1]?.color ?? colors.axisY}
        showGrid={grid}
        showX={gridAxes[0]?.show ?? origin.x}
        showY={gridAxes[1]?.show ?? origin.y}
      />
      <Origin
        store={viewport}
        visible={origin}
        point={colors.origin}
        axisX={colors.axisX}
        axisY={colors.axisY}
        axisZ={colors.axisZ}
        construct={colors.construct}
        picking={planePicker !== undefined}
        hover={planePicker && hover?.kind === 'plane' ? hover.id : undefined}
        selected={planePicker?.selected}
        highlight={{ ...colors.preselect, a: 1 }}
        onHover={planePicker?.faces ? undefined : planePicker?.onHover}
        onLeave={planePicker?.faces ? undefined : planePicker?.onLeave}
        onPick={planePicker?.faces ? undefined : planePicker?.onPick}
        axisHighlights={axisHighlights(hover, selection)}
      />
      <group name={SNAPSHOT_OVERLAY}>
        <Construction
          store={viewport}
          items={construction}
          color={colors.construct}
          highlight={{ ...colors.preselect, a: 1 }}
          preview={{ ...colors.preview, a: 1 }}
          states={constructionStates}
        />
      </group>
      <Ghosts store={viewport} ghosts={ghosts} color={{ ...colors.sketchConflict, a: 1 }} />
      <Joints store={viewport} joints={jointAxes} color={{ ...colors.construct, a: 1 }} />
    </>
  );
}

/** Origin axes the pointer is over or that are selected (P2-07): `x`, `y`, `z` → hover or selected. */
function axisHighlights(
  hover: SelectionItem | undefined,
  selection: readonly SelectionItem[],
): Partial<Record<'x' | 'y' | 'z', 'hover' | 'selected'>> {
  const out: Partial<Record<'x' | 'y' | 'z', 'hover' | 'selected'>> = {};
  const name = (item: SelectionItem) =>
    item.kind === 'axis' && ORIGIN_AXES.some((a) => a.id === item.id)
      ? (item.id.slice('origin:'.length) as 'x' | 'y' | 'z')
      : undefined;
  for (const item of selection) {
    const n = name(item);
    if (n) out[n] = 'selected';
  }
  const h = hover && name(hover);
  if (h) out[h] = 'hover';
  return out;
}

/**
 * The colour and visibility of a grid axis that runs along a world axis:
 * a sketch on the XZ plane has world X and Z as its axes. Other directions
 * (faces, P2) take the sketch colour and show with the grid.
 */
function worldAxis(
  axis: readonly [number, number, number],
  colors: SceneColors,
  origin: Record<OriginItem, boolean>,
): { color: Rgba; show: boolean } {
  const names = ['x', 'y', 'z'] as const;
  const index = axis.findIndex((c) => Math.abs(c) > 0.999999);
  const name = names[index];
  if (!name) return { color: colors.sketch, show: true };
  const color = { x: colors.axisX, y: colors.axisY, z: colors.axisZ }[name];
  return { color, show: origin[name] };
}

/**
 * A snapshot with options (#88): from another side, of some bodies only
 * (framed on them), cut by a section, without the sketches and construction
 * geometry. Like a thumbnail it draws through a camera of its own.
 */
function snapshotWith(
  gl: WebGLRenderer,
  scene: ThreeScene,
  state: { view: View; projection: Projection },
  modelBox: { min: Vec3; max: Vec3 } | undefined,
  size: number,
  options: SnapshotOptions,
): Promise<Blob | null> {
  const keep = options.bodies && new Set(options.bodies.map(bodyObjectName));
  let box = modelBox;
  if (keep) {
    const around = new Box3();
    for (const name of keep) {
      const object = scene.getObjectByName(name);
      if (object) around.expandByObject(object);
    }
    if (around.isEmpty()) return Promise.resolve(null);
    box = { min: around.min.toArray(), max: around.max.toArray() };
  }
  if (!box) return Promise.resolve(null);
  const { view, projection } = state;
  const looking = options.view
    ? { ...view, orientation: orientationFor(snapshotDirection(options.view)) }
    : view;
  return thumbnailFromBox(gl, scene, thumbnailView(looking, box, projection), projection, size, {
    hide: (object) =>
      (options.overlays === false && object.name === SNAPSHOT_OVERLAY) ||
      (keep !== undefined && object.name.startsWith('body:') && !keep.has(object.name)),
    ...(options.section && { clip: sectionPlane(options.section) }),
    ...(options.marks && { marks: options.marks }),
  });
}

/** Thumbnail size in px (docs/02-architecture.md §6.2). */
export const THUMBNAIL_SIZE = 256;

/**
 * A square PNG of the scene seen from `view` (aspect 1, no shift) through a
 * camera of its own, drawn into a render target so the screen is untouched.
 * The background stays transparent.
 */
async function thumbnailFromBox(
  gl: WebGLRenderer,
  scene: ThreeScene,
  view: View,
  projection: Projection,
  size = THUMBNAIL_SIZE,
  extra: { hide?(object: Object3D): boolean; clip?: Plane; marks?: readonly AnnotationMark[] } = {},
): Promise<Blob | null> {
  const out = document.createElement('canvas');
  out.width = size;
  out.height = size;
  const ctx = out.getContext('2d');
  if (!ctx) return null;
  const camera =
    projection === 'perspective' ? new PerspectiveCamera(FOV) : new OrthographicCamera();
  applyView(camera, view, projection, 1);
  const target = new WebGLRenderTarget(size, size, {
    samples: offscreenSamples.get(gl) ?? 4,
    stencilBuffer: true,
  });
  target.texture.colorSpace = SRGBColorSpace;
  const pixels = new Uint8Array(size * size * 4);
  const previousTarget = gl.getRenderTarget();
  const hidden: { object: Object3D; visible: boolean }[] = [];
  scene.traverse((object) => {
    if (object.name === THUMBNAIL_HIDDEN || extra.hide?.(object)) {
      hidden.push({ object, visible: object.visible });
    }
  });
  const previousClips = gl.clippingPlanes;
  let read: Promise<unknown> | undefined;
  // A section shows the inside of what it cuts: the faces' back sides fill the cut.
  const turned: { material: Material; side: Side }[] = [];
  if (extra.clip) {
    scene.traverse((object) => {
      const { material } = object as Mesh;
      if (!(object as Mesh).isMesh || !material || Array.isArray(material)) return;
      if (material.side !== FrontSide) return;
      turned.push({ material, side: material.side });
    });
  }
  try {
    for (const { object } of hidden) object.visible = false;
    if (extra.clip) gl.clippingPlanes = [extra.clip];
    for (const { material } of turned) {
      material.side = DoubleSide;
      material.needsUpdate = true;
    }
    gl.setRenderTarget(target);
    gl.clear();
    gl.render(scene, camera);
    // Queued now, read when the GPU is done: the main thread doesn't stall on it (ADR-0102 §1).
    read = gl.readRenderTargetPixelsAsync(target, 0, 0, size, size, pixels);
  } finally {
    for (const { object, visible } of hidden) object.visible = visible;
    gl.clippingPlanes = previousClips;
    for (const { material, side } of turned) {
      material.side = side;
      material.needsUpdate = true;
    }
    gl.setRenderTarget(previousTarget);
    if (!read) target.dispose();
  }
  try {
    await read;
  } finally {
    target.dispose();
  }
  // Rows come bottom-up and premultiplied; ImageData wants top-down and straight.
  const image = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    const from = (size - 1 - y) * size * 4;
    const to = y * size * 4;
    for (let x = 0; x < size * 4; x += 4) {
      const a = pixels[from + x + 3] as number;
      for (let k = 0; k < 3; k++) {
        const c = pixels[from + x + k] as number;
        image.data[to + x + k] =
          a === 0 || a === 255 ? c : Math.min(255, Math.round((c * 255) / a));
      }
      image.data[to + x + 3] = a;
    }
  }
  ctx.putImageData(image, 0, 0);
  // Through this picture's own camera, so another view or a framing on some bodies holds.
  if (extra.marks) drawMarks(ctx, extra.marks, view, projection, size);
  return new Promise<Blob | null>((resolve) => out.toBlob(resolve, 'image/png'));
}

/**
 * A square PNG of the canvas, cropped to its centre (a design with nothing to frame). The background stays
 * transparent: the home screen draws the viewport glow behind it, so the
 * thumbnail suits both themes.
 */
function thumbnailOf(canvas: HTMLCanvasElement, size = THUMBNAIL_SIZE): Promise<Blob | null> {
  const out = document.createElement('canvas');
  out.width = size;
  out.height = size;
  const ctx = out.getContext('2d');
  if (!ctx || canvas.width === 0 || canvas.height === 0) return Promise.resolve(null);
  const side = Math.min(canvas.width, canvas.height);
  const sx = (canvas.width - side) / 2;
  const sy = (canvas.height - side) / 2;
  ctx.drawImage(canvas, sx, sy, side, side, 0, 0, size, size);
  return new Promise((resolve) => out.toBlob(resolve, 'image/png'));
}

/** A key light that follows the camera, from above and to the left, so side faces read darker. */
function Headlight({ viewport }: { viewport: ViewportStore }) {
  const light = useRef<DirectionalLight>(null);
  useFrame(() => {
    const l = light.current;
    if (!l) return;
    const { view } = viewport.getState();
    const { right, up, back } = basis(view);
    const dir = back.multiplyScalar(1).addScaledVector(up, 0.6).addScaledVector(right, -0.4);
    l.position.set(...view.target).addScaledVector(dir, view.size * 10);
    l.target.position.set(...view.target);
    l.target.updateMatrixWorld();
  });
  return <directionalLight ref={light} intensity={1.6} />;
}

/**
 * Pointer input for a sketch tool (P1-02): the pointer's ray meets the
 * sketch plane, and the tool gets the point in sketch coordinates. Moves are
 * reported again when the camera moves (wheel zoom under a still pointer)
 * and when Ctrl/⌘, which turns inference off, is pressed or released.
 */
function useSketchInput(
  surface: RefObject<HTMLDivElement | null>,
  viewport: ViewportStore,
  input: SketchInput | undefined,
  onBoxChange: (box: ScreenBox | undefined) => void,
  onContext?: (
    at: { x: number; y: number },
    request: ViewMenuRequest,
    hits: readonly PickHit[],
  ) => void,
  modelSnap?: (
    pointer: ScreenPointer,
    frame: SketchFrame,
    cursor: Vec2,
    perPixel: number,
  ) => ModelSnap | undefined,
  onNavDrag?: (action: NavAction | undefined) => void,
) {
  // The latest picker without re-binding the listeners on every scene change
  // (a drag would be cut short); as `useModelInput` holds its scene.
  const modelSnapRef = useRef(modelSnap);
  modelSnapRef.current = modelSnap;
  const handlers = useMemo<PointerHandlers | undefined>(() => {
    if (!input) return undefined;
    const { frame } = input;
    const toPlane = (p: ScreenPointer): PlanePointer | undefined => {
      if (p.width <= 0 || p.height <= 0) return undefined;
      const ndc: [number, number] = [(p.x / p.width) * 2 - 1, 1 - (p.y / p.height) * 2];
      const { view, projection } = viewport.getState();
      const hit = rayPlane(
        viewRay(view, projection, p.width / p.height, ndc),
        frame.origin,
        frame.normal,
      );
      if (!hit) return undefined;
      const world: Vec3 = [hit.x, hit.y, hit.z];
      const point = worldToSketch(frame, world);
      // Behind the sketch's own geometry: inference decides that, not the pick.
      const perPixel = worldPerPixel(view, projection, p.height, world);
      const pick = modelSnapRef.current;
      const model = input.modelSnap && pick ? pick(p, frame, point, perPixel) : undefined;
      return {
        point,
        frame,
        perPixel,
        screen: [p.x, p.y],
        infer: p.infer,
        toggle: p.toggle,
        ...(p.double !== undefined && { double: p.double }),
        ...(model && { model }),
      };
    };
    const onPlane = (f: ((p: PlanePointer) => void) | undefined) => (p: ScreenPointer) => {
      const q = toPlane(p);
      if (q) f?.(q);
    };
    return {
      onMove: onPlane(input.onMove),
      onClick: onPlane(input.onClick),
      onDragStart: (p) => {
        const q = toPlane(p);
        return q ? (input.onDragStart?.(q) ?? false) : false;
      },
      onDragEnd: onPlane(input.onDragEnd),
      // The box's corners on the sketch plane, so a tilted view selects what it shows.
      ...(input.onBox && {
        onBox: (from, to) => {
          const corners = [
            [from.x, from.y],
            [to.x, from.y],
            [to.x, to.y],
            [from.x, to.y],
          ].map(
            ([x, y]) => toPlane({ ...to, x: x as number, y: y as number, infer: false })?.point,
          );
          if (corners.some((c) => !c)) return;
          input.onBox?.({
            corners: corners as Vec2[],
            mode: to.x >= from.x ? 'window' : 'crossing',
            add: to.toggle,
          });
        },
      }),
      onLeave: input.onLeave,
      // A right click without movement opens the marking menu (P3-11).
      ...(onContext && {
        onContextMenu: (p: ScreenPointer) => {
          const r = surface.current?.getBoundingClientRect();
          // The press moved pointer capture to the section, which made the tool host forget what
          // was under the pointer: point at it again before the menu asks.
          onPlane(input.onMove)(p);
          if (r) onContext({ x: r.left + p.x, y: r.top + p.y }, { mode: 'sketch', stack: [] }, []);
        },
      }),
    };
  }, [input, viewport, surface, onContext]);
  usePointerInput(surface, viewport, handlers, onBoxChange, onNavDrag);
}

/** What model-mode picking sees in a view of `size` px: the scene, the camera, the filter. */
function pickContext(
  viewport: ViewportStore,
  scene: ModelScene,
  size: { width: number; height: number },
) {
  const { view, projection, visualStyle, selectionFilter, fieldFilter, origin, pickAxes } =
    viewport.getState();
  const made = constructionPick(scene.construction, view.size);
  return {
    scene: {
      ...pickScene(scene, visualStyle),
      axes: [...originAxes(shownOrigin(origin, pickAxes), view.size), ...made.axes],
      planes: made.planes,
      points: made.points,
    },
    camera: { view, projection, width: size.width, height: size.height },
    filter: combineFilters(selectionFilter, fieldFilter),
  };
}

/** What model-mode picking sees: the scene as drawn. */
interface ModelScene {
  bodies: Record<BodyId, BodyMesh>;
  meta: Record<BodyId, BodyMeta>;
  sketches: readonly SketchDrawing[];
  construction: readonly ConstructionDrawing[];
  /** The section's clipping plane while it is on (P3-09). */
  clip?: readonly SectionClip[] | undefined;
  /** Bodies drawn posed (P6-05 J2): they are not picked while posed. */
  posed?: Readonly<Record<BodyId, Matrix12>> | undefined;
  /** The shown sketches' polylines (ADR-0156). */
  curves?: SketchCurves;
}

/** "Select other…": the stacked items under the pointer, and where the menu opens (client px). */
interface OtherMenu {
  hits: PickHit[];
  at: { x: number; y: number };
  toggle: boolean;
}

/**
 * Model-mode picking (P2-03, FR-VP-05): the pointer pre-highlights what it
 * is over, a click selects it, a drag nobody takes draws a box, and a long
 * press or a right click without movement lists the stack under it
 * ("Select other…"). Nothing is picked while a nav tool runs.
 */
function useModelInput(
  surface: RefObject<HTMLDivElement | null>,
  viewport: ViewportStore,
  select: ModelSelect | undefined,
  scene: ModelScene,
  onBoxChange: (box: ScreenBox | undefined) => void,
  onMenu: (menu: OtherMenu | undefined) => void,
  onContext?: (
    at: { x: number; y: number },
    request: ViewMenuRequest,
    hits: readonly PickHit[],
  ) => void,
  onNavDrag?: (action: NavAction | undefined) => void,
) {
  // The latest scene without re-binding the listeners on every change.
  const sceneRef = useRef(scene);
  sceneRef.current = scene;
  // The picking index of new meshes, built in idle time before the first hover (ADR-0102 §2).
  const pickBodies = scene.bodies;
  useEffect(() => {
    const abort = new AbortController();
    warmPickIndex(Object.values(pickBodies), abort.signal);
    return () => abort.abort();
  }, [pickBodies]);
  const handlers = useMemo<PointerHandlers | undefined>(() => {
    if (!select) return undefined;
    const context = (p: ScreenPointer) => pickContext(viewport, sceneRef.current, p);
    const pick = (p: ScreenPointer) => {
      const c = context(p);
      return pickTop(c.scene, c.camera, [p.x, p.y], c.filter);
    };

    return {
      onMove: (p) => select.onHover(viewport.getState().tool ? undefined : pick(p)),
      onClick: (p) => {
        const c = context(p);
        const hit = pickStack(c.scene, c.camera, [p.x, p.y], c.filter).find((h) => !h.occluded);
        select.onClick(hit?.item, p.toggle, clickPoint(c.camera, [p.x, p.y], hit?.depth));
      },
      onDragStart: () => false,
      onBox: (from, to) => {
        const c = context(to);
        select.onBox(
          pickBox(c.scene, c.camera, [from.x, from.y], [to.x, to.y], c.filter),
          to.toggle,
        );
      },
      onLeave: () => select.onHover(undefined),
      onMenu: (p) => {
        const c = context(p);
        const hits = pickStack(c.scene, c.camera, [p.x, p.y], c.filter);
        const el = surface.current;
        if (hits.length === 0 || !el) return;
        const r = el.getBoundingClientRect();
        select.onHover(undefined);
        onMenu({ hits, at: { x: r.left + p.x, y: r.top + p.y }, toggle: p.toggle });
      },
      // A right click without movement opens the marking menu (P3-11), over empty space too.
      ...(onContext && {
        onContextMenu: (p: ScreenPointer) => {
          const el = surface.current;
          if (!el || viewport.getState().tool) return;
          const c = context(p);
          const top = pickTop(c.scene, c.camera, [p.x, p.y], c.filter);
          const hits = pickStack(c.scene, c.camera, [p.x, p.y], c.filter);
          const r = el.getBoundingClientRect();
          select.onHover(undefined);
          onContext(
            { x: r.left + p.x, y: r.top + p.y },
            { mode: 'model', ...(top && { top }), stack: hits.map((h) => h.item) },
            hits,
          );
        },
      }),
    };
  }, [select, viewport, surface, onMenu, onContext]);
  usePointerInput(surface, viewport, handlers, onBoxChange, onNavDrag);
  // The same pick for a dragged annotation anchor (ADR-0126 S4), with where it lands.
  useEffect(() => {
    if (!select) return;
    viewport.getState().setPickAt((x, y, size) => {
      const c = pickContext(viewport, sceneRef.current, size);
      const hit = pickStack(c.scene, c.camera, [x, y], c.filter).find((h) => !h.occluded);
      const at = clickPoint(c.camera, [x, y], hit?.depth);
      return { item: hit?.item, at: at && [at[0], at[1], at[2]] };
    });
    return () => viewport.getState().setPickAt(undefined);
  }, [viewport, select]);
}

/**
 * Create Sketch's pick of an origin plane or a flat face (P2-09): with
 * `planePicker.faces`, the pointer hovers and a click picks whichever of
 * the two is nearer under it (`sketchTargetAt`).
 */
function useSketchTargetInput(
  surface: RefObject<HTMLDivElement | null>,
  viewport: ViewportStore,
  picker: PlanePicker | undefined,
  hover: SelectionItem | undefined,
  scene: ModelScene,
  onBoxChange: (box: ScreenBox | undefined) => void,
  onNavDrag?: (action: NavAction | undefined) => void,
) {
  const sceneRef = useRef(scene);
  sceneRef.current = scene;
  const pickerRef = useRef(picker);
  pickerRef.current = picker;
  // The plane under the pointer, to leave when a face takes over.
  const hoverRef = useRef(hover);
  hoverRef.current = hover;
  const faces = picker?.faces !== undefined;
  const handlers = useMemo<PointerHandlers | undefined>(() => {
    if (!faces) return undefined;
    const target = (p: ScreenPointer) => {
      const { view, projection, visualStyle } = viewport.getState();
      const all = pickScene(sceneRef.current, visualStyle);
      const made = constructionPick(sceneRef.current.construction, view.size);
      return sketchTargetAt(
        { ...all, sketches: [], planes: made.planes },
        { view, projection, width: p.width, height: p.height },
        [p.x, p.y],
        pickerRef.current?.faces?.curved === true,
      );
    };
    const hover = (t: ReturnType<typeof target>) => {
      const current = pickerRef.current;
      if (!current?.faces) return;
      if (t?.kind === 'plane') {
        current.faces.onHover(undefined);
        current.onHover(t.plane);
        return;
      }
      const was = hoverRef.current;
      if (was?.kind === 'plane') current.onLeave(was.id);
      current.faces.onHover(t?.item);
    };
    return {
      onMove: (p) => hover(viewport.getState().tool ? undefined : target(p)),
      onClick: (p) => {
        const t = target(p);
        const current = pickerRef.current;
        if (t?.kind === 'plane') current?.onPick(t.plane, t.at);
        else if (t) current?.faces?.onPick(t.item, t.at);
      },
      onDragStart: () => false,
      onLeave: () => hover(undefined),
    };
  }, [faces, viewport]);
  usePointerInput(surface, viewport, handlers, onBoxChange, onNavDrag);
}

/**
 * The origin axes as drawn (P2-07): X and Y along the grid, Z by the origin,
 * as far as the grid reaches; hidden ones aren't picked.
 */
export function originAxes(origin: Record<OriginItem, boolean>, size: number): PickAxis[] {
  return ORIGIN_AXES.filter((a) => origin[a.id.slice('origin:'.length) as OriginItem]).map((a) => ({
    id: a.id,
    origin: a.origin,
    direction: a.direction,
    half: size * GRID_RADIUS,
  }));
}

/** The pick scene: visible bodies, drawn sketches with their shaded profiles. */
/** Where a click meets what it hit (`depth` along the pick ray), or the grid plane z = 0. */
function clickPoint(
  camera: PickCamera,
  at: readonly [number, number],
  depth: number | undefined,
): Vec3 | undefined {
  const { view, projection, width, height } = camera;
  if (width <= 0 || height <= 0) return undefined;
  const ndc: [number, number] = [(at[0] / width) * 2 - 1, 1 - (at[1] / height) * 2];
  const ray = viewRay(view, projection, width / height, ndc);
  if (depth !== undefined) {
    return [
      ray.origin.x + ray.direction.x * depth,
      ray.origin.y + ray.direction.y * depth,
      ray.origin.z + ray.direction.z * depth,
    ];
  }
  // The grid plane, unless the view sees it edge-on (a front or side view): then the plane
  // through the view's target, facing the camera.
  const back = basis(view).back;
  const ground = Math.abs(back.z) > EDGE_ON ? rayPlane(ray, [0, 0, 0], [0, 0, 1]) : undefined;
  const hit = ground ?? rayPlane(ray, view.target, [back.x, back.y, back.z]);
  return hit ? [hit.x, hit.y, hit.z] : undefined;
}

/** Below this |cos| between the view direction and the grid's normal, the grid is edge-on. */
const EDGE_ON = 0.05;

function pickScene(scene: ModelScene, style: VisualStyle): PickScene {
  return {
    bodies: pickableBodies(scene.bodies, scene.meta, scene.posed),
    sketches: scene.sketches
      .filter((s) => !s.active)
      .map((s) => ({
        id: s.id as FeatureId,
        frame: s.frame,
        data: s.data,
        ...(s.regions && { regions: s.regions }),
      })),
    occluding: style !== 'wireframe',
    ...(scene.clip && { clip: scene.clip }),
    ...(scene.curves && { curves: scene.curves.lines }),
  };
}

/** The marking menu while it is open: where, what the shell put in it, the stack under the pointer. */
interface OpenViewMenu {
  at: { x: number; y: number };
  content: ViewMenuContent;
  hits: readonly PickHit[];
}

/**
 * The marking menu (P3-11, ADR-0042). The view adds "Select other…" at the
 * top of the list when several things lie under the pointer; the shell's
 * content supplies the ring and the rest.
 */
function ViewMarkingMenu({
  menu,
  onClose,
  onSelectOther,
}: {
  menu: OpenViewMenu | undefined;
  onClose(): void;
  onSelectOther(hits: readonly PickHit[], at: { x: number; y: number }): void;
}) {
  const entries = useMemo<MarkingEntry[]>(() => {
    if (!menu) return [];
    const rest = menu.content.entries;
    if (menu.hits.length === 0) return [...rest];
    const other: MarkingEntry = {
      id: 'selectOther',
      label: 'Select other…',
      onSelect: () => onSelectOther(menu.hits, menu.at),
    };
    const [head, ...tail] = rest;
    return head ? [other, { ...head, separatorBefore: true }, ...tail] : [other];
  }, [menu, onSelectOther]);
  return (
    <MarkingMenu
      at={menu?.at}
      slots={menu?.content.slots ?? []}
      entries={entries}
      radial={menu?.content.radial ?? true}
      onClose={onClose}
    />
  );
}

/**
 * "Select other…" (UI spec §3.2): the stacked items under the pointer, the
 * hidden ones marked. The pointer or the arrow keys on a row pre-highlight
 * it; a click selects it (or toggles it, when the menu was opened with
 * Shift, Ctrl or ⌘).
 */
function SelectOtherMenu({
  menu,
  scene,
  select,
  onClose,
}: {
  menu: OtherMenu | undefined;
  scene: ModelScene;
  select: ModelSelect | undefined;
  onClose(): void;
}) {
  const close = () => {
    select?.onHover(undefined);
    onClose();
  };
  return (
    <PointMenu at={menu?.at} onClose={close} label="Select other">
      <MenuLabel>Select other</MenuLabel>
      {menu?.hits.map((hit) => (
        <MenuItem
          key={`${hit.item.kind}:${hit.item.id}`}
          onHighlight={() => select?.onHover(hit.item)}
          onSelect={() => {
            select?.onClick(hit.item, menu.toggle);
            close();
          }}
        >
          <span className={hit.occluded ? 'text-muted' : undefined}>
            {itemLabel(hit.item, labelContext(scene))}
            {hit.occluded && ' (hidden)'}
          </span>
        </MenuItem>
      ))}
    </PointMenu>
  );
}

function labelContext(scene: ModelScene): LabelContext {
  return {
    bodyName: (id) => scene.meta[id]?.name,
    feature: (id) => scene.construction.find((c) => c.id === id)?.name,
    sketch: (id) => {
      const s = scene.sketches.find((d) => d.id === id);
      return s && { name: s.name, data: s.data };
    },
  };
}

/** `PointerEvent.buttons` bit of each `button`: left 1, middle 4, right 2. */
const HELD: Record<number, number> = { 0: 1, 1: 4, 2: 2 };

/** How long (ms) after a right-button drag the browser's context menu stays shut. */
const QUIET_MS = 400;

/**
 * Mouse, wheel and trackpad navigation on the canvas wrapper, and through
 * the elements over it marked `VIEW_PASSTHROUGH`. The listeners sit on the
 * section, so they see events from both.
 */
/** A 3D mouse moves this view while it is on screen (ADR-0114); its buttons go home and fit. */
function useSpaceMouse(viewport: ViewportStore) {
  useEffect(
    () =>
      spaceMouse.attach({
        move(input, dt) {
          const s = viewport.getState();
          const height = s.width > 0 ? s.width / s.aspect : 600;
          const options = { height, aspect: s.aspect, speed: s.spaceMouseSpeed };
          s.setView(spaceMotion(s.view, input, dt, options));
        },
        press(button) {
          const s = viewport.getState();
          if (button === 0) s.home();
          else if (button === 1) s.fit();
        },
      }),
    [viewport],
  );
}

function useNavigation(
  section: RefObject<HTMLElement | null>,
  surface: RefObject<HTMLDivElement | null>,
  viewport: ViewportStore,
  onDrag: (action: NavAction | undefined) => void,
) {
  useEffect(() => {
    const el = section.current;
    const view = surface.current;
    if (!el || !view) return;
    const inView = (e: Event) => e.target instanceof Node && view.contains(e.target);
    const passing = (e: Event) =>
      e.target instanceof Element && e.target.closest(`[${VIEW_PASSTHROUGH}]`) !== null;
    let drag:
      | {
          action: NavAction;
          x: number;
          y: number;
          ndc: [number, number];
          /** An orbit's pivot (`pivotAt`), a zoom drag's fixed point (`surfaceAt`), from the press. */
          anchor: Vec3 | undefined;
          id: number;
          button: number;
        }
      | undefined;
    // After a right-button drag (the Crank preset's orbit) the browser's menu stays shut for a moment,
    // wherever the button came up: some platforms open it on release.
    let quietUntil = -Infinity;
    let lastMiddle = { time: -Infinity, x: 0, y: 0 };

    const ndcOf = (e: { clientX: number; clientY: number }): [number, number] => {
      const r = view.getBoundingClientRect();
      return [((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2];
    };

    /**
     * What a zoom at the pointer closes in on (the body surface under it, if any) or an orbit
     * from there turns about (ADR-0008's amendment of 2026-12-13).
     */
    const anchorOf = (
      e: { clientX: number; clientY: number },
      ask: 'surfaceAt' | 'pivotAt',
    ): Vec3 | undefined => {
      const r = view.getBoundingClientRect();
      return viewport
        .getState()
        [ask]?.(e.clientX - r.left, e.clientY - r.top, { width: r.width, height: r.height });
    };

    const onPointerDown = (e: PointerEvent) => {
      if (!inView(e) && !(passing(e) && e.button !== 0)) return;
      const s = viewport.getState();
      if (e.button === 1) {
        // No autoscroll or paste on the middle button.
        e.preventDefault();
        const now = performance.now();
        const near = Math.hypot(e.clientX - lastMiddle.x, e.clientY - lastMiddle.y) < 6;
        if (now - lastMiddle.time < DOUBLE_CLICK_MS && near) {
          lastMiddle = { time: -Infinity, x: 0, y: 0 };
          s.fit();
          return;
        }
        lastMiddle = { time: now, x: e.clientX, y: e.clientY };
      }
      const action = dragAction(s.preset, e, s.tool);
      if (!action) return;
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      drag = {
        action,
        x: e.clientX,
        y: e.clientY,
        ndc: ndcOf(e),
        anchor:
          action === 'pan' ? undefined : anchorOf(e, action === 'orbit' ? 'pivotAt' : 'surfaceAt'),
        id: e.pointerId,
        button: e.button,
      };
      onDrag(action);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.id) return;
      // The button came up where we didn't hear it: the navigation drag is over.
      if ((e.buttons & (HELD[drag.button] ?? 0)) === 0) {
        drag = undefined;
        onDrag(undefined);
        return;
      }
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      drag.x = e.clientX;
      drag.y = e.clientY;
      if (dx === 0 && dy === 0) return;
      const { view: current, aspect, setView } = viewport.getState();
      const height = el.clientHeight;
      if (drag.action === 'orbit')
        setView(orbit(current, -dx * ORBIT_RATE, -dy * ORBIT_RATE, drag.anchor));
      else if (drag.action === 'pan') setView(pan(current, dx, dy, height));
      else setView(zoomAt(current, dragZoomFactor(dy), drag.ndc, aspect, drag.anchor));
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.id) return;
      if (drag.button === 2) quietUntil = performance.now() + QUIET_MS;
      drag = undefined;
      onDrag(undefined);
    };

    const onWheel = (e: WheelEvent) => {
      if (!inView(e) && !passing(e)) return;
      e.preventDefault();
      const { view: current, aspect, preset, setView } = viewport.getState();
      const result = wheelAction(preset, e);
      if (result.action === 'zoom')
        setView(zoomAt(current, result.factor, ndcOf(e), aspect, anchorOf(e, 'surfaceAt')));
      else setView(pan(current, result.dx, result.dy, view.clientHeight));
    };

    // The right button can orbit (the Crank preset, or Shift with Spindle), so the browser's own menu never opens
    // over the view or anything on it (nav bar, ViewCube, overlays), except in a text field.
    const onContextMenu = (e: MouseEvent) => {
      if (!isEditable(e.target)) e.preventDefault();
    };
    const onWindowContextMenu = (e: MouseEvent) => {
      if (performance.now() < quietUntil) e.preventDefault();
    };

    el.addEventListener('pointerdown', onPointerDown);
    el.addEventListener('pointermove', onPointerMove);
    el.addEventListener('pointerup', onPointerUp);
    el.addEventListener('pointercancel', onPointerUp);
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('contextmenu', onWindowContextMenu, true);
    return () => {
      window.removeEventListener('contextmenu', onWindowContextMenu, true);
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerup', onPointerUp);
      el.removeEventListener('pointercancel', onPointerUp);
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('contextmenu', onContextMenu);
    };
  }, [section, surface, viewport, onDrag]);
}

/**
 * Where each drawn sketch lies, for tests (P2-09): "<id>:<origin>:<normal>"
 * per sketch, numbers to 0.001 mm: "s1:0,0,15:0,0,1 s2:0,0,0:0,-1,0".
 */
function sketchFramesSummary(sketches: readonly SketchDrawing[]): string | undefined {
  if (sketches.length === 0) return undefined;
  return sketches
    .map((s) => `${s.id}:${fmt([...s.frame.origin])}:${fmt([...s.frame.normal])}`)
    .join(' ');
}

/**
 * The projected curves of each drawn sketch that has some, for tests
 * (P2-09): "<id>:curves=4:x=0..60:y=0..40", the curves' count and the
 * extent of their points in sketch mm.
 */
function sketchProjectedSummary(sketches: readonly SketchDrawing[]): string | undefined {
  const r = (v: number) => Math.round(v * 1000) / 1000 + 0;
  const span = (v: number[]) => `${r(Math.min(...v))}..${r(Math.max(...v))}`;
  const out: string[] = [];
  for (const { id, data } of sketches) {
    let curves = 0;
    const xs: number[] = [];
    const ys: number[] = [];
    for (const entity of projectedEntities(data)) {
      const e = data.entities[entity];
      if (e?.type === 'point') {
        xs.push(e.x);
        ys.push(e.y);
      } else if (e) curves++;
    }
    // A projected vertex is a point (P4-12): report it too, with `curves=0`.
    if (curves > 0 || xs.length > 0) out.push(`${id}:curves=${curves}:x=${span(xs)}:y=${span(ys)}`);
  }
  return out.length > 0 ? out.join(' ') : undefined;
}

/**
 * How many entities of the sketch being edited are drawn in each status
 * colour (P1-08), for tests: "free=3 fixed=0 conflict=0". Undefined without
 * a status.
 */
/** "profiles=3 holes=1" for the sketch being edited (e2e tests read it), while profiles show. */
/** The open sketch's tangent grips (ADR-0063's third amendment), "start:x,y end:x,y" in sketch mm. */
function tangentGripsSummary(sketches: readonly SketchDrawing[]): string | undefined {
  const sketch = sketches.find((s) => s.active && s.gripSpline);
  if (!sketch?.gripSpline) return undefined;
  const round = (v: number) => Math.round(v * 1000) / 1000;
  return tangentGrips(sketch.data, sketch.gripSpline as SketchEntityId)
    .map((g) => `${g.end}:${round(g.at[0])},${round(g.at[1])}`)
    .join(' ');
}

const boundsCache = new WeakMap<
  SketchDrawing['data'],
  { frame: SketchDrawing['frame']; bounds: Bounds | undefined }
>();

/**
 * A sketch's box for "Fit", kept by its data and frame: the shell hands new drawings
 * with every profile result (ADR-0154), and the curves don't change with them.
 */
function sketchBoundsOf(
  data: SketchDrawing['data'],
  frame: SketchDrawing['frame'],
  curves: SketchCurves | undefined,
): Bounds | undefined {
  const known = boundsCache.get(data);
  if (known?.frame === frame) return known.bounds;
  const bounds = sketchSegments(data, frame, undefined, false, undefined, curves?.lines).bounds;
  boundsCache.set(data, { frame, bounds });
  return bounds;
}

/**
 * "shaded=3 unshaded=1 waiting=2" while profiles show (e2e tests read it): sketches with a
 * fill, without one, and still waiting for the profile worker (ADR-0154).
 */
function sketchFillsSummary(sketches: readonly SketchDrawing[]): string | undefined {
  const shown = sketches.filter((s) => s.selectedProfiles !== undefined);
  if (shown.length === 0) return undefined;
  const shaded = shown.filter((s) => !s.unshaded && (s.fill || s.active)).length;
  const unshaded = shown.filter((s) => s.unshaded).length;
  const waiting = shown.filter((s) => !s.unshaded && !s.fill && !s.active && !s.regions).length;
  return `shaded=${shaded} unshaded=${unshaded} waiting=${waiting}`;
}

function sketchProfilesSummary(sketches: readonly SketchDrawing[]): string | undefined {
  const open = sketches.find((s) => s.active);
  if (!open || open.selectedProfiles === undefined) return undefined;
  const regions = sketchRegions(open.data);
  return `profiles=${regions.ids.length} holes=${holeCount(regions)}`;
}

function sketchStatusSummary(sketches: readonly SketchDrawing[]): string | undefined {
  const status = sketches.find((s) => s.active)?.status;
  if (!status) return undefined;
  const count = { free: 0, fixed: 0, conflict: 0 };
  for (const s of Object.values(status)) count[s]++;
  return `free=${count.free} fixed=${count.fixed} conflict=${count.conflict}`;
}
