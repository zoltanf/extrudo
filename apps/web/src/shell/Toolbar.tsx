import type { EditMode } from '@extrudo/core';
import { ChevronDown } from 'lucide-react';
import {
  type ButtonHTMLAttributes,
  forwardRef,
  type ReactElement,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
} from 'react';
import { useKeysFor } from '../commands/keymapStore';
import { shortcutLabel } from '../commands/shortcuts';
import {
  ContextMenu,
  type IconName,
  Menu,
  MenuItem,
  MenuLabel,
  ToolIcon,
  Tooltip,
} from '../design-system';
import { ToolDemo } from '../onboarding/ToolDemo';
import { isToolReady, runsReadOnly } from './commands';
import { clearHelpTarget, helpTarget, setHelpTarget } from './helpTarget';
import { MODES } from './modes';
import { measureTileText, TILE_TEXT_WIDTH, tileLabel } from './tileLabel';
import { type FitGroup, fitToolbar, groupWidth } from './toolbarFit';
import {
  defaultTab,
  type TabId,
  TOOLS,
  type Tool,
  type ToolGroup,
  type ToolId,
  visibleTabs,
} from './tools';

export interface ToolbarProps {
  /** `sketch` while a sketch is open: the Sketch tab replaces Solid (UI spec §2). */
  mode?: EditMode;
  /** The selected tab (`useToolbarTab`); the tabs themselves are in the top bar (ADR-0079). */
  tab: TabId;
  /** The running tool, shown pressed (Create Sketch while it waits for a plane). */
  activeTool?: ToolId;
  /** Runs a tool that works today (see `Tool.comesWith`), or a Home tab file command. */
  onRun(tool: ToolId): void;
  /** A tile's right-click "Change shortcut…": opens Settings › Keyboard recording its key. */
  onChangeShortcut?: ((tool: ToolId) => void) | undefined;
  /** Tools a registered feature dialog makes work (P2-05). */
  ready?: ReadonlySet<string>;
  /**
   * Read-only (ADR-0170): a tool that would change the design is unavailable,
   * with this as its hint (`runsReadOnly` says which run).
   */
  readOnly?: string | undefined;
  /**
   * Tools left out (Record Macro while recording, Stop Macro otherwise, a file
   * command the page doesn't offer, such as Save to Linked Folder with no folder).
   */
  hidden?: ReadonlySet<string>;
  /**
   * Custom features of the enabled plugins (P6-03 slice 3, ADR-0077 §6): listed under a
   * "Plugins" label at the end of the Create menu and run through `onRunPlugin` by `id`.
   */
  pluginItems?: readonly PluginItem[];
  /**
   * The desktop app's recent files (ADR-0075, 2026-10-09): listed under "Open Recent" in the
   * Home tab's Design menu, with Clear Recent. Absent on the web.
   */
  recentFiles?: RecentFilesMenu;
}

/** A key per entry: names can repeat (two folders, one file name), so the occurrence joins it. */
function recentKeys(names: readonly string[]) {
  const seen = new Map<string, number>();
  return names.map((name, index) => {
    const n = (seen.get(name) ?? 0) + 1;
    seen.set(name, n);
    return { key: `${name}#${n}`, name, index };
  });
}

export interface RecentFilesMenu {
  names: readonly string[];
  onOpen(index: number): void;
  onClear(): void;
}

export interface PluginItem {
  /** The feature's command ID. */
  id: string;
  label: string;
  icon: IconName;
  /** "Name plate 1.0.0": which plugin offers it. */
  hint: string;
}

/**
 * The toolbar tile's pointer/focus tracking sets the one remembered help
 * target (P6-22 S2, ADR-0116 §4), a tool target: F1 and the app menu's
 * "Help for <tool>" open the docs page of the tool whose tile was hovered or
 * focused last. A sketch palette row replaces it with its sketching section
 * (`sketch/panels.tsx`); opening or closing a sketch clears it.
 * Module state in `shell/helpTarget.ts`, read when F1 runs or the panel
 * opens; the `help` command needs nothing else from React.
 */
export function lastHoveredTool(): string | undefined {
  const target = helpTarget();
  return typeof target === 'object' && 'tool' in target ? target.tool : undefined;
}

/** Sets a tool target, or clears it (exported for tests). */
export function setHoveredTool(tool: string | undefined): void {
  if (tool === undefined) clearHelpTarget();
  else setHelpTarget({ tool });
}

/** Pointer/focus tracking for one tile: remembered on enter and on focus. */
function trackTool(id: string) {
  return {
    onPointerEnter: () => setHelpTarget({ tool: id }),
    onFocus: () => setHelpTarget({ tool: id }),
  };
}

/**
 * The selected toolbar tab: the mode's default (Solid, or Sketch in a sketch),
 * brought forward again whenever a sketch opens or closes.
 */
export function useToolbarTab(mode: EditMode) {
  const home = defaultTab(mode);
  const [tab, setTab] = useState<TabId>(home);
  // Entering or leaving a sketch brings its tab forward.
  useEffect(() => setTab(home), [home]);
  const tabs = visibleTabs(mode);
  const shown = tabs.some((t) => t.id === tab) ? tab : home;
  return [shown, setTab] as const;
}

/** The tabs, drawn in the top bar after the logo (ADR-0079 §1). */
export function ToolbarTabs({
  mode = 'model',
  tab,
  onTab,
}: {
  mode?: EditMode;
  tab: TabId;
  onTab(tab: TabId): void;
}) {
  return (
    <div role="tablist" aria-label="Toolbar tabs" className="flex h-full items-stretch gap-0.5">
      {visibleTabs(mode).map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          id={`tab-${t.id}`}
          data-tab={t.id}
          aria-selected={t.id === tab}
          aria-controls="toolbar-groups"
          onClick={() => onTab(t.id)}
          // The top padding puts the labels' baseline on the wordmark's (ADR-0079 §1).
          className="whitespace-nowrap border-b-2 border-transparent px-1.5 pt-[9px] lg:px-2.5 text-xs font-semibold tracking-[0.08em] text-muted uppercase hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent aria-selected:border-accent aria-selected:text-ink"
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Bumps once `document.fonts.ready` resolves: the tiles measure their labels in
 * the real font then, so a fallback-font width never sticks (ADR-0079 round 3).
 * Guarded for environments without `document.fonts` (and for the unit tests).
 */
function useFontsReady() {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (typeof document === 'undefined' || !document.fonts) return;
    let active = true;
    document.fonts.ready.then(() => {
      if (active) bump();
    });
    return () => {
      active = false;
    };
  }, []);
}

/** What the fit rule measured for one tab's tiles, so a resize needs no new measurement. */
interface Measured {
  key: string;
  groups: FitGroup[];
  chrome: number;
}

/** The selected tab's tool groups (UI spec §2), fitted to the window (ADR-0079 §3). */
export function Toolbar({
  mode = 'model',
  tab,
  activeTool,
  onRun,
  onChangeShortcut,
  ready,
  readOnly,
  hidden,
  pluginItems,
  recentFiles,
}: ToolbarProps) {
  const keysFor = useKeysFor();
  /** Why a tool doesn't run in this read-only tab, or undefined. */
  const blocked = (id: string) => (readOnly && !runsReadOnly(id) ? readOnly : undefined);
  const runs = (tool: Tool) => isToolReady(tool, ready) && !blocked(tool.id);
  const tabs = visibleTabs(mode);
  const active = tabs.find((t) => t.id === tab) ?? tabs[0];
  useFontsReady();
  const groups: ToolGroup[] = (active?.groups ?? []).map((g) => ({
    ...g,
    tools: g.tools.filter((id) => !hidden?.has(id)),
    more: g.more?.filter((id) => !hidden?.has(id)),
  }));
  const plugins = pluginItems && pluginItems.length > 0 ? pluginItems : undefined;
  const hasMenu = (g: ToolGroup) =>
    (g.more?.length ?? 0) > 0 ||
    (g.label === 'Create' && !!plugins) ||
    (g.label === 'Design' && !!recentFiles);
  // The tiles drawn: what is measured once, and redrawn whenever it changes.
  const key = `${active?.id}|${groups.map((g) => `${g.tools.join(',')}${hasMenu(g) ? '▾' : ''}`).join(';')}`;

  const row = useRef<HTMLDivElement>(null);
  const [measured, setMeasured] = useState<Measured>();
  const [width, setWidth] = useState<number>();
  const fresh = measured?.key === key ? measured : undefined;
  const fit =
    fresh && width !== undefined
      ? fitToolbar(fresh.groups, width, fresh.chrome)
      : groups.map(() => 0);
  // The mode's Finish tile (its `MODES` row), after the groups of its own tab.
  const finishSpec = MODES[mode].finish;
  const finishId = finishSpec && active?.id === finishSpec.tab ? finishSpec.tool : undefined;
  const finish: Tool | undefined = finishId && TOOLS[finishId];
  const finishLabel =
    finish && tileLabel(finish.label, finish.label, TILE_TEXT_WIDTH, measureTileText);

  // Measure every tile with nothing hidden, once per set of tiles (labels differ).
  useLayoutEffect(() => {
    const element = row.current;
    if (!element || measured?.key === key) return;
    const fieldsets = [...element.querySelectorAll<HTMLElement>('[data-toolbar-group]')];
    const measuredGroups = fieldsets.map((fieldset, i): FitGroup => {
      const group = groups[i];
      const tiles = [...fieldset.querySelectorAll<HTMLElement>('[data-toolbar-tiles] > *')];
      const label = fieldset.querySelector<HTMLElement>('[data-group-label-text]');
      return {
        // A compact group (the constraints' grid) moves as one: it is never shortened.
        tiles: group?.compact
          ? [fieldset.querySelector<HTMLElement>('[data-toolbar-tiles]')?.offsetWidth ?? 0]
          : tiles.map((tile) => tile.offsetWidth + 2),
        menu: group ? hasMenu(group) : false,
        label: (label?.offsetWidth ?? 0) + 12,
      };
    });
    // The row's content, wherever it ends: not `scrollWidth`, which is the row's own width
    // while the content is narrower.
    const last = element.lastElementChild?.getBoundingClientRect();
    const box = element.getBoundingClientRect();
    const content = last
      ? last.right -
        box.left +
        element.scrollLeft +
        Number.parseFloat(getComputedStyle(element).paddingRight)
      : 0;
    const sum = measuredGroups.reduce((total, g) => total + groupWidth(g, 0), 0);
    setMeasured({ key, groups: measuredGroups, chrome: content - sum });
    setWidth(element.clientWidth);
  });

  // Fit again on every resize of the toolbar.
  useEffect(() => {
    const element = row.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="border-b border-line bg-bg">
      <div
        ref={row}
        id="toolbar-groups"
        role="tabpanel"
        aria-labelledby={`tab-${active?.id}`}
        data-toolbar-fit={fit.join(',')}
        className="flex min-h-[92px] items-stretch gap-1 overflow-x-auto px-2 pt-1 pb-1"
      >
        {groups.map((group, i) => {
          const hide = group.compact ? 0 : (fit[i] ?? 0);
          const tiles = group.tools.slice(0, group.tools.length - hide);
          const moved = group.tools.slice(group.tools.length - hide);
          const menu = [...moved, ...(group.more ?? [])];
          const showMenu =
            menu.length > 0 ||
            (group.label === 'Create' && !!plugins) ||
            (group.label === 'Design' && !!recentFiles);
          return (
            <div key={group.label} className="flex items-stretch">
              {i > 0 && <div className="mx-1.5 my-1.5 w-px bg-line" aria-hidden="true" />}
              <fieldset
                aria-label={group.label}
                data-toolbar-group={group.label}
                data-hidden-tiles={hide || undefined}
                className="m-0 flex flex-col items-center border-0 p-0"
              >
                {group.compact ? (
                  <div
                    data-toolbar-tiles=""
                    className="grid grid-flow-col gap-px"
                    style={{ gridTemplateRows: 'repeat(2, 30px)' }}
                  >
                    {tiles.map((id) => (
                      <ToolButton
                        key={id}
                        tool={TOOLS[id]}
                        ready={runs(TOOLS[id])}
                        blocked={blocked(id)}
                        shortcut={shortcutOf(keysFor(id))}
                        pressed={activeTool === id}
                        onRun={() => onRun(id)}
                        onChangeShortcut={onChangeShortcut && (() => onChangeShortcut(id))}
                        compact
                      />
                    ))}
                  </div>
                ) : (
                  <div data-toolbar-tiles="" className="flex gap-0.5">
                    {tiles.map((id) => (
                      <ToolButton
                        key={id}
                        tool={TOOLS[id]}
                        label={group.labels?.[id]}
                        ready={runs(TOOLS[id])}
                        blocked={blocked(id)}
                        shortcut={shortcutOf(keysFor(id))}
                        pressed={activeTool === id}
                        onRun={() => onRun(id)}
                        onChangeShortcut={onChangeShortcut && (() => onChangeShortcut(id))}
                      />
                    ))}
                  </div>
                )}
                {showMenu ? (
                  <Menu
                    label={`${group.label} tools`}
                    trigger={
                      <button
                        type="button"
                        // A running tool from the menu has no tile: its group's label shows it.
                        data-active={(activeTool && menu.includes(activeTool)) || undefined}
                        className={`${LABEL} rounded-input hover:text-ink data-active:bg-accent-soft data-active:text-ink`}
                      >
                        <span data-group-label-text="">{group.label}</span>
                        <ChevronDown size={10} />
                      </button>
                    }
                  >
                    <MenuLabel>{group.label}</MenuLabel>
                    {menu.map((id) => {
                      const tool: Tool = TOOLS[id];
                      return (
                        <MenuItem
                          key={id}
                          disabled={!runs(tool)}
                          shortcut={shortcutOf(keysFor(id))}
                          icon={<ToolIcon name={tool.icon} category={tool.category} size={16} />}
                          onSelect={() => onRun(id)}
                        >
                          {group.labels?.[id] ?? tool.label}
                        </MenuItem>
                      );
                    })}
                    {group.label === 'Design' && recentFiles && (
                      <>
                        <MenuLabel>Open Recent</MenuLabel>
                        {recentFiles.names.length === 0 && (
                          <MenuItem disabled onSelect={() => {}}>
                            No recent files
                          </MenuItem>
                        )}
                        {recentKeys(recentFiles.names).map(({ key, name, index }) => (
                          <MenuItem key={key} onSelect={() => recentFiles.onOpen(index)}>
                            {name}
                          </MenuItem>
                        ))}
                        <MenuItem
                          disabled={recentFiles.names.length === 0}
                          onSelect={recentFiles.onClear}
                        >
                          Clear Recent
                        </MenuItem>
                      </>
                    )}
                    {group.label === 'Create' && plugins && (
                      <>
                        <MenuLabel>Plugins</MenuLabel>
                        {plugins.map((item) => (
                          <MenuItem
                            key={item.id}
                            // A plugin's feature changes the design: greyed in a read-only tab.
                            disabled={blocked(item.id) !== undefined}
                            icon={<ToolIcon name={item.icon} category="create" size={16} />}
                            onSelect={() => onRun(item.id as ToolId)}
                          >
                            {item.label}
                          </MenuItem>
                        ))}
                      </>
                    )}
                  </Menu>
                ) : (
                  <span className={LABEL}>
                    <span data-group-label-text="">{group.label}</span>
                  </span>
                )}
              </fieldset>
            </div>
          );
        })}
        {finishId && finish && finishLabel && (
          <div className="flex items-stretch">
            <div className="mx-1.5 my-1.5 w-px bg-line" aria-hidden="true" />
            <fieldset aria-label="Finish" className="m-0 flex flex-col items-center border-0 p-0">
              <Tooltip
                label={finish.label}
                hint={finish.hint}
                demo={<ToolDemo tool={finishId} />}
                footer="F1 for more"
              >
                <ToolTile
                  data-tool={finishId}
                  data-label={finish.label}
                  aria-label={finishLabel.lines.join(' ')}
                  className="text-ink"
                  onClick={() => onRun(finishId)}
                  {...trackTool(finishId)}
                >
                  <ToolIcon
                    name={finish.icon}
                    category={finish.category}
                    size={32}
                    color="var(--x-success)"
                  />
                  <TileText lines={finishLabel.lines} />
                </ToolTile>
              </Tooltip>
              <span className={LABEL}>Finish</span>
            </fieldset>
          </div>
        )}
      </div>
    </div>
  );
}

/** A group's label under its tiles; a button with a ▾ when the group has a menu. */
const LABEL =
  'mt-auto inline-flex items-center gap-0.5 whitespace-nowrap px-1.5 text-[9.5px] font-semibold tracking-[0.08em] text-muted uppercase';

/** A tool's first key, as it reads on this platform; `keys` from `useKeysFor` (live). */
function shortcutOf(keys: readonly string[]): string | undefined {
  return keys[0] && shortcutLabel(keys[0]);
}

function ToolButton({
  tool,
  label,
  ready,
  blocked,
  shortcut,
  pressed,
  onRun,
  onChangeShortcut,
  compact = false,
}: {
  tool: Tool;
  /** The tile's label in this group, when it isn't the tool's own. */
  label?: string;
  ready: boolean;
  /** Why it doesn't run here (a read-only tab), said in its hint. */
  blocked?: string | undefined;
  shortcut: string | undefined;
  pressed: boolean;
  onRun(): void;
  /** Right-click offers "Change shortcut…" (ADR-0082's 2026-10-18 amendment). */
  onChangeShortcut?: (() => void) | undefined;
  /** An icon-only 30 px button, labelled for assistive tech. */
  compact?: boolean;
}) {
  const unavailable = !ready;
  const tooltip = {
    label: label ?? tool.label,
    shortcut,
    hint: blocked
      ? `${tool.hint} ${blocked}`
      : unavailable
        ? (tool.unavailable ?? `${tool.hint} Arrives with ${tool.comesWith}.`)
        : tool.hint,
    demo: <ToolDemo tool={tool.id} />,
    footer: 'F1 for more',
  };
  const withMenu = (element: ReactElement) =>
    onChangeShortcut ? (
      <ContextMenu
        label={`${tool.label} actions`}
        trigger={element}
        // Settings opens on the item: focus stays in it, not back on the tile behind it.
        onCloseAutoFocus={(event) => event.preventDefault()}
      >
        <MenuItem onSelect={onChangeShortcut} {...(shortcut && { shortcut })}>
          Change shortcut…
        </MenuItem>
      </ContextMenu>
    ) : (
      element
    );
  if (compact) {
    return withMenu(
      <Tooltip {...tooltip}>
        <button
          type="button"
          data-tool={tool.id}
          data-label={tool.label}
          aria-label={tool.label}
          aria-disabled={unavailable || undefined}
          aria-pressed={pressed || undefined}
          onClick={unavailable ? undefined : onRun}
          {...trackTool(tool.id)}
          className={`grid size-[30px] place-items-center rounded-control transition-colors duration-(--x-fast) hover:bg-accent-soft aria-pressed:bg-accent-soft aria-disabled:cursor-default aria-disabled:hover:bg-transparent ${unavailable ? 'opacity-55' : ''}`}
        >
          <ToolIcon name={tool.icon} category={tool.category} size={24} />
        </button>
      </Tooltip>,
    );
  }
  const full = label ?? tool.label;
  const short = label ?? tool.short ?? tool.label;
  const { lines, cut } = tileLabel(full, short, TILE_TEXT_WIDTH, measureTileText);
  return withMenu(
    <Tooltip {...tooltip}>
      <ToolTile
        data-tool={tool.id}
        // The tool's full name, for finding a tile whose label is short ("Section").
        data-label={label ?? tool.label}
        // The visible text, or the full text when the short one had to be cut.
        aria-label={cut ? full : lines.join(' ')}
        aria-disabled={unavailable || undefined}
        aria-pressed={pressed || undefined}
        onClick={unavailable ? undefined : onRun}
        {...trackTool(tool.id)}
        className={unavailable ? 'opacity-55' : ''}
      >
        <ToolIcon name={tool.icon} category={tool.category} size={32} />
        <TileText lines={lines} />
      </ToolTile>
    </Tooltip>,
  );
}

/** A tile's label box: two 13 px lines, each a nowrap, centred line of 11 px text. */
function TileText({ lines }: { lines: string[] }) {
  return (
    <span className="flex h-[26px] flex-col items-center justify-center text-[11px] leading-[13px]">
      {lines.map((line) => (
        <span key={line} className="block whitespace-nowrap">
          {line}
        </span>
      ))}
    </span>
  );
}

/** A 64 px tool button: icon over a two-line label, at the same height however long the label is. */
const ToolTile = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement>>(
  function ToolTile({ className = '', children, ...props }, ref) {
    return (
      <button
        ref={ref}
        type="button"
        className={`flex w-16 flex-col items-center gap-0.5 rounded-control px-px py-1 text-muted transition-colors duration-(--x-fast) hover:bg-accent-soft hover:text-ink aria-pressed:bg-accent-soft aria-pressed:text-ink aria-disabled:cursor-default aria-disabled:hover:bg-transparent ${className}`}
        {...props}
      >
        {children}
      </button>
    );
  },
);
