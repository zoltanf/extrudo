/** Project actions shared by the home screen and the File menu. */
import {
  createDocument,
  DocumentLoadError,
  type ExtrudoDocument,
  FILE_EXTENSION,
  type LengthUnit,
  LengthUnitSchema,
  mediaTypeOf,
  modelKind,
  randomUuid,
} from '@extrudo/core';
import type { ImportReport, ImportResult } from '@extrudo/f3d';
import type {
  FcstdImportReport,
  HistoryStop,
  LeftOutReason,
  LinkReason,
  TreeReason,
} from '@extrudo/fcstd';
import {
  ArchiveError,
  type LinkedFile,
  type ProjectId,
  ProjectNotFoundError,
  type ProjectSummary,
  sha256HexAsync,
} from '@extrudo/storage';
import { appNotifications } from '../design-system/notifications';
import { importAccept, requestModelImport } from '../features/import';
import {
  type LinkedFolders,
  type OpenedFile,
  type Platform,
  type Preferences,
  safeFileName,
} from '../platform';
import { isConvertibleCad } from '../platform/cad';
import { navigate, projectHref } from '../routes';
import { APP_VERSION } from '../version';
import type { Autosaver } from './autosave';
import type { BodyCheck, BodyCheckResult } from './f3dCheck';
import type { ImportRunner } from './f3dImport';
import type { FcstdImported, FcstdImportRunner } from './fcstdImport';

/**
 * Saves a new project (blank, or the given document, with a picture for its card
 * if there is one) and returns its ID.
 */
export async function createProject(
  platform: Platform,
  doc: ExtrudoDocument = createDocument({ appVersion: APP_VERSION }),
  thumbnail?: Blob,
): Promise<ProjectId> {
  await platform.projects.save(doc);
  if (thumbnail) await platform.projects.setThumbnail(doc.id, thumbnail).catch(() => {});
  // Ask for persistent storage once there is something worth keeping (FR-PRJ-05).
  void platform.storage.requestPersistence();
  return doc.id;
}

/** The preference that remembers the unit of the last new design (FR-PRJ-07, ADR-0113 §1). */
export const NEW_DESIGN_UNITS_KEY = 'newDesignUnits';

/** The unit a new design starts in: the one last picked on the home screen's New design card. */
export function newDesignUnits(preferences: Preferences): LengthUnit {
  return LengthUnitSchema.catch('mm').parse(preferences.get(NEW_DESIGN_UNITS_KEY, 'mm'));
}

/** A new empty design in the remembered unit: the Home tab's New Design in a design. */
export function createBlankProject(platform: Platform): Promise<ProjectId> {
  return createProject(
    platform,
    createDocument({ units: newDesignUnits(platform.preferences), appVersion: APP_VERSION }),
  );
}

/** A new empty design for the tutorial (P3-12), named for what it builds. */
export function createTutorialProject(platform: Platform): Promise<ProjectId> {
  return createProject(platform, createDocument({ name: 'My first box', appVersion: APP_VERSION }));
}

/**
 * Messages for a project that is about to open (P3-13): what reading its
 * file needed to leave out. Opening a project navigates, so they wait here
 * until the project's page shows them (`takeOpenNotices`).
 */
const openNotices = new Map<string, string[]>();

/**
 * How long a message about what reading a file left out stays (it is long, and
 * it is in the history after): on open, and after Load from disk.
 */
export const NOTICE_LIFETIME_MS = 20_000;

export function noteOnOpen(id: ProjectId, message: string): void {
  openNotices.set(id, [...(openNotices.get(id) ?? []), message]);
}

/** The messages waiting for a project, once. */
export function takeOpenNotices(id: ProjectId): string[] {
  const notices = openNotices.get(id) ?? [];
  openNotices.delete(id);
  return notices;
}

/** Loads a project, keeping what reading it had to leave out for its page. */
export function loadProject(platform: Platform, id: ProjectId): Promise<ExtrudoDocument> {
  return platform.projects.load(id, { onNotice: (m) => noteOnOpen(id, m) });
}

/**
 * What an Extrudo design file is picked as: an `.extrudo`, or one gzipped
 * (`.extrudo.gz`, how a design comes from a GitHub issue), which
 * `readArchive` unpacks.
 */
export const DESIGN_ACCEPT = `${FILE_EXTENSION},.gz,application/zip,application/gzip`;

/**
 * Lets the user pick an `.extrudo` file (or takes `picked`) and imports it;
 * `undefined` if they cancel. An `.f3d` or FreeCAD file picked here is
 * imported as one too.
 */
export async function importProject(
  platform: Platform,
  picked?: File,
): Promise<Pick<ProjectSummary, 'id'> | undefined> {
  const file =
    picked ?? (await platform.files.pick(`${DESIGN_ACCEPT},${F3D_ACCEPT},${FCSTD_ACCEPT}`));
  if (!file) return undefined;
  if (/\.f3d$/i.test(file.name)) {
    const id = await importF3dFile(platform, file);
    return id ? { id } : undefined;
  }
  if (isFcstd(file.name)) {
    const id = await importFcstdFile(platform, file);
    return id ? { id } : undefined;
  }
  const notices: string[] = [];
  const summary = await platform.projects.importFile(file, { onNotice: (m) => notices.push(m) });
  for (const notice of notices) noteOnOpen(summary.id, notice);
  return summary;
}

/**
 * The home screen's Import… (ADR-0083 §4): a design file (`.extrudo`, `.f3d`)
 * comes in as `importProject` brings it; a model file (STEP, mesh, OpenSCAD)
 * makes a new design named for it, which opens with Import Model's dialog on
 * the file (on the desktop also another CAD program's file, which that dialog
 * converts to STEP first). `undefined` if they cancel.
 */
export async function importAnyFile(
  platform: Platform,
): Promise<Pick<ProjectSummary, 'id'> | undefined> {
  const file = await platform.files.pick(
    `${DESIGN_ACCEPT},${importAccept(!!platform.convertCad)},${FCSTD_ACCEPT}`,
  );
  if (!file) return undefined;
  // Another CAD program's file is a model too where the Import dialog converts it (ADR-0115 §1).
  const model =
    modelKind(mediaTypeOf(file.name)) || (!!platform.convertCad && isConvertibleCad(file.name));
  if (!model) return importProject(platform, file);
  const name = file.name.replace(/\.[^.]+$/, '') || 'Imported model';
  const id = await createProject(platform, createDocument({ name, appVersion: APP_VERSION }));
  requestModelImport(id, file);
  return { id };
}

/** What an `.f3d` file is picked as. */
export const F3D_ACCEPT = '.f3d';

/**
 * The most a `.f3d` file may be before it is read (M1): the import holds the
 * bytes, the unzipped entries and their decoded records in its worker's memory
 * at once, within the caps in `@extrudo/f3d`'s `archive.ts`.
 */
export const MAX_F3D_BYTES = 100 * 1024 * 1024;

/**
 * Lets the user pick an `.f3d` file and imports it as a new
 * design; `undefined` if they cancel. The importer loads only now, in its own
 * worker (`f3dImport.ts`). What it could not bring over is left for the
 * design's page. `check` stands in for the body check in tests (ADR-0084),
 * `run` for the worker.
 */
export async function importF3dFile(
  platform: Platform,
  picked?: File,
  check?: BodyCheck,
  run?: ImportRunner,
): Promise<ProjectId | undefined> {
  const file = picked ?? (await platform.files.pick(F3D_ACCEPT));
  if (!file) return undefined;
  if (file.size > MAX_F3D_BYTES)
    throw new Error(
      `This .f3d file is too large to import (the limit is ${MAX_F3D_BYTES / (1024 * 1024)} MB).`,
    );
  const bytes = new Uint8Array(await file.arrayBuffer());
  const name = file.name.replace(/\.f3d$/i, '') || 'Imported design';
  const notifications = appNotifications.getState();
  const toast = notifications.push('info', READING_TEXT, { lifetime: 120_000 });
  let imported: ImportResult;
  try {
    imported = await (run ?? (await import('./f3dImport')).workerImportRunner())(bytes, name, {
      id: randomUuid(),
      appVersion: APP_VERSION,
    });
  } finally {
    notifications.dismiss(toast);
  }
  return saveF3dImport(platform, imported, check ?? (await import('./f3dCheck')).checkF3dBodies);
}

/** What the busy toast says while the importer reads the file. */
export const READING_TEXT = 'Reading the .f3d file…';

/** What the busy toast says while the body check runs. */
export const CHECKING_TEXT = 'Checking the bodies against the file…';

/**
 * Saves an imported `.f3d` design (ADR-0084). The body check runs first, before
 * anything is saved; then the replayed design is saved as it is, the frozen
 * bodies' STEP files are written, and the design with the plan applied is
 * saved over it. Bytes go to storage before the document that names them
 * (ADR-0061), and a failure part-way leaves the replayed design, with a notice.
 */
export async function saveF3dImport(
  platform: Platform,
  imported: ImportResult,
  check: BodyCheck,
): Promise<ProjectId> {
  const { design, report, preview, steps = [], bodies: links = [], files } = imported;
  const replay = design.toJSON();
  let result: BodyCheckResult;
  if (steps.some((s) => s.step !== undefined)) {
    const notifications = appNotifications.getState();
    const toast = notifications.push('info', CHECKING_TEXT, { lifetime: 120_000 });
    try {
      result = await check(design, steps, links, files);
    } catch (error) {
      result = { error: describeError(error) };
    } finally {
      notifications.dismiss(toast);
    }
  }
  // The files the replayed design itself imports (a base feature's body), before the document.
  for (const [attachment, bytes] of files ?? []) {
    const record = replay.attachments?.[attachment];
    if (record) await platform.projects.writeAttachment(replay.id, record.sha256, bytes);
  }
  const id = await createProject(
    platform,
    replay,
    preview ? new Blob([preview as Uint8Array<ArrayBuffer>], { type: 'image/png' }) : undefined,
  );
  let removed = false;
  if (result && 'error' in result) {
    report.bodyCheck = { error: result.error };
  } else if (result) {
    const { applyBodyPlan, bodyFiles, bodyOutcomes } = await import('@extrudo/f3d');
    const plan = result;
    try {
      applyBodyPlan(design, plan, steps);
      const doc = design.toJSON();
      for (const [attachment, bytes] of bodyFiles(design, steps, files)) {
        const record = doc.attachments?.[attachment];
        if (record) await platform.projects.writeAttachment(id, record.sha256, bytes);
      }
      if (doc !== replay) await platform.projects.save(doc);
      report.bodies = bodyOutcomes(plan, design);
      for (const d of plan.dropped ?? []) {
        report.imported = report.imported.filter((n) => n !== d.name);
        report.skipped.push({ name: d.name, kind: 'DeleteFace', reason: d.reason });
      }
      removed = plan.remove.length > 0;
    } catch (error) {
      report.bodyCheck = { error: describeError(error) };
    }
  }
  for (const message of importNotices(report, removed)) noteOnOpen(id, message);
  return id;
}

/** What a FreeCAD file is picked as (any case: `.FCStd` is FreeCAD's own spelling). */
export const FCSTD_ACCEPT = '.fcstd';

/** Whether `fileName` is a FreeCAD file, by its extension in any case. */
export function isFcstd(fileName: string): boolean {
  return /\.fcstd$/i.test(fileName);
}

/**
 * The most a FreeCAD file may be before it is read, as `MAX_F3D_BYTES`
 * (`@extrudo/fcstd`'s `MAX_FCSTD_BYTES`; the import holds the bytes, the
 * entries it inflates and the XML tree at once).
 */
export const MAX_FCSTD_BYTES = 100 * 1024 * 1024;

/** What the busy toast says while the FreeCAD import runs. */
export const FCSTD_READING_TEXT = "Importing the FreeCAD file's shapes…";

/**
 * Lets the user pick a FreeCAD file (or takes `picked`) and imports it as a
 * new design named after the file (ADR-0144 decision 9): its final shapes as
 * bodies, each a STEP attachment on an `import` feature, with a report shown
 * when the design opens. The importer and its own kernel run in workers
 * (`fcstdImport.ts`); `run` stands in for them in tests. `undefined` if they
 * cancel.
 */
export async function importFcstdFile(
  platform: Platform,
  picked?: File,
  run?: FcstdImportRunner,
): Promise<ProjectId | undefined> {
  const file = picked ?? (await platform.files.pick(FCSTD_ACCEPT));
  if (!file) return undefined;
  if (file.size > MAX_FCSTD_BYTES)
    throw new Error(
      `This FreeCAD file is too large to import (the limit is ${MAX_FCSTD_BYTES / (1024 * 1024)} MB).`,
    );
  const bytes = new Uint8Array(await file.arrayBuffer());
  const name = file.name.replace(/\.fcstd$/i, '') || 'Imported design';
  const notifications = appNotifications.getState();
  const toast = notifications.push('info', FCSTD_READING_TEXT, { lifetime: 15 * 60_000 });
  let imported: FcstdImported;
  try {
    imported = await (run ?? (await import('./fcstdImport')).fcstdImportRunner())(bytes, name, {
      id: randomUuid(),
      appVersion: APP_VERSION,
    });
  } finally {
    notifications.dismiss(toast);
  }
  return saveFcstdImport(platform, imported);
}

/**
 * Saves an imported FreeCAD design: the STEP files first, then the document
 * that names them (ADR-0061), then the report for its page.
 */
export async function saveFcstdImport(
  platform: Platform,
  { design, files, report }: FcstdImported,
): Promise<ProjectId> {
  const doc = design.toJSON();
  for (const [attachment, bytes] of files) {
    const record = doc.attachments?.[attachment];
    if (record) await platform.projects.writeAttachment(doc.id, record.sha256, bytes);
  }
  const id = await createProject(platform, doc);
  for (const message of fcstdNotices(report)) noteOnOpen(id, message);
  return id;
}

/** Why a shape was left out, in the app's words. */
export const LEFT_OUT: Record<LeftOutReason, string> = {
  mesh: "a link to a mesh: the mesh didn't come in, or its copy didn't hold",
  'not-closed': "a mesh whose surface isn't closed",
  limit: 'past what one import brings in',
  scaled: "a link with a scale, which Extrudo's copies don't have",
  empty: 'no shape',
  binary: "stored in FreeCAD's binary form, which Extrudo can't read",
  unreadable: "its shape can't be read from the file",
  'no-solid': 'no solid',
  check: "its shape didn't come through unchanged",
  'too-large': 'over 25 MB as STEP',
  'design-full': "the design's files would pass 100 MB",
  kernel: "the geometry kernel couldn't read it",
  time: 'it took too long',
  'import-time': 'the import ran out of time',
  restarts: 'the geometry kernel failed too often',
};

/** Why a link came in as the file's own shape, not as a copy (S12b), after "because". */
export const LINK_REASON: Record<LinkReason, string> = {
  target: "what it links to didn't come into the design",
  array: "its array's elements can't be read",
  limit: 'it is past what one import copies',
  mixed: 'its elements show different shapes',
  cycle: 'a part holds a link back to itself',
  check: "a copy didn't measure as the file's shape",
  kernel: 'the geometry kernel failed on the copy',
  scaled: 'it has a scale',
  broken: "it doesn't lead to a shape",
};

/** Why a body's history stopped, in the app's words (after "because"). */
export const HISTORY_STOP: Record<HistoryStop, string> = {
  type: "it has a feature Extrudo doesn't rebuild from FreeCAD files yet",
  suppressed: 'it has a suppressed feature',
  profile: 'a feature is made from a face or a part of a sketch',
  sketch: "a feature's sketch couldn't be imported",
  taper: 'a feature is tapered',
  direction: 'a feature goes in a direction of its own',
  'up-to': "a feature goes up to a face or a shape Extrudo can't find or use",
  axis: "a revolve turns about an axis Extrudo can't use yet",
  value: "a feature has a value Extrudo can't read",
  option: "a feature has a setting Extrudo can't rebuild",
  'no-base': 'a cut, hole, fillet or chamfer comes before anything to work on',
  base: "a fillet or chamfer doesn't work on the feature before it",
  element: "a fillet, chamfer, pattern or mirror names an edge or face its body doesn't have",
  edges: 'a fillet or chamfer has no edges, or more than Extrudo can take',
  reference: "an edge or face a feature names couldn't be found on the rebuilt body",
  original: "a pattern or mirror repeats a feature Extrudo can't repeat",
  'transform-reference':
    "a pattern or mirror goes along a direction, axis or plane Extrudo can't use yet",
  'multi-transform': "a pattern of patterns combines steps Extrudo can't rebuild yet",
  datum: "a datum line or plane didn't come in where the file has it",
  chain: "its features don't follow each other",
  'foreign-base': 'it is built on another shape in the file',
  limit: 'it has too many features, or a pattern or hole larger than Extrudo takes',
  stored: "a feature's shape can't be read from the file",
  failed: 'a feature failed when Extrudo rebuilt it',
  differs: "a rebuilt feature didn't match the file's shape",
  kernel: 'the geometry kernel failed',
  time: 'rebuilding took too long',
  'import-time': 'the import ran out of time',
  restarts: 'the geometry kernel failed too often',
};

/** Why a Part tree (S11) came in as the file's shape, or built on its shapes, in the app's words (after "because"). */
export const TREE_REASON: Record<TreeReason, string> = {
  ...HISTORY_STOP,
  type: "part of it is a shape Extrudo doesn't rebuild from FreeCAD files yet",
  partial: 'it is only part of a cylinder, sphere or torus',
  value: "a size can't be used",
  placement: "a placement can't be used",
  operand: "part of it links to something Extrudo can't use",
  cycle: 'its parts are built from each other in a loop',
  compound: 'a compound is used as one shape',
  edges: "a fillet or chamfer has edges or sizes Extrudo can't rebuild",
  limit: 'it is larger than Extrudo takes',
  body: "a body or a row of features it uses didn't come in with its history",
  passes: 'it took too many tries to rebuild',
  container: "its containers' placements couldn't be applied",
};

/** The FreeCAD import's report as a few readable notices. */
export function fcstdNotices(
  report: Pick<
    FcstdImportReport,
    'shapes' | 'leftOut' | 'finalShapes' | 'problems' | 'linkArrays'
  > &
    Partial<
      Pick<
        FcstdImportReport,
        'bodies' | 'parameters' | 'trees' | 'meshes' | 'links' | 'compounds' | 'components'
      >
    >,
): string[] {
  if (report.finalShapes === 0)
    return ['The FreeCAD file has no shapes to import, so the design is empty.'];
  const bodies = report.bodies ?? [];
  const trees = report.trees ?? [];
  const links = report.links ?? [];
  const compounds = (report.compounds ?? []).filter((c) => c.outcome === 'members');
  // S12b: a compound's members stand for it, and a copy counts with what it copies.
  const members = new Set(compounds.flatMap((c) => c.members));
  type Kind = 'whole' | 'partial' | 'plain';
  const kindOf = new Map<string, Kind>();
  for (const b of bodies)
    if (b.outcome === 'history') kindOf.set(b.object, b.steps.length > 0 ? 'partial' : 'whole');
  for (const t of trees)
    if (t.outcome === 'history' || t.outcome === 'leaves')
      kindOf.set(t.object, t.outcome === 'history' ? 'whole' : 'partial');
  const together = (objects: readonly string[]): Kind => {
    const kinds = objects.map((o) => kindOf.get(o) ?? 'plain');
    return kinds.every((k) => k === 'whole')
      ? 'whole'
      : kinds.some((k) => k !== 'plain')
        ? 'partial'
        : 'plain';
  };
  for (const c of compounds) kindOf.set(c.object, together(c.members));
  const copies = links.filter((l) => l.outcome === 'copy');
  for (const l of copies) kindOf.set(l.object, together(l.sources ?? []));
  const extra = { whole: 0, partial: 0, plain: 0 };
  for (const x of [...compounds, ...copies]) extra[kindOf.get(x.object) ?? 'plain']++;
  // Bodies with their whole history, and with the part after a stored-shape step (S8).
  const stepped = bodies.filter((b) => b.outcome === 'history' && b.steps.length > 0);
  // Part trees (S11): built whole, or on the file's shapes for some of their parts.
  const leafy = trees.filter((t) => t.outcome === 'leaves');
  const own = (x: { object: string }) => !members.has(x.object);
  const whole =
    bodies.filter((b) => b.outcome === 'history' && b.steps.length === 0 && own(b)).length +
    trees.filter((t) => t.outcome === 'history' && own(t)).length +
    extra.whole;
  const partial = stepped.filter(own).length + leafy.filter(own).length + extra.partial;
  const plain =
    report.shapes.filter(own).length +
    (report.meshes ?? []).filter((m) => m.outcome === 'in').length +
    extra.plain;
  const came = plain + whole + partial;
  // What "history" is made of: a body's sketches and features, a tree's primitives and booleans.
  const cameIn = trees.filter((t) => t.outcome === 'history' || t.outcome === 'leaves');
  const historyBodies =
    bodies.some((b) => b.outcome === 'history') ||
    cameIn.some((t) => t.nodes.some((n) => n.outcome === 'body'));
  const historyTrees = cameIn.length > 0;
  const made =
    historyBodies && historyTrees
      ? 'sketches, features, primitives and booleans'
      : historyTrees
        ? 'primitives and booleans'
        : 'sketches and features';
  const total = `${report.finalShapes} shape${report.finalShapes === 1 ? '' : 's'}`;
  const its = (n: number) => (n === 1 ? 'its' : 'their');
  const parts = [
    ...(whole > 0 ? [`${whole} with ${its(whole)} history`] : []),
    ...(partial > 0 ? [`${partial} with part of ${its(partial)} history`] : []),
    ...(plain > 0 ? [`${plain} as ${plain === 1 ? 'a body' : 'bodies'} without history`] : []),
  ];
  const out = [
    parts.length > 1
      ? `Imported from the FreeCAD file: ${came} of ${total}, ${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}.`
      : partial > 0
        ? `Imported from the FreeCAD file: ${came} of ${total}, with part of ${its(came)} history (${made}).`
        : whole > 0
          ? `Imported from the FreeCAD file: ${came} of ${total}, with ${its(whole)} history (${made}).`
          : `Imported from the FreeCAD file: ${came} of ${total}, as ${came === 1 ? 'a body' : 'bodies'} without history.`,
  ];
  // S12b: the file's parts (and compounds, and links to parts) as components.
  const groups = report.components?.made ?? [];
  if (groups.length > 0) {
    const kinds = [
      ...(groups.some((c) => c.kind === 'part') ? ['parts'] : []),
      ...(groups.some((c) => c.kind === 'compound') ? ['compounds'] : []),
      ...(groups.some((c) => c.kind === 'link') ? ['links to parts'] : []),
    ];
    const from =
      kinds.length > 1 ? `${kinds.slice(0, -1).join(', ')} and ${kinds.at(-1)}` : kinds[0];
    // Said with the first notice: the toasts show three at a time.
    out[0] = `${out[0]} Grouped into components as the file's ${from} group them: ${listed(groups.map((c) => c.name))}.`;
  }
  out.push(...parameterNotices(report.parameters));
  if (stepped.length > 0) {
    const reasons = stepped.flatMap((b) => b.steps.map((st) => st.reason));
    // Every step first in its body (a primitive or a base first): the body starts from the file's shape.
    const first = stepped.every((b) => b.steps.every((st) => st.after === 0));
    const one = stepped.length === 1;
    const why = one
      ? `, because ${commonest(reasons).join(', and ')}`
      : `. Most often because ${commonest(reasons).join(', or ')}`;
    const names = listed(stepped.map((b) => b.name));
    out.push(
      first
        ? `${one ? 'Starts' : 'Start'} from the file's own ${one ? 'shape' : 'shapes'}: ${names}${why}. The features after ${one ? 'it' : 'them'} come in with their history.`
        : `Rebuilt on the file's own ${one ? 'shape' : 'shapes'} part way through: ${names}${why}. The features after that point come in with their history; the ones before it stay in the timeline but no longer shape the ${one ? 'body' : 'bodies'}.`,
    );
  }
  if (leafy.length > 0) {
    // S11: a tree built on the file's shapes for some of its parts; nothing below them stays.
    // A stored leaf, or a stored-shape step of a body the tree uses, each a part.
    const reasons = leafy.flatMap((t) =>
      t.nodes.flatMap((n): TreeReason[] =>
        n.outcome === 'leaf'
          ? [n.reason as TreeReason]
          : n.outcome === 'body'
            ? (n.body?.steps ?? []).map((st) => st.reason)
            : [],
      ),
    );
    const one = leafy.length === 1;
    const onePart = one && reasons.length === 1;
    const what = onePart
      ? 'shape for a part of it'
      : one
        ? 'shapes for parts of it'
        : 'shapes for parts of them';
    out.push(
      `Built on the file's own ${what}: ${listed(leafy.map((t) => t.name))}${one ? ', because' : '. Most often because'} ${commonestOf(reasons, TREE_REASON).join(', or ')}. What uses ${onePart ? 'that part' : 'those parts'} comes in with its history.`,
    );
  }
  const short = [
    ...bodies
      .filter((b) => b.outcome === 'shape' && b.stop)
      .map((b) => ({ name: b.name, why: HISTORY_STOP[b.stop?.reason as HistoryStop] })),
    ...trees
      .filter((t) => t.outcome === 'shape' && t.reason)
      .map((t) => ({ name: t.name, why: TREE_REASON[t.reason as TreeReason] })),
  ];
  if (short.length > 0) {
    const common = commonestOf(
      short.map((x) => x.why),
      Object.fromEntries(short.map((x) => [x.why, x.why])),
    );
    const rebuilt = bodies.filter((b) => b.outcome === 'shape' && b.stop && b.bodies.length > 0);
    out.push(
      `Taken from the file's own shapes, without their whole history: ${listed(short.map((b) => b.name))}${short.length === 1 ? ', because' : '. Most often because'} ${common.join(', or ')}.${
        rebuilt.length > 0
          ? ' The features rebuilt before that stay in the timeline, ahead of a Remove that takes out what they made.'
          : ''
      }`,
    );
  }
  const byReason = new Map<LeftOutReason, string[]>();
  for (const l of report.leftOut)
    byReason.set(l.reason, [...(byReason.get(l.reason) ?? []), l.name]);
  if (byReason.size > 0)
    out.push(
      `Not imported: ${[...byReason]
        .map(([reason, names]) => `${listed(names)} (${LEFT_OUT[reason]})`)
        .join('; ')}.`,
    );
  // A body whose history stopped and whose own shape couldn't come in either: what was rebuilt stands in for it.
  const partly = bodies.filter((b) => b.outcome === 'left-out' && b.bodies.length > 0);
  if (partly.length > 0)
    out.push(
      `Only partly rebuilt, up to the feature where the history stopped: ${listed(partly.map((b) => b.name))}. ${partly.length === 1 ? 'It is' : 'They are'} not the whole shape from the file.`,
    );
  const threads = bodies.reduce(
    (n, b) => n + b.mapped.filter((m) => m.kind === 'hole' && m.threadLost).length,
    0,
  );
  // S9: datums and sketch planes placed by the file's numbers don't follow the model's edges and faces.
  const fixedDatums = bodies.reduce(
    (n, b) =>
      n +
      b.mapped.reduce((m, f) => m + (f.datums ?? []).filter((d) => d.how === 'fixed').length, 0),
    0,
  );
  const fixedPlanes = bodies.reduce(
    (n, b) => n + b.sketches.filter((x) => x.plane === 'points').length,
    0,
  );
  if (fixedDatums + fixedPlanes > 0) {
    const things = [
      ...(fixedDatums === 1
        ? ['a datum line or plane']
        : fixedDatums > 1
          ? [`${fixedDatums} datum lines and planes`]
          : []),
      ...(fixedPlanes === 1
        ? ['the plane of a tilted sketch']
        : fixedPlanes > 1
          ? [`the planes of ${fixedPlanes} tilted sketches`]
          : []),
    ];
    const one = fixedDatums + fixedPlanes === 1;
    const text = things.join(' and ');
    out.push(
      `${text[0]?.toUpperCase()}${text.slice(1)} came in fixed where the file has ${one ? 'it' : 'them'}: ${one ? "it doesn't" : "they don't"} follow what ${one ? 'it was' : 'they were'} attached to in FreeCAD when the model changes.`,
    );
  }
  if (threads > 0)
    out.push(
      `${threads === 1 ? 'A threaded hole' : `${threads} threaded holes`} came in as ${threads === 1 ? 'a plain hole' : 'plain holes'} of the size the file stores: the thread itself is not modelled.`,
    );
  // S12b: links that came in as the file's own shape, not as copies of what they show.
  // Only those whose own shape came in: one that didn't is in the "Not imported" line.
  const imported = new Set(report.shapes.map((s) => s.object));
  const notCopied = links.filter(
    (l) => l.outcome === 'today' && l.reason && l.reason !== 'broken' && imported.has(l.object),
  );
  if (notCopied.length > 0) {
    const one = notCopied.length === 1;
    out.push(
      `Taken from the file's own ${one ? 'shape' : 'shapes'}, not copied from what ${one ? 'it links' : 'they link'} to: ${listed(notCopied.map((l) => l.name))}${one ? ', because' : '. Most often because'} ${commonestOf(
        notCopied.map((l) => l.reason as LinkReason),
        LINK_REASON,
      ).join(', or ')}.`,
    );
  }
  if (report.linkArrays.length > 0)
    out.push(`Of each link array only one copy came in: ${listed([...report.linkArrays])}.`);
  const unread = report.problems.length;
  if (unread > 0)
    out.push(
      `${unread} thing${unread === 1 ? '' : 's'} in the file could not be read; shapes that depend on them may be missing. Please report it with the file: Help › Report a Bug…`,
    );
  return out;
}

/**
 * S10's notices: how many parameters came in and from what, how many of the
 * file's expressions came in live and how many as plain numbers (those whose
 * target didn't come in at all aren't counted), and the names that changed.
 * Nothing when the file has neither parameters nor expressions.
 */
export function parameterNotices(p: FcstdImportReport['parameters'] | undefined): string[] {
  if (!p) return [];
  const n = p.parameters.length;
  const live = p.expressions.filter((e) => e.outcome === 'kept').length;
  // Only what came in as a number of the design (a dimension, an input, a plane's distance).
  const numbers = p.expressions.filter((e) => e.outcome !== 'kept' && e.number).length;
  if (n === 0 && live + numbers === 0) return [];
  const sheets = p.parameters.filter((x) => x.source === 'sheet').map((x) => x.object);
  const sets = p.parameters.filter((x) => x.source === 'variable-set').map((x) => x.object);
  const plural = (k: number, one: string, many: string) => (k === 1 ? one : many);
  const from = [
    ...(sheets.length > 0 ? [plural(new Set(sheets).size, 'spreadsheet', 'spreadsheets')] : []),
    ...(sets.length > 0 ? [plural(new Set(sets).size, 'variable set', 'variable sets')] : []),
  ].join(' and ');
  const params =
    n > 0 ? `${n} ${plural(n, 'parameter', 'parameters')} came in from the file's ${from}` : '';
  const total = live + numbers;
  const its = n > 0 ? 'its' : "the file's";
  const asNumbers = (k: number) => (k === 1 ? 'as a plain number' : 'as plain numbers');
  const expressions =
    total === 0
      ? ''
      : numbers === 0
        ? `${total === 1 ? `${its} one expression` : total === 2 ? `both of ${its} expressions` : `all ${total} of ${its} expressions`} came in live`
        : live === 0
          ? `${total === 1 ? `${its} one expression` : `${its} ${total} expressions`} came in ${asNumbers(total)}`
          : `${live} of ${its} ${total} expressions came in live and ${numbers} ${asNumbers(numbers)}`;
  const sentence = [params, expressions].filter((x) => x !== '').join('; ');
  const out = [`${sentence[0]?.toUpperCase()}${sentence.slice(1)}.`];
  const renamed = p.renames.length;
  if (renamed > 0) {
    const shown = p.renames.slice(0, 3).map((r) => `${shortName(r.from)} to ${shortName(r.to)}`);
    const more = renamed - shown.length;
    out.push(
      `${renamed === 1 ? 'One name' : `${renamed} names`} changed to fit Extrudo's rules: ${
        shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}` : shown[0]
      }${more > 0 ? `, and ${more} more` : ''}.`,
    );
  }
  return out;
}

/** A file's name in a notice: its first 40 characters, then "…". */
const shortName = (name: string) => {
  const chars = [...name];
  return chars.length <= 40 ? name : `${chars.slice(0, 40).join('')}…`;
};

/** The two commonest reasons, in the app's words. */
function commonest(reasons: readonly HistoryStop[]): string[] {
  return commonestOf(reasons, HISTORY_STOP);
}

/** The two commonest reasons, most common first, each in the app's words. */
function commonestOf<R extends string>(reasons: readonly R[], words: Record<R, string>): string[] {
  const why = new Map<string, number>();
  for (const reason of reasons) {
    const text = words[reason];
    why.set(text, (why.get(text) ?? 0) + 1);
  }
  return [...why]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([text]) => text);
}

/** At most six items, then "and N more". */
function listed(items: string[]): string {
  const shown = items.slice(0, 6);
  const more = items.length - shown.length;
  return `${shown.join('; ')}${more > 0 ? `; and ${more} more` : ''}`;
}

/**
 * The import report as a few readable notices. `removed`: the body check took
 * replayed bodies out with "Remove rebuilt bodies".
 */
export function importNotices(
  report: Pick<
    ImportReport,
    'imported' | 'skipped' | 'problems' | 'constraints' | 'bodies' | 'bodyCheck'
  >,
  removed = false,
): string[] {
  const skipped = report.skipped.filter((s) => s.reason !== 'suppressed in the file');
  const total = report.imported.length + skipped.length;
  const out = [
    `Imported from the .f3d file: ${report.imported.length} of ${total} timeline features.`,
  ];
  if (skipped.length > 0)
    out.push(`Not imported: ${listed(skipped.map((s) => `${s.name} (${s.reason})`))}.`);
  const unread = report.problems.length;
  if (unread > 0)
    out.push(
      `${unread} record${unread === 1 ? '' : 's'} in the file could not be read (a format Extrudo doesn't know yet); features that depend on them may be wrong. Please report it with the file: Help › Report a Bug…`,
    );
  const c = report.constraints;
  const left = c ? Object.values(c.leftOut).reduce((a, b) => a + b, 0) : 0;
  if (c && c.constraints + c.dimensions + left > 0)
    out.push(
      `Sketches keep ${c.constraints} constraints and ${c.dimensions} dimensions from the file${left > 0 ? `; ${left} were left out because they would over-constrain or move the geometry, or have no counterpart` : ''}.`,
    );
  if (report.bodyCheck)
    out.push(
      `The bodies couldn't be checked against the file (${report.bodyCheck.error}); the design is as the timeline rebuilt it.`,
    );
  const bodies = report.bodies ?? [];
  // A name the file repeats (in two components) says which component it is in.
  const counts = new Map<string, number>();
  for (const b of bodies) counts.set(b.name, (counts.get(b.name) ?? 0) + 1);
  const label = (b: (typeof bodies)[number]) =>
    b.component !== undefined && (counts.get(b.name) ?? 0) > 1
      ? `${b.name} in ${b.component}`
      : b.name;
  const count = (outcome: string) => bodies.filter((b) => b.outcome === outcome).length;
  const frozen = bodies.filter((b) => b.outcome === 'frozen');
  if (frozen.length > 0)
    out.push(
      `Taken from the file's own shapes, without history: ${listed(frozen.map((b) => (b.reason ? `${label(b)} (${b.reason})` : label(b))))}.${removed ? ' Suppress "Remove rebuilt bodies" to see what the timeline made.' : ''}`,
    );
  const missing = count('missing');
  if (missing > 0)
    out.push(
      missing === 1
        ? "One of the file's bodies is missing: the timeline didn't make it, and its shape can't be read from the file yet."
        : `${missing} of the file's bodies are missing: the timeline didn't make them, and their shapes can't be read from the file yet.`,
    );
  const editable = count('editable');
  if (editable > 0 && frozen.length === 0 && missing === 0)
    out.push(
      editable === bodies.length
        ? editable === 1
          ? "The body matches the file's own shape."
          : `All ${editable} bodies match the file's own shapes.`
        : `${editable} of ${bodies.length} bodies match the file's own shapes; the rest couldn't be checked.`,
    );
  return out;
}

/** Downloads a project as `<name>.extrudo` and returns the file name. */
export async function exportProject(platform: Platform, id: ProjectId, name: string) {
  const file = await platform.projects.exportFile(id);
  const fileName = safeFileName(name, FILE_EXTENSION);
  platform.files.download(file, fileName);
  return fileName;
}

/**
 * Desktop "Save As…" (P6-01 slice 2): stores what is unsaved, writes the
 * project to a path the user picks, and links the design to that file, the
 * way a linked folder does (ADR-0065 §3): through the open linked project
 * where there is one (`adopt`, issue #155), else in the index only. Answers
 * the chosen file's name (the last part of its path, possibly empty), or
 * `undefined` when the user cancelled.
 *
 * The document the new file is built from is the one autosave stored last,
 * taken before the export: `adopt` compares it with the stored design when
 * the link moves, so the new file is owed nothing while it holds that design,
 * and is owed a design stored since (ADR-0065, amendment of 2026-12-09: Save
 * As…). A save that lands during the export makes that comparison owe one
 * write the file may already have: never one too few.
 */
export async function saveProjectAs(
  platform: Platform,
  id: ProjectId,
  {
    autosave,
    name,
    adopt,
  }: {
    autosave: Pick<Autosaver, 'flush' | 'lastStored'> | undefined;
    /** The design's name as it is when the file is written. */
    name: () => string;
    adopt: ((link: LinkedFile, exported: ExtrudoDocument | undefined) => Promise<void>) | undefined;
  },
): Promise<string | undefined> {
  const saveAs = platform.files.saveAs;
  if (!saveAs) return undefined;
  await autosave?.flush();
  const exported = autosave?.lastStored();
  const fileName = safeFileName(name(), FILE_EXTENSION);
  const bytes = await platform.projects.exportFile(id);
  const result = await saveAs(bytes, fileName);
  if (!result) return undefined;
  const link: LinkedFile = {
    file: result.path,
    modified: result.modified,
    sha256: await sha256HexAsync(new Uint8Array(await bytes.arrayBuffer())),
    external: true,
  };
  // Through the open project where there is one, or the file isn't
  // written back until the design is opened again (issue #155).
  await (adopt ? adopt(link, exported) : platform.projects.link(id, link));
  return result.path.split(/[\\/]/).pop() ?? fileName;
}

/**
 * Opens a `.extrudo` file the desktop app was handed (Open…, an association,
 * argv or the Open Recent list; P6-01 slice 2). Main already read the bytes;
 * the project is imported and linked to that file, as a linked-folder file is
 * (ADR-0065 §3), then opened; an `.extrudo.gz` is imported but not linked.
 * Leaves the notices for the project's page, the way `importProject` does.
 */
export function openExternalFile(platform: Platform, file: OpenedFile): Promise<ProjectSummary> {
  // A second open of a file whose first open is still importing joins it: the
  // project isn't linked until the import is done, so it would import a copy.
  const running = opening.get(file.path);
  if (running) return running;
  const open = openNow(platform, file).finally(() => opening.delete(file.path));
  opening.set(file.path, open);
  return open;
}

/**
 * Opens a file from the linked folder as a new project linked to it (the
 * home screen's "Linked folder", ADR-0065 §3) and keeps what reading it left
 * out for the project's page. Linked to the file, its next write-back goes
 * over it, so the notice says what saving loses, not that the file stays
 * unchanged (amendment of 2026-12-09: what reading the file left out).
 */
export async function openLinkedFile(
  platform: Platform,
  folders: LinkedFolders,
  name: string,
): Promise<ProjectSummary> {
  const folder = await folders.current();
  if (!folder) throw new Error('There is no linked folder.');
  const { bytes, modified } = await folder.read(name);
  const notices: string[] = [];
  const summary = await platform.projects.importFile(new Blob([bytes as Uint8Array<ArrayBuffer>]), {
    onNotice: (message) => notices.push(message),
    saving: 'drops',
  });
  // The link lives in the project index, not the document (ADR-0065 §3).
  await platform.projects.link(summary.id, { file: name, modified });
  for (const notice of notices) noteOnOpen(summary.id, notice);
  return summary;
}

/** The external opens on their way, by path. */
const opening = new Map<string, Promise<ProjectSummary>>();

async function openNow(platform: Platform, file: OpenedFile): Promise<ProjectSummary> {
  // A gzipped file (`.extrudo.gz`, from a GitHub issue) comes in as a copy, the
  // way Import… brings it: linking it would write a plain zip back into a `.gz`.
  const gzipped = /\.gz$/i.test(file.path);
  // A file already linked to a project opens that project rather than importing
  // a second copy (P6-01 slice 2, finding 3): the desktop links an opened path
  // `external`, so a second open (a re-launch, a double-click) navigates to it.
  const existing = gzipped
    ? undefined
    : (await platform.projects.list()).find(
        (summary) =>
          !summary.trashed && summary.linked?.external && summary.linked.file === file.path,
      );
  if (existing) {
    navigate(projectHref(existing.id));
    return existing;
  }
  const notices: string[] = [];
  const summary = await platform.projects.importFile(
    new Blob([file.bytes as Uint8Array<ArrayBuffer>]),
    {
      onNotice: (message) => notices.push(message),
      // Linked to the path, the next write-back goes over the file read: a
      // gzipped copy is not linked, so it stays as it is (ADR-0065, amendment
      // of 2026-12-09: what reading the file left out).
      saving: gzipped ? 'copy' : 'drops',
    },
  );
  if (!gzipped) {
    await platform.projects.link(summary.id, {
      file: file.path,
      modified: file.modified,
      sha256: await sha256HexAsync(file.bytes),
      external: true,
    });
  }
  for (const notice of notices) noteOnOpen(summary.id, notice);
  navigate(projectHref(summary.id));
  return summary;
}

/** A plain-language message for a storage or file error (UI spec §8). */
export function describeError(error: unknown): string {
  if (error instanceof ArchiveError || error instanceof ProjectNotFoundError) return error.message;
  if (error instanceof DocumentLoadError) {
    if (error.code === 'too-new') {
      return 'This design was made with a newer Extrudo. Update the app to open it.';
    }
    return error.message;
  }
  if (error instanceof DOMException && error.name === 'QuotaExceededError') {
    return 'The browser is out of storage space for this site.';
  }
  return error instanceof Error ? error.message : String(error);
}
