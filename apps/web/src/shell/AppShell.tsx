import {
  type AnnotationId,
  addProjection,
  type BodyId,
  CANVAS_TYPE,
  type Command,
  CommandError,
  type ComponentId,
  type DocumentStore,
  type EditMode,
  evaluateParameters,
  type Feature,
  type FeatureId,
  faceOutline,
  formatQuantity,
  type GeomRef,
  IMPORT_TYPE,
  isFeatureVisible,
  type JointId,
  type JointReport,
  type JointType,
  jointRange,
  LENGTH,
  type ModelStore,
  newId,
  type ProjectionId,
  pluginFileOf,
  readSketch,
  redefineSketchPlane,
  removeAnnotation,
  removeProjection,
  type SelectionItem,
  type SessionStore,
  type SheetId,
  type ViewId,
} from '@extrudo/core';
import { type BodyMesh, type Recomputer, shownBodies as shownBodyIds } from '@extrudo/kernel';
import type { Matrix12 } from '@extrudo/kernel/matrix';
import { MAX_FILL_WORK } from '@extrudo/sketch/profiles';
import {
  type ComponentProps,
  type CSSProperties,
  lazy,
  type ReactNode,
  Suspense,
  useCallback,
  useEffect,
  useInsertionEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useStore } from 'zustand';
import { useAgentHost } from '../agent/useAgentHost';
import { AnnotationsOverlay } from '../annotations/AnnotationsOverlay';
import { createAnnotationActions } from '../annotations/actions';
import { type OpenSketch, placedNow } from '../annotations/anchor';
import { createReanchor } from '../annotations/reanchor';
import {
  ANNOTATE_TOOL,
  createAnnotateSelect,
  createSketchAnnotateInput,
} from '../annotations/tool';
import { createAnnotationsUi } from '../annotations/ui';
import { useKeymap, useKeysFor } from '../commands/keymapStore';
import { isRepeatable } from '../commands/marking';
import { isEditable, useShortcuts } from '../commands/shortcuts';
import { followComponentSession } from '../components/active';
import { createComponentActions } from '../components/componentActions';
import { componentRows, componentsSummary } from '../components/componentRows';
import { insertDesignFile } from '../components/insertDesign';
import { createPlacementActions } from '../components/placement';
import { CustomizerPanel } from '../customizer/CustomizerPanel';
import { CUSTOMIZER_TOOL, useCustomizer } from '../customizer/useCustomizer';
import {
  type IconName,
  MarkingMenu,
  type MarkingSlot,
  type NotificationStore,
  type Toast,
  type ToastOptions,
  Toasts,
  ToolIcon,
  useTheme,
} from '../design-system';
import { ExportModelDialog, type ModelExportRequest } from '../export/ExportModelDialog';
import { ExportScriptDialog } from '../export/ExportScriptDialog';
import type { ModelExporter } from '../export/modelExport';
import { calibrationStore, pickCanvasFile } from '../features/canvas';
import { DialogOverlay } from '../features/DialogOverlay';
import { type DialogController, type DialogKernel, dialogBodies } from '../features/dialog';
import { DIALOG_COLUMN, FeatureDialog } from '../features/FeatureDialog';
import { pickImportFile, takeModelImport } from '../features/import';
import { pickName } from '../features/pickName';
import { dialogPlanePick, dialogPlanePicker } from '../features/planePicker';
import { PRESS_PULL, PRESS_PULL_PROMPT, pressPullTarget } from '../features/pressPull';
import { cornersStore } from '../features/primitiveCorners';
import { type FeatureDialogs, featureDialogs, specForCommand } from '../features/registry';
import { useDialogItems, useFeatureDialogs, useViewPreview } from '../features/useFeatureDialogs';
import { ClearanceOverlay } from '../joints/ClearanceOverlay';
import { ClearanceSection } from '../joints/ClearanceSection';
import { clearanceMarks, defaultMinGap } from '../joints/clearance';
import { followJointPose } from '../joints/followPose';
import { JointDialog } from '../joints/JointDialog';
import { JointPanel } from '../joints/JointPanel';
import { createJointActions } from '../joints/jointActions';
import type { JointDialogKernel } from '../joints/jointController';
import { type JointRow, jointRows, jointsSummary } from '../joints/jointRows';
import { clampPose, posedBodies, poseMatrix } from '../joints/pose';
import { type JointCheckKernel, useJointCheck } from '../joints/useJointCheck';
import { useJointDialog } from '../joints/useJointDialog';
import { MacroDialog } from '../macro/MacroDialog';
import { createMacroStore, endedByUndo, macroCode, type Recorded } from '../macro/macro';
import { analyticItem } from '../measure/analytic';
import { sizeText } from '../measure/format';
import {
  createMeasureSelect,
  MEASURE_TOOL,
  type MeasureKernel,
  measureState,
  useInspection,
} from '../measure/inspection';
import { MeasureOverlay } from '../measure/MeasureOverlay';
import { MeasurePanel } from '../measure/MeasurePanel';
import { TutorialCard } from '../onboarding/TutorialCard';
import { useTutorial } from '../onboarding/useTutorial';
import { ExpressionNamesProvider } from '../parameters/expressionNames';
import { ParametersDialog } from '../parameters/ParametersDialog';
import type { Platform } from '../platform';
import {
  pluginFeatureEntries,
  preparePluginAttachment,
  specForPluginFeature,
} from '../plugins/featureSpecs';
import { createPluginsStore, type DesignPlugin, designPlugins } from '../plugins/plugins';
import {
  type PluginCommand,
  type PluginCommandKernel,
  pluginCommands,
  runPluginCommand,
} from '../plugins/runCommand';
import { updatePluginInDesign } from '../plugins/update';
import { useDesignPluginFiles } from '../plugins/useDesignPluginFiles';
import { materialStore } from '../print/materialStore';
import { OverhangPanel } from '../print/OverhangPanel';
import { PrintInfoPanel } from '../print/PrintInfoPanel';
import { ThicknessOverlay } from '../print/ThicknessOverlay';
import { TolerancePanel } from '../print/TolerancePanel';
import { OVERHANG_TOOL, PRINT_INFO_TOOL, useOverhang, usePrintInfo } from '../print/usePrintAids';
import { THICKNESS_TOOL, useThickness } from '../print/useThickness';
import { TOLERANCE_TOOL, useTolerance } from '../print/useTolerance';
import { WallThicknessPanel } from '../print/WallThicknessPanel';
import { type Autosaver, saveEverything } from '../project/autosave';
import { setRestoreGuard } from '../project/restoreGuard';
import { VersionsDialog } from '../project/VersionsDialog';
import { type VersionContext, versionLabel } from '../project/versions';
import { createAppRenderer } from '../render/app/appRenderer';
import { RenderDialog, type RenderRequest } from '../render/RenderDialog';
import { navigate, projectHref } from '../routes';
import { SectionOverlay } from '../section/SectionOverlay';
import { SectionPanel } from '../section/SectionPanel';
import { planeName, SECTION_TOOL, useSection } from '../section/useSection';
import {
  pruneAnnotations,
  readTopology,
  selectionRefs,
  sketchEntityIdsIn,
} from '../selection/items';
import { type LookSketch, selectionLookTarget } from '../selection/lookAt';
import { useModelSelection } from '../selection/useModelSelection';
import { storeAccess } from '../settings/displaySettings';
import type { SectionId } from '../settings/inventory';
import { SettingsDialog } from '../settings/SettingsDialog';
import {
  addNewSheet,
  createSheet,
  deleteSheet,
  duplicateSheet,
  finishDrawing,
  keepSheetOpen,
  moveSheetTo,
  openSheet,
  openSheets,
  renameSheet,
  SHEET_TOOLS,
  stepSheet,
} from '../sheets/mode';
import { NewSheetsDialog } from '../sheets/NewSheetsDialog';
import type { SheetCanvasControl } from '../sheets/SheetCanvas';
import { SheetExportDialog, type SheetExportRequest } from '../sheets/SheetExportDialog';
import { type SheetRowActions, SheetsFolder, SheetsTree } from '../sheets/SheetsTree';
import { SheetTabs } from '../sheets/SheetTabs';
import { deleteTargets, movable, moveTargets, selectedTargets } from '../sheets/selection';
import type { SheetAnchorsKernel } from '../sheets/sheetAnchors';
import { type SheetFieldExtras, type SheetPartsKernel, sheetDensity } from '../sheets/sheetParts';
import type { DimensionKernel } from '../sheets/useDimensionTool';
import type { SheetViewsKernel } from '../sheets/viewRunner';
import type { FontPicker } from '../sketch/addFont';
import { useBodiesBefore } from '../sketch/baseBodies';
import { constructionDatumSources } from '../sketch/datums';
import { type ExportRequest, ExportSketchDialog } from '../sketch/ExportSketchDialog';
import { regionsBytes } from '../sketch/flatRegions';
import { attachmentBytes, fontsStore } from '../sketch/fonts';
import { sketchFrame } from '../sketch/frame';
import { useHostState } from '../sketch/hostState';
import { importDrawingStore } from '../sketch/importDraft';
import {
  CREATE_SKETCH,
  cancelCreateSketch,
  createSketchOn,
  finishSketch,
  lookAtSketch,
  reopenSketch,
  type SketchModeStores,
  startCreateSketch,
} from '../sketch/mode';
import {
  ImportDrawingPanel,
  OverConstrainedDialog,
  PanelColumn,
  PlanePrompt,
  ProjectPanel,
  SelectionPanel,
  SketchPalette,
  TextPanel,
} from '../sketch/panels';
import { pickDrawing } from '../sketch/pickDrawing';
import {
  closeOpenSketch,
  hasText,
  openSketchProfiles,
  pinOpenSketch,
  profileIdsIn,
  sketchProfilesProblem,
  sketchRegions,
} from '../sketch/profiles';
import { INTERSECT_TOOL, isProjectTool, PROJECT_TOOL, useProjectTool } from '../sketch/project';
import { createRegionsClient, type RegionsClient } from '../sketch/regionsClient';
import { fillBytes } from '../sketch/regionsJob';
import {
  deleteSelection,
  selectedConstraints,
  selectedDimensions,
  selectedEntities,
} from '../sketch/selection';
import { gripSplineOf } from '../sketch/splineEnds';
import { textDraftStore } from '../sketch/textDraft';
import type { ToolHost } from '../sketch/tools/host';
import { isPickingTool, isSketchTool } from '../sketch/tools/ids';
import { IMPORT_DRAWING_TOOL } from '../sketch/tools/importDrawing';
import { BUILD } from '../version';
import { boundsOf } from '../viewport/bodyGeometry';
import { canvasDrawings } from '../viewport/canvasGeometry';
import { forgetCanvasImages } from '../viewport/canvasImages';
import type { ConstructionDrawing } from '../viewport/constructionGeometry';
import { ghostsOf } from '../viewport/ghostGeometry';
import { JointHandle } from '../viewport/JointHandle';
import type { JointDrawing } from '../viewport/jointGeometry';
import {
  ModelProgress,
  type UpdateNotice,
  useKernelWaits,
  useRecomputeFinished,
} from '../viewport/ModelProgress';
import { viewToCamera } from '../viewport/namedView';
import { namedViewSaveStore } from '../viewport/namedViewSave';
import { fillCost, fillFailed, fillWork } from '../viewport/profileFills';
import type { SketchDrawing } from '../viewport/sketchGeometry';
import type { ViewportStore } from '../viewport/store';
import type { PlanePicker, SketchInput } from '../viewport/Viewport';
import { ViewportBoundary } from '../viewport/ViewportBoundary';
import { refusesAntialiasing } from '../viewport/webglSupport';
import { AboutDialog } from './AboutDialog';
import { AppBar, type FileActions } from './AppBar';
import { actionLog, watchActions } from './actionLog';
import { BROWSER_ID, BrowserPanel } from './BrowserPanel';
import { BugReportDialog } from './BugReportDialog';
import {
  bodyEntries,
  bodyMetaOf,
  createBodyActions,
  createFaceActions,
  followBodyNames,
  pendingBodyEntries,
} from './bodies';
import { errorLog, watchWindowErrors } from './bugReport';
import { ChordHint } from './ChordHint';
import { CommandSearch, type SearchOpen } from './CommandSearch';
import {
  type AppCommand,
  buildCommands,
  commandShortcuts,
  DRAWING_IMPORT_UNAVAILABLE,
  modelOnlyReason,
  readOnlyCommands,
  runsReadOnly,
} from './commands';
import type { DocsPage } from './docsLinks';
import { docsPath } from './docsLinks';
import { canEditFeature, createFeatureActions, hasFeatureDialog } from './featureActions';
import { createGroupActions } from './groupActions';
import { sketchesWithHover } from './hoverDrawings';
import { useLater, useLaterValue, useLatest } from './latest';
import { menuModel, NATIVE_MENU_OWN, QUIT_ID, SAVE_AS_ID } from './menuModel';
import { MODES, perMode } from './modes';
import { createViewActions } from './namedViews';
import { Splitter, usePanel } from './panels';
import { watchRecomputeErrors } from './recomputeErrors';
import {
  type ShownSketchBase,
  ShownSketchesProvider,
  type ShownSketchItem,
  useShownDrawings,
} from './shownSketches';
import { type StopKernel, stopAndTell } from './stopFeature';
import { Timeline } from './Timeline';
import { lastHoveredTool, Toolbar, ToolbarTabs, useToolbarTab } from './Toolbar';
import {
  createTimelineSelectionStore,
  hoveredFeatureIds,
  openGroupAtMarker,
  type TimelineSelectionStore,
} from './timelineGroups';
import { FILE_COMMANDS, isFileCommand, TOOLS, type ToolId } from './tools';
import { undoRoute } from './undoRouting';
import { applyUpdate } from './useUpdateNotice';
import { useMarkingSlots, useMarkingStyle, useViewMenu } from './viewMenu';
import { WhatsNewDialog } from './WhatsNewDialog';

/** The search's pins until the user changes them (P1-14, R3-05). */
const DEFAULT_PINS = ['sketch', 'line', 'rectangle', 'circle', 'dimension', 'trim', 'parameters'];
const PINS_KEY = 'toolbox.pins';
/** `false` once the browser's assembly hint was closed (#74): it never shows again. */
const ASSEMBLY_HINT_KEY = 'browser.assemblyHint';
const RECENT = 8;
/** How long the selection stays still before the status bar asks for its size (P3-17), ms. */
const SIZE_DELAY_MS = 150;
const TOPOLOGY_NOUNS = { face: 'Face', edge: 'Edge', vertex: 'Vertex' } as const;

// three.js loads in its own chunk, so the shell paints before it arrives.
const Viewport = lazy(() => import('../viewport/Viewport').then((m) => ({ default: m.Viewport })));
/** The drawing's sheet (P6-24): its own chunk, with `@extrudo/sheets` and the text shaper. */
const SheetWorkspace = lazy(() => import('../sheets/SheetWorkspace'));

/**
 * The view with the open dialog's preview and the session's hover, read here:
 * a new preview (a handle drag, issue #76) or a hover (ADR-0102 §3) renders
 * the view, not the whole shell. The shell hands over the sketches without
 * the hover and the ghosts as a function of the hovered features.
 */
function DialogViewport({
  dialog,
  session,
  doc,
  ghostsFor,
  ...props
}: Omit<ComponentProps<typeof Viewport>, 'preview' | 'hover' | 'sketches' | 'ghosts'> & {
  dialog: DialogController | undefined;
  session: SessionStore;
  doc: Parameters<typeof hoveredFeatureIds>[0];
  ghostsFor: (hovered: ReadonlySet<FeatureId>) => ReturnType<typeof ghostsOf>;
}) {
  // The shown sketches with their profile results (ADR-0156's amendment of 2026-11-19).
  const sketches = useShownDrawings();
  const preview = useViewPreview(dialog);
  const hover = useStore(session, (s) => s.hover);
  // The pointer on a group chip's row highlights every member (P4-09, ADR-0065 §2); the
  // session holds one hover, so a hovered member highlights its whole group.
  const hovered = useMemo(() => hoveredFeatureIds(doc, hover), [doc, hover]);
  const hoveredKey = [...hovered].join();
  // biome-ignore lint/correctness/useExhaustiveDependencies: the key stands for `hovered`'s members.
  const ghosts = useMemo(() => ghostsFor(hovered), [ghostsFor, hoveredKey]);
  const shownSketches = useMemo(
    () => sketchesWithHover(sketches, hover, hovered),
    [sketches, hover, hovered],
  );
  return (
    <Viewport {...props} preview={preview} hover={hover} sketches={shownSketches} ghosts={ghosts} />
  );
}
/** The drawing tools: their own chunk, loaded as soon as a project opens (ADR-0014). */
interface DrawingTools {
  host: ToolHost;
  Overlay: typeof import('../sketch/tools/SketchOverlay').SketchOverlay;
  Glyphs: typeof import('../sketch/tools/ConstraintGlyphs').ConstraintGlyphs;
  Labels: typeof import('../sketch/tools/DimensionLabels').DimensionLabels;
  Selection: typeof import('../sketch/tools/SelectionOverlay').SelectionOverlay;
}

export interface AppShellProps {
  /**
   * Read-only (ADR-0170): why nothing of the design changes here (another tab
   * edits it). Every command, tile and control that would change it is
   * unavailable with this as its reason; looking around, selecting,
   * measuring and exporting work. The document store and the platform
   * enforce it; this only shows it.
   */
  readOnly?: string | undefined;
  /** Shown at the top centre of the 3D view: a read-only tab's notice (ADR-0170). */
  viewNotice?: ReactNode;
  store: DocumentStore;
  session: SessionStore;
  model: ModelStore<BodyMesh>;
  viewport: ViewportStore;
  autosave: Autosaver;
  file: FileActions;
  platform: Platform;
  /** Shows a short message (a refused edit); the project page's toasts. */
  notify?(tone: 'info' | 'success' | 'error', text: string, options?: ToastOptions): void;
  /**
   * The project page's toasts (`useToasts`), drawn in the view's bottom-right
   * corner, or at the foot of the sketch palette while a sketch is open.
   */
  toasts?: {
    toasts: Toast[];
    onDismiss(id: number): void;
    /** A toast whose long text was opened stays until dismissed (R3-17). */
    onKeep?(id: number): void;
    /** The session's notification history (P3-16): the status bar's bell opens it. */
    history?: NotificationStore;
  };
  /** Feature dialogs (P2-05): the app's registry unless a debug page brings its own. */
  dialogs?: FeatureDialogs;
  /** The project's kernel (its `Recomputer`): dialog previews, references, export, measuring. */
  /**
   * The live body IDs of the last finished recompute, read from the model
   * cache (ADR-0078): listed as pending rows until a recompute finishes.
   */
  pendingBodies?: readonly string[];
  kernel?: DialogKernel &
    ModelExporter &
    MeasureKernel &
    Partial<PluginCommandKernel> &
    Partial<Pick<JointDialogKernel, 'resolveJoint'>> &
    Partial<JointCheckKernel> &
    Partial<
      Pick<
        Recomputer,
        | 'interference'
        | 'resolveAnnotation'
        | 'waits'
        | 'canRevertToShown'
        | 'revertToShown'
        | 'revertToShownUndoes'
        | 'stops'
        | 'stop'
        | 'retry'
        | 'isStopped'
        | 'sheetViews'
        | 'cancelSheetViews'
        | 'bodyVersions'
        | 'resolveSheet'
        | 'sheetParts'
      >
    > &
    Partial<{
      readonly client: {
        heap(): Promise<{ top: number; size: number }>;
        readonly status: string;
        readonly restarts: number;
      };
    }>;
}

/** The app's feature dialogs (`features/registry.ts`). */
const APP_DIALOGS = featureDialogs();

/**
 * The browser's own right-click menu ("Copy, Select all") has nothing for a
 * CAD app outside text fields, links and selected text, and it gets in the
 * way of right-button orbiting (the Crank preset). Our menus (timeline chips,
 * browser rows) open as before: they handle the event first. Dialogs in
 * portals are covered too, since the listener is on the window.
 */
/** Repeat last, as the dialog lists it: the name of the tool it happens to repeat doesn't belong there. */
function relabelRepeat(commands: AppCommand[]): AppCommand[] {
  return commands.map((c) => (c.id === 'repeatLast' ? { ...c, label: 'Repeat last' } : c));
}

function keepNativeMenuOut(event: MouseEvent) {
  const target = event.target instanceof Element ? event.target : null;
  if (isEditable(target) || target?.closest('a[href]')) return;
  if (globalThis.getSelection?.()?.toString()) return;
  event.preventDefault();
}

/** The app shell (P0-04, UI spec §2): app bar, toolbar, browser, viewport, timeline. */
/** Resolves after two animation frames: what just closed has left the screen (ADR-0092 §3). */
const twoFrames = () =>
  new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));

/** The shell, with the document's parameter names for every expression field (ADR-0096). */
export function AppShell(props: AppShellProps) {
  return (
    <ExpressionNamesProvider store={props.store}>
      <Shell {...props} />
    </ExpressionNamesProvider>
  );
}

// The chunks `Shell` loads on demand. At module level: the React Compiler can't compile a
// function with an `import()` in it (ADR-0159 §6); each is still called where it was.
const loadDrawingTools = () =>
  Promise.all([
    import('../sketch/tools/host'),
    import('../sketch/tools/SketchOverlay'),
    import('../sketch/tools/ConstraintGlyphs'),
    import('../sketch/tools/DimensionLabels'),
    import('../sketch/tools/SelectionOverlay'),
  ]);
const loadSolver = () => import('@extrudo/sketch/browser').then((m) => m.loadSketchSolver());
const loadStandardViews = () => import('../sheets/standardViews');

function Shell({
  store,
  session,
  model,
  viewport,
  autosave,
  file,
  platform,
  notify = () => {},
  pendingBodies,
  toasts,
  dialogs = APP_DIALOGS,
  kernel,
  readOnly,
  viewNotice,
}: AppShellProps) {
  const { choice, setChoice } = useTheme(platform.preferences);
  const browser = usePanel(platform.preferences, { key: 'browser', size: 248, min: 220, max: 480 });
  // The browser floats over the view's left edge: fitting frames the part it leaves open.
  const browserCover = browser.collapsed ? 0 : browser.size;
  useEffect(() => viewport.getState().setCover(browserCover), [viewport, browserCover]);
  // A kernel call the user is waiting on: the shell shows the busy cursor
  // (P6-17, ADR-0105 §2). A quiet wait (a panel that shows its own) is left out.
  const kernelBusy = useKernelWaits(kernel?.waits).some((wait) => !wait.quiet);
  const [parametersOpen, setParametersOpen] = useState(false);
  const [exportRequest, setExportRequest] = useState<ExportRequest>();
  const [modelExport, setModelExport] = useState<ModelExportRequest>();
  const [renderRequest, setRenderRequest] = useState<RenderRequest>();
  // Render Picture's own engine (ADR-0101 §6): one hidden WebGL canvas, made on the first render.
  const appRenderer = useMemo(() => createAppRenderer(), []);
  useEffect(() => () => appRenderer.dispose(), [appRenderer]);
  const [scriptExportOpen, setScriptExportOpen] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  // The person's installed plugins (P6-03 slice 2, ADR-0077 §4): session state over the
  // platform's store, read once here and again after every change the dialog makes.
  const plugins = useMemo(() => createPluginsStore(platform.plugins), [platform]);
  useEffect(() => void plugins.getState().refresh(), [plugins]);
  // The Settings dialog: open at its last section, or at a requested one (Plugins…, ADR-0090 §2).
  const [settingsOpen, setSettingsOpen] = useState<boolean | SectionId>(false);
  // "Change shortcut…" (a tile's right-click, a search row): the command Settings › Keyboard
  // records (ADR-0082's 2026-10-18 amendment).
  const [recordKey, setRecordKey] = useState<string>();
  const changeShortcut = (id: string) => {
    setRecordKey(id);
    setSettingsOpen('keyboard');
  };
  // The person's keys: `useKeymap` loads the stored overrides and follows later changes; the
  // live lookup reads them, so a key rebound in Settings › Keyboard reaches the commands, the
  // shortcuts and the menus without a reload (ADR-0159 §6).
  useKeymap(platform.preferences);
  const keysOf = useKeysFor();
  const installedPlugins = useStore(plugins, (s) => s.installed);
  // The custom features of the enabled plugins (ADR-0077 §6): a second, dynamic registry of
  // dialogs beside `dialogs`, and the plugin files the design carries (a stored feature's
  // dialog is generated from the design's own copy).
  const pluginFeatures = useMemo(() => pluginFeatureEntries(installedPlugins), [installedPlugins]);
  const designPluginFiles = useDesignPluginFiles(store);
  const pluginHint = useCallback(
    (feature: Feature) => {
      const id = pluginFileOf(feature);
      const manifest = id && designPluginFiles.files.get(id)?.manifest;
      return manifest ? `${manifest.name} ${manifest.version}` : undefined;
    },
    [designPluginFiles.files],
  );
  // The Create menu's "Plugins" items: one per custom feature (run like the Ctrl+K command).
  const pluginItems = useMemo(
    () =>
      pluginFeatures.map(({ command, spec, plugin }) => ({
        id: command,
        label: spec.label,
        icon: spec.icon as IconName,
        hint: `${plugin.name} ${plugin.version}`,
      })),
    [pluginFeatures],
  );
  const pluginSpecFor = useCallback(
    (feature: Feature) => specForPluginFeature(feature, designPluginFiles.files),
    [designPluginFiles.files],
  );
  // A plugin command (ADR-0077 §5) runs in the kernel worker on the model selection; what it
  // made goes in at the marker as one undo step. A ref, so the command list stays stable.
  const runPluginLater = useLater<(command: PluginCommand) => void>(() => {});
  const pluginEntries = useMemo(
    () =>
      kernel?.runPluginCommand
        ? pluginCommands(installedPlugins).map((command) => ({
            id: command.id,
            label: command.label,
            group: command.group,
            ...(command.hint !== undefined && { hint: command.hint }),
            run: () => runPluginLater.get()(command),
          }))
        : [],
    [installedPlugins, kernel, runPluginLater],
  );
  // "Update to <version>" (slice 3): the installed file replaces the design's older copy.
  const updatePlugin = useCallback(
    async (entry: DesignPlugin) => {
      const installed = plugins
        .getState()
        .installed?.find((p) => p.plugin.id === entry.manifest.id);
      if (!installed) return `${entry.manifest.name} is not installed.`;
      const outcome = await updatePluginInDesign({
        plugin: installed.plugin,
        bytes: await platform.plugins.bytes(installed.plugin.id),
        store,
        projects: platform.projects,
      }).catch((error: unknown) => ({
        message: error instanceof Error ? error.message : String(error),
      }));
      return outcome.message;
    },
    [plugins, platform, store],
  );
  const inDesign = useCallback(
    () =>
      designPlugins(
        store.getState().doc,
        (plugins.getState().installed ?? []).map((entry) => entry.plugin),
        attachmentBytes,
      ),
    [store, plugins],
  );
  // Macro recording (P5-05, ADR-0073 §4): session state, and what Stop wrote for its dialog.
  const macro = useMemo(() => createMacroStore(), []);
  const recording = useStore(macro, (s) => s.recording);
  const [recorded, setRecorded] = useState<Recorded>();
  const versionContext = useMemo<VersionContext>(
    () => ({ store, autosave, projects: platform.projects }),
    [store, autosave, platform],
  );
  // Adding a font to the design from a text's Font select (P4-03b, ADR-0061 §3).
  const fontPicker = useMemo<FontPicker>(
    () => ({ files: platform.files, projects: platform.projects }),
    [platform],
  );
  /** The File menu's Import, which is the Insert tab's tile (P4-06). */
  const startImportLater = useLater<(picked?: File) => void>(() => {});
  /** The File menu's Export Design as Script (P5-05). */
  const exportScriptLater = useLater<() => void>(() => {});
  // The Home tab's file commands (ADR-0079): the model's export too (P2-12), versions
  // (P2-14), an import (P4-06), the script export (P5-05) and plugins (P6-03).
  const fileActions = useMemo(
    () => ({
      ...file,
      exportModel: () => setModelExport({}),
      importModel: () => startImportLater.get()(),
      exportScript: () => exportScriptLater.get()(),
      saveVersion: () => setVersionsOpen(true),
      versionHistory: () => setVersionsOpen(true),
      plugins: () => setSettingsOpen('plugins'),
    }),
    [file, startImportLater, exportScriptLater],
  );
  // Text needs its font before it has curves or ink (P4-03): a font that arrives
  // late brings the sketch drawing and its profiles back with it.
  const fontsVersion = useStore(fontsStore, (s) => s.version);
  // The Text tool's panel opens from the tool's own click (P4-03), which
  // touches no store this component reads: subscribe, so it appears.
  const textOpen = useStore(textDraftStore, (s) => s.open);
  // The Import Drawing tool's panel opens from the file it picked (P4-06).
  const importOpen = useStore(importDrawingStore, (s) => s.open);
  const bodies = useStore(model, (s) => s.bodies);
  const recomputeFinished = useRecomputeFinished(model);
  const sketchReports = useStore(model, (s) => s.sketches);
  const constructionReports = useStore(model, (s) => s.construction);
  const canvasReports = useStore(model, (s) => s.canvases);
  const featureStatuses = useStore(model, (s) => s.features);
  const doc = useStore(store, (s) => s.doc);
  const mode = useStore(session, (s) => s.mode);
  // The selected toolbar tab: its tabs are in the top bar, its tools in the row below (ADR-0079).
  const [toolbarTab, setToolbarTab] = useToolbarTab(mode);
  const activeSketchId = useStore(session, (s) => s.activeSketchId);
  // The drawing (P6-24, ADR-0143): the sheet shown while the mode is `sheet`.
  const activeSheetId = useStore(session, (s) => s.activeSheetId);
  const sheetMode = mode === 'sheet' && activeSheetId !== undefined;
  const [newSheetsOpen, setNewSheetsOpen] = useState(false);
  const [sheetExport, setSheetExport] = useState<SheetExportRequest>();
  const sheetControl = useRef<SheetCanvasControl | undefined>(undefined);
  const sheetNameField = useRef<HTMLInputElement>(null);
  // What a sheet's `{version}` writes (S5): the newest saved version's name ("V3"), read on
  // entering the drawing and whenever the Versions dialog closes; the export reads it again.
  const newestVersion = useCallback(async (): Promise<string | undefined> => {
    const [newest] = await platform.projects.versions(store.getState().doc.id);
    return newest ? versionLabel(newest) : undefined;
  }, [platform.projects, store]);
  const [sheetVersion, setSheetVersion] = useState<string>();
  useEffect(() => {
    if (!sheetMode || versionsOpen) return;
    let live = true;
    newestVersion().then(
      (v) => live && setSheetVersion(v),
      () => live && setSheetVersion(undefined),
    );
    return () => {
      live = false;
    };
  }, [sheetMode, versionsOpen, newestVersion]);
  /** The export's fields and Mass (S5): the newest version and the filament, as of now. */
  const sheetFields = useCallback(async (): Promise<SheetFieldExtras> => {
    const version = await newestVersion().catch(() => undefined);
    const density = sheetDensity(store.getState().doc, materialStore(platform.preferences).get());
    return {
      ...(version !== undefined && { version }),
      ...(density !== undefined && { density }),
    };
  }, [newestVersion, store, platform.preferences]);
  const [sheetMenu, setSheetMenu] = useState<{
    at: { x: number; y: number };
    slots: readonly (MarkingSlot | undefined)[];
    radial: boolean;
  }>();
  const activeTool = useStore(session, (s) => s.activeTool);
  const picking = activeTool === CREATE_SKETCH;
  const drawing = mode === 'sketch' && isSketchTool(activeTool);
  const projecting = mode === 'sketch' && isProjectTool(activeTool);
  const measuring = mode === 'model' && activeTool === MEASURE_TOOL;
  // Annotate runs in the model and in an open sketch (ADR-0126 §6–7).
  const annotating = activeTool === ANNOTATE_TOOL;
  // A view tool running on the sheet (P6-24 S2).
  const sheetToolRunning = mode === 'sheet' && SHEET_TOOLS.has(activeTool ?? '');
  // What is edited in place, or drafted by the Annotate tool (ADR-0126 §6): view state.
  const annotationsUi = useMemo(() => createAnnotationsUi(), []);
  // The open sketch for the browser rows and Look At, which run outside a render.
  const openSketchLater = useLater<OpenSketch | undefined>(undefined);
  useEffect(() => {
    if (!annotating) annotationsUi.getState().setDraft(undefined);
  }, [annotating, annotationsUi]);
  const annotationActions = useMemo(
    () =>
      createAnnotationActions({
        store,
        session,
        model,
        viewport,
        ui: annotationsUi,
        notify: (message) => notify('error', message),
        openSketch: () => openSketchLater.get(),
      }),
    [store, session, model, viewport, annotationsUi, notify, openSketchLater],
  );
  // A deleted or undone annotation leaves the selection.
  useEffect(
    () =>
      store.subscribe((s, prev) => {
        if (s.doc.annotations === prev.doc.annotations) return;
        const ids = new Set((s.doc.annotations ?? []).map((a) => a.id as string));
        const current = session.getState().selection;
        const next = pruneAnnotations(current, ids);
        if (next !== current) session.getState().select([...next], 'replace');
        const editing = annotationsUi.getState().editing;
        if (editing && !ids.has(editing)) annotationsUi.getState().edit(undefined);
      }),
    [store, session, annotationsUi],
  );
  const sectioning = mode === 'model' && activeTool === SECTION_TOOL;
  const printing = mode === 'model' && activeTool === PRINT_INFO_TOOL;
  const tolerancing = mode === 'model' && activeTool === TOLERANCE_TOOL;
  const overhanging = mode === 'model' && activeTool === OVERHANG_TOOL;
  const thickening = mode === 'model' && activeTool === THICKNESS_TOOL;
  const customizing = mode === 'model' && activeTool === CUSTOMIZER_TOOL;
  // The first-run tutorial (P3-12): it reads the design, so it needs no hooks into the tools.
  const tutorial = useTutorial({ store, session, preferences: platform.preferences });
  // A design with nothing in it starts the tour in place; any other opens a new design for it.
  const startTutorial = () => {
    if (doc.features.length === 0 || !file.startTutorial) tutorial.start();
    else file.startTutorial();
  };
  const showConstraints = useStore(viewport, (s) => s.sketchConstraints);
  const showDimensions = useStore(viewport, (s) => s.sketchDimensions);
  const showProfiles = useStore(viewport, (s) => s.sketchProfiles);
  const selection = useStore(session, (s) => s.selection);

  const stores = useMemo<SketchModeStores>(
    () => ({ store, session, viewport, model }),
    [store, session, viewport, model],
  );
  // An undo, a redo or a restore that takes the open sheet away opens its neighbour, or ends
  // the drawing with the last one (P6-24).
  useEffect(
    () =>
      store.subscribe((s, prev) => {
        if (s.doc.sheets !== prev.doc.sheets) keepSheetOpen(stores, prev.doc.sheets ?? []);
      }),
    [store, stores],
  );

  // The drawing-tool host (P1-02). Made in an effect so Strict Mode's second mount gets a live
  // one. The overlay comes from the same chunk and renders directly: a lazy component would
  // suspend on the first tool, and React holds a suspended boundary back for a moment, long
  // enough to lose the first keys typed into the heads-up box.
  const [tools, setTools] = useState<DrawingTools>();
  const host = tools?.host;
  useEffect(() => {
    let h: ToolHost | undefined;
    let cancelled = false;
    loadDrawingTools().then(
      ([
        { createToolHost },
        { SketchOverlay },
        { ConstraintGlyphs },
        { DimensionLabels },
        { SelectionOverlay },
      ]) => {
        if (cancelled) return;
        h = createToolHost({
          store,
          session,
          viewport,
          loadSolver,
          // The shown construction axes and points before the sketch (ADR-0093
          // slice 2), read at every pick from the current state.
          constructionDatums: () =>
            constructionDatumSources(
              store.getState().doc,
              model.getState().construction,
              session.getState().activeSketchId,
            ),
        });
        setTools({
          host: h,
          Overlay: SketchOverlay,
          Glyphs: ConstraintGlyphs,
          Labels: DimensionLabels,
          Selection: SelectionOverlay,
        });
      },
    );
    return () => {
      cancelled = true;
      h?.dispose();
    };
  }, [store, session, viewport, model]);

  // Projected geometry follows the model (P2-09): after each recompute of the current
  // document, the host brings the sketches in line with the kernel's reports.
  useEffect(() => {
    if (!host) return;
    const sync = (s: ReturnType<typeof model.getState>) => {
      if (s.status === 'ready' && s.doc === store.getState().doc) host.syncProjections(s.sketches);
    };
    sync(model.getState());
    return model.subscribe((s, previous) => {
      if (s.doc !== previous.doc || s.sketches !== previous.sketches) sync(s);
    });
  }, [host, model, store]);

  // `run` changes every render; commands reach the latest one through a ref.
  const runLater = useLater<(tool: ToolId) => void>(() => {});
  const startTutorialRef = useRef<() => void>(() => {});
  const openJointCheckRef = useRef<(id?: JointId, run?: boolean) => void>(() => {});
  /** A body menu's Convert to Solid… (P4-13): selection and `run` live later in the component. */
  const convertToSolidRef = useRef<(id: BodyId) => void>(() => {});
  /** Canvas's tool, which picks its picture before its dialog opens. */
  const startCanvasRef = useRef<() => void>(() => {});
  // Feature dialogs (P2-05): one controller; while a dialog is open, picks go to its fields.
  const { controller: dialog, open: dialogOpen } = useFeatureDialogs({
    store,
    session,
    model,
    viewport,
    dialogs,
    specFor: pluginSpecFor,
    kernel,
    notify,
  });
  // A model file the home screen's Import… made this design for (ADR-0083 §4): its
  // Import dialog opens once the dialogs can.
  useEffect(() => {
    if (!dialog) return;
    const picked = takeModelImport(doc.id);
    if (picked) startImportLater.get()(picked);
  }, [dialog, doc.id, startImportLater]);
  // The model's bodies with their names (ADR-0030): new bodies get stored names as soon as a
  // recompute shows them, amended into the undo step that made them.
  useEffect(() => followBodyNames(store, model), [store, model]);
  // The active and the isolated component follow the document: an undo, a delete or a version
  // restore that removes one clears it (P6-05 S4, ADR-0081 §6).
  useEffect(() => followComponentSession(store, session), [store, session]);
  const activeComponent = useStore(session, (s) => s.activeComponent);
  const isolatedComponent = useStore(session, (s) => s.isolatedComponent);
  const bodyList = useMemo(
    () => bodyEntries(doc, bodies, model.getState().origins),
    [doc, bodies, model],
  );
  // Until the first recompute has finished the browser lists the bodies the last one made
  // (the model cache, ADR-0078) as pending rows; everything else sees only computed bodies.
  const recomputed = useRecomputeFinished(model);
  const browserBodies = useMemo(
    () => (recomputed || !pendingBodies ? bodyList : pendingBodyEntries(doc, pendingBodies)),
    [recomputed, pendingBodies, bodyList, doc],
  );
  const bodyMeta = useMemo(() => bodyMetaOf(bodyList), [bodyList]);
  const bodyListLater = useLater(bodyList);
  // Measure and inspect (P2-13): the kernel measures the selected topology, for the status
  // bar's size readout and the Measure panel; sketch entities, axes and planes are measured
  // here (P3-17). Outside Measure the status bar's question waits for a still selection.
  const inspection = useInspection(
    kernel,
    selection,
    bodies,
    mode === 'model' && !dialogOpen,
    measuring ? 0 : SIZE_DELAY_MS,
  );
  const bodyName = useMemo(() => {
    const names = new Map(bodyList.map((b) => [b.id, b.meta.name]));
    return (id: BodyId) => names.get(id);
  }, [bodyList]);
  const measured = useMemo(() => {
    if (mode !== 'model' || dialogOpen)
      return measureState(
        [],
        inspection,
        () => undefined,
        () => '',
      );
    const ctx = { doc, sketches: sketchReports, construction: constructionReports };
    return measureState(
      selection,
      inspection,
      (item) => {
        const measure = analyticItem(item, ctx);
        if (!measure) return undefined;
        return { item: measure, label: pickName(item as GeomRef, { doc }) ?? item.kind };
      },
      (t) => {
        const body = bodyName(t.body) ?? 'Body';
        return t.kind === 'body' ? body : `${TOPOLOGY_NOUNS[t.kind]} ${t.index + 1} · ${body}`;
      },
    );
  }, [mode, dialogOpen, selection, inspection, doc, sketchReports, constructionReports, bodyName]);
  // The sketch slice's plane (P4-12, ADR-0031 §5): the open sketch's frame while
  // sketch mode is active — the palette's Slice cuts the bodies there.
  const slice = useMemo(() => {
    if (mode !== 'sketch' || !activeSketchId) return undefined;
    const feature = doc.features.find((f) => f.id === activeSketchId);
    const sketch = feature ? readSketch(feature) : undefined;
    return feature && sketch
      ? sketchFrame(feature.id, sketch.plane, sketchReports, constructionReports)
      : undefined;
  }, [mode, activeSketchId, doc, sketchReports, constructionReports]);
  // Section analysis (P3-09): a clipping plane over the model, view state kept in the viewport
  // store. The tool's panel and arrow are open while `sectioning`; the section outlasts them.
  const section = useSection({
    session,
    viewport,
    doc,
    bodies,
    construction: constructionReports,
    kernel,
    notify,
    active: sectioning,
    model: mode === 'model',
    slice,
  });
  // 3D-print aids (P3-10): weight and filament estimates, and the overhang shading (view state
  // in the viewport store, like the section).
  const printInfo = usePrintInfo({
    kernel,
    preferences: platform.preferences,
    doc,
    selection,
    bodyList,
    meshes: bodies,
    active: printing,
  });
  /** Opens the Section Analysis panel on the section as it is (the browser's row). */
  const openSection = () => {
    if (mode !== 'model') return;
    if (picking) cancelCreateSketch(stores);
    dialog?.cancel();
    session.getState().setTool(SECTION_TOOL);
  };
  const sectionPlane = (index: number) => {
    const plane = section.rows[index]?.state.plane;
    return plane
      ? planeName(plane, {
          construction: (id) => doc.features.find((f) => f.id === id)?.name,
          faceBody: (face) => {
            const found = (Object.entries(bodies) as [BodyId, BodyMesh][]).find(([, mesh]) =>
              mesh.faceIds?.includes(face),
            );
            return found && bodyName(found[0]);
          },
        })
      : 'Plane';
  };
  const sectionOn = section.box ? section.box.state.on : section.rows.some((r) => r.state.on);
  const sectionEntry =
    section.rows.length > 0 || section.box
      ? {
          label: section.box
            ? 'Section · Box'
            : section.rows.length > 1
              ? `Section · ${section.rows.length} planes`
              : `Section · ${sectionPlane(0)}`,
          on: sectionOn,
          active: sectioning,
          onToggle: () => section.setAllOn(!sectionOn),
          onEdit: () => openSection(),
          onRemove: section.removeAll,
        }
      : undefined;
  useLaterValue(bodyListLater, browserBodies);
  const bodyActions = useMemo(
    () => ({
      ...createBodyActions({ store, session }, () => bodyListLater.get(), notify),
      // A body's menu exports it (P2-12).
      exportBodies: (ids: readonly BodyId[]) => setModelExport({ bodies: ids }),
      // A body's menu opens Mesh to Solid with the body picked (P4-13, ADR-0097 §5);
      // the selection and `run` are defined later, so the menu reaches them through a ref.
      convertToSolid: (id: BodyId) => convertToSolidRef.current(id),
    }),
    [store, session, notify, bodyListLater],
  );
  // Delete with only faces of solid bodies selected makes a Remove Faces
  // feature in one step (P4-13, ADR-0099 §7); the pick rule takes a whole
  // round or hole for one clicked face.
  const faceActions = useMemo(
    () => createFaceActions({ store, session }, kernel, () => bodies, notify),
    [store, session, kernel, bodies, notify],
  );
  // The named views (ADR-0008's amendment): the browser's rows, the nav bar's
  // menu and the commands' shared actions.
  const viewActions = useMemo(
    () => createViewActions(store, viewport, notify),
    [store, viewport, notify],
  );
  const namedViewEntries = useMemo(
    () => ({
      views: doc.views,
      restore: (id: ViewId) => viewActions.restore(id),
      save: (name: string) => viewActions.save(name),
    }),
    [doc.views, viewActions],
  );
  const componentList = useMemo(() => componentRows(doc, bodyList).rows, [doc, bodyList]);
  const componentListLater = useLater(componentList);
  useLaterValue(componentListLater, componentList);
  const componentActions = useMemo(
    () =>
      createComponentActions(
        { store, session },
        (id) =>
          componentListLater
            .get()
            .find((r) => r.component.id === id)
            ?.bodies.map((b) => b.id) ?? [],
        notify,
      ),
    [store, session, notify, componentListLater],
  );
  // Joints (P6-05, ADR-0081 §4): the Joint dialog, the browser's rows and the view's axes.
  const componentOfBody = useMemo(() => {
    const of = new Map(bodyList.map((b) => [b.id, b.component]));
    return (id: BodyId) => of.get(id);
  }, [bodyList]);
  const { controller: jointDialog, open: jointOpen } = useJointDialog({
    store,
    session,
    model,
    viewport,
    kernel: kernel && {
      reference: (body, kind, index) => kernel.reference(body, kind, index),
      resolveJoint: (joint) => kernel.resolveJoint?.(joint) ?? Promise.resolve(undefined),
    },
    componentOf: componentOfBody,
    notify,
  });
  // The joint pose (P6-05 J2, ADR-0081 §4): which joint's panel is open; the pose itself is
  // `viewport.jointPose`, view state that any tool, dialog or sketch clears.
  const [poseJointId, setPoseJointId] = useState<JointId>();
  const openPose = useCallback(
    (id: JointId) => {
      jointDialog?.cancel();
      dialog?.cancel();
      setPoseJointId(id);
      viewport.getState().setJointPose({ joint: id, value: 0 });
    },
    [jointDialog, dialog, viewport],
  );
  const closePose = useCallback(() => {
    setPoseJointId(undefined);
    viewport.getState().setJointPose(undefined);
  }, [viewport]);
  useEffect(() => followJointPose(store, model, viewport), [store, model, viewport]);
  const jointActions = useMemo(
    () =>
      jointDialog &&
      createJointActions({ store, model, dialog: jointDialog, pose: openPose }, notify),
    [store, model, jointDialog, notify, openPose],
  );
  const jointReports = useStore(model, (s) => s.joints);
  const [hoveredJoint, setHoveredJoint] = useState<JointId>();
  const jointRowsOf = useCallback(
    (component: ComponentId): JointRow[] =>
      jointRows(doc, component, jointReports, componentOfBody),
    [doc, jointReports, componentOfBody],
  );
  // Ctrl+K "Pose Joint": the hovered joint row's, else the only revolute or slider joint.
  const poseCommand = useMemo(
    () => ({
      run() {
        const posable = (doc.joints ?? []).filter((j) => j.type !== 'rigid' && !j.suppressed);
        const hovered = posable.find((j) => j.id === hoveredJoint);
        const only = posable.length === 1 ? posable[0] : undefined;
        const joint = hovered ?? only;
        if (joint) openPose(joint.id);
        else if (posable.length === 0) notify('info', 'Make a revolute or slider joint first.');
        else notify('info', "Choose Pose… on a joint's row in the browser.");
      },
    }),
    [doc.joints, hoveredJoint, openPose, notify],
  );
  const placementActions = useMemo(
    () =>
      dialog
        ? createPlacementActions({
            store,
            session,
            dialog,
            members: (id) =>
              componentListLater
                .get()
                .find((r) => r.component.id === id)
                ?.bodies.map((b) => b.id) ?? [],
            notify,
          })
        : undefined,
    [store, session, dialog, notify, componentListLater],
  );
  const selectedAnnotations = useMemo(
    () => new Set(selection.filter((item) => item.kind === 'annotation').map((item) => item.id)),
    [selection],
  );
  const selectedBodyIds = useMemo(
    () => selection.filter((item) => item.kind === 'body').map((item) => item.id as BodyId),
    [selection],
  );
  // Delete on a selection that is only faces of solid bodies (P4-13, ADR-0099 §7);
  // a selection that mixes faces with other kinds keeps Delete's own behaviour. Selected
  // annotations don't count here: Delete takes them along (ADR-0126 §6).
  const selectedNotes = useMemo(
    () =>
      selection.filter((item) => item.kind === 'annotation').map((item) => item.id as AnnotationId),
    [selection],
  );
  const facesRemovable = useMemo(
    () =>
      selectedBodyIds.length === 0 &&
      faceActions.applies(selection.filter((item) => item.kind !== 'annotation')),
    [selectedBodyIds, faceActions, selection],
  );
  // Delete in the model: the selected notes, and the bodies (a Remove feature) or the faces
  // (Remove Faces) it would delete anyway, all one undo step.
  const removeModelSelection = useCallback(() => {
    const notes = selectedNotes.length > 0 ? removeAnnotation({ ids: selectedNotes }) : undefined;
    const noun = (n: number, one: string, many: string) => (n === 1 ? one : many);
    const label = (other: string) =>
      `Delete ${noun(selectedNotes.length, 'annotation', 'annotations')} and ${other}`;
    if (selectedBodyIds.length > 0) {
      if (!notes) {
        bodyActions.remove(selectedBodyIds);
        return;
      }
      const state = store.getState();
      state.beginTransaction(label(noun(selectedBodyIds.length, 'body', 'bodies')));
      try {
        state.dispatch(notes);
        bodyActions.remove(selectedBodyIds);
        state.commitTransaction();
      } catch (error) {
        state.cancelTransaction();
        throw error;
      }
    } else if (facesRemovable) {
      const faces = selection.filter((item) => item.kind !== 'annotation');
      void faceActions.remove(
        faces,
        notes && {
          label: label(noun(faces.length, 'face', 'faces')),
          commands: [notes as Command<unknown>],
        },
      );
    } else if (notes) store.getState().dispatch(notes);
  }, [selectedNotes, selectedBodyIds, facesRemovable, selection, bodyActions, faceActions, store]);
  // The component all the selected bodies share, if they share one (activate and isolate act on it).
  const selectedComponent = useMemo(() => {
    if (selectedBodyIds.length === 0) return undefined;
    const owners = new Set(
      selectedBodyIds.map((id) => bodyList.find((b) => b.id === id)?.component),
    );
    const [only] = [...owners];
    return owners.size === 1 && only !== undefined ? only : undefined;
  }, [selectedBodyIds, bodyList]);
  const selectedComponentName = doc.components?.find((c) => c.id === selectedComponent)?.name;
  // The Project tool (P2-09) picks body edges, faces, vertices and bodies in the open sketch;
  // Intersect (P4-12) faces and bodies. "Keep linked" off makes the next picks an include.
  const [keepLinked, setKeepLinked] = useState(true);
  const project = useProjectTool({
    store,
    session,
    viewport,
    kernel,
    notify,
    tool: projecting && isProjectTool(activeTool) ? activeTool : undefined,
    sketchId: activeSketchId,
    linked: keepLinked,
  });
  // Redefine Plane (P2-11): Create Sketch's plane pick, for an existing sketch. It shows and
  // picks the bodies before the sketch, which can only lie on what comes before it.
  const [redefining, setRedefining] = useState<FeatureId>();
  useEffect(() => {
    if (activeTool !== CREATE_SKETCH) setRedefining(undefined);
  }, [activeTool]);
  const redefineBase = useBodiesBefore({
    active: picking && redefining !== undefined,
    featureId: redefining,
    store,
    kernel,
  });
  // Editing a feature shows and picks the bodies before it (the preview's base), and so
  // does the Project tool in a sketch that later features build on.
  const sceneBodies = project.bodies ?? redefineBase ?? dialogBodies(dialogOpen, bodies);
  // Isolation (P6-05 S4, ADR-0081 §6): the view, its picking and Fit see only the isolated
  // component's bodies (a body the list doesn't know, a preview's, stays).
  const shownBodies = useMemo(() => {
    if (isolatedComponent === undefined) return sceneBodies;
    const owner = new Map(bodyList.map((b) => [b.id, b.component]));
    return Object.fromEntries(
      Object.entries(sceneBodies).filter(([id]) => {
        const has = owner.has(id as BodyId);
        return !has || owner.get(id as BodyId) === isolatedComponent;
      }),
    ) as typeof sceneBodies;
  }, [sceneBodies, isolatedComponent, bodyList]);
  const overhang = useOverhang({
    viewport,
    doc,
    bodies: shownBodies,
    meta: bodyMeta,
    model: mode === 'model',
    session,
    kernel,
    notify,
  });
  // The wall-thickness check (P5-06): view state like the overhang's, measured on the display
  // meshes with the picking BVHs (no kernel call).
  const thickness = useThickness({
    viewport,
    doc,
    bodies: shownBodies,
    meta: bodyMeta,
    model: mode === 'model',
    preferences: platform.preferences,
  });
  // A joint's clearance check (P6-05 J3, ADR-0081 §4): asked of the kernel worker on demand.
  const jointCheck = useJointCheck({
    viewport,
    doc: () => doc,
    bodies: () => Object.keys(bodies) as BodyId[],
    componentOf: componentOfBody,
    kernel:
      kernel?.checkJoint && kernel.cancelCheck
        ? {
            checkJoint: (request, onProgress) =>
              (kernel.checkJoint as JointCheckKernel['checkJoint'])(request, onProgress),
            cancelCheck: () => kernel.cancelCheck?.(),
          }
        : undefined,
    open: poseJointId !== undefined,
  });
  // Its marks at the pose shown: as built (0) until the pose preview (J2) can show another.
  const dialogItems = useDialogItems(dialogOpen, shownBodies);
  const canSlicer = platform.openInSlicer !== undefined;
  const ready = useMemo(() => {
    const tools = new Set<string>(
      dialogs
        .list()
        .map((spec) => spec.command)
        .filter((c): c is ToolId => typeof c === 'string'),
    );
    // Send to Slicer (P6-02) is ready where the platform can launch one.
    if (canSlicer) tools.add('slicer');
    // Render Picture is ready everywhere: the app renders itself (ADR-0101 §6).
    tools.add('render');
    return tools;
  }, [dialogs, canSlicer]);
  // The dialogs' commands: kept while the dialogs, the plugin features and the keys stay, and
  // running the latest `run` (ADR-0159 §6).
  const dialogCommands = useMemo(
    () =>
      [...dialogs.list(), ...pluginFeatures.map((entry) => entry.spec)].flatMap((spec) => {
        const c = spec.command;
        if (typeof c === 'string') return [];
        return [
          {
            id: c.id,
            label: c.label,
            group: c.group,
            keywords: `${c.group} ${c.hint}`,
            icon: <ToolIcon name={c.icon} category={c.category} size={16} />,
            keys: keysOf(c.id),
            run: () => runLater.get()(c.id as ToolId),
          },
        ];
      }),
    [dialogs, pluginFeatures, keysOf, runLater],
  );
  // A dialog stops a nav tool, like any command.
  useEffect(() => {
    if (dialogOpen || jointOpen) viewport.getState().setTool(undefined);
  }, [dialogOpen, jointOpen, viewport]);
  // Feature dialogs belong to the model: entering another mode (opening a sketch from the
  // timeline, say) ends one.
  useEffect(() => {
    if (mode !== 'model') dialog?.cancel();
    if (mode !== 'model') jointDialog?.cancel();
  }, [mode, dialog, jointDialog]);

  // A document change can make a notification's action stale (or valid again): an open
  // history panel asks again (P3-17, ADR-0041).
  const history = toasts?.history;
  useEffect(() => {
    if (!history) return;
    return store.subscribe((s, prev) => {
      if (s.doc !== prev.doc) history.getState().recheck();
    });
  }, [store, history]);

  // Deleting a dimension another expression uses is refused; say why. Selected notes go with
  // the sketch's selected geometry, one undo step (ADR-0126 §7).
  const remove = useMemo(
    () => () => {
      const selection = stores.session.getState().selection;
      const notes = selection
        .filter((item) => item.kind === 'annotation')
        .map((item) => item.id as AnnotationId);
      // Both only when the sketch's own Delete takes something (a profile, say, it doesn't).
      const both =
        notes.length > 0 &&
        selectedEntities(stores).length +
          selectedConstraints(stores).length +
          selectedDimensions(stores).length >
          0;
      const state = stores.store.getState();
      if (both) {
        state.beginTransaction(
          `Delete ${notes.length === 1 ? 'annotation' : 'annotations'} and sketch geometry`,
        );
      }
      try {
        if (notes.length > 0) state.dispatch(removeAnnotation({ ids: notes }));
        // Through the host, so the sketch re-solves in the same step.
        deleteSelection(stores, host && ((command) => host.apply(command)));
        if (both) state.commitTransaction();
      } catch (error) {
        if (both) state.cancelTransaction();
        if (!(error instanceof CommandError)) throw error;
        notify('error', error.message);
      }
    },
    [stores, notify, host],
  );
  // Parameter edits re-solve the sketches whose dimensions they change (P1-07).
  const apply = (command: Command<unknown>) => {
    if (host) host.apply(command);
    else store.getState().dispatch(command);
  };
  // The Customizer panel (P4-07): the exposed parameters and the configurations.
  // Every write goes through the same `apply`, so a slider or a configuration
  // re-solves the sketches that use the parameter in its own undo step.
  const customizer = useCustomizer({ store, apply });
  // The Tolerance panel (P4-08): its writes are parameter writes, so they go through the same
  // `apply` (ADR-0059).
  const tolerance = useTolerance({ doc, apply });

  // Commands (P1-14): the shortcuts and the search (Ctrl+K, S, the top bar's button) run the
  // same list.
  const construction = useHostState(host, (s) => s.construction);
  const [search, setSearch] = useState<SearchOpen>();
  const [recent, setRecent] = useState<string[]>([]);
  // Repeat last (P3-11): the last tool run through the commands or the toolbar.
  const [lastTool, setLastTool] = useState<string>();
  const markingStyle = useMarkingStyle(platform.preferences);
  const markingSlots = useMarkingSlots(platform.preferences);
  const [pinned, setPinned] = useState<string[]>(() =>
    platform.preferences.get<string[]>(PINS_KEY, DEFAULT_PINS),
  );
  const [assemblyHint, setAssemblyHint] = useState(() =>
    platform.preferences.get<boolean>(ASSEMBLY_HINT_KEY, true),
  );
  const dismissAssemblyHint = () => {
    platform.preferences.set(ASSEMBLY_HINT_KEY, false);
    setAssemblyHint(false);
  };
  const togglePin = (id: string) =>
    setPinned((pins) => {
      const next = pins.includes(id) ? pins.filter((p) => p !== id) : [...pins, id];
      platform.preferences.set(PINS_KEY, next);
      return next;
    });
  // S opens the search at the pointer: the last place it was seen over the page.
  const pointer = useLater<{ x: number; y: number } | undefined>(undefined);
  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      pointer.set({ x: event.clientX, y: event.clientY });
    };
    window.addEventListener('pointermove', onMove);
    return () => window.removeEventListener('pointermove', onMove);
  }, [pointer]);
  // Replacing the whole document is one undo step of its own (ADR-0036, and a
  // linked folder's "Load from disk", P4-09), so whatever holds a transaction
  // open ends first. The linked folder's toast button is clicked from the
  // notification store, outside this tree, so the step is registered there too.
  const endTransaction = useCallback(() => {
    dialog?.cancel();
    if (session.getState().activeTool === CREATE_SKETCH) cancelCreateSketch(stores);
    if (session.getState().mode === 'sketch') finishSketch(stores);
  }, [dialog, session, stores]);
  useEffect(() => setRestoreGuard(endTransaction), [endTransaction]);
  // Undoing past where the recording started ends it (P5-05): there is nothing left to record.
  useEffect(() => {
    if (endedByUndo(macro.getState().recording, doc)) {
      macro.getState().stop();
      notify('info', 'Macro recording ended: you undid past where it started.');
    }
  }, [doc, macro, notify]);
  // Tiles left out: Record or Stop (one at a time), and a Home tab file command the page
  // doesn't offer here (Save to Linked Folder with no folder; ADR-0079).
  const macroHidden = useMemo<ReadonlySet<string>>(
    () =>
      new Set([
        recording ? 'recordMacro' : 'stopMacro',
        ...Object.entries(FILE_COMMANDS)
          .filter(([, action]) => !fileActions[action])
          .map(([id]) => id),
      ]),
    [recording, fileActions],
  );
  // The waiting update (the toast and the app menu strip's Restart / Reload).
  const updates = platform.updates;
  // The desktop app's own commands (ADR-0075, 2026-10-09). Quit saves every design first, as
  // the update toast's Restart does, and refuses when a save failed.
  const desktop = platform.desktop;
  const quitApp = useCallback(async () => {
    if (!(await saveEverything())) {
      notify('error', "Couldn't save before quitting. Your latest changes are still open.");
      return;
    }
    platform.menus?.quit();
  }, [platform.menus, notify]);
  const [recentNames, setRecentNames] = useState<readonly string[]>([]);
  useEffect(() => {
    if (!desktop) return;
    let alive = true;
    const refresh = () =>
      void desktop
        .recentFiles()
        .then((list) => alive && setRecentNames(list.map((entry) => entry.name)))
        .catch(() => {});
    refresh();
    const off = desktop.onRecentChanged(refresh);
    return () => {
      alive = false;
      off();
    };
  }, [desktop]);
  const recentFiles = useMemo(
    () =>
      desktop && {
        names: recentNames,
        onOpen: (index: number) => desktop.openRecent(index, recentNames[index] ?? ''),
        onClear: () => void desktop.clearRecent(),
      },
    [desktop, recentNames],
  );
  const [aboutOpen, setAboutOpen] = useState(false);
  // Report a Bug (ADR-0092): the screenshot is taken before the dialog opens, so it is not in it.
  const [bugReport, setBugReport] = useState<{ open: boolean; screenshot: Blob | null }>({
    open: false,
    screenshot: null,
  });
  // In the drawing the web build attaches the sheet, not the 3D view hidden under it.
  const capture = useCallback(async (): Promise<Blob | null> => {
    try {
      const inSheet = session.getState().mode === 'sheet';
      return (
        (await platform.desktop?.capturePage()) ??
        (inSheet
          ? await sheetControl.current?.snapshot(1600)
          : await viewport.getState().snapshot?.(1600)) ??
        null
      );
    } catch {
      return null;
    }
  }, [platform.desktop, viewport, session]);
  // Two frames before a capture, so the menu that was just closed (or the dialog and its
  // overlay on a retake) are gone from the window capture.
  const openBugReport = async () => {
    await twoFrames();
    const screenshot = await capture();
    setBugReport({ open: true, screenshot });
  };
  const retakeBugReport = async () => {
    setBugReport((s) => ({ ...s, open: false }));
    await openBugReport();
  };
  useEffect(() => watchWindowErrors(errorLog), []);
  // The recent-actions log (ADR-0127): commands, undo steps, mode and tool changes.
  useEffect(() => watchActions({ store, session }), [store, session]);
  // The About dialog reads the kernel worker's status and WASM heap (the Recomputer's client).
  const kernelClient = kernel?.client;
  const kernelInfo = useMemo(
    () =>
      kernelClient &&
      (async () => ({
        status: kernelClient.status,
        restarts: kernelClient.restarts,
        heap: await kernelClient.heap(),
      })),
    [kernelClient],
  );
  const displayAccess = useMemo(() => storeAccess(viewport), [viewport]);
  // Undo with a feature or Joint dialog open only cancels it (ADR-0027's amendment): its
  // draft is the change on screen but isn't in the history, so undo took the step before
  // it, often a whole sketch's edits (issue #176). Redo ends the dialog, then redoes. The
  // keys, the search, the marking menu and the top bar's buttons all run these.
  // Undo right after Finish Sketch reopens the sketch at its last edit (ADR-0010's
  // amendment of 2026-11-06); the next Undo takes back one edit.
  // The drawing's sheet actions (P6-24): the sheet tabs', the browser rows' and Ctrl+K's.
  // Export PDF and Export This Sheet open the export dialog (mock-up 4) on those sheets.
  // New drawing's bodies: those at the marker that are shown, by name (S2).
  const newSheetBodies = useMemo(
    () =>
      newSheetsOpen
        ? shownBodyIds(doc, Object.keys(bodies) as BodyId[]).map((id) => ({
            id,
            name: doc.bodies[id]?.name ?? 'Body',
          }))
        : [],
    [newSheetsOpen, doc, bodies],
  );
  const sheetViewsKernel =
    kernel?.sheetViews && kernel.cancelSheetViews && kernel.bodyVersions
      ? (kernel as SheetViewsKernel)
      : undefined;
  const exportSheets = useCallback(
    (ids?: readonly SheetId[]) => setSheetExport(ids ? { ids } : {}),
    [],
  );
  // What is selected on the sheet (P6-24): Delete takes it away, the arrow keys nudge it,
  // each one undo step. The title block is neither deleted nor moved here.
  const sheetTargets = useMemo(
    () => (mode === 'sheet' ? selectedTargets(selection) : []),
    [mode, selection],
  );
  const sheetChange = useCallback(
    (change: () => void) => {
      try {
        change();
      } catch (error) {
        if (!(error instanceof CommandError)) throw error;
        notify('error', error.message);
      }
    },
    [notify],
  );
  const removeSheetSelection = useCallback(
    () =>
      sheetChange(() => {
        deleteTargets(store, sheetTargets);
        session.getState().clearSelection();
      }),
    [sheetChange, store, sheetTargets, session],
  );
  const sheetActions = useMemo<SheetRowActions>(
    () => ({
      open: (id) => void openSheet(stores, id),
      rename: (id, name) => renameSheet(stores, id, name),
      duplicate: (id) => void duplicateSheet(stores, id),
      exportOne: (id) => exportSheets([id]),
      remove: (id) => deleteSheet(stores, id),
      notify,
      select: (id, target) => {
        if (openSheet(stores, id)) session.getState().select([{ kind: 'sheet', id: target }]);
      },
    }),
    [stores, exportSheets, notify, session],
  );
  // Cancel on a long update (ADR-0111): back to the shown model's step, with a toast.
  const cancelUpdate = useCallback((): boolean => {
    if (!kernel?.revertToShown?.()) return false;
    notify('info', 'Update cancelled: your last changes were undone. Redo brings them back.');
    return true;
  }, [kernel, notify]);
  // In the drawing an undo stays there: it never reopens the sketch finished before it.
  const undo = useCallback(() => {
    if (dialogOpen || jointOpen) {
      dialog?.cancel();
      jointDialog?.cancel();
    } else if (session.getState().mode === 'sheet' || !reopenSketch(stores)) {
      store.getState().undo();
    }
  }, [dialog, dialogOpen, jointDialog, jointOpen, store, stores, session]);
  // What the update notice offers (ADR-0161): the key's undo below reads it.
  const updateNotice = useLater<UpdateNotice>(undefined);
  const tellUpdateNotice = useCallback(
    (notice: UpdateNotice) => {
      updateNotice.set(notice);
    },
    [updateNotice],
  );
  // Ctrl+Z and the top bar's Undo (ADR-0161): Cancel while the notice offers it and Cancel
  // would only undo, nothing while a pressed Cancel waits, else the plain undo. The command
  // list's Undo (search, marking menu, the agent) stays the plain one.
  const undoKey = useCallback(() => {
    const route = undoRoute({
      notice: updateNotice.get(),
      cancelUndoes: kernel?.revertToShownUndoes?.() ?? false,
      editing:
        Boolean(dialogOpen || jointOpen) ||
        store.getState().transactionDepth > 0 ||
        session.getState().mode === 'sketch',
    });
    if (route === 'cancel') cancelUpdate();
    else if (route === 'undo') undo();
  }, [kernel, dialogOpen, jointOpen, store, session, cancelUpdate, undo, updateNotice]);
  const redo = useCallback(() => {
    dialog?.cancel();
    jointDialog?.cancel();
    store.getState().redo();
  }, [dialog, jointDialog, store]);
  // `listing` builds a mode's commands for the Customize Marking Menu dialog: what the mode
  // offers whatever is selected now (Delete, Repeat last and the construction toggle included).
  const commandBuilder = (m: EditMode, listing: boolean) => {
    const built = buildCommands({
      mode: m,
      keysFor: keysOf,
      runTool: (tool) => {
        if (isRepeatable(tool)) setLastTool(tool);
        // A key or a search result starts a sketch tool; only the toolbar toggles it off.
        // The drawing import picks its file before it has a panel (P4-06), so it
        // goes through `run` like the toolbar's tile does.
        if (tool !== IMPORT_DRAWING_TOOL && isSketchTool(tool) && host) host.start(tool);
        else runLater.get()(tool);
      },
      notify,
      undo,
      redo,
      ...(listing ? { remove: () => {} } : m === 'sketch' && !drawing && { remove }),
      ...(!listing &&
        m === 'sheet' &&
        sheetTargets.some((t) => t !== 'title-block') && { remove: removeSheetSelection }),
      // Delete in the model (P2-08, P4-13, ADR-0126 §6): notes, bodies, faces of solid bodies.
      ...(!listing &&
        m === 'model' &&
        !dialogOpen &&
        (selectedBodyIds.length > 0 || facesRemovable || selectedNotes.length > 0) && {
          remove: removeModelSelection,
        }),
      ...(m === 'sketch' &&
        (listing || host) && {
          construction:
            !listing && host
              ? { on: construction ?? false, toggle: () => host.toggleConstruction() }
              : { on: false, toggle: () => {} },
        }),
      ...(m === 'sketch' && { lookAtSketch: () => lookAtSketch(stores) }),
      ...(m === 'model' &&
        !dialogOpen &&
        selection.length > 0 && {
          lookAtSelection: () => {
            const modelState = stores.model?.getState();
            const shown: LookSketch[] = [];
            for (const feature of stores.store.getState().doc.features) {
              const sketch = readSketch(feature);
              const frame =
                sketch &&
                sketchFrame(
                  feature.id,
                  sketch.plane,
                  modelState?.sketches,
                  modelState?.construction,
                );
              if (sketch && frame) shown.push({ id: feature.id, frame, data: sketch.data });
            }
            const selected = stores.session.getState().selection;
            const notes = new Set(
              selected.filter((i) => i.kind === 'annotation').map((i) => i.id as string),
            );
            const points =
              notes.size === 0
                ? []
                : placedNow(
                    stores.store.getState().doc,
                    {
                      annotations: modelState?.annotations ?? {},
                      sketches: modelState?.sketches ?? {},
                    },
                    openSketchLater.get(),
                  )
                    .filter((p) => notes.has(p.annotation.id))
                    .map((p) => p.at);
            const target = selectionLookTarget(
              selected,
              (modelState?.bodies ?? {}) as Record<string, BodyMesh>,
              shown,
              points,
            );
            if (!target) return;
            viewport.getState().lookAtBox(target, target.direction);
          },
        }),
      viewport,
      browser: { collapsed: browser.collapsed, toggle: browser.toggle },
      file: fileActions,
      // Named views (ADR-0008's amendment): save opens the nav bar's prompt.
      views: {
        list: doc.views.map((v) => ({ id: v.id, name: v.name })),
        save: () => namedViewSaveStore.getState().show(),
        restore: (id: ViewId) => viewActions.restore(id),
      },
      sheets: {
        list: (doc.sheets ?? []).map((sh) => ({ id: sh.id, name: sh.name })),
        open: (id) => void openSheet(stores, id as SheetId),
        newSheets: () => setNewSheetsOpen(true),
        openSheets: () => void openSheets(stores),
        fit: () => sheetControl.current?.fit(),
        step: (delta) => stepSheet(stores, delta),
      },
      theme: { choice, set: setChoice },
      settings: { open: () => setSettingsOpen(true) },
      ...(listing
        ? { repeat: { id: MODES[m].repeatSample } }
        : lastTool && { repeat: { id: lastTool } }),
      markingMenu: {
        radial: markingStyle.radial,
        toggle: markingStyle.toggle,
        customize: () => setSettingsOpen('marking'),
      },
      ready,
      dialogCommands,
      plugins: pluginEntries,
      // `history`, not `toasts`: that object is new with every toast, and the commands would be.
      ...(history && { notifications: { open: () => history.getState().setOpen(true) } }),
      tutorial: { start: () => startTutorialRef.current() },
      about: () => setAboutOpen(true),
      reportBug: () => void openBugReport(),
      docs: { open: (page: DocsPage) => platform.openDocs(docsPath(page)) },
      macro: { recording: recording !== undefined },
      componentCount: doc.components?.length ?? 0,
      pose: poseCommand,
      ...(m === 'model' && {
        joints: {
          checkClearance: () => openJointCheckRef.current(),
          ...(!(doc.joints ?? []).some((j) => j.type !== 'rigid' && !j.suppressed) && {
            unavailable: 'Make a revolute or slider joint first.',
          }),
        },
      }),
      ...(m === 'model' && {
        components: {
          ...(selectedComponent !== undefined &&
            selectedComponentName !== undefined && { selected: { name: selectedComponentName } }),
          active: activeComponent !== undefined,
          isolated: isolatedComponent !== undefined,
          activate: () => {
            if (selectedComponent === undefined) {
              notify('info', 'Select the bodies of one component first.');
              return;
            }
            session.getState().activateComponent(selectedComponent);
          },
          deactivate: () => session.getState().activateComponent(undefined),
          isolate: () => {
            if (selectedComponent === undefined) {
              notify('info', 'Select the bodies of one component first.');
              return;
            }
            session.getState().isolateComponent(selectedComponent);
          },
          exitIsolation: () => session.getState().isolateComponent(undefined),
        },
      }),
      ...(desktop &&
        platform.menus && {
          desktop: {
            nativeMenu: desktop.nativeMenu,
            quit: () => void quitApp(),
            ...(platform.updates?.check && {
              checkForUpdates: () => platform.updates?.check?.(),
            }),
            clearRecent: () => void desktop.clearRecent(),
          },
        }),
    });
    // A read-only tab (ADR-0170): what would change the design stays listed, unavailable.
    return readOnly ? readOnlyCommands(built, readOnly, notify) : built;
  };
  // Kept by hand: left to the compiler, a plain `commandBuilder(mode, false)` is called on every
  // render, and with it everything built from the commands (ADR-0159 §6).
  // biome-ignore lint/correctness/useExhaustiveDependencies: the compiler memoises `commandBuilder`.
  const commands = useMemo(() => commandBuilder(mode, false), [commandBuilder, mode]);
  // The desktop MCP server's tools act on this design (P6-08, ADR-0087 §5): its host is
  // registered while the shell is mounted, desktop only.
  useAgentHost({
    enabled: platform.agent !== undefined,
    store,
    session,
    model,
    viewport,
    kernel,
    apply,
    commands,
    save: async () => {
      await autosave.flush();
    },
    toolHost: host,
    openSketch: () => openSketchLater.get(),
    sheetFields,
  });
  const markingCommands =
    // Built only while Settings is open: its Marking menu section lists them.
    settingsOpen !== false
      ? perMode((m) => relabelRepeat(commandBuilder(m, true)))
      : perMode(() => []);
  const searchAtPointer = () => {
    const at = pointer.get();
    setSearch(at ? { from: 'pointer', at } : { from: 'centre' });
  };
  const runCommand = (command: AppCommand) => {
    setSearch(undefined);
    setRecent((r) => [command.id, ...r.filter((id) => id !== command.id)].slice(0, RECENT));
    command.run();
  };

  // The native application menu (P6-01 slice 2, ADR-0075 §2). Desktop only:
  // `platform.menus` is absent in the browser, so nothing here runs on the web.
  // The model is a projection of the same command list the palette uses. `set`
  // on change, but `reset` only when the shell unmounts: a selection change
  // must not flash the bare File menu (finding 5).
  useEffect(() => {
    const menus = platform.menus;
    if (!menus) return;
    const mac = /Mac|iPhone|iPad/.test(globalThis.navigator?.platform ?? '');
    // macOS keeps its native menu, whose Open…, Save As…, Check for Updates… and Quit are
    // main's own: the projection leaves their commands out. Elsewhere main builds no menu.
    const own = platform.desktop?.nativeMenu
      ? commands.filter((command) => !NATIVE_MENU_OWN.has(command.id))
      : commands;
    menus.set(menuModel(own, mode, { mac }));
  }, [platform.menus, platform.desktop, commands, mode]);
  useEffect(() => {
    const menus = platform.menus;
    if (!menus) return;
    return () => menus.reset();
  }, [platform.menus]);
  useEffect(() => {
    const menus = platform.menus;
    if (!menus) return;
    // Tell main a project page is listening: with none, File › Quit quits
    // directly and Save As… is disabled (finding 4).
    menus.listening(true);
    const off = menus.onRun((id) => {
      if (id === SAVE_AS_ID) {
        fileActions.saveAs?.();
        return;
      }
      if (id === QUIT_ID) {
        void quitApp();
        return;
      }
      const command = commands.find((c) => c.id === id && !c.unavailable);
      command?.run();
    });
    return () => {
      menus.listening(false);
      off();
    };
  }, [platform.menus, commands, fileActions, quitApp]);

  const shortcuts = [
    // An open feature dialog: Esc cancels it (a field whose text doesn't evaluate reverts
    // that first and keeps the key), Enter presses OK (fields press it after committing).
    ...(dialogOpen && dialog
      ? [
          {
            keys: 'Escape',
            inFields: true,
            run: () => dialog.cancel(),
          },
          { keys: 'Enter', run: () => dialog.ok() },
        ]
      : []),
    // The Joint dialog (P6-05) the same way.
    ...(jointOpen && jointDialog
      ? [
          { keys: 'Escape', inFields: true, run: () => jointDialog.cancel() },
          { keys: 'Enter', run: () => void jointDialog.ok() },
        ]
      : []),
    ...commandShortcuts(commands, readOnly ? {} : { undo: undoKey }),
    ...keysOf('search').map((keys) => ({ keys, run: () => setSearch({ from: 'centre' }) })),
    ...keysOf('searchAtPointer').map((keys) => ({ keys, run: searchAtPointer })),
    ...(picking ? [{ keys: 'Escape', run: () => cancelCreateSketch(stores) }] : []),
    ...(projecting ? [{ keys: 'Escape', run: () => session.getState().setTool(undefined) }] : []),
    ...(drawing && host
      ? [
          { keys: 'Escape', run: () => host.escape() },
          { keys: 'Enter', run: () => host.enter() },
        ]
      : []),
    ...(measuring ||
    annotating ||
    sectioning ||
    printing ||
    overhanging ||
    thickening ||
    customizing
      ? [{ keys: 'Escape', run: () => session.getState().setTool(undefined) }]
      : []),
    // In the model, Esc stops a nav tool (as the viewport's own Esc does), or else clears
    // the selection (P2-03).
    ...(mode === 'model' && !picking
      ? [
          {
            keys: 'Escape',
            run: () => {
              if (viewport.getState().tool) viewport.getState().setTool(undefined);
              else session.getState().clearSelection();
            },
          },
        ]
      : []),
    // The arrow keys nudge what is selected on the sheet by 1 mm (with Shift 10 mm).
    ...(mode === 'sheet' && sheetTargets.some(movable)
      ? (
          [
            ['ArrowLeft', -1, 0],
            ['ArrowRight', 1, 0],
            ['ArrowUp', 0, -1],
            ['ArrowDown', 0, 1],
          ] as const
        ).flatMap(([key, x, y]) =>
          [1, 10].map((step) => ({
            keys: step === 1 ? key : `Shift+${key}`,
            run: () =>
              sheetChange(() =>
                moveTargets(store, sheetTargets.filter(movable), x * step, y * step),
              ),
          })),
        )
      : []),
    // In the drawing, Esc ends a view tool, stops Pan or Zoom, or else clears the
    // selection; it never leaves the mode (plan §3.2).
    ...(mode === 'sheet'
      ? [
          {
            keys: 'Escape',
            run: () => {
              if (sheetToolRunning) session.getState().setTool(undefined);
              else if (viewport.getState().tool) viewport.getState().setTool(undefined);
              else session.getState().clearSelection();
            },
          },
        ]
      : []),
    // Esc puts dragged geometry back, or else clears the selection (P1-09).
    ...(mode === 'sketch' && !drawing
      ? [
          {
            keys: 'Escape',
            run: () => {
              if (!host?.cancelMove()) session.getState().clearSelection();
            },
          },
        ]
      : []),
  ];
  const chordPrefix = useShortcuts(shortcuts);

  /** Opens the Overhang Analysis panel on the analysis as it is (the browser's row). */
  const openOverhang = () => {
    if (mode !== 'model') return;
    if (picking) cancelCreateSketch(stores);
    dialog?.cancel();
    session.getState().setTool(OVERHANG_TOOL);
  };
  /**
   * Opens the Joint panel (J2) with its Clearance section (P6-05 J3) on a joint: the one asked
   * for, else the check's, else the only joint that moves. `run` checks it at once (the joint
   * row's Check Clearance and the command); the browser's Analysis row only opens it.
   */
  const openJointCheck = (id?: JointId, run = true) => {
    if (mode !== 'model') return;
    const movable = (doc.joints ?? []).filter((j) => j.type !== 'rigid' && !j.suppressed);
    const joint =
      id ?? jointCheck.state?.joint ?? (movable.length === 1 ? movable[0]?.id : undefined);
    if (joint === undefined) {
      notify(
        'info',
        movable.length === 0
          ? 'Make a revolute or slider joint first.'
          : "Pick a joint: its row's menu has Check Clearance.",
      );
      return;
    }
    if (picking) cancelCreateSketch(stores);
    // The Joint panel and its pose close when a tool runs (J2): end the one that does.
    session.getState().setTool(undefined);
    openPose(joint);
    jointCheck.controller.open(joint);
    if (run) void jointCheck.controller.start();
  };
  useInsertionEffect(() => {
    openJointCheckRef.current = openJointCheck;
  });
  /** Opens the Wall Thickness panel on the check as it is (the browser's row). */
  const openThickness = () => {
    if (mode !== 'model') return;
    if (picking) cancelCreateSketch(stores);
    dialog?.cancel();
    session.getState().setTool(THICKNESS_TOOL);
  };
  /** Puts the sketch being redefined on `plane`: one undo step; a refusal keeps the pick going. */
  const redefineTo = (id: FeatureId, plane: GeomRef) => {
    try {
      store.getState().dispatch(redefineSketchPlane({ id, plane }));
    } catch (error) {
      if (!(error instanceof CommandError)) throw error;
      notify('error', error.message);
      return;
    }
    cancelCreateSketch(stores);
    setRedefining(undefined);
  };
  /**
   * Starts a sketch on a picked or selected face (P2-09) once the kernel has
   * given its persistent reference: a flat face only. With `fallback`, a
   * face that can't take a sketch leaves Create Sketch waiting for a plane.
   */
  const sketchOnFace = async (item: SelectionItem, fallback = false) => {
    const face = readTopology(item);
    if (face?.kind !== 'face') return;
    const target = redefining;
    const ref: GeomRef | undefined = await kernel?.reference(
      face.body,
      'face',
      face.index,
      target !== undefined && redefineBase !== undefined,
    );
    if (ref?.fingerprint?.type === 'plane') {
      if (target) redefineTo(target, ref);
      else createSketchOn(stores, ref);
      return;
    }
    notify(
      'error',
      ref
        ? 'A sketch needs a flat face or a plane: that face is curved.'
        : "Can't sketch on that face yet: the model is still computing.",
    );
    if (fallback) startCreateSketch(stores);
  };
  const sketchOnFaceRef = useRef(sketchOnFace);
  useInsertionEffect(() => {
    sketchOnFaceRef.current = sketchOnFace;
  });
  // An origin plane (`origin:xy`) or a construction plane (its feature's ID, P3-05).
  const pickPlane = (plane: string) => {
    const ref: GeomRef = { kind: 'plane', id: plane };
    if (redefining) redefineTo(redefining, ref);
    else createSketchOn(stores, ref);
  };
  const pickPlaneRef = useRef(pickPlane);
  useInsertionEffect(() => {
    pickPlaneRef.current = pickPlane;
  });
  const startRedefine = (id: FeatureId) => {
    dialog?.cancel();
    if (session.getState().activeTool !== CREATE_SKETCH) startCreateSketch(stores);
    setRedefining(id);
  };
  const startRedefineLater = useLater(startRedefine);
  useLaterValue(startRedefineLater, startRedefine);
  // The timeline's and the browser's feature commands (P1-12), and sketch export (P1-13).
  const featureActions = useMemo(
    () =>
      createFeatureActions(stores, notify, {
        exportSketch: (id) =>
          setExportRequest({
            sketch: id,
            selected: profileIdsIn(session.getState().selection, id),
          }),
        editFeature: (id) => {
          if (picking) cancelCreateSketch(stores);
          return dialog?.edit(id) ?? false;
        },
        hasDialog: (type) => hasFeatureDialog(dialogs, type),
        fixFeature: (id, issues) => {
          if (picking) cancelCreateSketch(stores);
          return dialog?.edit(id, { fix: issues }) ?? false;
        },
        redefinePlane: (id) => startRedefineLater.get()(id),
        isStopped: (id) => kernel?.isStopped?.(id) ?? false,
        retryStopped: (id) => void kernel?.retry?.(id),
        readOnly,
      }),
    [stores, notify, session, dialog, dialogs, picking, kernel, startRedefineLater, readOnly],
  );
  const run = (tool: ToolId) => {
    // A read-only tab runs only what changes nothing of the design (ADR-0170).
    if (readOnly && !runsReadOnly(tool)) {
      notify('info', readOnly);
      return;
    }
    // Any other command ends the Joint dialog (P6-05), as it ends a feature dialog.
    if (tool !== 'joint') jointDialog?.cancel();
    // The Joint dialog (P6-05, ADR-0081 §6): no feature, no preview recompute.
    if (tool === 'joint') {
      if (mode !== 'model') return;
      if (picking) cancelCreateSketch(stores);
      dialog?.cancel();
      jointActions?.start();
      return;
    }
    // The Home tab's file commands (ADR-0079) run what the File menu's items ran.
    if (isFileCommand(tool)) {
      fileActions[FILE_COMMANDS[tool]]?.();
      return;
    }
    // The drawing (P6-24, ADR-0143): Make › Drawing opens the sheet edited last, or New
    // drawing when there is none; the Drawing tab's tools work on the open sheet.
    if (tool === 'sheets') {
      if (!openSheets(stores)) setNewSheetsOpen(true);
      return;
    }
    if (tool === 'finishDrawing') {
      finishDrawing(stores);
      return;
    }
    if (tool === 'exportSheets') {
      exportSheets();
      return;
    }
    // Base View, Projected View (P6-24 S2), Dimension (S3) and the notes tools (S4): they run
    // on the sheet until Esc.
    if (SHEET_TOOLS.has(tool)) {
      if (mode !== 'sheet') return;
      viewport.getState().setTool(undefined);
      // Projected View starts from the view selected, if one is.
      if (tool !== 'projectedView') session.getState().clearSelection();
      session.getState().setTool(activeTool === tool ? undefined : tool);
      return;
    }
    if (tool === 'newSheet' || tool === 'sheetSetup') {
      if (mode !== 'sheet') return;
      if (tool === 'newSheet') addNewSheet(stores);
      else {
        session.getState().clearSelection();
        sheetNameField.current?.focus();
      }
      return;
    }
    // Home's model-only tools say why they don't run in a sketch or the drawing (plan §3.1).
    const modelOnly = modelOnlyReason(mode, tool);
    if (modelOnly) {
      notify('info', modelOnly);
      return;
    }
    // Press Pull (P3-08) runs the tool that fits the selection; Repeat last repeats Press Pull.
    if (tool === PRESS_PULL) {
      if (mode !== 'model') return;
      const target = pressPullTarget(session.getState().selection, doc);
      if (!target) {
        notify('info', PRESS_PULL_PROMPT);
        return;
      }
      run(target);
      setLastTool(PRESS_PULL);
      return;
    }
    // P6-03: a plugin's custom feature (ADR-0077 §6) puts its file with the design first
    // (bytes before the record that names them), then opens its generated dialog.
    const pluginFeature = pluginFeatures.find((entry) => entry.command === tool);
    if (pluginFeature) {
      if (mode !== 'model') return;
      if (picking) cancelCreateSketch(stores);
      if (
        measuring ||
        annotating ||
        sectioning ||
        printing ||
        overhanging ||
        thickening ||
        customizing
      ) {
        session.getState().setTool(undefined);
      }
      dialog?.cancel();
      void platform.plugins
        .bytes(pluginFeature.plugin.id)
        .then((bytes) =>
          preparePluginAttachment({
            plugin: pluginFeature.plugin,
            bytes,
            doc: store.getState().doc,
            projects: platform.projects,
          }),
        )
        .then(() => dialog?.startSpec(pluginFeature.spec))
        .catch((error: unknown) =>
          notify('error', error instanceof Error ? error.message : String(error)),
        );
      return;
    }
    if (isRepeatable(tool)) setLastTool(tool);
    // P5-05: Record and Stop (ADR-0073 §4): the document is the record, so recording is only
    // where the timeline stood, and Stop writes what was added after it.
    if (tool === 'recordMacro') {
      if (mode !== 'model') return;
      const { features, timelineMarker } = store.getState().doc;
      macro.getState().start(timelineMarker, features.length);
      return;
    }
    // P6-05 S3: New Component makes a component of the selected bodies (none: an empty one).
    if (tool === 'newComponent') {
      if (mode !== 'model') return;
      componentActions.newComponent(
        session
          .getState()
          .selection.filter((item) => item.kind === 'body')
          .map((item) => item.id as BodyId),
      );
      return;
    }
    // P6-26 (ADR-0140): Insert Design picks an .extrudo file and copies its design in as a component.
    if (tool === 'insertDesign') {
      if (mode !== 'model') return;
      if (picking) cancelCreateSketch(stores);
      dialog?.cancel();
      void insertDesignFile({ files: platform.files, projects: platform.projects, store, notify });
      return;
    }
    if (tool === 'stopMacro') {
      const stopped = macro.getState().stop();
      if (stopped === undefined) return;
      void macroCode(store.getState().doc, stopped).then(setRecorded);
      return;
    }
    // P4-06: Import picks the file first (its bytes go with the design), then
    // opens its dialog, which previews what the file holds.
    if (tool === 'importBody' || tool === 'canvas') {
      if (mode !== 'model') return;
      if (picking) cancelCreateSketch(stores);
      if (
        measuring ||
        annotating ||
        sectioning ||
        printing ||
        overhanging ||
        thickening ||
        customizing
      ) {
        session.getState().setTool(undefined);
      }
      dialog?.cancel();
      if (tool === 'canvas') startCanvasRef.current();
      else startImportLater.get()();
      return;
    }
    // A feature dialog's command opens it (P2-05); another tool (not Parameters) ends it.
    const spec = specForCommand(dialogs, tool);
    if (spec) {
      if (mode === 'model') {
        if (picking) cancelCreateSketch(stores);
        if (
          measuring ||
          annotating ||
          sectioning ||
          printing ||
          overhanging ||
          thickening ||
          customizing
        )
          session.getState().setTool(undefined);
        dialog?.start(spec.type);
      }
      return;
    }
    if (tool !== 'parameters') dialog?.cancel();
    if (tool === 'parameters') setParametersOpen(true);
    else if (tool === 'sketch') {
      if (picking) cancelCreateSketch(stores);
      else {
        // A flat face selected in the model takes the sketch at once (P2-09).
        const selected = session.getState().selection;
        const face = selected.length === 1 ? readTopology(selected[0]) : undefined;
        if (mode === 'model' && face?.kind === 'face' && selected[0]) {
          void sketchOnFace(selected[0], true);
        } else startCreateSketch(stores);
      }
    } else if (tool === PROJECT_TOOL || tool === INTERSECT_TOOL) {
      if (mode !== 'sketch') return;
      if (activeTool === tool) session.getState().setTool(undefined);
      else {
        host?.stop();
        session.getState().setTool(tool);
      }
    } else if (tool === 'finishSketch') finishSketch(stores);
    else if (tool === 'export') setModelExport({});
    else if (tool === 'slicer') {
      if (platform.openInSlicer) setModelExport({ slicer: true });
    } else if (tool === 'render') setRenderRequest({});
    else if (tool === ANNOTATE_TOOL) {
      if (annotating) session.getState().setTool(undefined);
      else {
        if (picking) cancelCreateSketch(stores);
        // In a sketch, the drawing tool that runs ends first.
        if (mode === 'sketch') host?.stop();
        session.getState().setTool(ANNOTATE_TOOL);
      }
    } else if (tool === MEASURE_TOOL) {
      if (mode !== 'model') return;
      if (measuring) session.getState().setTool(undefined);
      else {
        if (picking) cancelCreateSketch(stores);
        session.getState().setTool(MEASURE_TOOL);
      }
    } else if (tool === SECTION_TOOL) {
      if (mode !== 'model') return;
      if (picking) cancelCreateSketch(stores);
      // A flat face selected in the model takes the section at once, like Create Sketch (P3-09).
      const selected = session.getState().selection;
      const face = selected.length === 1 ? selected[0] : undefined;
      if (face && readTopology(face)?.kind === 'face') {
        session.getState().setTool(SECTION_TOOL);
        void section.pickFace(face);
      } else session.getState().setTool(sectioning ? undefined : SECTION_TOOL);
    } else if (tool === PRINT_INFO_TOOL) {
      if (mode !== 'model') return;
      if (picking) cancelCreateSketch(stores);
      session.getState().setTool(printing ? undefined : PRINT_INFO_TOOL);
    } else if (tool === CUSTOMIZER_TOOL) {
      if (mode !== 'model') return;
      if (picking) cancelCreateSketch(stores);
      session.getState().setTool(customizing ? undefined : CUSTOMIZER_TOOL);
    } else if (tool === TOLERANCE_TOOL) {
      if (mode !== 'model') return;
      if (picking) cancelCreateSketch(stores);
      session.getState().setTool(tolerancing ? undefined : TOLERANCE_TOOL);
    } else if (tool === OVERHANG_TOOL) {
      if (mode !== 'model') return;
      if (overhanging) session.getState().setTool(undefined);
      else {
        if (picking) cancelCreateSketch(stores);
        overhang.start();
        session.getState().setTool(OVERHANG_TOOL);
      }
    } else if (tool === THICKNESS_TOOL) {
      if (mode !== 'model') return;
      if (thickening) session.getState().setTool(undefined);
      else {
        if (picking) cancelCreateSketch(stores);
        thickness.start();
        session.getState().setTool(THICKNESS_TOOL);
      }
    } else if (tool === IMPORT_DRAWING_TOOL) {
      // P4-06: the tool opens the file dialog, then its panel (ADR-0066 §1).
      if (mode !== 'sketch' || !host) {
        notify('info', DRAWING_IMPORT_UNAVAILABLE);
        return;
      }
      if (activeTool === tool) host.stop();
      else void pickDrawing({ files: platform.files, host, notify });
    } else if (tool === 'exportSketch' && activeSketchId) {
      // Profiles selected in the open sketch are offered first (P1-13).
      featureActions.exportSketch(activeSketchId);
    } else if (isSketchTool(tool) && host) {
      if (activeTool === tool) host.stop();
      else host.start(tool);
    }
  };
  // P4-06: Import picks a model file, stores its bytes with the design and opens
  // the dialog, which previews what the file holds (ADR-0066 §0, §2). An `.f3d`
  // opens as a new design instead (ADR-0083 §4).
  useLaterValue(exportScriptLater, () => setScriptExportOpen(true));
  useLaterValue(startImportLater, (picked) => {
    if (mode !== 'model') return;
    if (picking) cancelCreateSketch(stores);
    if (
      measuring ||
      annotating ||
      sectioning ||
      printing ||
      overhanging ||
      thickening ||
      customizing
    ) {
      session.getState().setTool(undefined);
    }
    dialog?.cancel();
    void pickImportFile({
      files: picked ? { pick: async () => picked } : platform.files,
      projects: platform.projects,
      store,
      notify,
      openF3d: file.importF3d,
      convertCad: platform.convertCad,
    }).then((pending) => {
      if (pending) dialog?.start(IMPORT_TYPE);
    });
  });
  // P4-06: Canvas picks an image, stores its bytes with the design and opens
  // its dialog, which previews the picture on its plane (ADR-0066 §5).
  useInsertionEffect(() => {
    startCanvasRef.current = () => {
      void pickCanvasFile({
        files: platform.files,
        projects: platform.projects,
        store,
        notify,
      }).then((pending) => {
        if (pending) dialog?.start(CANVAS_TYPE);
      });
    };
  });
  useLaterValue(runLater, run);
  useInsertionEffect(() => {
    startTutorialRef.current = startTutorial;
  });
  // What the toolbar and the app bar are handed: functions that stay the same and call the
  // latest (ADR-0159 §4); a new `run` on every render of the shell rendered every tile.
  const runLatest = useLatest(run);
  const startTutorialLatest = useLatest(startTutorial);
  // The tool under the pointer, for the app menu's Help (asked when the menu opens).
  const helpToolLatest = useLatest(() => {
    const tool = lastHoveredTool();
    const label = tool && commands.find((c) => c.id === tool)?.label;
    return label
      ? { label, onHelp: () => platform.openDocs(docsPath({ tool: tool as string })) }
      : undefined;
  });
  // P6-03: a plugin command (ADR-0077 §5). An open dialog or panel ends first, so the
  // features land at the marker as the timeline shows it.
  useLaterValue(runPluginLater, (command: PluginCommand) => {
    if (mode !== 'model' || !kernel?.runPluginCommand) return;
    if (picking) cancelCreateSketch(stores);
    dialog?.cancel();
    const selected = selectionRefs(session.getState().selection, model.getState().bodies);
    void runPluginCommand({
      command,
      kernel: kernel as PluginCommandKernel,
      plugins: platform.plugins,
      store,
      session,
      selection: selected,
    }).then((outcome) => notify(outcome.ok ? 'success' : 'error', outcome.message));
  });
  // The browser's own right-click menu stays out of the app while a project is open.
  useEffect(() => {
    window.addEventListener('contextmenu', keepNativeMenuOut);
    return () => window.removeEventListener('contextmenu', keepNativeMenuOut);
  }, []);

  // One pointer mode at a time: Select, a nav tool (Orbit, Pan, Zoom) or a command. Starting a
  // tool or Create Sketch ends a nav tool; the nav bar's Select stops whatever runs.
  useEffect(() => {
    if (activeTool) viewport.getState().setTool(undefined);
  }, [activeTool, viewport]);
  const stopCommand = () => {
    if (picking) cancelCreateSketch(stores);
    else if (drawing) host?.stop();
    else if (
      projecting ||
      measuring ||
      annotating ||
      sectioning ||
      printing ||
      overhanging ||
      thickening ||
      customizing
    )
      session.getState().setTool(undefined);
  };

  // The timeline's groups (P4-09, ADR-0065 §2) and the picked chips it shares with the
  // marking menu. Both are session state: nothing here is saved or undoable.
  const groups = useMemo(() => createGroupActions(store, notify), [store, notify]);
  const timelineSelection = useMemo<TimelineSelectionStore>(
    () => createTimelineSelectionStore(),
    [],
  );
  // The marker never rests inside a folded group (ADR-0065 §2): landing in one opens it,
  // amended into the step that moved the marker, so undo takes the opening with it.
  useEffect(() => {
    const command = openGroupAtMarker(doc);
    if (command) store.getState().amend(command);
  }, [doc, store]);
  // The grid and sketch snapping follow the document's unit (P6-18 S2, ADR-0113 §2):
  // an inch design draws and snaps on sixteenths of an inch and up.
  useEffect(() => {
    viewport.getState().setLengthUnit(doc.settings.units);
  }, [doc, viewport]);
  // A recompute's first new error goes into the notification history (P3-13).
  const featureActionsRef = useRef(featureActions);
  useInsertionEffect(() => {
    featureActionsRef.current = featureActions;
  });
  useEffect(
    () =>
      watchRecomputeErrors({
        store,
        model,
        notify: (tone, text, options) => {
          errorLog.record(text);
          notify(tone, text, options);
        },
        failed: (id) => {
          const type = id && store.getState().doc.features.find((f) => f.id === id)?.type;
          actionLog.error(
            'error',
            id
              ? `Feature ${id} (${type ?? 'gone'}) failed: its message is in the error list`
              : "The model couldn't be computed: the message is in the error list",
          );
        },
        edit: (id) => featureActionsRef.current.edit(id),
        canEdit: (id) => {
          const { features, timelineMarker } = store.getState().doc;
          const index = features.findIndex((f) => f.id === id);
          const feature = features[index];
          // Asked while the notification history renders: from `dialogs`, not from the
          // actions a ref holds (ADR-0159 §6).
          return (
            !!feature &&
            canEditFeature(feature, index, timelineMarker, (type) =>
              hasFeatureDialog(dialogs, type),
            )
          );
        },
      }),
    [store, model, notify, dialogs],
  );

  // Every active, unsuppressed, shown sketch on a known plane is drawn (the open one even if
  // hidden), in its status colours. Profiles are shaded (P1-11) unless the palette hides them.
  // The pointer on a sketch's chip or browser row highlights it (P1-12).
  const status = useHostState(host, (s) => s.status);
  // The pictures a canvas draws are this project's: they go when it closes, like
  // the attachment resolver's (ADR-0061 §3, ADR-0066 §5). The page is keyed by
  // project, so another one mounts afresh.
  useEffect(() => {
    return () => {
      forgetCanvasImages();
    };
  }, []);
  // The two points a canvas calibration marked, drawn in the view (ADR-0066 §5).
  const calibrationPoints = useStore(calibrationStore, (s) => s.points);
  // A box's first corner is marked the same way (P4-12); only one of the two is ever running.
  const cornerPoints = useStore(cornersStore, (s) => s.points);
  const calibration = calibrationPoints.length > 0 ? calibrationPoints : cornerPoints;
  // An open feature dialog's picks are what the view shows selected (a revolve's axis line,
  // the bodies in the browser).
  const jointItems = useMemo(
    () => (jointOpen && jointDialog ? jointDialog.items(shownBodies) : undefined),
    [jointOpen, jointDialog, shownBodies],
  );
  const shownSelection = jointItems ?? dialogItems ?? selection;
  // A dialog picking sketch points (a hole's) has the view draw every shown sketch's points.
  const pickingSketchPoints = useMemo(() => {
    const field = dialogOpen?.spec.fields.find((f) => f.name === dialogOpen.pickField);
    return field?.kind === 'selection' && field.sketchPoints === true;
  }, [dialogOpen]);
  // The ghosts of lost geometry (P4-12): of the hovered chip, the feature whose Fix References
  // dialog is open and the feature picked in the timeline; not of every feature at once.
  const pickedChips = useStore(timelineSelection, (s) => s.chips);
  // A sketch's Fix References is the Redefine Plane prompt.
  const fixingId =
    dialogOpen?.mode === 'edit' && dialogOpen.note !== undefined ? dialogOpen.id : redefining;
  // `DialogViewport` passes the hovered chip's features (ADR-0102 §3).
  const ghostsFor = useCallback(
    (hoveredFeatures: ReadonlySet<FeatureId>) =>
      ghostsOf(doc.features, featureStatuses, [
        ...hoveredFeatures,
        ...(fixingId ? [fixingId] : []),
        ...pickedChips,
      ]).concat(
        // A joint's lost frames (P6-05): of the hovered joint row and the joint being fixed.
        ghostsOf(
          (doc.joints ?? []).map((j) => ({
            id: j.id as unknown as FeatureId,
            name: j.name,
            inputs: { a: { kind: 'ref', refs: [j.a.ref] }, b: { kind: 'ref', refs: [j.b.ref] } },
          })),
          jointReports,
          [...(hoveredJoint ? [hoveredJoint] : []), ...(jointOpen?.fix ? [jointOpen.id] : [])],
        ),
      ),
    [
      doc.features,
      doc.joints,
      featureStatuses,
      jointReports,
      fixingId,
      pickedChips,
      hoveredJoint,
      jointOpen,
    ],
  );
  // Posing (P6-05 J2, ADR-0081 §4): any tool, dialog or mode other than the model (a sketch)
  // puts the joint back, so nothing is ever modelled against a posed body; a joint that goes
  // away closes its panel.
  useEffect(() => {
    if (activeTool !== undefined || dialogOpen || jointOpen || mode !== 'model') closePose();
  }, [activeTool, dialogOpen, jointOpen, mode, closePose]);
  useEffect(() => {
    if (poseJointId && !doc.joints?.some((j) => j.id === poseJointId)) closePose();
  }, [doc.joints, poseJointId, closePose]);
  const jointPose = useStore(viewport, (s) => s.jointPose);
  const poseJoint = poseJointId ? doc.joints?.find((j) => j.id === poseJointId) : undefined;
  const poseReport = poseJoint ? jointReports[poseJoint.id] : undefined;
  const poseRange = useMemo(() => {
    if (!poseJoint || poseJoint.type === 'rigid') return undefined;
    const evaluation = evaluateParameters(doc);
    const unit = poseJoint.type === 'slider' ? 'length' : 'angle';
    const range = jointRange(poseJoint, (input) => {
      const r = evaluation.evaluate(input.expr, unit);
      return r.ok ? r.value : Number.NaN;
    });
    return range && Number.isFinite(range.min) && Number.isFinite(range.max) ? range : undefined;
  }, [doc, poseJoint]);
  const posing = useMemo(() => {
    if (!jointPose || jointPose.value === 0) return undefined;
    const joint = doc.joints?.find((j) => j.id === jointPose.joint);
    const report = jointReports[jointPose.joint];
    if (!joint || joint.suppressed || report?.status !== 'ok') return undefined;
    const matrix = poseMatrix(report, joint, jointPose.value);
    const members = componentList.map((r) => ({
      id: r.component.id,
      bodies: r.bodies.map((b) => b.id),
    }));
    const moving = posedBodies(doc, joint, members).filter((id) => id in shownBodies);
    if (moving.length === 0) return undefined;
    const value = Number(jointPose.value.toFixed(2));
    const mover = doc.components?.find((c) => c.id === joint.a.component)?.name ?? joint.name;
    return {
      matrices: Object.fromEntries(moving.map((id) => [id, matrix])) as Record<BodyId, Matrix12>,
      summary: `${joint.name.replace(/\s+/g, '_')}=${value}`,
      text: `Posed: ${mover} at ${value}${joint.type === 'slider' ? ' mm' : '°'} — the design is unchanged.`,
    };
  }, [jointPose, doc, jointReports, componentList, shownBodies]);
  // The clearance check's marks (P6-05 J3) at the pose shown: its joint's pose, else as built.
  const { state: checkState, status: checkStatus, result: checkResult } = jointCheck;
  const checkPose =
    jointPose && checkState && jointPose.joint === checkState.joint ? jointPose.value : 0;
  const jointMarks = useMemo(
    () =>
      clearanceMarks({ state: checkState, status: checkStatus, result: checkResult }, checkPose),
    [checkState, checkStatus, checkResult, checkPose],
  );
  // The handle stands at the moving side's box centre, as built.
  const poseCentre = useMemo(() => {
    if (!poseJoint || poseJoint.type === 'rigid' || !poseReport?.axis) return undefined;
    const members = componentList.map((r) => ({
      id: r.component.id,
      bodies: r.bodies.map((b) => b.id),
    }));
    const meshes = posedBodies(doc, poseJoint, members).flatMap((id) => {
      const mesh = shownBodies[id];
      return mesh ? [mesh] : [];
    });
    return boundsOf(meshes)?.center;
  }, [poseJoint, poseReport?.axis, doc, componentList, shownBodies]);
  // The axes the view draws (P6-05): the hovered joint row's and the open Joint dialog's.
  const jointAxes = useMemo(() => {
    const shown: JointDrawing[] = [];
    const add = (id: string, type: JointType, report: JointReport | undefined) => {
      if (!report?.axis || (report.status !== 'ok' && report.status !== 'warning')) return;
      shown.push({ id, type, origin: report.axis.origin, direction: report.axis.direction });
    };
    const hovered = doc.joints?.find((j) => j.id === hoveredJoint);
    if (hovered && !hovered.suppressed) add(hovered.id, hovered.type, jointReports[hovered.id]);
    if (jointOpen && jointOpen.id !== hoveredJoint) {
      add(jointOpen.id, jointOpen.type, jointOpen.report);
    }
    return shown;
  }, [doc.joints, hoveredJoint, jointReports, jointOpen]);
  // The regions of sketches that aren't open are found in a worker (ADR-0154).
  // Made in an effect, so a remount (StrictMode's too) never keeps a disposed client in use.
  const [regionsClient, setRegionsClient] = useState<RegionsClient>();
  useEffect(() => {
    const client = createRegionsClient();
    setRegionsClient(client);
    return () => client.dispose();
  }, []);
  // The shown sketches from the document. Their results are added below the shell
  // (`ShownSketchesProvider`, ADR-0156's amendment of 2026-11-19), so a batch of them
  // renders the viewport and the status bar's note, not the shell.
  const sketchBase = useMemo((): ShownSketchBase => {
    const items: ShownSketchItem[] = [];
    doc.features.forEach((feature, index) => {
      if (index >= doc.timelineMarker || feature.suppressed) return;
      const active = feature.id === activeSketchId;
      if (!active && !isFeatureVisible(feature)) return;
      const sketch = readSketch(feature);
      // Origin planes have fixed frames; a face's follows the face (P2-09).
      const frame =
        sketch && sketchFrame(feature.id, sketch.plane, sketchReports, constructionReports);
      if (!sketch || !frame) return;
      const drawing: SketchDrawing = {
        id: feature.id,
        name: feature.name,
        frame,
        data: sketch.data,
        active,
        // The hover (`highlight`, `hoverEntity`, `hoverProfile`) is added by `DialogViewport`.
        status: active ? status?.entities : undefined,
        // Curves picked in model mode (P2-03).
        ...(!active && pickingSketchPoints && { showPoints: true }),
        ...(!active && {
          selectedEntities: sketchEntityIdsIn(shownSelection, feature.id),
        }),
        // One selected open fit spline shows its tangent grips (ADR-0063's third amendment).
        ...(active && { gripSpline: gripSplineOf(sketch.data, selection) }),
        ...(showProfiles && { selectedProfiles: profileIdsIn(shownSelection, feature.id) }),
      };
      // Its result stays while it is open, profiles shown or not.
      if (active) pinOpenSketch(sketch.data);
      if (!showProfiles) {
        items.push({ drawing, kind: 'plain' });
        return;
      }
      if (active) {
        // The open sketch stays synchronous: its regions are found here, as the tools need them.
        // Only its claim is kept: its regions stay in the profile cache (ADR-0154).
        const profiles = openSketchProfiles(sketch.data, fontsVersion);
        const regions = sketchRegions(sketch.data, fontsVersion);
        items.push({
          drawing,
          kind: 'open',
          claim: {
            id: feature.id,
            active: true,
            regionBytes: regionsBytes(regions),
            fillBytes: fillBytes(fillCost(profiles), profiles.length),
            fillable: fillWork(profiles) <= MAX_FILL_WORK && !fillFailed(profiles),
          },
        });
        return;
      }
      items.push({
        drawing,
        kind: 'closed',
        job: {
          key: feature.id,
          data: sketch.data,
          version: fontsVersion,
          text: hasText(sketch.data),
        },
      });
    });
    if (!items.some((item) => item.drawing.active)) closeOpenSketch();
    return { items, fontsVersion, activeSketchId };
  }, [
    doc.features,
    doc.timelineMarker,
    activeSketchId,
    status,
    showProfiles,
    shownSelection,
    selection,
    pickingSketchPoints,
    sketchReports,
    constructionReports,
    fontsVersion,
  ]);
  // A hovered sketch is found first.
  useEffect(
    () =>
      session.subscribe((s, prev) => {
        if (s.hover === prev.hover) return;
        for (const id of hoveredFeatureIds(store.getState().doc, s.hover))
          regionsClient?.prefer(id);
      }),
    [session, store, regionsClient],
  );
  // Shown construction planes, axes and points the kernel has reported (P3-05); the one a dialog
  // edits is drawn as its preview instead.
  const editedId = dialogOpen?.mode === 'edit' ? dialogOpen.id : undefined;
  const constructionDrawings = useMemo(() => {
    const out: ConstructionDrawing[] = [];
    doc.features.forEach((feature, index) => {
      if (index >= doc.timelineMarker || feature.suppressed || !isFeatureVisible(feature)) return;
      if (feature.id === editedId) return;
      const report = constructionReports[feature.id];
      if (report) out.push({ id: feature.id, name: feature.name, report });
    });
    return out;
  }, [doc.features, doc.timelineMarker, constructionReports, editedId]);
  // Canvas images to draw: every shown canvas the kernel has reported a frame
  // for, minus the one the open dialog edits (its draft is the preview).
  const canvasList = useMemo(
    () => canvasDrawings(doc, canvasReports, editedId ? { skip: editedId } : {}),
    [doc, canvasReports, editedId],
  );
  const activeSketch = doc.features.find((f) => f.id === activeSketchId);
  // The open sketch's face outline (ADR-0074's 2026-10-31 amendment): the palette's switch
  // adds it, and removes it while nothing refers to it.
  const sketchContent = useMemo(
    () => (activeSketch ? readSketch(activeSketch) : undefined),
    [activeSketch],
  );
  const outline = useMemo(
    () => sketchContent && faceOutline(sketchContent.plane, sketchContent.data),
    [sketchContent],
  );
  // Asked only while profiles show: the fills' detection, cached, answers it.
  const sketchProblem =
    showProfiles && sketchContent
      ? sketchProfilesProblem(sketchContent.data, fontsVersion)
      : undefined;
  const setOutline = (on: boolean) => {
    if (!activeSketch || !sketchContent) return;
    try {
      store.getState().dispatch(
        on
          ? addProjection({
              feature: activeSketch.id,
              id: newId<ProjectionId>(),
              ref: sketchContent.plane,
            })
          : removeProjection({ feature: activeSketch.id, id: outline?.id as ProjectionId }),
      );
    } catch (error) {
      if (!(error instanceof CommandError)) throw error;
      notify('error', error.message);
    }
  };
  const sketchPlane = sketchBase.items.find((item) => item.drawing.active)?.drawing.frame;
  // The open sketch's notes are drawn through its plane, live (ADR-0126 §7).
  const openSketch = useMemo(
    () =>
      mode === 'sketch' && activeSketchId && sketchPlane
        ? { id: activeSketchId, frame: sketchPlane }
        : undefined,
    [mode, activeSketchId, sketchPlane],
  );
  useLaterValue(openSketchLater, openSketch);
  // The right-click marking menu (P3-11): offered while nothing else owns the pointer.
  const runningTool = useMemo(
    () =>
      drawing && host
        ? { label: TOOLS[activeTool as ToolId]?.label ?? 'Tool', cancel: () => host.stop() }
        : undefined,
    [drawing, host, activeTool],
  );
  const { menu: viewMenu, popover: appearancePopover } = useViewMenu({
    mode,
    session,
    viewport,
    commands,
    bodies: bodyList,
    bodyActions,
    features: doc.features,
    featureActions,
    groupActions: groups,
    pickedChips: useStore(timelineSelection, (s) => s.chips),
    enabled:
      mode === 'model'
        ? !picking && !dialogOpen && !jointOpen && !projecting && !measuring && !section.choosing
        : mode === 'sheet'
          ? !newSheetsOpen
          : !projecting && sketchPlane !== undefined,
    radial: markingStyle.radial,
    overrides: markingSlots.overrides,
    placement: placementActions,
    ...(runningTool && { runningTool }),
  });
  // In the model, with no command running, the view picks bodies, sketch curves and
  // profiles (P2-03). Sketch mode keeps its own picking (the tool host).
  const sessionSelect = useModelSelection(
    session,
    bodies,
    mode === 'model' && !picking && !dialogOpen && !jointOpen,
  );
  // While Annotate runs, a click drafts a note where it lands (ADR-0126 §6).
  const bodiesLater = useLater(bodies);
  useLaterValue(bodiesLater, bodies);
  const annotateSelect = useMemo(
    () =>
      annotating && sessionSelect
        ? createAnnotateSelect({
            store,
            ui: annotationsUi,
            base: sessionSelect,
            bodies: () => bodiesLater.get(),
            resolve: kernel?.resolveAnnotation
              ? (annotation) => kernel.resolveAnnotation?.(annotation) ?? Promise.resolve(undefined)
              : undefined,
            active: () =>
              session.getState().mode === 'model' &&
              session.getState().activeTool === ANNOTATE_TOOL,
            notify: (message) => notify('error', message),
          })
        : undefined,
    [annotating, sessionSelect, store, session, annotationsUi, kernel, notify, bodiesLater],
  );
  // Dragging a note's anchor dot onto other geometry (ADR-0126 S4): the tool's picks.
  const reanchor = useMemo(
    () =>
      createReanchor({
        store,
        viewport,
        bodies: () => bodiesLater.get(),
        resolve: kernel?.resolveAnnotation
          ? (annotation) => kernel.resolveAnnotation?.(annotation) ?? Promise.resolve(undefined)
          : undefined,
        openSketch: () => openSketchLater.get(),
      }),
    [store, viewport, kernel, bodiesLater, openSketchLater],
  );
  // While Measure runs, two plain clicks pick two things to measure between.
  const measureSelect = useMemo(
    () => (measuring && sessionSelect ? createMeasureSelect(session, sessionSelect) : undefined),
    [measuring, sessionSelect, session],
  );
  const modelSelect = section.choosing
    ? undefined
    : jointOpen && jointDialog && mode === 'model'
      ? jointDialog.select
      : dialogOpen && mode === 'model'
        ? dialogPlanePick(dialog, dialogOpen)
          ? undefined
          : dialog?.select
        : projecting
          ? project.select
          : (annotateSelect ?? measureSelect ?? sessionSelect);
  // The browser's body rows take these for good (ADR-0159 §7): a row only calls them, so a new
  // `modelSelect` (a dialog opens or closes, a sketch opens) doesn't render every row.
  const pickBody = useLatest((id: BodyId, toggle: boolean) =>
    modelSelect?.onClick({ kind: 'body', id }, toggle),
  );
  const hoverBody = useLatest((id: BodyId | undefined) =>
    modelSelect?.onHover(id ? { kind: 'body', id } : undefined),
  );
  // A body menu's Convert to Solid… selects the body the way a browser row's click
  // does, then runs the tool the way a tile click does (P4-13, ADR-0097 §5): the
  // dialog pre-selects from the session's selection.
  useInsertionEffect(() => {
    convertToSolidRef.current = (id) => {
      modelSelect?.onClick({ kind: 'body', id }, false);
      runLater.get()('meshToSolid');
    };
  });
  // Body rows show the bodies in the selection (the dialog's picks while one is open).
  const selectedBodies = useMemo(
    () => new Set(shownSelection.filter((i) => i.kind === 'body').map((i) => i.id)),
    [shownSelection],
  );

  // A drawing tool takes the pointer; with none running, the host selects and drags geometry
  // (P1-09). Until the host has loaded, a click in the view clears the selection.
  const sketchInput = useMemo<SketchInput | undefined>(() => {
    // The Project tool picks in 3D instead (P2-09).
    if (!sketchPlane || projecting) return undefined;
    // Annotate pins notes to the sketch's geometry or plane (ADR-0126 §7).
    if (annotating && activeSketchId) {
      return createSketchAnnotateInput({
        store,
        session,
        ui: annotationsUi,
        sketch: activeSketchId,
        frame: sketchPlane,
      });
    }
    if (!drawing && host) {
      return {
        frame: sketchPlane,
        onMove: host.move,
        onClick: host.click,
        onDragStart: host.dragStart,
        onDragEnd: host.dragEnd,
        onBox: host.box,
        onLeave: host.leave,
        cursor: 'default',
      };
    }
    if (drawing && host) {
      return {
        frame: sketchPlane,
        onMove: host.move,
        onClick: host.click,
        onDragStart: host.dragStart,
        onDragEnd: host.dragEnd,
        onLeave: host.leave,
        cursor: isPickingTool(activeTool) ? 'default' : 'crosshair',
        // Auto-project (P6-07): a drawing tool may snap to a body edge or vertex.
        modelSnap: true,
      };
    }
    return {
      frame: sketchPlane,
      onMove: () => {},
      onClick: () => session.getState().clearSelection(),
      onLeave: () => {},
      cursor: 'default',
    };
  }, [
    drawing,
    host,
    sketchPlane,
    activeTool,
    session,
    projecting,
    annotating,
    activeSketchId,
    store,
    annotationsUi,
  ]);

  // A feature dialog's Plane field (P2-10) picks origin planes and flat faces the same way.
  const dialogPlanes = useMemo(
    () =>
      mode === 'model' && !picking ? dialogPlanePicker(dialog, dialogOpen, session) : undefined,
    [mode, picking, dialog, dialogOpen, session],
  );
  const planePicker = useMemo<PlanePicker | undefined>(
    () =>
      picking
        ? {
            onHover: (plane) => session.getState().setHover({ kind: 'plane', id: plane }),
            onLeave: (plane) => {
              const current = session.getState().hover;
              if (current?.kind === 'plane' && current.id === plane) {
                session.getState().setHover(undefined);
              }
            },
            onPick: (plane) => pickPlaneRef.current(plane),
            // Flat faces take a sketch too (P2-09), once the kernel can name them.
            ...(kernel && {
              faces: {
                onHover: (item: SelectionItem | undefined) => {
                  const current = session.getState().hover;
                  if (item) session.getState().setHover(item);
                  else if (current?.kind === 'face') session.getState().setHover(undefined);
                },
                onPick: (item: SelectionItem) => {
                  void sketchOnFaceRef.current(item);
                },
              },
            }),
          }
        : (section.planePicker ?? dialogPlanes),
    [picking, session, kernel, dialogPlanes, section.planePicker],
  );

  return (
    <ShownSketchesProvider base={sketchBase} client={regionsClient}>
      <div
        className="grid h-full grid-cols-[minmax(0,1fr)] grid-rows-[auto_auto_minmax(0,1fr)_auto] overflow-hidden bg-bg text-ink"
        data-kernel-busy={kernelBusy ? '' : undefined}
      >
        <AppBar
          store={store}
          autosave={autosave}
          file={fileActions}
          tabs={<ToolbarTabs mode={mode} tab={toolbarTab} onTab={setToolbarTab} />}
          theme={choice}
          onThemeChange={setChoice}
          onUndo={undoKey}
          onRedo={redo}
          dialogOpen={dialogOpen !== undefined || jointOpen !== undefined}
          onSearch={(at) => setSearch(at ? { from: 'button', at } : { from: 'centre' })}
          onTutorial={startTutorialLatest}
          onDocs={(page) => platform.openDocs(docsPath(page))}
          helpTool={helpToolLatest}
          version={BUILD.version}
          updates={updates}
          {...(platform.updates?.check && { onCheckUpdates: () => platform.updates?.check?.() })}
          onApplyUpdate={updates && (() => void applyUpdate(updates, notify))}
          markingRadial={markingStyle.radial}
          onMarkingRadial={(radial) => {
            if (radial !== markingStyle.radial) markingStyle.toggle();
          }}
          display={displayAccess}
          onSettings={() => setSettingsOpen(true)}
          onAbout={() => setAboutOpen(true)}
          onReportBug={() => void openBugReport()}
          onSource={() => platform.openSite('repo')}
          onQuit={platform.menus ? () => void quitApp() : undefined}
          onCloseDesign={platform.menus ? undefined : fileActions.home}
          agent={platform.agent}
          readOnly={readOnly}
        />
        <TutorialCard tutorial={tutorial} />
        <Toolbar
          mode={mode}
          tab={toolbarTab}
          activeTool={
            picking
              ? 'sketch'
              : drawing ||
                  projecting ||
                  measuring ||
                  sectioning ||
                  printing ||
                  overhanging ||
                  thickening ||
                  customizing ||
                  sheetToolRunning
                ? (activeTool as ToolId)
                : dialogOpen && typeof dialogOpen.spec.command === 'string'
                  ? dialogOpen.spec.command
                  : undefined
          }
          onRun={runLatest}
          onChangeShortcut={changeShortcut}
          ready={ready}
          readOnly={readOnly}
          hidden={macroHidden}
          pluginItems={pluginItems}
          {...(recentFiles && { recentFiles })}
        />
        {/* The view fills the area; the browser floats over its left edge (glass, like the nav
          bar), so showing, hiding or resizing it never resizes the view. Overlays anchored to
          the view's left or centre keep clear of it through --x-browser-inset. */}
        <main
          className="relative flex min-h-0"
          style={
            {
              '--x-browser-inset': browser.collapsed ? '0px' : `${browser.size}px`,
            } as CSSProperties
          }
        >
          <div className="pointer-events-none absolute inset-y-0 left-0 z-10 flex">
            <BrowserPanel
              readOnly={readOnly}
              onRefuse={readOnly ? () => notify('info', readOnly) : undefined}
              store={store}
              viewport={viewport}
              activeSketchId={activeSketchId}
              actions={featureActions}
              bodies={browserBodies}
              bodyActions={bodyActions}
              viewActions={viewActions}
              {...(mode === 'model' && {
                annotations: annotationActions,
                selectedAnnotations,
                sheetsFolder: <SheetsFolder sheets={doc.sheets ?? []} actions={sheetActions} />,
              })}
              {...(sheetMode && {
                sheetTree: (
                  <SheetsTree
                    sheets={doc.sheets ?? []}
                    active={activeSheetId}
                    selected={sheetTargets}
                    actions={sheetActions}
                  />
                ),
              })}
              componentActions={componentActions}
              {...(jointActions && {
                joints: {
                  rows: jointRowsOf,
                  actions: jointActions,
                  onHover: setHoveredJoint,
                  onCheckClearance: (id) => openJointCheck(id),
                },
              })}
              activeComponent={activeComponent}
              isolatedComponent={isolatedComponent}
              placementActions={placementActions}
              {...(assemblyHint &&
                mode === 'model' && {
                  assemblyHint: {
                    // `runLatest`, not `run`: the hint's object then stays the same while the
                    // dismiss does, and the browser keeps its rows (ADR-0159 §7).
                    onNewComponent: () => runLatest('newComponent'),
                    onDismiss: dismissAssemblyHint,
                  },
                })}
              selectedBodies={selectedBodies}
              statuses={featureStatuses}
              recomputeFinished={recomputeFinished}
              onPickBody={pickBody}
              onHoverBody={hoverBody}
              {...(projecting &&
                modelSelect && {
                  onPickFeature: (id, toggle) =>
                    modelSelect.onClick({ kind: 'feature', id }, toggle),
                })}
              {...(sectionEntry && { section: sectionEntry })}
              {...(overhang.state && {
                overhang: {
                  label: `Overhangs · ${overhang.downLabel} · ${
                    overhang.degrees === undefined ? '?' : Math.round(overhang.degrees)
                  }°`,
                  on: overhang.state.on,
                  active: overhanging,
                  onToggle: () => overhang.setOn(!overhang.state?.on),
                  onEdit: openOverhang,
                  onRemove: () => {
                    overhang.remove();
                    if (overhanging) session.getState().setTool(undefined);
                  },
                },
              })}
              {...(thickness.state && {
                thickness: {
                  label: `Wall thickness · ${
                    thickness.min === undefined
                      ? '?'
                      : formatQuantity(thickness.min, LENGTH, {
                          ...doc.settings,
                          precision: 1,
                        })
                  }`,
                  on: thickness.state.on,
                  active: thickening,
                  onToggle: () => thickness.setOn(!thickness.state?.on),
                  onEdit: openThickness,
                  onRemove: () => {
                    thickness.remove();
                    if (thickening) session.getState().setTool(undefined);
                  },
                },
              })}
              {...(jointCheck.state &&
                jointCheck.joint && {
                  jointCheck: {
                    label: `Clearance · ${jointCheck.joint.name}`,
                    on: jointCheck.state.on,
                    active: poseJointId === jointCheck.state.joint,
                    onToggle: () => jointCheck.controller.setOn(!jointCheck.state?.on),
                    onEdit: () => openJointCheck(undefined, false),
                    onRemove: () => jointCheck.controller.remove(),
                  },
                })}
              width={browser.size}
              collapsed={browser.collapsed}
              animate={browser.animate}
              onToggle={browser.toggle}
            />
            {!browser.collapsed && (
              <Splitter
                label="Resize browser"
                controls={BROWSER_ID}
                size={browser.size}
                min={browser.min}
                max={browser.max}
                collapsed={browser.collapsed}
                onResize={browser.resize}
                onToggle={browser.toggle}
              />
            )}
          </div>
          <ModelProgress
            model={model}
            store={store}
            waits={kernel?.waits}
            collapsed={browser.collapsed}
            {...(kernel?.canRevertToShown &&
              kernel.revertToShown && {
                cancel: {
                  can: () => kernel.canRevertToShown?.() ?? false,
                  run: cancelUpdate,
                  notice: tellUpdateNotice,
                },
              })}
            {...(kernel?.stops &&
              kernel.stop &&
              kernel.retry &&
              kernel.isStopped && {
                stop: {
                  stops: kernel.stops,
                  run: (during) =>
                    void stopAndTell(kernel as StopKernel, store, notify, during).catch(
                      () => undefined,
                    ),
                },
              })}
          />
          {/* In the drawing the sheet covers the view, which stays mounted but inert. */}
          <div className="contents" inert={sheetMode}>
            <ViewportBoundary>
              <Suspense
                fallback={
                  <section
                    aria-label="Viewport"
                    aria-busy="true"
                    className="min-w-0 flex-1"
                    style={{ background: 'var(--x-viewport-glow)' }}
                  />
                }
              >
                <DialogViewport
                  dialog={dialog}
                  viewport={viewport}
                  namedViews={namedViewEntries}
                  bodies={shownBodies}
                  meta={bodyMeta}
                  components={componentsSummary(componentList)}
                  joints={jointsSummary(doc, jointReports, componentOfBody)}
                  jointAxes={jointAxes}
                  {...(posing && {
                    posed: posing.matrices,
                    jointPose: posing.summary,
                    poseBar: {
                      text: posing.text,
                      onReset: () =>
                        viewport.getState().setJointPose(jointPose && { ...jointPose, value: 0 }),
                    },
                  })}
                  activeComponent={doc.components?.find((c) => c.id === activeComponent)?.name}
                  isolatedComponent={doc.components?.find((c) => c.id === isolatedComponent)?.name}
                  onExitIsolation={() => session.getState().isolateComponent(undefined)}
                  session={session}
                  doc={doc}
                  sketchPlane={sketchPlane}
                  planePicker={planePicker}
                  construction={constructionDrawings}
                  ghostsFor={ghostsFor}
                  canvases={canvasList}
                  calibration={calibration}
                  sketchInput={sketchInput}
                  commandRunning={drawing || picking || projecting || measuring || section.choosing}
                  onStopCommand={stopCommand}
                  selection={jointItems ?? dialogItems ?? selection}
                  modelSelect={modelSelect}
                  viewMenu={viewMenu}
                  sectionClips={section.clips}
                  {...(section.box?.value && {
                    sectionBox: { box: section.box.value, on: section.box.state.on },
                  })}
                  {...(overhang.summary !== undefined && {
                    overhang: { view: overhang.view, summary: overhang.summary },
                  })}
                  {...(thickness.summary !== undefined && {
                    thickness: { thin: thickness.shading, summary: thickness.summary },
                  })}
                  {...(jointCheck.summary !== undefined && {
                    jointCheck: {
                      summary: jointCheck.summary,
                      ...(jointMarks.collisions && { collisions: jointMarks.collisions }),
                    },
                  })}
                >
                  {/* A read-only tab's notice (ADR-0170): top centre of the part of the view the
                    browser leaves open, clear of the ViewCube on either side so it stays
                    centred, wrapping inside that on a narrow window. */}
                  {viewNotice && (
                    <div
                      className="pointer-events-none absolute top-3 right-0 z-20 flex justify-center px-[148px]"
                      style={{ left: 'var(--x-browser-inset, 0px)' }}
                    >
                      <div className="pointer-events-auto min-w-0 max-w-full">{viewNotice}</div>
                    </div>
                  )}
                  {chordPrefix !== undefined && (
                    <ChordHint prefix={chordPrefix} commands={commands} />
                  )}
                  {dialogOpen && dialog && (
                    <DialogOverlay
                      controller={dialog}
                      viewport={viewport}
                      settings={doc.settings}
                      bodies={shownBodies}
                    />
                  )}
                  {jointMarks.leader && (
                    <ClearanceOverlay
                      {...jointMarks.leader}
                      viewport={viewport}
                      settings={doc.settings}
                    />
                  )}
                  {poseJoint && poseReport?.status === 'ok' && poseCentre && jointPose && (
                    <JointHandle
                      viewport={viewport}
                      joint={poseJoint}
                      report={poseReport}
                      centre={poseCentre}
                      value={jointPose.value}
                      onChange={(value) =>
                        viewport.getState().setJointPose({
                          joint: poseJoint.id,
                          value: clampPose(poseJoint, poseRange, value),
                        })
                      }
                    />
                  )}
                  {thickness.spot && (
                    <ThicknessOverlay
                      spot={thickness.spot}
                      viewport={viewport}
                      settings={doc.settings}
                      {...(section.clips.length > 0 && { clip: section.clips })}
                    />
                  )}
                  {sectioning && (
                    <SectionOverlay tool={section} viewport={viewport} settings={doc.settings} />
                  )}
                  {measuring && measured.measurement?.pair && (
                    <MeasureOverlay
                      pair={measured.measurement.pair}
                      viewport={viewport}
                      settings={doc.settings}
                    />
                  )}
                  {(mode === 'model' || sketchPlane) && (
                    <AnnotationsOverlay
                      store={store}
                      session={session}
                      model={model}
                      viewport={viewport}
                      ui={annotationsUi}
                      {...(openSketch && { openSketch })}
                      reanchor={reanchor}
                      interactive={
                        !picking &&
                        !dialogOpen &&
                        !jointOpen &&
                        !drawing &&
                        (!activeTool || annotating) &&
                        !section.choosing
                      }
                      onError={(message) => notify('error', message)}
                    />
                  )}
                  {showConstraints && tools && activeSketchId && sketchPlane && (
                    <tools.Glyphs
                      store={store}
                      session={session}
                      viewport={viewport}
                      sketchId={activeSketchId}
                      frame={sketchPlane}
                      interactive={!drawing && !annotating}
                      over={status?.over}
                      onDelete={remove}
                    />
                  )}
                  {showDimensions && tools && activeSketchId && sketchPlane && (
                    <tools.Labels
                      store={store}
                      session={session}
                      viewport={viewport}
                      host={tools.host}
                      sketchId={activeSketchId}
                      frame={sketchPlane}
                      interactive={!drawing && !annotating}
                      notify={notify}
                      onDelete={remove}
                    />
                  )}
                  {!drawing && tools && activeSketchId && sketchPlane && (
                    <tools.Selection
                      store={store}
                      session={session}
                      viewport={viewport}
                      sketchId={activeSketchId}
                      frame={sketchPlane}
                    />
                  )}
                  {mode === 'sketch' && activeSketch && !drawing && (
                    <SelectionPanel
                      store={store}
                      session={session}
                      host={host}
                      onDelete={remove}
                      fonts={fontPicker}
                      notify={notify}
                    />
                  )}
                  {/* The Text tool's panel (P4-03): it takes the selection panel's place. */}
                  {mode === 'sketch' && activeTool === 'text' && textOpen && (
                    <TextPanel store={store} host={host} fonts={fontPicker} notify={notify} />
                  )}
                  {/* The Import Drawing tool's panel (P4-06), likewise. */}
                  {mode === 'sketch' && activeTool === IMPORT_DRAWING_TOOL && importOpen && (
                    <ImportDrawingPanel store={store} host={host} />
                  )}
                  {drawing && tools && activeSketchId && sketchPlane && (
                    <tools.Overlay
                      host={tools.host}
                      store={store}
                      viewport={viewport}
                      sketchId={activeSketchId}
                      frame={sketchPlane}
                    />
                  )}
                </DialogViewport>
                {appearancePopover}
              </Suspense>
            </ViewportBoundary>
          </div>
          {/* The drawing's sheet (P6-24) covers the 3D view, which stays mounted underneath:
            thumbnails and (later) shaded views use its snapshot. */}
          {sheetMode && activeSheetId && (
            <Suspense
              fallback={
                <div
                  aria-busy="true"
                  className="absolute inset-0 z-[5]"
                  style={{ background: 'var(--x-viewport-glow)' }}
                />
              }
            >
              <SheetWorkspace
                stores={stores}
                store={store}
                session={session}
                viewport={viewport}
                sheetId={activeSheetId}
                browserInset={browser.collapsed ? 0 : browser.size}
                control={sheetControl}
                nameField={sheetNameField}
                preferences={platform.preferences}
                notify={notify}
                model={model}
                {...(kernel?.sheetViews &&
                  kernel.cancelSheetViews &&
                  kernel.bodyVersions && {
                    kernel: kernel as SheetViewsKernel,
                  })}
                {...(kernel?.resolveSheet && {
                  anchorsKernel: kernel as unknown as DimensionKernel,
                })}
                {...(kernel?.sheetParts && { partsKernel: kernel as SheetPartsKernel })}
                {...(sheetVersion !== undefined && { version: sheetVersion })}
                onMenu={(at) => {
                  const content = viewMenu?.open({ mode: 'sheet', stack: [] }, at);
                  if (content) setSheetMenu({ at, slots: content.slots, radial: content.radial });
                }}
              />
            </Suspense>
          )}
          <MarkingMenu
            at={sheetMode ? sheetMenu?.at : undefined}
            slots={sheetMenu?.slots ?? []}
            entries={[]}
            radial={sheetMenu?.radial ?? true}
            onClose={() => setSheetMenu(undefined)}
          />
          {picking && (
            <PlanePrompt
              session={session}
              {...(redefining && {
                title: 'Redefine Plane',
                hint: `Pick a plane or a flat face for ${doc.features.find((f) => f.id === redefining)?.name ?? 'the sketch'}, in the view or here.`,
              })}
              planes={constructionDrawings
                .filter((c) => c.report.kind === 'plane')
                .map((c) => ({ id: c.id, name: c.name }))}
              onPick={pickPlane}
              onCancel={() => cancelCreateSketch(stores)}
            />
          )}
          {dialog && <FeatureDialog controller={dialog} settings={doc.settings} />}
          {jointDialog && <JointDialog controller={jointDialog} doc={doc} />}
          {poseJoint && !jointOpen && (
            <JointPanel
              doc={doc}
              joint={poseJoint}
              report={poseReport}
              range={poseRange}
              value={jointPose?.joint === poseJoint.id ? jointPose.value : 0}
              onPose={(value) => viewport.getState().setJointPose({ joint: poseJoint.id, value })}
              onClose={closePose}
              {...(poseJoint.type !== 'rigid' && {
                clearance: (
                  <ClearanceSection
                    key={poseJoint.id}
                    tool={jointCheck}
                    joint={poseJoint.id}
                    defaultMin={defaultMinGap(doc)}
                    settings={doc.settings}
                    onShow={(value) =>
                      viewport.getState().setJointPose({
                        joint: poseJoint.id,
                        value: clampPose(poseJoint, poseRange, value),
                      })
                    }
                  />
                ),
              })}
            />
          )}
          {sectioning && (
            <SectionPanel
              tool={section}
              settings={doc.settings}
              planeLabel={sectionPlane}
              constructionPlanes={constructionDrawings
                .filter((c) => c.report.kind === 'plane')
                .map((c) => ({ id: c.id, name: c.name }))}
              onClose={() => session.getState().setTool(undefined)}
            />
          )}
          {printing && (
            <PrintInfoPanel
              info={printInfo}
              onClose={() => session.getState().setTool(undefined)}
            />
          )}
          {tolerancing && (
            <TolerancePanel
              tolerance={tolerance}
              onClose={() => session.getState().setTool(undefined)}
            />
          )}
          {overhanging && (
            <OverhangPanel
              tool={overhang}
              settings={doc.settings}
              onClose={() => session.getState().setTool(undefined)}
            />
          )}
          {thickening && (
            <WallThicknessPanel
              tool={thickness}
              settings={doc.settings}
              onClose={() => session.getState().setTool(undefined)}
            />
          )}
          {customizing && (
            <CustomizerPanel
              tool={customizer}
              onOpenParameters={() => setParametersOpen(true)}
              onClose={() => session.getState().setTool(undefined)}
            />
          )}
          {measuring && (
            <MeasurePanel
              state={measured}
              settings={doc.settings}
              others={selection.length - measured.count}
              onClear={() => session.getState().clearSelection()}
              onClose={() => session.getState().setTool(undefined)}
            />
          )}
          {mode === 'sketch' && activeSketch && (
            <PanelColumn>
              {projecting && isProjectTool(activeTool) && (
                <ProjectPanel
                  tool={activeTool}
                  linked={keepLinked}
                  onLinked={setKeepLinked}
                  onDone={() => session.getState().setTool(undefined)}
                />
              )}
              <SketchPalette
                name={activeSketch.name}
                viewport={viewport}
                host={host}
                outline={outline}
                onOutline={setOutline}
                onLookAt={() => lookAtSketch(stores)}
                onFinish={() => finishSketch(stores)}
                problem={sketchProblem}
              />
              {toasts && (
                <Toasts
                  place="column"
                  toasts={toasts.toasts}
                  onDismiss={toasts.onDismiss}
                  onKeep={toasts.onKeep}
                />
              )}
            </PanelColumn>
          )}
          {/* Clear of the open dialog's column: a toast over its OK button swallows the
            click (the "Sketch1 is hidden…" notice lives 12 seconds). */}
          {toasts && !(mode === 'sketch' && activeSketch) && (
            <Toasts
              place="view"
              clearRight={dialogOpen || sheetMode ? DIALOG_COLUMN : undefined}
              toasts={toasts.toasts}
              onDismiss={toasts.onDismiss}
              onKeep={toasts.onKeep}
            />
          )}
        </main>
        {sheetMode ? (
          <SheetTabs
            sheets={doc.sheets ?? []}
            session={session}
            units={doc.settings.units}
            notify={notify}
            marker={{ at: doc.timelineMarker, of: doc.features.length }}
            {...(history && { notifications: history })}
            actions={{
              ...sheetActions,
              add: () => addNewSheet(stores),
              move: (id, index) => moveSheetTo(stores, id, index),
            }}
          />
        ) : (
          <Timeline
            readOnly={readOnly}
            store={store}
            activeSketch={activeSketch?.name}
            actions={featureActions}
            groups={groups}
            selection={timelineSelection}
            viewport={viewport}
            model={model}
            session={session}
            editing={dialogOpen?.mode === 'edit' ? dialogOpen.id : undefined}
            pluginHint={pluginHint}
            macro={macro}
            notifications={history}
            profilesProgress={regionsClient?.store}
            selectionSize={
              measured.measurement?.bbox && sizeText(measured.measurement.bbox, doc.settings)
            }
          />
        )}
        <SheetExportDialog
          request={sheetExport}
          doc={doc}
          files={platform.files}
          {...(kernel?.sheetViews &&
            kernel.cancelSheetViews &&
            kernel.bodyVersions && {
              views: {
                kernel: kernel as SheetViewsKernel,
                bodies: () => Object.keys(model.getState().bodies) as BodyId[],
                ...(kernel.resolveSheet && { anchors: kernel as SheetAnchorsKernel }),
                ...(kernel.sheetParts && { parts: kernel as SheetPartsKernel }),
              },
            })}
          fields={sheetFields}
          preferences={platform.preferences}
          notify={notify}
          onClose={() => setSheetExport(undefined)}
        />
        <NewSheetsDialog
          open={newSheetsOpen}
          onOpenChange={setNewSheetsOpen}
          bodies={newSheetBodies}
          {...(sheetViewsKernel && {
            plan: (start, request) =>
              loadStandardViews().then((m) =>
                m.planSheetStart(
                  sheetViewsKernel,
                  store.getState().doc,
                  Object.keys(model.getState().bodies) as BodyId[],
                  start,
                  request,
                ),
              ),
          })}
          onCreate={(options, start, plan) => {
            setNewSheetsOpen(false);
            createSheet(
              stores,
              options,
              new Date(),
              plan ? { scale: plan.scale, views: plan.views } : {},
            );
            // One view: Base View places it (and carries on as Projected View).
            if (start === 'one') session.getState().setTool('baseView');
          }}
        />
        <MacroDialog
          recorded={recorded}
          store={store}
          session={session}
          notify={notify}
          onClose={() => setRecorded(undefined)}
        />
        <OverConstrainedDialog host={host} />
        <ParametersDialog
          store={store}
          apply={apply}
          open={parametersOpen}
          onOpenChange={setParametersOpen}
        />
        <SettingsDialog
          open={settingsOpen !== false}
          onOpenChange={(open) => {
            setSettingsOpen(open);
            if (!open) setRecordKey(undefined);
          }}
          section={typeof settingsOpen === 'string' ? settingsOpen : undefined}
          recordKey={recordKey}
          plugins={{ plugins, files: platform.files, inDesign, onUpdate: updatePlugin }}
          preferences={platform.preferences}
          display={displayAccess}
          doc={doc}
          theme={choice}
          onThemeChange={setChoice}
          markingRadial={markingStyle.radial}
          onMarkingRadial={markingStyle.toggle}
          marking={{
            overrides: markingSlots.overrides,
            commands: markingCommands,
            assign: markingSlots.assign,
            resetAll: markingSlots.resetAll,
          }}
          desktop={platform.desktop !== undefined}
          installedSlicers={platform.installedSlicers}
          agent={platform.agent}
        />
        <AboutDialog
          open={aboutOpen}
          onOpenChange={setAboutOpen}
          desktop={platform.desktop !== undefined}
          kernelInfo={kernelInfo}
          openLink={platform.openLink}
          onReportBug={() => void openBugReport()}
        />
        <WhatsNewDialog />
        <BugReportDialog
          open={bugReport.open}
          onOpenChange={(open) => setBugReport((s) => ({ ...s, open }))}
          screenshot={bugReport.screenshot}
          onRetake={retakeBugReport}
          desktop={platform.desktop !== undefined}
          kernelInfo={kernelInfo}
          openLink={platform.openLink}
          download={platform.files.download}
          doc={doc}
          notify={notify}
        />
        <CommandSearch
          open={search}
          commands={commands}
          recent={recent}
          pinned={pinned}
          onTogglePin={togglePin}
          onChangeShortcut={(id) => {
            setSearch(undefined);
            changeShortcut(id);
          }}
          onRun={runCommand}
          onClose={() => setSearch(undefined)}
        />
        <ExportModelDialog
          store={store}
          session={session}
          model={model}
          bodies={bodyList}
          kernel={kernel}
          request={modelExport}
          files={platform.files}
          preferences={platform.preferences}
          openInSlicer={platform.openInSlicer}
          installedSlicers={platform.installedSlicers}
          notify={notify}
          onClose={() => setModelExport(undefined)}
        />
        <RenderDialog
          store={store}
          session={session}
          model={model}
          bodies={bodyList}
          kernel={kernel}
          request={renderRequest}
          files={platform.files}
          appRender={appRenderer}
          traceRisk={refusesAntialiasing}
          {...(platform.render && { render: platform.render })}
          viewportCamera={() => {
            const { view, projection } = viewport.getState();
            return viewToCamera(view, projection);
          }}
          groundLevel={() => viewport.getState().bounds?.box?.min[2]}
          openLink={platform.openLink}
          notify={notify}
          onClose={() => setRenderRequest(undefined)}
        />
        <ExportScriptDialog
          store={store}
          session={session}
          model={model}
          bodies={bodyList}
          kernel={kernel}
          open={scriptExportOpen}
          files={platform.files}
          preferences={platform.preferences}
          notify={notify}
          onClose={() => setScriptExportOpen(false)}
        />
        <ExportSketchDialog
          store={store}
          request={exportRequest}
          files={platform.files}
          onClose={() => setExportRequest(undefined)}
        />
        <VersionsDialog
          open={versionsOpen}
          onOpenChange={setVersionsOpen}
          ctx={versionContext}
          notify={notify}
          beforeRestore={endTransaction}
          onOpenCopy={(id) => navigate(projectHref(id))}
        />
      </div>
    </ShownSketchesProvider>
  );
}
