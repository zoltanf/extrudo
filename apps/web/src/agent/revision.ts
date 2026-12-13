/**
 * What changed in the app between two agent calls (ADR-0171 §4). Per document
 * store this keeps a counter that goes up with every change of the document and
 * the document as it was when the last tool call ended. The next call compares
 * the two by identity (the document is structurally shared, so an untouched
 * feature or parameter is the very same object) and, when they differ, tells the
 * agent what moved. Pure over the store: tested without tools or a host.
 */
import type { DocumentStore, ExtrudoDocument } from '@extrudo/core';

interface Tracker {
  revision: number;
  /** The document when the last call ended; undefined before the first call. */
  seen: ExtrudoDocument | undefined;
  /** The revision at that moment. */
  seenRevision: number;
}

const trackers = new WeakMap<DocumentStore, Tracker>();

function trackerOf(store: DocumentStore): Tracker {
  let tracker = trackers.get(store);
  if (!tracker) {
    const made: Tracker = { revision: 0, seen: undefined, seenRevision: 0 };
    tracker = made;
    trackers.set(store, made);
    // Held by the store only: it goes with the store.
    store.subscribe((state, previous) => {
      if (state.doc !== previous.doc) made.revision += 1;
    });
  }
  return tracker;
}

/** How many times the document has changed since this was first asked. */
export const revisionOf = (store: DocumentStore): number => trackerOf(store).revision;

interface Named {
  id: string;
  name: string;
}

/** What `noteChanges` says changed; a key is left out when nothing of its kind did. */
export interface ChangeNote {
  revision: { from: number; to: number };
  features?: { added?: Named[]; removed?: Named[]; changed?: Named[] };
  parameters?: { added?: string[]; removed?: string[]; changed?: string[] };
  /** Where the timeline marker was and is: an index, or 'end' (everything computed). */
  marker?: { from: number | 'end'; to: number | 'end' };
  /** The other top-level document keys whose value changed. */
  other?: string[];
}

function diff<T extends { id: string }, R>(
  before: readonly T[],
  after: readonly T[],
  label: (item: T) => R,
) {
  const old = new Map(before.map((item) => [item.id, item]));
  const now = new Map(after.map((item) => [item.id, item]));
  const added = after.filter((item) => !old.has(item.id)).map(label);
  const removed = before.filter((item) => !now.has(item.id)).map(label);
  const changed = after.filter((item) => old.has(item.id) && old.get(item.id) !== item).map(label);
  return {
    ...(added.length > 0 && { added }),
    ...(removed.length > 0 && { removed }),
    ...(changed.length > 0 && { changed }),
  };
}

/** The marker as the note says it: 'end' when nothing is rolled back (so adding a feature isn't a move). */
const markerOf = (doc: ExtrudoDocument): number | 'end' =>
  doc.timelineMarker === undefined || doc.timelineMarker === doc.features.length
    ? 'end'
    : doc.timelineMarker;

const HANDLED = new Set(['features', 'parameters', 'timelineMarker']);

/**
 * The note for the call that is about to run: undefined before the first call
 * (nothing was seen yet) and while the document is the one the last call left.
 */
export function noteChanges(store: DocumentStore): ChangeNote | undefined {
  const tracker = trackerOf(store);
  const before = tracker.seen;
  const now = store.getState().doc;
  if (!before || before === now) return undefined;
  const features = diff(before.features, now.features, ({ id, name }) => ({ id, name }));
  const parameters = diff(before.parameters, now.parameters, (p) => p.name);
  const marker = { from: markerOf(before), to: markerOf(now) };
  const keys = new Set([...Object.keys(before), ...Object.keys(now)]);
  const other = [...keys].filter(
    (key) =>
      !HANDLED.has(key) &&
      (before as unknown as Record<string, unknown>)[key] !==
        (now as unknown as Record<string, unknown>)[key],
  );
  return {
    revision: { from: tracker.seenRevision, to: tracker.revision },
    ...(Object.keys(features).length > 0 && { features }),
    ...(Object.keys(parameters).length > 0 && { parameters }),
    ...(marker.from !== marker.to && { marker }),
    ...(other.length > 0 && { other }),
  };
}

/** Marks the document as the agent has seen it: call when a tool call ends. */
export function markSeen(store: DocumentStore): void {
  const tracker = trackerOf(store);
  tracker.seen = store.getState().doc;
  tracker.seenRevision = tracker.revision;
}
