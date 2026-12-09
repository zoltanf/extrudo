/**
 * Version history (FR-PRJ-03, P2-14, ADR-0036): save the design as a
 * numbered version with a description, bring an old version back into the
 * design (one undo step, after keeping what is there now as a version),
 * open one as a separate design, or delete versions (P3-13).
 */
import {
  type DocumentId,
  type DocumentStore,
  type ExtrudoDocument,
  newId,
  restoreVersion as restoreVersionCommand,
} from '@extrudo/core';
import type { ProjectStore, VersionSummary } from '@extrudo/storage';
import type { Autosaver } from './autosave';

export interface VersionContext {
  store: DocumentStore;
  autosave: Pick<Autosaver, 'flush' | 'getState' | 'storeWith'>;
  projects: ProjectStore;
  /** Clock, for tests. */
  now?: () => string;
}

/** "V3". */
export const versionLabel = (v: Pick<VersionSummary, 'number'>) => `V${v.number}`;

/**
 * Saves the design as it is now as its next version. Waits for autosave's
 * save on its way first, so the version holds what autosave stored, then
 * stores through `Autosaver.storeWith`, so the autosaver knows the design the
 * version's store wrote: a linked file holds the stored design only by that
 * (ADR-0065, amendment of 2026-12-09: what reading the file left out). An edit
 * during the version's store arms autosave as usual; its save may run beside
 * the version's, and storage's entry lock orders the two writes.
 */
export async function saveVersion(
  ctx: VersionContext,
  description: string,
): Promise<VersionSummary> {
  await ctx.autosave.flush();
  return ctx.autosave.storeWith((doc) => ctx.projects.saveVersion(doc, description));
}

/**
 * Whether two documents are the same design: equal in everything a document
 * carries apart from its ID and `meta` (the dates, and the app version that
 * saved it last: storage sets all three when it saves), whatever the order of
 * their keys, and with a key that is absent the same as one that is
 * undefined. Without `name`, the names may differ (a version restored from
 * the versions panel keeps the design's name). Load from disk uses it to see
 * whether the restored design is the file's (ADR-0065, amendment of
 * 2026-12-09), and a restore to see whether the newest version already holds
 * the design.
 */
export function sameDesign(
  a: ExtrudoDocument,
  b: ExtrudoDocument,
  { name = true }: { name?: boolean } = {},
): boolean {
  const design = ({ id: _id, meta: _meta, name: docName, ...rest }: ExtrudoDocument) =>
    canonical(name ? { ...rest, name: docName } : rest);
  return design(a) === design(b);
}

/** JSON with every object's keys sorted (`JSON.stringify` drops undefined values). */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0)))
      : v,
  );
}

export interface Restored {
  /** The version brought back. */
  restored: VersionSummary;
  /** The version that now keeps what was there before, unless the newest version already did. */
  kept?: VersionSummary;
}

/**
 * Puts `doc` back into the open design as one undo step, keeping what the
 * design holds now as a version first ("Before restoring …"), unless the
 * newest version already is that design (`sameDesign`: everything the
 * restore replaces; the name only when the restore takes it). `restoreVersion` is this with a
 * version's document in hand; the linked folder's "Load from disk" is it with
 * a file's (P4-09, ADR-0065 §3).
 */
async function restoreInto(
  ctx: VersionContext,
  doc: ExtrudoDocument,
  label: string,
  name = false,
): Promise<VersionSummary | undefined> {
  const id = ctx.store.getState().doc.id;
  const [newest] = await ctx.projects.versions(id);
  const current = ctx.store.getState().doc;
  const same =
    newest !== undefined &&
    sameDesign(await ctx.projects.loadVersion(id, newest.number), current, { name });
  const kept = same ? undefined : await saveVersion(ctx, `Before restoring ${label}`);
  ctx.store.getState().dispatch(restoreVersionCommand({ doc, ...(name && { name: true }) }));
  return kept;
}

/**
 * Brings version `number` back into the open design as one undo step
 * ("Restore version"). What the design held before is kept as a version
 * first ("Before restoring V2"), unless the newest version holds it already,
 * so restoring never loses work, even after the undo history is gone. The
 * caller ends an open sketch or dialog first: the step must not join a
 * transaction.
 */
export async function restoreVersion(ctx: VersionContext, number: number): Promise<Restored> {
  const id = ctx.store.getState().doc.id;
  const versions = await ctx.projects.versions(id);
  const restored = versions.find((v) => v.number === number);
  if (!restored) throw new Error(`There is no version ${number} of this design.`);
  const doc = await ctx.projects.loadVersion(id, number);
  const kept = await restoreInto(ctx, doc, versionLabel(restored));
  return { restored, ...(kept && { kept }) };
}

export interface DocumentRestored {
  /** What was brought back, as the dialog and the toasts name it ("V2", the file's name). */
  label: string;
  /** The version that now keeps what was there before, unless one already did. */
  kept?: VersionSummary;
}

/**
 * Brings a document from somewhere else into the open design as one undo
 * step, its name included: a linked folder's file ("Load from disk", P4-09,
 * which takes the file's version of the design; ADR-0065 amendment of
 * 2026-12-09) or anything else with a document in hand. What the design held
 * before, its name included, is kept as a version first, as `restoreVersion`
 * does, unless the newest version already holds it.
 */
export async function restoreDocument(
  ctx: VersionContext,
  doc: ExtrudoDocument,
  label: string,
): Promise<DocumentRestored> {
  const kept = await restoreInto(ctx, doc, label, true);
  return { label, ...(kept && { kept }) };
}

/**
 * Saves version `number` as a new design named "<name> V<n>" and returns
 * its ID; the open design is untouched.
 */
export async function openVersionCopy(ctx: VersionContext, number: number): Promise<DocumentId> {
  const current = ctx.store.getState().doc;
  const doc = await ctx.projects.loadVersion(current.id, number);
  const now = ctx.now?.() ?? new Date().toISOString();
  const copy: ExtrudoDocument = {
    ...doc,
    id: newId<DocumentId>(),
    name: `${current.name} ${versionLabel({ number })}`,
    meta: { ...doc.meta, created: now, modified: now },
  };
  await ctx.projects.save(copy);
  return copy.id;
}

/** How many versions "Delete older versions" keeps. */
export const PRUNE_KEEP = 10;

/** The versions beyond the newest `keep` (a newest-first list, as `ProjectStore.versions` gives). */
export function olderVersions(
  versions: readonly VersionSummary[],
  keep = PRUNE_KEEP,
): VersionSummary[] {
  return versions.slice(keep);
}

/** "V3", "V1 and V2", "V1–V5" (numbers in any order). */
export function versionsLabel(numbers: readonly number[]): string {
  const sorted = [...numbers].sort((a, b) => a - b);
  const [first] = sorted;
  const last = sorted[sorted.length - 1];
  if (first === undefined || last === undefined) return '';
  if (sorted.length === 1) return versionLabel({ number: first });
  if (sorted.length === 2)
    return `${versionLabel({ number: first })} and ${versionLabel({ number: last })}`;
  const runs = last - first + 1 === sorted.length;
  return runs
    ? `${versionLabel({ number: first })}–${versionLabel({ number: last })}`
    : `${sorted.length} versions`;
}

/** Deletes versions of the open design for good (not undoable: the dialog asks first). */
export function deleteVersions(ctx: VersionContext, numbers: readonly number[]): Promise<void> {
  return ctx.projects.deleteVersions(ctx.store.getState().doc.id, numbers);
}
