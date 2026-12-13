import { Design } from '@extrudo/api';
import {
  createDocumentStore,
  type Feature,
  insertFeature,
  moveTimelineMarker,
  removeFeature,
  renameFeature,
} from '@extrudo/core';
import { describe, expect, it } from 'vitest';
import { markSeen, noteChanges, revisionOf } from './revision';

function setup() {
  const d = Design.create({ name: 'R' });
  d.parameter('w', '10 mm');
  d.parameter('h', '5 mm');
  d.parameter('spare', '1 mm');
  d.box({ length: 'w', width: 'w', height: 'h' });
  d.box({ length: 'w', width: 'w', height: 'h', operation: 'join' });
  return createDocumentStore(d.toJSON());
}

describe('the revision and the change note (ADR-0171 §4)', () => {
  it('counts every change of the document', () => {
    const store = setup();
    expect(revisionOf(store)).toBe(0);
    const [first] = store.getState().doc.features;
    store.getState().dispatch(renameFeature({ id: first?.id as never, name: 'A' }));
    store.getState().dispatch(renameFeature({ id: first?.id as never, name: 'B' }));
    expect(revisionOf(store)).toBe(2);
  });

  it('says nothing before the first call or while nothing changed', () => {
    const store = setup();
    expect(noteChanges(store)).toBeUndefined();
    markSeen(store);
    expect(noteChanges(store)).toBeUndefined();
  });

  it('lists features added, removed and changed, parameters, the marker and other keys', () => {
    const store = setup();
    revisionOf(store);
    markSeen(store);
    const [first, second] = store.getState().doc.features;
    const { dispatch } = store.getState();
    dispatch(renameFeature({ id: first?.id as never, name: 'Base' }));
    dispatch(removeFeature({ id: second?.id as never }));
    expect(noteChanges(store)).toEqual({
      revision: { from: 0, to: 2 },
      features: {
        removed: [{ id: second?.id, name: second?.name }],
        changed: [{ id: first?.id, name: 'Base' }],
      },
    });
    markSeen(store);
    expect(noteChanges(store)).toBeUndefined();
    dispatch(moveTimelineMarker({ index: 0 }));
    expect(noteChanges(store)).toEqual({
      revision: { from: 2, to: 3 },
      marker: { from: 'end', to: 0 },
    });
  });

  it('reads the marker at the end as "end": adding a feature is not a move', () => {
    const store = setup();
    revisionOf(store);
    markSeen(store);
    const last = store.getState().doc.features.at(-1);
    store.getState().dispatch(
      insertFeature({
        feature: { ...(last as Feature), id: 'f9' as never, name: 'Extra' },
      }),
    );
    const note = noteChanges(store);
    expect(note?.features?.added).toEqual([{ id: 'f9', name: 'Extra' }]);
    expect(note).not.toHaveProperty('marker');
  });

  it('says the marker rolled back from the end, and back to it', () => {
    const store = setup();
    revisionOf(store);
    markSeen(store);
    const { dispatch } = store.getState();
    dispatch(
      insertFeature({
        feature: {
          ...(store.getState().doc.features.at(-1) as Feature),
          id: 'f8' as never,
          name: 'Extra',
        },
      }),
    );
    markSeen(store);
    dispatch(moveTimelineMarker({ index: 2 }));
    expect(noteChanges(store)?.marker).toEqual({ from: 'end', to: 2 });
    markSeen(store);
    dispatch(moveTimelineMarker({ index: 3 }));
    expect(noteChanges(store)?.marker).toEqual({ from: 2, to: 'end' });
  });

  it('lists parameters added, removed and changed by name, and the other keys', async () => {
    const { addParameter, removeParameter, updateParameter, renameDocument } = await import(
      '@extrudo/core'
    );
    const store = setup();
    revisionOf(store);
    markSeen(store);
    const [w, , spare] = store.getState().doc.parameters;
    const { dispatch } = store.getState();
    dispatch(updateParameter({ id: w?.id as never, changes: { expression: '12 mm' } }));
    dispatch(removeParameter({ id: spare?.id as never }));
    dispatch(
      addParameter({
        parameter: { id: 'pz' as never, name: 'z', expression: '1 mm', unit: 'length' },
      }),
    );
    dispatch(renameDocument({ name: 'Renamed' }));
    expect(noteChanges(store)).toEqual({
      revision: { from: 0, to: 4 },
      parameters: { added: ['z'], removed: ['spare'], changed: ['w'] },
      other: ['name'],
    });
  });
});
