/**
 * The `.extrudo` file: a zip with a manifest, the document, an optional
 * thumbnail, the project's versions (docs/02-architecture.md §6.2, ADR-0036)
 * and the attachments its document or a version names (ADR-0061 §2).
 */
import {
  attachmentHashes,
  type ExtrudoDocument,
  FORMAT_NAME,
  FORMAT_VERSION,
  type LoadResult,
  loadDocument,
} from '@extrudo/core';
import { Gunzip, strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { SHA256_PATTERN, sha256Hex } from './sha256';
import { ArchiveError } from './types';
import { readVersionIndex, type StoredVersion, writeVersionIndex } from './versions';

export interface Manifest {
  format: typeof FORMAT_NAME;
  formatVersion: number;
  appVersion: string;
  created: string;
  units: string;
}

/**
 * `loadedVersion` is the newer of the manifest's and the document's format
 * version: a file from a newer Extrudo may keep an older document and still
 * carry parts (in the zip) this version doesn't read.
 */
export interface Archive extends LoadResult {
  manifest: Manifest;
  thumbnail?: Uint8Array;
  /** Saved versions, oldest first, each migrated and validated; none in older files. */
  versions: StoredVersion[];
  /**
   * The `attachments/` entries, by SHA-256: the bytes of the files the
   * document and the versions name (ADR-0061 §2). An entry whose bytes don't
   * hash to its name is left out (`damagedAttachments`) and the file still
   * opens; `attachmentNotices` words both that and a file that is simply not
   * there.
   */
  attachments: Map<string, Uint8Array>;
  /** Entry names (the hashes) whose bytes didn't match. */
  damagedAttachments: string[];
}

/**
 * The mtime stamped into every zip entry. fflate would use the current time,
 * so the same design saved twice could give different bytes when the clock
 * ticks between the two builds — which the download-vs-linked-file test saw
 * and which would make the linked folder's conflict check (ADR-0065 §3,
 * which compares the file's modification time) see a spurious change.
 */
const ARCHIVE_MTIME = new Date('2024-01-01T00:00:00Z');

const MANIFEST = 'manifest.json';
const DOCUMENT = 'document.json';
const THUMBNAIL = 'thumbnail.png';
const VERSION_INDEX = 'versions/index.json';
const versionFile = (n: number) => `versions/${n}.json`;
/** The folder of content-addressed files, each named by its SHA-256 (ADR-0061 §2). */
export const ATTACHMENT_FOLDER = 'attachments';
const attachmentFile = (sha256: string) => `${ATTACHMENT_FOLDER}/${sha256}`;

/**
 * Packs a document (with its thumbnail, versions and the attachment bytes the
 * document or a version names) into `.extrudo` bytes.
 */
export function writeArchive(
  doc: ExtrudoDocument,
  thumbnail?: Uint8Array,
  versions: readonly StoredVersion[] = [],
  attachments: ReadonlyMap<string, Uint8Array> = new Map(),
): Uint8Array {
  const manifest: Manifest = {
    format: FORMAT_NAME,
    formatVersion: FORMAT_VERSION,
    appVersion: doc.meta.appVersion,
    created: doc.meta.created,
    units: doc.settings.units,
  };
  const json = (value: unknown) => strToU8(`${JSON.stringify(value, null, 2)}\n`);
  return zipSync(
    {
      [MANIFEST]: json(manifest),
      [DOCUMENT]: json(doc),
      // PNG is already compressed.
      ...(thumbnail ? { [THUMBNAIL]: [thumbnail, { level: 0 }] } : {}),
      ...(versions.length > 0
        ? {
            [VERSION_INDEX]: json(writeVersionIndex(versions.map((v) => v.summary))),
            ...Object.fromEntries(
              versions.map((v) => [versionFile(v.summary.number), json(v.doc)]),
            ),
          }
        : {}),
      // Fonts are already compressed, so they are stored, not deflated.
      ...Object.fromEntries(
        [...attachments].map(([sha256, bytes]) => [attachmentFile(sha256), [bytes, { level: 0 }]]),
      ),
    },
    { mtime: ARCHIVE_MTIME },
  );
}

/**
 * The most a gzipped `.extrudo` may unpack to. GitHub doesn't take `.extrudo`
 * attachments, so a design shared in an issue arrives as `<name>.extrudo.gz`;
 * the app opens that as it is. The limit stops a small `.gz` from unpacking
 * to gigabytes in memory: a design's attachments are at most 100 MB per state.
 */
export const MAX_GUNZIPPED_BYTES = 256 * 1024 * 1024;

/**
 * How much compressed input is unpacked at a time. Deflate expands at most
 * about 1032 times, so one step holds at most ~16 MB before the limit is checked.
 */
const GUNZIP_STEP = 16 * 1024;

/** Whether bytes start with gzip's magic number (RFC 1952). */
export function isGzip(bytes: Uint8Array): boolean {
  return bytes[0] === 0x1f && bytes[1] === 0x8b;
}

/** Unpacks gzip bytes, refusing more than `max` bytes of output. */
export function gunzipLimited(bytes: Uint8Array, max = MAX_GUNZIPPED_BYTES): Uint8Array {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const gunzip = new Gunzip((chunk) => {
    size += chunk.byteLength;
    if (size > max) {
      throw new ArchiveError(
        'too-large',
        `This compressed file unpacks to more than ${max / (1024 * 1024)} MB, too large to open.`,
      );
    }
    chunks.push(chunk);
  });
  try {
    for (let at = 0; at < bytes.byteLength; at += GUNZIP_STEP) {
      const end = Math.min(at + GUNZIP_STEP, bytes.byteLength);
      gunzip.push(bytes.subarray(at, end), end === bytes.byteLength);
    }
  } catch (error) {
    if (error instanceof ArchiveError) throw error;
    throw new ArchiveError('damaged', "This compressed file is damaged: it can't be unpacked.");
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.byteLength;
  }
  return out;
}

/**
 * Reads `.extrudo` bytes: checks the manifest, then loads the document
 * through core's migrations and validation (which throw `DocumentLoadError`).
 * Gzipped bytes (an `.extrudo.gz`) are unpacked first.
 */
export function readArchive(bytes: Uint8Array): Archive {
  const zip = isGzip(bytes) ? gunzipLimited(bytes) : bytes;
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(zip);
  } catch {
    throw new ArchiveError(
      'not-a-zip',
      "This isn't an Extrudo project file: it isn't a zip archive.",
    );
  }
  const manifest = parseJson(entries[MANIFEST]) as Partial<Manifest> | undefined;
  if (manifest?.format !== FORMAT_NAME) {
    throw new ArchiveError(
      'not-extrudo',
      "This zip isn't an Extrudo project: it has no Extrudo manifest.",
    );
  }
  if (!Number.isInteger(manifest.formatVersion)) {
    throw new ArchiveError(
      'damaged',
      'This Extrudo file is damaged: its manifest has no format version.',
    );
  }
  const raw = parseJson(entries[DOCUMENT]);
  if (raw === undefined) {
    throw new ArchiveError(
      'damaged',
      'This Extrudo file is damaged: the document is missing or unreadable.',
    );
  }
  const result = loadDocument(raw);
  const thumbnail = entries[THUMBNAIL];
  const { attachments, damagedAttachments } = readAttachments(entries);
  return {
    ...result,
    // A newer container (the manifest) counts as a newer file even if its document isn't.
    loadedVersion: Math.max(result.loadedVersion, manifest.formatVersion as number),
    manifest: manifest as Manifest,
    ...(thumbnail ? { thumbnail } : {}),
    versions: readVersions(entries),
    attachments,
    damagedAttachments,
  };
}

/**
 * The `attachments/` entries that are really the file they name. A file whose
 * bytes don't hash to its name is left out rather than trusted: it is named
 * by content everywhere else (ADR-0061 §1).
 */
function readAttachments(entries: Record<string, Uint8Array>): {
  attachments: Map<string, Uint8Array>;
  damagedAttachments: string[];
} {
  const attachments = new Map<string, Uint8Array>();
  const damagedAttachments: string[] = [];
  for (const [name, bytes] of Object.entries(entries)) {
    if (!name.startsWith(`${ATTACHMENT_FOLDER}/`)) continue;
    const sha256 = name.slice(ATTACHMENT_FOLDER.length + 1);
    if (!SHA256_PATTERN.test(sha256) || sha256Hex(bytes) !== sha256) {
      damagedAttachments.push(sha256);
      continue;
    }
    attachments.set(sha256, bytes);
  }
  return { attachments, damagedAttachments };
}

/**
 * What to tell the user about an archive's attachments (ADR-0061 §2): a file
 * that is damaged is left out, and a design whose document names a file the
 * archive doesn't carry opens without it. Both are notices, not errors: only
 * fonts are attachments so far, so both are worded as fonts (other media
 * types come with P4-06 and need their own wording).
 */
export function attachmentNotices(archive: Archive): string[] {
  return [damagedNotice(archive), missingFontsNotice(missingAttachments(archive))].filter(
    (notice): notice is string => notice !== undefined,
  );
}

/** That the archive's damaged files were left out, or undefined when none was. */
export function damagedNotice(archive: Archive): string | undefined {
  const damaged = archive.damagedAttachments.length;
  if (damaged === 0) return undefined;
  return `${damaged} ${damaged === 1 ? 'file' : 'files'} in this Extrudo file ${damaged === 1 ? 'is' : 'are'} damaged (its content doesn't match its name) and ${damaged === 1 ? 'was' : 'were'} left out.`;
}

/**
 * That `missing` fonts the design names are missing, or undefined for none.
 * A caller that takes only part of an archive (Load from disk takes its
 * document, into a project that may hold fonts already) counts its own.
 */
export function missingFontsNotice(missing: number): string | undefined {
  if (missing === 0) return undefined;
  return `${missing} ${missing === 1 ? 'font is' : 'fonts are'} missing from the file; ${missing === 1 ? 'its' : 'their'} texts show without letters.`;
}

/** How many distinct files the documents name that the archive doesn't carry. */
function missingAttachments(archive: Archive): number {
  const have = new Set(archive.attachments.keys());
  const wanted = new Set<string>();
  for (const doc of [archive.doc, ...archive.versions.map((v) => v.doc)]) {
    for (const hash of attachmentHashes(doc)) wanted.add(hash);
  }
  return [...wanted].filter((hash) => !have.has(hash)).length;
}

/** The archive's versions, each through core's migrations and validation. */
function readVersions(entries: Record<string, Uint8Array>): StoredVersion[] {
  const indexBytes = entries[VERSION_INDEX];
  if (!indexBytes) return [];
  const summaries = readVersionIndex(parseJson(indexBytes));
  if (!summaries) {
    throw new ArchiveError(
      'damaged',
      "This Extrudo file is damaged: its version list can't be read.",
    );
  }
  return summaries.map((summary) => {
    const raw = parseJson(entries[versionFile(summary.number)]);
    if (raw === undefined) {
      throw new ArchiveError(
        'damaged',
        `This Extrudo file is damaged: version ${summary.number} is missing or unreadable.`,
      );
    }
    return { summary, doc: loadDocument(raw).doc };
  });
}

function parseJson(bytes: Uint8Array | undefined): unknown {
  if (!bytes) return undefined;
  try {
    return JSON.parse(strFromU8(bytes));
  } catch {
    return undefined;
  }
}
