/**
 * @extrudo/storage: the ProjectStore interface, its OPFS + IndexedDB
 * implementation and the `.extrudo` zip format (P0-08, ADR-0009).
 */
export {
  type Archive,
  attachmentNotices,
  damagedNotice,
  type Manifest,
  missingFontsNotice,
  readArchive,
  writeArchive,
} from './archive';
export {
  type BrowserProjectStore,
  type BrowserProjectStoreOptions,
  createBrowserProjectStore,
} from './browser';
export {
  type FileStore,
  fencedFiles,
  memoryFiles,
  opfsFiles,
  WritesStoppedError,
} from './files';
export { FOLDER_HANDLE_KEY, type HandleStore, idbHandles, memoryHandles } from './handles';
export {
  fencedIndex,
  idbFiles,
  idbIndex,
  memoryIndex,
  type OpenOptions,
  openDatabase,
  type ProjectIndex,
} from './idb';
export {
  MAX_PLUGIN_BYTES,
  MAX_PLUGIN_UNPACKED_BYTES,
  type PluginFile,
  PluginFileError,
  type PluginSource,
  readPluginFile,
  writePluginFile,
} from './plugin-file';
export {
  createPluginStore,
  fileStoreIndex,
  type InstalledPlugin,
  PLUGINS_DIR,
  type PluginIndexFile,
  type PluginStore,
  PluginStoreError,
  type PluginStoreOptions,
  pluginPath,
} from './plugins';
export {
  assertAttachmentBudget,
  createProjectStore,
  memoryProjectStore,
  type ProjectStoreOptions,
} from './project-store';
export { SHA256_PATTERN, sha256Hex, sha256HexAsync } from './sha256';
export {
  ArchiveError,
  type ArchiveErrorCode,
  type ImportOptions,
  type LinkedFile,
  type LoadOptions,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS_BYTES,
  type ModelCache,
  type ProjectId,
  ProjectNotFoundError,
  type ProjectStore,
  type ProjectSummary,
  StorageError,
  type VersionSummary,
} from './types';
export type { StoredVersion } from './versions';
