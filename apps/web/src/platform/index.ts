/**
 * Platform interfaces (architecture §8, NFR-08). Everything the browser and
 * Electron do differently goes through here: preferences, project storage,
 * persistent-storage permission, files the user downloads or picks, a folder
 * on disk linked to the app where the browser has the API for it
 * (`folders`, FR-PRJ-06), and rescue copies of unsaved documents. Opening the
 * export in a slicer (`openInSlicer`, ADR-0062) and rendering a picture with
 * Blender (`render`, ADR-0101) are optional and desktop-only; native dialogs
 * come later.
 */
import {
  createBrowserProjectStore,
  createPluginStore,
  type PluginStore,
  type ProjectStore,
} from '@extrudo/storage';
import { appNotifications } from '../design-system/notifications';
import { allStored, saveEverything } from '../project/autosave';
import { type EditingTabs, webEditingTabs } from '../project/editingTab';
import { pageWrites } from '../project/leaving';
import { linkedEnded } from '../project/linkedClosing';
import { DOCS_URL, REPO_URL } from '../shell/docsLinks';
import type { MenuModel } from '../shell/menuModel';
import { APP_VERSION } from '../version';
import type { AgentBridge } from './agent';
import type { ConvertCad } from './cad';
import {
  closedStorage,
  STORAGE_CLOSED_TEXT,
  showBlocked,
  showUpdatedElsewhere,
} from './databaseNotice';
import { type FileAccess, webFiles } from './files';
import { folderAccess, type LinkedFolders, webFolders } from './folders';
import { type Preferences, webPreferences } from './preferences';
import type { BlenderRenderer } from './render';
import { type RescueStore, recoverRescued, webRescue } from './rescue';
import type { OpenInSlicer, SlicerId } from './slicer';
import { type StorageAccess, webStorage } from './storage';
import { UPDATE_UNSAVED_TEXT } from './updateNotice';
import { appUpdates, type PlatformUpdates } from './updates';

/** One recent file, as the native Open Recent submenu lists it. */
export interface RecentEntry {
  path: string;
  name: string;
}

/** A `.extrudo` file the desktop app was asked to open (association, argv, recent). */
export interface OpenedFile {
  path: string;
  name: string;
  bytes: Uint8Array;
  /** The file's mtime, ms since the epoch: what the project is linked to. */
  modified: number;
  /** Main refused to read it (too large, or not a `.extrudo`): say so. */
  error?: string;
}

/**
 * Writing back to a real path main itself handed out (P6-01 slice 2, finding
 * 3). Desktop only: a project opened from a path (Open…, an association, Open
 * Recent) or Save-As'd to one is linked to that file, and main writes it — but
 * only for a path it issued this session, so a compromised renderer can't
 * name another file.
 */
export interface ExternalFiles {
  write(path: string, bytes: Uint8Array): Promise<{ modified: number }>;
  stat(path: string): Promise<{ modified: number } | undefined>;
  read(path: string): Promise<{ bytes: Uint8Array; modified: number }>;
}

/**
 * The native menu integration (P6-01 slice 2, ADR-0075 §2). `set` replaces the
 * application menu and `reset` returns to a bare desktop menu; `onRun` reports
 * a clicked item's command id and `onOpenFile` a file the app was asked to
 * open. `listening` tells main whether a project page has registered its
 * handler (so File › Quit and Save As… know), `forgetRecent` drops a path whose
 * import failed. The returned functions unsubscribe.
 */
export interface DesktopMenus {
  set(model: MenuModel[]): void;
  reset(): void;
  listening(active: boolean): void;
  onRun(handler: (id: string) => void): () => void;
  onOpenFile(handler: (file: OpenedFile) => void): () => void;
  forgetRecent(path: string): void;
  /** Asks the main process to quit; the renderer has saved everything first. */
  quit(): void;
}

/** A recent file as the Open Recent list shows it: main keeps the path, the renderer never sees it. */
export interface RecentListing {
  name: string;
}

/**
 * The desktop app's own commands (ADR-0075's 2026-10-09 amendment). On Windows and
 * Linux the native menu is gone, so what only it offered — Open…, Open Recent,
 * Save As…, Check for Updates…, Quit — is in the app: the Home tab's Open File and
 * Save As tiles, Open Recent in the Design group's menu, Help › Check for Updates…
 * and the Quit command. Absent on the web, where none of them exists.
 */
export interface DesktopApp {
  /** True where the native menu stays (macOS): its accelerators run Open, Save As and Quit. */
  nativeMenu: boolean;
  /** The native Open… dialog; main reads the file and hands it to `menus.onOpenFile`. */
  openFile(): void;
  /** Main's recent files, most recent first. */
  recentFiles(): Promise<readonly RecentListing[]>;
  /** Opens entry `index` of main's list; `name` guards against a list that moved. */
  openRecent(index: number, name: string): void;
  clearRecent(): Promise<void>;
  /** Calls back when main's list changed; returns the unsubscribe. */
  onRecentChanged(handler: () => void): () => void;
  /**
   * A PNG of the whole window for the Report a Bug dialog (P6-12, ADR-0092 §3),
   * or null when main has no window or the capture failed.
   */
  capturePage(): Promise<Blob | null>;
}

export interface Platform {
  /** The desktop app's own commands; absent on the web. */
  desktop?: DesktopApp;
  /**
   * The desktop MCP server's bridge (P6-08, ADR-0087): tool calls from main,
   * the server's status, and Settings' asks. Absent on the web.
   */
  agent?: AgentBridge;
  preferences: Preferences;
  projects: ProjectStore;
  /**
   * The person's installed plugins (P6-03 slice 2, ADR-0077 §4): `plugins/`
   * beside `projects/` in OPFS (or IndexedDB) on the web, `userData/plugins`
   * through the bridge on the desktop. Never part of a design.
   */
  plugins: PluginStore;
  storage: StorageAccess;
  files: FileAccess;
  rescue: RescueStore;
  /**
   * The native application menu (P6-01 slice 2, ADR-0075 §2). Desktop only:
   * the web build leaves it out and nothing in the browser changes. The shell
   * projects its commands into a `MenuModel` and sends it when the mode or the
   * availability changes; the desktop platform carries it over `menu:set`,
   * answers `menu:run` by running the same command the palette does, and hands
   * an opened `.extrudo` back through `onOpenFile`.
   */
  menus?: DesktopMenus;
  /**
   * Writing back to a real file the desktop app opened (P6-01 slice 2, finding
   * 3). Absent on the web, which has no path to give; a desktop project opened
   * from a path is linked to it and written through here.
   */
  externalFiles?: ExternalFiles;
  /**
   * A folder on disk the app reads and writes `.extrudo` files in (P4-09,
   * ADR-0065 §3). Absent where the browser has no File System Access API
   * (Firefox, Safari): the home screen then shows no linked folder, and the
   * "Save to Linked Folder" command is not offered. The Electron build
   * implements it over the real file system (Phase 6).
   */
  folders?: LinkedFolders;
  /**
   * One editing tab per design (ADR-0170): a design open in another tab of
   * this browser opens read-only here. The web's, over Web Locks; absent on
   * the desktop (one window), in the in-memory platform, and where the browser
   * has no Web Locks: there every page edits, as before.
   */
  editingTabs?: EditingTabs;
  /**
   * Opens an exported file in a slicer (ADR-0062). The web platform leaves it
   * undefined: a slicer can't fetch a `blob:` URL, and designs stay local. The
   * Electron build implements it (Phase 6); the Export dialog shows its
   * controls only when it exists.
   */
  openInSlicer?: OpenInSlicer;
  /**
   * Which of the `SLICERS` are installed here (P6-02). Present exactly where
   * `openInSlicer` is on the desktop: the Export dialog asks once when it opens
   * and disables the others. Absent on the web.
   */
  installedSlicers?: () => Promise<readonly SlicerId[]>;
  /**
   * Renders a picture of the design with Blender (ADR-0101). The web platform
   * leaves it undefined: nothing in a browser can start a program. The
   * Electron build implements it over a headless Blender; the Render tile
   * offers the dialog only when it exists.
   */
  render?: BlenderRenderer;
  /**
   * Converts another CAD program's file to STEP with the bundled cadmpeg
   * (P6-19, ADR-0115 §1). The web platform leaves it undefined: nothing in a
   * browser can start a program. The Electron build implements it in main;
   * Import offers the other CAD files only when it exists.
   */
  convertCad?: ConvertCad;
  /**
   * "A new version is ready" (ADR-0054; P6-01 slice 4 made it a platform seam).
   * The web's is `appUpdates` (the service worker waits, Reload applies it);
   * the desktop's follows electron-updater in main (Restart installs). Absent:
   * no update toast.
   */
  updates?: PlatformUpdates;
  /**
   * Opens a docs page (P6-06 S9, ADR-0080 §5): the Help menu's items and the
   * tools' F1. `path` is a `docsPath` result (a root-relative path like
   * `/tools/extrude/`); the platform prefixes the docs address — the web in a
   * new tab, the desktop over `docs:open` where main builds the URL itself.
   */
  openDocs(path: string): void;
  /**
   * Opens a link in the system browser (the About dialog, ADR-0085): the web
   * in a new tab, the desktop over `link:open` where main checks the URL
   * against its allow-list (the window itself denies new windows).
   */
  openLink(url: string): void;
  /**
   * Opens the source repository (the top bar's GitHub link): the web in a new
   * tab, the desktop over `site:open`, where main holds the URL.
   */
  openSite(link: SiteLink): void;
}

/** The outside pages `openSite` opens. */
export type SiteLink = 'repo';

/**
 * The web platform. Async because opening IndexedDB is, and because edits a
 * closed page couldn't save are recovered before anything opens.
 *
 * Another tab of this origin can hold the database up: an upgrade waits for the
 * tabs on the old version to close, and the tabs on the old version hear about
 * it and close so the upgrade can go on (P4-09's follow-up). Both are told,
 * through the page's toasts — an upgrade waiting in silence looks like a hang,
 * and a closed connection used silently looks like lost work.
 */
export async function webPlatform(): Promise<Platform> {
  const { push, dismiss } = appNotifications.getState();
  let waiting: number | undefined;
  const opened = await createBrowserProjectStore({
    appVersion: APP_VERSION,
    // Nothing more lands once the page let go on its way into the back/forward cache (ADR-0170).
    writes: pageWrites,
    onBlocked: () => {
      waiting = showBlocked(push);
    },
    onVersionChange: () =>
      showUpdatedElsewhere({
        push,
        saveEverything,
        reload: () => globalThis.location.reload(),
        unsaved: () => push('error', UPDATE_UNSAVED_TEXT),
      }),
  });
  // The open went through (the other tab let go, or there was nothing to wait
  // for): the notice has done its job.
  if (waiting !== undefined) dismiss(waiting);
  const projects = closedStorage(opened, STORAGE_CLOSED_TEXT);
  // A tab that stopped editing a design lets the next one in only once its
  // closing autosaver (a version it stored included) and its linked-file work
  // have ended (ADR-0170).
  const editingTabs = webEditingTabs((id) => Promise.all([allStored(id), linkedEnded(id)]));
  const rescue = webRescue();
  // A design another tab holds keeps its copy: that tab, or the next to edit
  // the design, recovers it before reading the design (ADR-0170).
  await recoverRescued(opened, rescue, editingTabs?.ifFree);
  // Only where the browser can: the folder's handle lives in the project's own
  // IndexedDB database, through the store that opened it.
  const folders = folderAccess() ? webFolders(opened.handles) : undefined;
  return {
    preferences: webPreferences(),
    projects,
    // Beside the projects, over the same files (OPFS, or IndexedDB without it).
    plugins: createPluginStore(opened.files),
    storage: webStorage(),
    files: webFiles(),
    rescue,
    updates: appUpdates,
    openDocs: (path) => {
      window.open(`${DOCS_URL}${path}`, '_blank', 'noopener,noreferrer');
    },
    openLink: (url) => {
      window.open(url, '_blank', 'noopener,noreferrer');
    },
    openSite: (_link) => {
      window.open(REPO_URL, '_blank', 'noopener,noreferrer');
    },
    ...(folders && { folders }),
    ...(editingTabs && { editingTabs }),
  };
}

export type {
  AgentBridge,
  AgentConfig,
  AgentContent,
  AgentExportFormat,
  AgentFileFormat,
  AgentReply,
  AgentSkillTarget,
  AgentStatus,
  AgentToolDefinition,
  AgentToolResult,
} from './agent';
export {
  CAD_CONVERT_ACCEPT,
  CAD_CONVERT_EXTENSIONS,
  type CadConvertResult,
  type CadFile,
  type CadmpegStatus,
  type ConvertCad,
  isConvertibleCad,
  stepNameFor,
} from './cad';
export {
  BLOCKED_TEXT,
  closedStorage,
  DATABASE_TOAST_MS,
  STORAGE_CLOSED_TEXT,
  showBlocked,
  showUpdatedElsewhere,
  UPDATED_ELSEWHERE_TEXT,
} from './databaseNotice';
export { type FileAccess, safeFileName, webFiles } from './files';
export {
  type FolderFile,
  type FolderLink,
  type FolderPermission,
  folderAccess,
  LinkedFileError,
  type LinkedFolders,
  webFolders,
} from './folders';
export { memoryPreferences, type Preferences, webPreferences } from './preferences';
export {
  BLENDER_DOWNLOAD_URL,
  BLENDER_MIN_VERSION,
  type BlenderRenderer,
  type BlenderStatus,
  type RenderJob,
  type RenderObject,
  type RenderProgress,
  type RenderResult,
} from './render';
export {
  memoryRescue,
  type RescueStore,
  readRescue,
  recoverRescue,
  recoverRescued,
  webRescue,
} from './rescue';
export { offlineSupported, registerServiceWorker } from './serviceWorker';
export {
  type OpenInSlicer,
  SLICERS,
  type SlicerFile,
  type SlicerId,
} from './slicer';
export { type Persistence, type StorageAccess, webStorage } from './storage';
export type { PlatformUpdates, UpdateState } from './updates';
