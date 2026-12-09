import {
  type AnnotationId,
  addAnnotation,
  addComponent,
  addConfiguration,
  addParameter,
  addSheet,
  type Command,
  type ComponentId,
  type ConfigurationId,
  createDocument,
  createDocumentStore,
  type ParameterId,
  renameDocument,
  type SheetId,
} from '@extrudo/core';
import { memoryProjectStore } from '@extrudo/storage';
import { describe, expect, it } from 'vitest';
import {
  deleteVersions,
  olderVersions,
  openVersionCopy,
  restoreDocument,
  restoreVersion,
  sameDesign,
  saveVersion,
  type VersionContext,
  versionsLabel,
} from './versions';

async function setup() {
  const doc = createDocument({ name: 'Bracket', now: '2026-09-01T00:00:00.000Z' });
  const projects = memoryProjectStore();
  await projects.save(doc);
  const store = createDocumentStore(doc);
  let flushed = 0;
  const ctx: VersionContext = {
    store,
    projects,
    autosave: {
      flush: async () => {
        flushed++;
      },
      getState: () => ({ status: 'saved', error: undefined, savedAt: undefined }),
      storeWith: (save) => save(store.getState().doc),
    },
    now: () => '2026-09-29T08:00:00.000Z',
  };
  const addWall = (name: string) =>
    store.getState().dispatch(
      addParameter({
        parameter: {
          id: crypto.randomUUID() as ParameterId,
          name,
          expression: '2 mm',
          unit: 'length',
        },
      }),
    );
  const names = () => store.getState().doc.parameters.map((p) => p.name);
  return { ctx, store, projects, addWall, names, flushed: () => flushed };
}

describe('versions', () => {
  it('saves the design as it is now, after autosave has caught up', async () => {
    const { ctx, projects, addWall, flushed } = await setup();
    addWall('wall');
    const v1 = await saveVersion(ctx, 'with a wall');
    expect(flushed()).toBe(1);
    expect(v1).toMatchObject({ number: 1, description: 'with a wall', name: 'Bracket' });
    const id = ctx.store.getState().doc.id;
    expect((await projects.loadVersion(id, 1)).parameters.map((p) => p.name)).toEqual(['wall']);
    expect((await projects.load(id)).parameters).toHaveLength(1);
  });

  it('restores a version as one undo step, keeping what was there as a version first', async () => {
    const { ctx, store, projects, addWall, names } = await setup();
    const id = store.getState().doc.id;
    addWall('a');
    await saveVersion(ctx, 'one');
    addWall('b');
    addWall('c');
    expect(names()).toEqual(['a', 'b', 'c']);

    const { restored, kept } = await restoreVersion(ctx, 1);
    expect(restored.number).toBe(1);
    expect(kept).toMatchObject({ number: 2, description: 'Before restoring V1' });
    expect(names()).toEqual(['a']);
    expect(store.getState().undoLabel).toBe('Restore version');
    expect(store.getState().doc.name).toBe('Bracket');
    expect((await projects.loadVersion(id, 2)).parameters.map((p) => p.name)).toEqual([
      'a',
      'b',
      'c',
    ]);
    store.getState().undo();
    expect(names()).toEqual(['a', 'b', 'c']);
  });

  it("doesn't keep another version when the newest one holds the design already", async () => {
    const { ctx, projects, addWall, names } = await setup();
    addWall('a');
    await saveVersion(ctx, 'one');
    addWall('b');
    await saveVersion(ctx, 'two');
    const { kept } = await restoreVersion(ctx, 1);
    expect(kept).toBeUndefined();
    expect(names()).toEqual(['a']);
    expect(await projects.versions(ctx.store.getState().doc.id)).toHaveLength(2);
    await expect(restoreVersion(ctx, 9)).rejects.toThrow('no version 9');
  });

  it("keeps what main does: a version restored from the versions panel keeps the design's name", async () => {
    const { ctx, store, addWall } = await setup();
    addWall('a');
    await saveVersion(ctx, 'one');
    store.getState().dispatch(renameDocument({ name: 'Plate' }));
    await restoreVersion(ctx, 1);
    expect(store.getState().doc.name).toBe('Plate');
  });

  it('a document restored from elsewhere (Load from disk) brings its name in the same undo step; the version kept first has the old name', async () => {
    const { ctx, store, projects, addWall, names } = await setup();
    const id = store.getState().doc.id;
    addWall('mine');
    const theirs = { ...createDocument({ name: 'Theirs' }), parameters: [] };
    const { kept } = await restoreDocument(ctx, theirs, 'Bracket.extrudo');
    expect(store.getState().doc.name).toBe('Theirs');
    expect(store.getState().doc.id).toBe(id);
    expect(names()).toEqual([]);
    expect(kept).toMatchObject({
      description: 'Before restoring Bracket.extrudo',
      name: 'Bracket',
    });
    const version = await projects.loadVersion(id, kept?.number ?? 0);
    expect(version.name).toBe('Bracket');
    expect(version.parameters.map((p) => p.name)).toEqual(['mine']);
    store.getState().undo();
    expect(store.getState().doc.name).toBe('Bracket');
    expect(names()).toEqual(['mine']);
  });

  it('a document restored from elsewhere keeps a version when only the name differs from the newest one', async () => {
    const { ctx, store, projects } = await setup();
    const id = store.getState().doc.id;
    await saveVersion(ctx, 'one');
    store.getState().dispatch(renameDocument({ name: 'Plate' }));
    const { kept } = await restoreDocument(
      ctx,
      createDocument({ name: 'Theirs' }),
      'Plate.extrudo',
    );
    expect(kept).toMatchObject({ number: 2, name: 'Plate' });
    expect((await projects.loadVersion(id, 2)).name).toBe('Plate');
  });

  /** Changes a version's six-field check missed: everything else the restore replaces. */
  const elsewhere: [string, () => Command][] = [
    [
      'a drawing sheet',
      () =>
        addSheet({
          sheet: {
            id: 's1' as SheetId,
            name: 'Sheet 1',
            size: 'A3',
            orientation: 'landscape',
            scale: [1, 2],
            projection: 'first',
            decimals: 1,
            views: [],
            items: [],
          },
        }),
    ],
    [
      'an annotation',
      () =>
        addAnnotation({
          id: 'n1' as AnnotationId,
          text: 'M4',
          anchor: { kind: 'free', at: [0, 0, 0] },
        }),
    ],
    ['a component', () => addComponent({ id: 'c1' as ComponentId, name: 'Lid' })],
    [
      'a configuration',
      () =>
        addConfiguration({
          configuration: { id: 'k1' as ConfigurationId, name: 'Big', values: {} },
        }),
    ],
  ];

  it.each(elsewhere)(
    'keeps a version before a restore from the versions panel when only %s was added',
    async (_kind, change) => {
      const { ctx, store, projects } = await setup();
      const id = store.getState().doc.id;
      await saveVersion(ctx, 'one');
      store.getState().dispatch(change());
      const added = store.getState().doc;
      const { kept } = await restoreVersion(ctx, 1);
      expect(kept).toMatchObject({ number: 2, description: 'Before restoring V1' });
      expect(sameDesign(await projects.loadVersion(id, 2), added)).toBe(true);
    },
  );

  it.each(elsewhere)(
    'keeps a version before Load from disk when only %s was added',
    async (_kind, change) => {
      const { ctx, store, projects } = await setup();
      const id = store.getState().doc.id;
      await saveVersion(ctx, 'one');
      store.getState().dispatch(change());
      const added = store.getState().doc;
      const { kept } = await restoreDocument(
        ctx,
        createDocument({ name: 'Theirs' }),
        'Bracket.extrudo',
      );
      expect(kept).toMatchObject({ number: 2, description: 'Before restoring Bracket.extrudo' });
      expect(sameDesign(await projects.loadVersion(id, 2), added)).toBe(true);
    },
  );

  it('keeps what main does: no version is kept before Load from disk when the newest one holds the design, its name included', async () => {
    const { ctx, store, projects, addWall } = await setup();
    const [, sheet] = elsewhere[0] ?? [];
    expect(sheet).toBeDefined();
    if (sheet) store.getState().dispatch(sheet());
    addWall('a');
    await saveVersion(ctx, 'one');
    const { kept } = await restoreDocument(
      ctx,
      createDocument({ name: 'Theirs' }),
      'Bracket.extrudo',
    );
    expect(kept).toBeUndefined();
    expect(await projects.versions(store.getState().doc.id)).toHaveLength(1);
  });

  it('opens a version as a new design and leaves this one alone', async () => {
    const { ctx, store, projects, addWall, names } = await setup();
    addWall('a');
    await saveVersion(ctx, 'one');
    addWall('b');
    const copy = await openVersionCopy(ctx, 1);
    expect(copy).not.toBe(store.getState().doc.id);
    const doc = await projects.load(copy);
    expect(doc.name).toBe('Bracket V1');
    expect(doc.parameters.map((p) => p.name)).toEqual(['a']);
    expect(doc.meta.created).toBe('2026-09-29T08:00:00.000Z');
    expect(names()).toEqual(['a', 'b']);
  });

  it('deletes versions, and names them for the confirmation (P3-13)', async () => {
    const { ctx, projects } = await setup();
    for (const note of ['a', 'b', 'c']) await saveVersion(ctx, note);
    const id = ctx.store.getState().doc.id;
    await deleteVersions(ctx, [1, 3]);
    expect((await projects.versions(id)).map((v) => v.number)).toEqual([2]);
    expect(versionsLabel([3])).toBe('V3');
    expect(versionsLabel([4, 2])).toBe('V2 and V4');
    expect(versionsLabel([3, 1, 2])).toBe('V1–V3');
    expect(versionsLabel([1, 5, 9])).toBe('3 versions');
    const list = await projects.versions(id);
    expect(olderVersions(list, 1)).toEqual([]);
    expect(olderVersions([...list, ...list], 1)).toHaveLength(1);
  });
});
