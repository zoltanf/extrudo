/**
 * The shell's commands (P1-14, ADR-0023): every tool on the tabs shown in
 * the current mode plus edit, view, panel, file and theme commands, each
 * with its keys from the keymap. The same list drives the shortcuts and the
 * search (Ctrl+K, S, the top bar's button), so a command found in search runs
 * the same way as its key.
 */

import type { EditMode, ViewId } from '@extrudo/core';
import {
  Bell,
  BookOpen,
  Box,
  Bug,
  Circle,
  GraduationCap,
  House,
  Info,
  ListChecks,
  Magnet,
  Maximize,
  MessageSquareText,
  Moon,
  PanelLeft,
  Power,
  Puzzle,
  Redo2,
  RefreshCw,
  Repeat2,
  ScanEye,
  ScrollText,
  Settings,
  Shapes,
  Sun,
  SunMoon,
  Trash2,
  Undo2,
  Video,
  Wrench,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { keysFor } from '../commands/keymap';
import type { Searchable } from '../commands/search';
import type { Shortcut } from '../commands/shortcuts';
import { type ThemeChoice, ToolIcon } from '../design-system';
import type { ViewportStore } from '../viewport/store';
import { FACES, type FaceName } from '../viewport/viewcube';
import type { FileActions } from './AppBar';
import type { DocsPage } from './docsLinks';
import { helpTarget } from './helpTarget';
import {
  FILE_COMMANDS,
  type FileCommandId,
  isFileCommand,
  TOOLS,
  type Tool,
  type ToolId,
  visibleTabs,
} from './tools';
import { openWhatsNew } from './whatsNew';

export interface AppCommand extends Searchable {
  /** A tool ID, or a keymap ID such as `undo` or `viewTop`. */
  id: string;
  label: string;
  /** A tile's label when `label` is too long (the search's pins). */
  short?: string;
  /** Where it lives, shown beside it in search results: "Sketch › Create". */
  group: string;
  icon?: ReactNode;
  keys: readonly string[];
  /** Its keys also fire while typing in a field (only for a key that types nothing, like F1). */
  inFields?: boolean;
  /** Says why it can't run yet ("Arrives with P2-06."); running it says so too. */
  unavailable?: string;
  run(): void;
}

export interface CommandContext {
  mode: EditMode;
  /**
   * The keys a command has: the live lookup (`useKeysFor`), so a key rebound in Settings ›
   * Keyboard reaches the lists built from it (ADR-0159 §6). Defaults to the module's.
   */
  keysFor?: (id: string) => readonly string[];
  /** Starts a tool (a sketch tool restarts if it's running; the toolbar toggles instead). */
  runTool(id: ToolId): void;
  notify(tone: 'info' | 'error', text: string): void;
  undo(): void;
  redo(): void;
  /** Deletes the selection; absent while nothing can be deleted (no sketch, a tool runs). */
  remove?: () => void;
  /** The construction toggle (UI spec §4); absent outside a sketch. */
  construction?: { on: boolean; toggle(): void };
  lookAtSketch?: () => void;
  /** Turns and fits the camera to what is selected (UI spec §3.1); absent with no selection. */
  lookAtSelection?: () => void;
  viewport: ViewportStore;
  browser: { collapsed: boolean; toggle(): void };
  file: FileActions;
  /** The notification history (P3-16): absent where there are no toasts to open it from. */
  notifications?: { open(): void };
  /** The first-run tutorial (P3-12). */
  tutorial?: { start(): void };
  /** Opens Help › Report a Bug… (ADR-0092). */
  reportBug?: () => void;
  /** Opens Help › About Extrudo: version, channel, where the app runs. */
  about?: () => void;
  /**
   * Opens a docs page (P6-06 S9, ADR-0080 §5) through the platform. The Help
   * menu's items and the F1 command go through it; absent in tests that don't
   * build a whole platform.
   */
  docs?: { open(page: DocsPage): void };
  /**
   * The last tool run through the commands (P3-11, see `isRepeatable`): "Repeat last" runs
   * it again. Absent until one has run, or when it isn't offered in this mode.
   */
  repeat?: { id: string };
  /** How many components the design has (P6-05): a joint needs two. */
  componentCount?: number;
  /**
   * Joints (P6-05 J3): Check Joint Clearance opens the Clearance panel on the check's joint or
   * the only one that moves. Model mode only; `unavailable` with no joint to check.
   */
  joints?: { checkClearance(): void; unavailable?: string };
  /** Opens the Joint panel on a joint (P6-05 J2): the hovered row's, else the only one. */
  pose?: { run(): void };
  /** Macro recording (P5-05): whether one runs; Record and Stop show accordingly. */
  macro?: { recording: boolean };
  /**
   * Components (P6-05 S4, ADR-0081 §6): the component the selected bodies all share (absent
   * when they share none), and whether one is active or isolated. Model mode only.
   */
  components?: {
    selected?: { name: string };
    active: boolean;
    isolated: boolean;
    activate(): void;
    deactivate(): void;
    isolate(): void;
    exitIsolation(): void;
  };
  /** The right-click menu's style (P3-11): the ring, or one plain list. */
  markingMenu?: { radial: boolean; toggle(): void; customize?: () => void };
  theme: { choice: ThemeChoice; set(choice: ThemeChoice): void };
  /** Opens the Settings dialog (ADR-0082). */
  settings?: { open(): void };
  /**
   * Tools that work because a feature dialog is registered for them
   * (P2-05), even while `shell/tools.ts` still names the task that brings them.
   */
  ready?: ReadonlySet<string>;
  /** Commands of feature dialogs without a toolbar tool (a debug page's), in model mode. */
  dialogCommands?: readonly AppCommand[];
  /**
   * The enabled plugins' commands (P6-03 slice 2, ADR-0077 §5): `plugin:<plugin>:<command>`
   * in the group "Plugins › <plugin name>", model mode only; a disabled plugin's are absent.
   * A plugin never binds a key.
   */
  plugins?: readonly PluginCommandEntry[];
  /**
   * The desktop app's own commands (ADR-0075, 2026-10-09); absent on the web. Quit, Check for
   * Updates… and Clear Recent live here (Open File… and Save As… are Home tab file commands).
   * `nativeMenu` is true on macOS, whose menu keeps the accelerators: no key is bound twice.
   */
  desktop?: {
    nativeMenu: boolean;
    quit(): void;
    checkForUpdates?(): void;
    clearRecent?(): void;
  };
  /**
   * The document's named views (ADR-0008's amendment, 2026-10-10): "Save
   * Current View…" opens the nav bar's save prompt, and one command per view
   * restores it. Saving and restoring camera views is never a key.
   */
  views?: {
    list: readonly { id: ViewId; name: string }[];
    save(): void;
    restore(id: ViewId): void;
  };
  /**
   * The drawing (P6-24, ADR-0143): its sheets for Ctrl+K ("New Drawing", "Open Drawing",
   * "Sheet: <name>"), and in the drawing F6 (fit the sheet) and the sheet tabs' keys.
   */
  sheets?: {
    list: readonly { id: string; name: string }[];
    open(id: string): void;
    newSheets(): void;
    openSheets(): void;
    fit(): void;
    step(delta: 1 | -1): void;
  };
}

/** A plugin command as the shell offers it (`plugins/runCommand.ts` builds them). */
export interface PluginCommandEntry {
  id: string;
  label: string;
  hint?: string;
  group: string;
  run(): void;
}

const icon = (Icon: typeof Box) => <Icon size={16} strokeWidth={1.75} />;

/**
 * Why the Home tab's drawing import can't run outside a sketch (P4-06): a
 * drawing becomes the open sketch's curves, so there is nothing for it to
 * join. The tile is there either way and says this.
 */
export const DRAWING_IMPORT_UNAVAILABLE = 'Open a sketch to import an SVG or DXF file into it.';

const VIEWS: { id: string; face?: FaceName; label: string }[] = [
  { id: 'viewHome', label: 'Home View' },
  { id: 'viewTop', face: 'Top', label: 'Top View' },
  { id: 'viewBottom', face: 'Bottom', label: 'Bottom View' },
  { id: 'viewFront', face: 'Front', label: 'Front View' },
  { id: 'viewBack', face: 'Back', label: 'Back View' },
  { id: 'viewLeft', face: 'Left', label: 'Left View' },
  { id: 'viewRight', face: 'Right', label: 'Right View' },
];

function toolCommand(id: ToolId, group: string, ctx: CommandContext): AppCommand {
  const tool: Tool = TOOLS[id];
  const reason = tool.unavailable ?? `Arrives with ${tool.comesWith}.`;
  const unavailable = !isToolReady(tool, ctx.ready) && reason;
  return {
    id,
    label: tool.label,
    ...(tool.short && { short: tool.short }),
    group,
    keywords: `${group} ${TOOL_KEYWORDS[id] ?? ''} ${tool.hint}`,
    icon: <ToolIcon name={tool.icon} category={tool.category} size={16} />,
    keys: (ctx.keysFor ?? keysFor)(id),
    ...(unavailable && { unavailable }),
    run: unavailable ? () => ctx.notify('info', reason) : () => ctx.runTool(id),
  };
}

/** Words search also finds a tool by, beyond its group and hint: what people call it (#74). */
const TOOL_KEYWORDS: Partial<Record<ToolId, string>> = {
  newComponent: 'assembly part',
  insertDesign: 'assembly part import extrudo file copy',
  joint: 'assembly hinge slider rigid revolute',
  removeFaces: 'defeature delete face remove fillet remove hole simplify',
  simplifyForPrint:
    'defeature remove fillets remove chamfers remove holes remove rounds simplify small features',
};

/** Words search also finds a file command by (ADR-0079), beyond its group and hint. */
const FILE_KEYWORDS: Record<FileCommandId, string> = {
  newDesign: 'file create blank',
  openFile: 'file open disk extrudo desktop native dialog',
  saveAs: 'file save as disk extrudo desktop native dialog link',
  allDesigns: 'file home projects open',
  saveVersion: 'file save version snapshot history checkpoint',
  versionHistory: 'file versions restore revert history',
  exportProject: 'file download save project backup extrudo',
  exportScript: 'file download code typescript macro api program openscad scad',
  importProject: 'file open upload project extrudo',
  saveToLinkedFolder: 'file folder disk sync save project extrudo linked external',
  plugins: 'file plugins extensions add-ons install enable remove extrudo-plugin',
};

/**
 * A Home tab file command (ADR-0079): runs the page's `FileActions` method, the
 * one the File menu's item ran. Absent where the page leaves the method out, and
 * Export as Script in a sketch (a sketch isn't a design of its own).
 */
function fileCommand(
  id: FileCommandId,
  group: string,
  ctx: CommandContext,
): AppCommand | undefined {
  const action = ctx.file[FILE_COMMANDS[id]];
  if (!action || (id === 'exportScript' && ctx.mode !== 'model')) return undefined;
  const tool: Tool = TOOLS[id];
  return {
    id,
    label: tool.label,
    ...(tool.short && { short: tool.short }),
    group,
    keywords: `${group} ${FILE_KEYWORDS[id]} ${tool.hint}`,
    icon: <ToolIcon name={tool.icon} category={tool.category} size={16} />,
    // On macOS the native menu's accelerators run Open… and Save As…: no second binding.
    keys:
      ctx.desktop?.nativeMenu && (id === 'openFile' || id === 'saveAs')
        ? []
        : (ctx.keysFor ?? keysFor)(id),
    run: () => action(),
  };
}

/** The commands offered in this context, in the order an empty search lists them. */
export function buildCommands(ctx: CommandContext): AppCommand[] {
  const keysOf = ctx.keysFor ?? keysFor;
  const out: AppCommand[] = [];
  const seen = new Set<string>();
  const add = (command: AppCommand) => {
    if (seen.has(command.id)) return;
    seen.add(command.id);
    out.push(command);
  };
  const plain = (
    id: string,
    label: string,
    group: string,
    run: () => void,
    extra: Partial<AppCommand> = {},
  ) => add({ id, label, group, keys: keysOf(id), run, keywords: group, ...extra });

  for (const tab of visibleTabs(ctx.mode)) {
    for (const group of tab.groups) {
      for (const id of [...group.tools, ...(group.more ?? [])]) {
        if (id === 'recordMacro' && ctx.macro?.recording) continue;
        if (id === 'stopMacro' && !ctx.macro?.recording) continue;
        const where = `${tab.label} › ${group.label}`;
        if (isFileCommand(id)) {
          const command = fileCommand(id, where, ctx);
          if (command) add(command);
          continue;
        }
        const command = toolCommand(id, where, ctx);
        if (id === 'importDrawing' && ctx.mode !== 'sketch') add(noDrawing(ctx, command));
        else if (id === 'joint' && (ctx.componentCount ?? 0) < 2) add(noJoint(ctx, command));
        else if (MODEL_ONLY_TOOLS.has(id) && ctx.mode !== 'model') add(modelOnly(ctx, command));
        else add(command);
      }
    }
    if (tab.id === 'sheet') add(toolCommand('finishDrawing', 'Drawing › Finish', ctx));
    if (tab.id === 'sketch') {
      add(toolCommand('finishSketch', 'Sketch › Finish', ctx));
      if (ctx.construction) {
        const { on, toggle } = ctx.construction;
        plain('construction', 'Construction', 'Sketch', toggle, {
          icon: <ToolIcon name="line" category="sketch" size={16} />,
          keywords: `Sketch construction geometry dashed ${on ? 'on' : 'off'}`,
        });
      }
      if (ctx.lookAtSketch) {
        plain('lookAtSketch', 'Look At Sketch', 'Sketch', ctx.lookAtSketch, {
          icon: icon(ScanEye),
          keywords: 'Sketch view plane normal',
        });
      }
      const autoProject = ctx.viewport.getState().autoProject;
      plain(
        'toggleAutoProject',
        autoProject ? 'Auto-project: Off' : 'Auto-project: On',
        'Sketch',
        () => ctx.viewport.getState().setAutoProject(!autoProject),
        {
          icon: icon(Magnet),
          keywords: 'Sketch auto project edges reference body snap projection on off',
        },
      );
    }
  }
  if (ctx.mode === 'model') for (const command of ctx.dialogCommands ?? []) add(command);
  if (ctx.mode === 'model') {
    for (const command of ctx.plugins ?? []) {
      add({
        id: command.id,
        label: command.label,
        group: command.group,
        keys: [],
        keywords: `${command.group} plugin ${command.hint ?? ''}`,
        icon: icon(Puzzle),
        run: command.run,
      });
    }
  }
  if (ctx.mode === 'model' && ctx.joints) {
    const { checkClearance, unavailable } = ctx.joints;
    plain('checkJointClearance', 'Check Joint Clearance', 'Solid › Assemble', checkClearance, {
      keywords:
        'Solid Assemble assembly component joint hinge slider clearance gap collision print in place',
      ...(unavailable && { unavailable }),
    });
  }
  if (ctx.mode === 'model' && ctx.components) {
    const c = ctx.components;
    const group = 'Solid › Assemble';
    const needs = c.selected ? undefined : 'Select the bodies of one component first.';
    plain('activateComponent', 'Activate Component', group, c.activate, {
      keywords: 'Solid Assemble assembly component active new features go into',
      ...(needs && { unavailable: needs }),
    });
    if (c.active) plain('deactivateComponent', 'Deactivate Component', group, c.deactivate);
    plain('isolateComponent', 'Isolate Component', group, c.isolate, {
      keywords: 'Solid Assemble assembly component show only',
      ...(needs && { unavailable: needs }),
    });
    if (c.isolated) plain('exitIsolation', 'Exit Isolation', group, c.exitIsolation);
  }
  plain('undo', 'Undo', 'Edit', ctx.undo, { icon: icon(Undo2) });
  plain('redo', 'Redo', 'Edit', ctx.redo, { icon: icon(Redo2) });
  // Repeat last (P3-11): the last tool again, when this mode offers it and it can run.
  const last = ctx.repeat && out.find((c) => c.id === ctx.repeat?.id && !c.unavailable);
  if (last) {
    plain('repeatLast', `Repeat ${last.short ?? last.label}`, 'Edit', last.run, {
      icon: icon(Repeat2),
      keywords: 'Edit repeat again last command',
    });
  }
  if (ctx.remove) plain('delete', 'Delete', 'Edit', ctx.remove, { icon: icon(Trash2) });

  const view = () => ctx.viewport.getState();
  const sheet = ctx.mode === 'sheet' ? ctx.sheets : undefined;
  plain('fit', 'Fit', 'View', sheet ? sheet.fit : () => view().fit(), {
    icon: icon(Maximize),
    keywords: sheet ? 'View zoom all sheet page' : 'View zoom all extents',
  });
  if (ctx.sheets) sheetCommands(ctx, ctx.sheets, plain);
  // The camera's views mean nothing on a sheet (P6-24): the drawing offers only Fit.
  if (ctx.lookAtSelection && ctx.mode !== 'sheet') {
    plain('lookAtSelection', 'Look at Selection', 'View', ctx.lookAtSelection, {
      icon: icon(ScanEye),
      keywords: 'View camera zoom selected selection focus face edge body',
    });
  }
  for (const v of ctx.mode === 'sheet' ? [] : VIEWS) {
    const face = FACES.find((f) => f.name === v.face);
    plain(v.id, v.label, 'View', face ? () => view().lookFrom(face.normal) : () => view().home(), {
      icon: icon(face ? Box : House),
      keywords: 'View standard orientation camera',
    });
  }
  // Named views (ADR-0008's amendment): save the camera now, or restore one.
  if (ctx.views && ctx.mode !== 'sheet') {
    plain('saveNamedView', 'Save Current View…', 'View', ctx.views.save, {
      icon: icon(Video),
      keywords: 'View named save camera recall orientation store',
    });
    for (const v of ctx.views.list) {
      plain(`namedView:${v.id}`, `View: ${v.name}`, 'View', () => ctx.views?.restore(v.id), {
        icon: icon(Video),
        keywords: `View named restore camera ${v.name}`,
      });
    }
  }
  if (ctx.mode === 'model') {
    // The global eye of the annotations (ADR-0126 §5): App menu › Toggles too, no key.
    const shown = ctx.viewport.getState().annotations;
    plain(
      'toggleAnnotations',
      shown ? 'Hide Annotations' : 'Show Annotations',
      'View',
      () => ctx.viewport.getState().setAnnotations(!shown),
      {
        icon: icon(MessageSquareText),
        keywords: 'View annotations notes callouts numbers show hide',
      },
    );
  }
  plain(
    'toggleBrowser',
    ctx.browser.collapsed ? 'Show Browser' : 'Hide Browser',
    'Panels',
    ctx.browser.toggle,
    { icon: icon(PanelLeft), keywords: 'Panels browser tree' },
  );
  // Plugins are in the app menu, not a tab (the owner's UI review 3, R3-12); Ctrl+K keeps
  // the command, beside Settings…
  if (ctx.file.plugins) {
    const command = fileCommand('plugins', 'Panels', ctx);
    if (command) add(command);
  }
  if (ctx.settings) {
    plain('openSettings', 'Settings…', 'Panels', ctx.settings.open, {
      icon: icon(Settings),
      inFields: true,
      keywords: 'Panels settings preferences options theme density material units mouse navigation',
    });
  }
  if (ctx.pose && ctx.mode === 'model' && (ctx.componentCount ?? 0) >= 2) {
    plain('poseJoint', 'Pose Joint', 'Solid › Assemble', ctx.pose.run, {
      icon: icon(Circle),
      keywords:
        'Solid Assemble assembly component joint pose move swing slide preview hinge slider revolute',
    });
  }
  if (ctx.markingMenu) {
    plain(
      'markingMenuStyle',
      ctx.markingMenu.radial ? 'Right-Click Menu: Use a List' : 'Right-Click Menu: Use the Ring',
      'Panels',
      ctx.markingMenu.toggle,
      { icon: icon(Circle), keywords: 'Panels marking menu radial right click context list' },
    );
  }
  if (ctx.markingMenu?.customize) {
    plain('customizeMarkingMenu', 'Customize Marking Menu…', 'Panels', ctx.markingMenu.customize, {
      icon: icon(Circle),
      keywords: 'Panels marking menu radial right click wedges remap assign commands settings',
    });
  }
  if (ctx.notifications) {
    plain('notificationHistory', 'Notification History', 'Panels', ctx.notifications.open, {
      icon: icon(Bell),
      keywords: 'Panels notifications messages toasts errors log earlier',
    });
  }

  if (ctx.desktop) {
    const { desktop } = ctx;
    // On macOS the native menu's Quit (Cmd+Q) already runs it.
    plain('quit', 'Quit', 'Home › Design', desktop.quit, {
      keys: desktop.nativeMenu ? [] : keysOf('quit'),
      icon: icon(Power),
      keywords: 'Home file quit exit close extrudo desktop',
    });
    if (desktop.clearRecent) {
      plain('clearRecent', 'Clear Recent Files', 'Home › Design', desktop.clearRecent, {
        icon: icon(Trash2),
        keywords: 'Home file open recent clear forget list desktop',
      });
    }
    if (desktop.checkForUpdates) {
      plain('checkForUpdates', 'Check for Updates…', 'Help', desktop.checkForUpdates, {
        icon: icon(RefreshCw),
        keywords: 'Help update version new release upgrade desktop',
      });
    }
  }
  if (ctx.tutorial) {
    plain('tutorial', 'Tutorial', 'Help', ctx.tutorial.start, {
      icon: icon(GraduationCap),
      keywords: 'Help tutorial tour guide learn first box getting started onboarding',
    });
  }
  if (ctx.docs) {
    const open = (page: DocsPage) => ctx.docs?.open(page);
    // F1 (P6-06 S9): the remembered help target (P6-22 S2, ADR-0116 §4) —
    // a hovered toolbar tile's tool page, or a sketch palette row's
    // sketching section — else the sketching guide while a sketch is open,
    // and the user guide before any of those.
    plain(
      'help',
      'Help for this tool',
      'Help',
      () => {
        const target = helpTarget();
        open(target ?? (ctx.mode === 'sketch' ? { guide: 'sketching' } : 'guide'));
      },
      {
        icon: icon(BookOpen),
        inFields: true,
        keywords: 'Help F1 docs tool reference guide learn documentation',
      },
    );
    // The app menu's four docs items (P6-06 S9, ADR-0090); the same commands in Ctrl+K
    // and the desktop's Help menu. F1 is the `help` command's key alone, so
    // the desktop Help menu doesn't list it twice.
    plain('docsGuide', 'User Guide', 'Help', () => open('guide'), {
      icon: icon(BookOpen),
      keywords: 'Help docs user guide manual learn documentation',
    });
    plain('docsTutorials', 'Online Tutorials', 'Help', () => open('tutorials'), {
      icon: icon(ListChecks),
      keywords: 'Help docs tutorials walkthroughs lessons learn',
    });
    plain('docsExamples', 'Examples', 'Help', () => open('examples'), {
      icon: icon(Shapes),
      keywords: 'Help docs examples gallery sample models learn',
    });
    plain('docsTools', 'Tool Reference', 'Help', () => open('tools'), {
      icon: icon(Wrench),
      keywords: 'Help docs tool reference every tool learn',
    });
  }
  if (ctx.reportBug) {
    plain('reportBug', 'Report a Bug…', 'Help', ctx.reportBug, {
      icon: icon(Bug),
      keywords: 'Help bug report issue problem crash github feedback screenshot',
    });
  }
  plain('whatsNew', "What's New", 'Help', openWhatsNew, {
    icon: icon(ScrollText),
    keywords: 'Help whats new release notes changelog changes version update history',
  });
  if (ctx.about) {
    plain('about', 'About Extrudo', 'Help', ctx.about, {
      icon: icon(Info),
      keywords: 'Help about version build channel edge stable browser system info',
    });
  }

  const themes: [ThemeChoice, string, typeof Box][] = [
    ['dark', 'Dark Theme', Moon],
    ['light', 'Light Theme', Sun],
    ['system', 'Match System Theme', SunMoon],
  ];
  for (const [choice, label, Icon] of themes) {
    if (choice !== ctx.theme.choice) {
      plain(`theme-${choice}`, label, 'Theme', () => ctx.theme.set(choice), {
        icon: icon(Icon),
        keywords: 'Theme colours appearance',
      });
    }
  }
  return out;
}

/**
 * The Home tab's tools that work on the model (ADR-0079): the tab stays in a sketch,
 * so they are there, saying why they can't run, like the drawing import outside one.
 */
export const MODEL_ONLY_TOOLS: ReadonlySet<string> = new Set([
  'importBody',
  'canvas',
  'customizer',
]);

/** A model-only tool in a sketch: the command with the reason it can't run. */
function modelOnly(ctx: CommandContext, command: AppCommand): AppCommand {
  const reason = modelOnlyText(ctx.mode, command.label);
  return { ...command, unavailable: reason, run: () => ctx.notify('info', reason) };
}

/**
 * What a model-only tool says in another mode: "Finish the drawing to use Canvas." (a
 * label's "…" is left out before the full stop).
 */
export function modelOnlyText(mode: EditMode, label: string): string {
  const finish = mode === 'sheet' ? 'Finish the drawing to use' : 'Finish the sketch to use';
  return `${finish} ${label.replace(/…$/, '')}.`;
}

/**
 * Why the tool `id` doesn't run in `mode`: a model-only tool's message in a sketch or the
 * drawing (its tile, search result or key), else `undefined`. Any ID may come in (a
 * plugin's feature is not in `TOOLS`); only a model-only tool's label is read.
 */
export function modelOnlyReason(mode: EditMode, id: string): string | undefined {
  if (mode === 'model' || !MODEL_ONLY_TOOLS.has(id)) return undefined;
  return modelOnlyText(mode, TOOLS[id as ToolId].label);
}

/**
 * The drawing's commands (P6-24, plan §3.2): New Drawing and Open Drawing, a command per
 * sheet, and in the drawing the next and previous sheet (Ctrl+PageDown, Ctrl+PageUp).
 */
function sheetCommands(
  ctx: CommandContext,
  sheets: NonNullable<CommandContext['sheets']>,
  plain: (
    id: string,
    label: string,
    group: string,
    run: () => void,
    extra?: Partial<AppCommand>,
  ) => void,
): void {
  const sheetsIcon = <ToolIcon name="sheets" category="export" size={16} />;
  plain('newSheets', 'New Drawing', 'Drawing', sheets.newSheets, {
    icon: sheetsIcon,
    keywords: 'Drawing new sheet page paper print pdf blueprint 2d engineering',
  });
  if (sheets.list.length > 0 && ctx.mode !== 'sheet') {
    plain('openSheets', 'Open Drawing', 'Drawing', sheets.openSheets, {
      icon: sheetsIcon,
      keywords: 'Drawing open sheet page paper print pdf blueprint 2d engineering',
    });
  }
  for (const sheet of sheets.list) {
    plain(`sheet:${sheet.id}`, `Sheet: ${sheet.name}`, 'Drawing', () => sheets.open(sheet.id), {
      icon: sheetsIcon,
      keywords: `Drawing sheet page open ${sheet.name}`,
    });
  }
  if (ctx.mode === 'sheet' && sheets.list.length > 1) {
    plain('nextSheet', 'Next Sheet', 'Drawing', () => sheets.step(1), {
      keywords: 'Drawing sheet tab next page',
    });
    plain('previousSheet', 'Previous Sheet', 'Drawing', () => sheets.step(-1), {
      keywords: 'Drawing sheet tab previous page',
    });
  }
}

/** The drawing import outside a sketch: the command with the reason it can't run. */
function noDrawing(ctx: CommandContext, command: AppCommand): AppCommand {
  return {
    ...command,
    unavailable: DRAWING_IMPORT_UNAVAILABLE,
    run: () => ctx.notify('info', DRAWING_IMPORT_UNAVAILABLE),
  };
}

/** A joint with fewer than two components (ADR-0081 §4): the command with the reason. */
function noJoint(ctx: CommandContext, command: AppCommand): AppCommand {
  const reason = 'Make two components first.';
  return { ...command, unavailable: reason, run: () => ctx.notify('info', reason) };
}

/**
 * The tools that run in a read-only tab (ADR-0170): they look at, measure or
 * export the design, or open another one, and change nothing of it. Every
 * other tool, including any added later, is unavailable there.
 */
export const READ_ONLY_TOOLS: ReadonlySet<string> = new Set([
  'measure',
  'section',
  'printInfo',
  'overhang',
  'wallThickness',
  'export',
  'exportSketch',
  'exportProject',
  'exportScript',
  'slicer',
  'render',
  'newDesign',
  'openFile',
  'allDesigns',
  'importProject',
  'plugins',
]);

/** The other commands a read-only tab runs: the camera, panels, settings, help, the theme. */
const READ_ONLY_COMMANDS: ReadonlySet<string> = new Set([
  'fit',
  'lookAtSelection',
  ...VIEWS.map((v) => v.id),
  'toggleAnnotations',
  'toggleBrowser',
  'openSettings',
  'markingMenuStyle',
  'customizeMarkingMenu',
  'notificationHistory',
  'checkJointClearance',
  'quit',
  'clearRecent',
  'checkForUpdates',
  'tutorial',
  'help',
  'docsGuide',
  'docsTutorials',
  'docsExamples',
  'docsTools',
  'reportBug',
  'whatsNew',
  'about',
]);

/** Whether the command `id` runs in a read-only tab (ADR-0170): it changes nothing of the design. */
export function runsReadOnly(id: string): boolean {
  return (
    READ_ONLY_TOOLS.has(id) ||
    READ_ONLY_COMMANDS.has(id) ||
    id.startsWith('namedView:') ||
    id.startsWith('theme-')
  );
}

/**
 * The commands of a read-only tab (ADR-0170): one that would change the
 * design stays listed, unavailable with `reason`, and says it when run (by
 * its key, from search, from a menu).
 */
export function readOnlyCommands(
  commands: readonly AppCommand[],
  reason: string,
  notify: (tone: 'info', text: string) => void,
): AppCommand[] {
  return commands.map((command) =>
    runsReadOnly(command.id)
      ? command
      : { ...command, unavailable: reason, run: () => notify('info', reason) },
  );
}

/** Whether a tool runs: built, or made ready by a registered feature dialog (P2-05). */
export function isToolReady(tool: Pick<Tool, 'id' | 'comesWith'>, ready?: ReadonlySet<string>) {
  return tool.comesWith === undefined || (ready?.has(tool.id) ?? false);
}

/** One shortcut per key of every command that has keys. */
export function commandShortcuts(
  commands: readonly AppCommand[],
  /** What a key runs instead of the command, by command ID (Ctrl+Z's routing, ADR-0161). */
  keyRuns: Readonly<Record<string, () => void>> = {},
): Shortcut[] {
  return commands.flatMap((command) =>
    command.keys.map((keys) => ({
      keys,
      run: keyRuns[command.id] ?? command.run,
      inFields: command.inFields,
    })),
  );
}
