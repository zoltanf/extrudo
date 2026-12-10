import {
  createDocumentStore,
  createModelStore,
  createSessionStore,
  type DocumentStore,
  type ExtrudoDocument,
  type ModelStore,
} from '@extrudo/core';
import type { BodyMesh } from '@extrudo/kernel';
import type { ProjectId } from '@extrudo/storage';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { startLongTaskObserver } from '../debug/longTasks';
import { Button, LogoMark, useToasts } from '../design-system';
import { requestTutorial } from '../onboarding/state';
import type { Platform } from '../platform';
import { HOME_HREF, navigate, projectHref } from '../routes';
import type { FileActions } from '../shell/AppBar';
import { AppShell } from '../shell/AppShell';
import { useSoftwareNotice } from '../shell/useSoftwareNotice';
import { useUpdateNotice } from '../shell/useUpdateNotice';
import { useWhatsNew } from '../shell/useWhatsNew';
import { useDocumentFonts, useFontAttachments } from '../sketch/fonts';
import { createViewportStore, type ViewportStore } from '../viewport/store';
import { contextLosses } from '../viewport/webglSupport';
import {
  createBlankProject,
  createTutorialProject,
  describeError,
  exportProject,
  importF3dFile,
  importFcstdFile,
  importProject,
  isFcstd,
  NOTICE_LIFETIME_MS,
  saveProjectAs,
  takeOpenNotices,
} from './actions';
import {
  type Autosaver,
  automaticThumbnail,
  closeAutosaver,
  createAutosaver,
  modelSettled,
} from './autosave';
import { EditingNotice, noticeFocusAfterEdit, takeNoticeFocus } from './EditingNotice';
import { ALWAYS_EDITING, type EditingSeat, TAKE_OVER_REFUSED } from './editingTab';
import { storeThenHandOver } from './handOver';
import { beforeLeaving, pageWrites } from './leaving';
import { READ_ONLY_TEXT, readOnlyAutosaver, readOnlyPlatform } from './readOnly';
import { readProject, readToEdit } from './readToEdit';
import { useLinkedFolder } from './useLinkedFolder';
import { useModelCache } from './useModelCache';
import { useRecompute } from './useRecompute';

type Loaded =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | {
      kind: 'ready';
      doc: ExtrudoDocument;
      hasThumbnail: boolean;
      /** This page edits the design; false: another tab does, and it is read-only here (ADR-0170). */
      editing: boolean;
      /** This page just handed the design over: it lets the lock go once the editor has closed. */
      handedOver?: boolean;
      /** The design is a rescue copy that could not be stored: unsaved changes, saved on opening. */
      unsaved?: boolean;
      /**
       * After a take-over: the editing editor's store, whose document (read as
       * this page renders, after the edits made since it answered) is shown.
       */
      from?: DocumentStore;
      /** A new editor each time the role changes: the old one closes the way leaving the page does. */
      generation: number;
    };

let generations = 0;
/** A new editor's key part: every role change closes the old editor. */
const nextGeneration = () => ++generations;

/** `#/p/<id>`: loads a project and opens it in the shell, with autosave (P0-08). */
export function ProjectPage({ id, platform }: { id: string; platform: Platform }) {
  const [loaded, setLoaded] = useState<Loaded>({ kind: 'loading' });
  const [seat, setSeat] = useState<EditingSeat>();
  /** Whether the page that made `seat` is still there. */
  const live = useRef<() => boolean>(() => false);

  useEffect(() => {
    let cancelled = false;
    live.current = () => !cancelled;
    const projectId = id as ProjectId;
    // One editing tab per design (ADR-0170): the claim comes first, so a page
    // that is to be read-only never waits for, or reads, anything of its own.
    const seat = (platform.editingTabs ?? ALWAYS_EDITING).seat(projectId);
    setSeat(seat);
    setLoaded({ kind: 'loading' });
    (async () => {
      const editing = await seat.claim();
      if (cancelled) return;
      const read = editing
        ? await readToEdit(platform, projectId, () => !cancelled)
        : await readProject(platform, projectId);
      if (read && !cancelled) {
        setLoaded({ kind: 'ready', ...read, editing, generation: nextGeneration() });
      }
    })().catch((error: unknown) => {
      if (cancelled) return;
      // "Couldn't open this design" holds no lock: another tab may edit it.
      seat.close();
      setLoaded({ kind: 'error', message: describeError(error) });
    });
    return () => {
      cancelled = true;
      seat.close();
    };
  }, [id, platform]);

  /** The read-only page's open for editing on its way: asked once, however often. */
  const opening = useRef<Promise<void> | undefined>(undefined);
  /** This page holds the lock now ("Edit here", a take-over): it opens the design as stored. */
  const editNow = useCallback(() => {
    if (opening.current) return opening.current;
    const goesOn = live.current;
    const run = readToEdit(platform, id as ProjectId, goesOn)
      .then((read) => {
        if (read && goesOn())
          setLoaded({ kind: 'ready', ...read, editing: true, generation: nextGeneration() });
      })
      .finally(() => {
        opening.current = undefined;
      });
    opening.current = run;
    return run;
  }, [id, platform]);

  /**
   * A take-over: the editing editor (its document in `from`) closes as leaving
   * the page would, which stores its document; this page shows that same
   * design read-only from now on.
   */
  const handOver = useCallback((from: DocumentStore) => {
    setLoaded({
      kind: 'ready',
      doc: from.getState().doc,
      hasThumbnail: true,
      editing: false,
      handedOver: true,
      from,
      generation: nextGeneration(),
    });
  }, []);

  if (loaded.kind === 'loading' || !seat) {
    return <div className="h-full bg-bg" aria-busy="true" />;
  }
  if (loaded.kind === 'error') {
    return (
      <main className="grid h-full place-items-center bg-bg p-8 text-ink">
        <div className="flex max-w-96 flex-col items-center gap-4 text-center">
          <LogoMark size={40} title="Extrudo" />
          <h1 className="text-xl font-semibold">Couldn't open this design</h1>
          <p className="text-muted" role="alert">
            {loaded.message}
          </p>
          <Button variant="primary" onClick={() => navigate(HOME_HREF)}>
            All designs
          </Button>
        </div>
      </main>
    );
  }
  return (
    <ProjectEditor
      key={`${loaded.doc.id}:${loaded.generation}`}
      // Read in the render that closes the editing editor: what its close stores.
      doc={loaded.from?.getState().doc ?? loaded.doc}
      hasThumbnail={loaded.hasThumbnail}
      platform={platform}
      editing={loaded.editing}
      handedOver={loaded.handedOver ?? false}
      unsaved={loaded.unsaved ?? false}
      seat={seat}
      onEdit={editNow}
      onHandOver={handOver}
    />
  );
}

function ProjectEditor({
  doc,
  hasThumbnail,
  platform: fullPlatform,
  editing,
  handedOver,
  unsaved,
  seat,
  onEdit,
  onHandOver,
}: {
  doc: ExtrudoDocument;
  hasThumbnail: boolean;
  platform: Platform;
  /** False: read-only, another tab edits the design (ADR-0170). Fixed for the editor's life. */
  editing: boolean;
  /** This editor follows a take-over: the lock goes once the editing editor has closed. */
  handedOver: boolean;
  /** `doc` is a rescue copy that could not be stored: it is saved at once (or says why not). */
  unsaved: boolean;
  seat: EditingSeat;
  /** This page holds the lock now: open the stored design for editing. */
  onEdit(): Promise<void>;
  /** A take-over: show the document of `from` read-only. */
  onHandOver(from: DocumentStore): void;
}) {
  // A read-only page writes nothing of the design, whatever asks (ADR-0170):
  // its platform's project store refuses, and it has no rescue copies or linked folder.
  const platform = useMemo(
    () => (editing ? fullPlatform : readOnlyPlatform(fullPlatform, doc.id)),
    [editing, fullPlatform, doc.id],
  );
  // Read-only: the document never changes, whatever asks (ADR-0170).
  const store = useMemo(() => createDocumentStore(doc, { readOnly: !editing }), [doc, editing]);
  const session = useMemo(() => createSessionStore(), []);
  const model = useMemo(() => createModelStore<BodyMesh>(), []);
  // A font the user added to this design comes from its attachment (P4-03b,
  // ADR-0061 §3). Set before the recomputer, which sends fonts to the worker.
  useFontAttachments(doc.id, store, platform.projects);
  const recomputer = useRecompute(store, model);
  const pendingBodies = useModelCache(doc.id, model, platform);
  // Sketch text draws with the fonts the document uses (P4-03, ADR-0058 §4).
  useDocumentFonts(store);
  const viewport = useMemo(
    () => createViewportStore({ preferences: platform.preferences }),
    [platform],
  );
  // The long-task counter feeds the status bar in development builds only
  // (P6-13, ADR-0100 §2): reset when the project opens, observed while it is
  // open. In a production build the branch is dead code and the module is
  // tree-shaken away.
  useEffect(() => {
    viewport.getState().resetLongTasks();
    return import.meta.env.DEV ? startLongTaskObserver(viewport) : undefined;
  }, [viewport]);
  const autosave = useAutosave(store, viewport, model, platform, editing, unsaved);
  const { toasts, push, dismiss, keep, notifications } = useToasts();
  useUpdateNotice(push, platform);
  // "Updated to Extrudo X.Y.Z." once per update (ADR-0133).
  useWhatsNew(push, platform);
  useSoftwareNotice(push, platform);
  // The linked folder (P4-09, ADR-0065 §3): a file on disk this project is
  // written back to, and the command that links one for the first time.
  const linked = useLinkedFolder({
    id: doc.id,
    store,
    autosave,
    platform,
    notify: push,
  });
  const linkNow = linked.linkNow;
  const adopt = linked.adopt;
  useFirstThumbnail(doc.id, hasThumbnail || !editing, viewport, platform);
  useEditingRole({ seat, editing, handedOver, autosave, store, onHandOver, onEdit, notify: push });
  // Edited from the read-only notice's button, which went away with the notice: focus goes
  // to the design's name, now a button that renames it.
  useEffect(() => {
    if (!editing || !autosave || !takeNoticeFocus()) return;
    document.querySelector<HTMLElement>('[data-title-group] button')?.focus();
  }, [editing, autosave]);
  // What opening needed to leave out (a file from a newer Extrudo, P3-13): long, so it stays a while.
  useEffect(() => {
    for (const notice of takeOpenNotices(doc.id))
      push('info', notice, { lifetime: NOTICE_LIFETIME_MS });
  }, [doc.id, push]);

  const file = useMemo<FileActions>(
    () => ({
      home: () => navigate(HOME_HREF),
      newDesign: () => {
        createBlankProject(platform)
          .then((id) => navigate(projectHref(id)))
          .catch((error: unknown) => push('error', describeError(error)));
      },
      // The tutorial builds a box from nothing: a design with something in it gets a new one.
      startTutorial: () => {
        createTutorialProject(platform)
          .then((id) => {
            requestTutorial(id);
            navigate(projectHref(id));
          })
          .catch((error: unknown) => push('error', describeError(error)));
      },
      exportFile: () => {
        (async () => {
          await autosave?.flush();
          const name = await exportProject(platform, doc.id, store.getState().doc.name);
          push('success', `Exported ${name}.`);
        })().catch((error: unknown) => push('error', describeError(error)));
      },
      importFile: () => {
        importProject(platform)
          .then((summary) => summary && navigate(projectHref(summary.id)))
          .catch((error: unknown) => push('error', `Import failed: ${describeError(error)}`));
      },
      // A FreeCAD file picked in Import Model opens as a new design too (ADR-0144 decision 9).
      importF3d: (picked) => {
        (isFcstd(picked.name) ? importFcstdFile : importF3dFile)(platform, picked)
          .then((id) => id && navigate(projectHref(id)))
          .catch((error: unknown) => push('error', `Import failed: ${describeError(error)}`));
      },
      // Desktop only (ADR-0075, 2026-10-09): the Home tab's Open File tile.
      ...(platform.desktop && { openFile: () => platform.desktop?.openFile() }),
      // Desktop only (P6-01 slice 2): "Save As…" to a path the user picks, then
      // link the design to that file, the way a linked folder does (ADR-0065 §3).
      ...(platform.files.saveAs && {
        saveAs: () => {
          saveProjectAs(platform, doc.id, {
            autosave,
            name: () => store.getState().doc.name,
            adopt,
          })
            .then((chosen) => {
              // `undefined`: the dialog was cancelled. A name, even an empty one, is said.
              if (chosen !== undefined) push('success', `Saved ${chosen}.`);
            })
            .catch((error: unknown) => push('error', describeError(error)));
        },
      }),
      // Only where a folder is linked and this project isn't linked yet (P4-09).
      ...(linkNow && { saveToLinkedFolder: linkNow }),
    }),
    [platform, autosave, doc.id, store, push, linkNow, adopt],
  );

  // A read-only tab's notice and its two ways to edit here (ADR-0170): once
  // either makes this page the editing one, `useEditingRole` opens the design.
  const refused = useRef<number[]>([]);
  const takeOver = useCallback(() => {
    seat
      .takeOver()
      .then((result) => {
        if (result === 'granted') return;
        // No change of role: nothing to move focus to afterwards.
        takeNoticeFocus();
        if (result !== 'none') refused.current.push(push('info', TAKE_OVER_REFUSED[result]));
      })
      .catch((error: unknown) => {
        takeNoticeFocus();
        push('error', describeError(error));
      });
  }, [seat, push]);
  const editHere = useCallback(() => {
    seat.editHere();
  }, [seat]);
  // A refused take-over's answer can still come, late (ADR-0170 rule 8): once this tab edits
  // after all, the refusal is wrong, and focus goes to the design's name as after any grant.
  useEffect(() => {
    if (editing) return;
    return seat.subscribe((now, before) => {
      if (now.role !== 'editing' || before.role === 'editing') return;
      if (refused.current.length === 0) return;
      for (const toast of refused.current.splice(0)) dismiss(toast);
      noticeFocusAfterEdit();
    });
  }, [seat, editing, dismiss]);

  if (!autosave) return null;
  return (
    <AppShell
      readOnly={editing ? undefined : READ_ONLY_TEXT}
      viewNotice={
        editing ? undefined : (
          <EditingNotice seat={seat} onTakeOver={takeOver} onEditHere={editHere} />
        )
      }
      store={store}
      session={session}
      model={model}
      viewport={viewport}
      autosave={autosave}
      file={file}
      platform={platform}
      notify={push}
      toasts={{ toasts, onDismiss: dismiss, onKeep: keep, history: notifications }}
      kernel={recomputer}
      pendingBodies={pendingBodies}
    />
  );
}

/**
 * One autosaver per open project, created in an effect so React's strict
 * mode (mount, unmount, mount) gets a fresh one. Leaving the page or hiding
 * the tab saves at once; since a closing page may stop that save half-way,
 * unsaved changes also go into a rescue copy first, which the next start
 * recovers (`platform.rescue`). A save that leaves nothing unsaved clears it.
 */
function useAutosave(
  store: DocumentStore,
  viewport: ViewportStore,
  model: ModelStore<BodyMesh>,
  platform: Platform,
  editing: boolean,
  unsaved: boolean,
) {
  const [autosave, setAutosave] = useState<Autosaver>();
  useEffect(() => {
    // A read-only page saves nothing (ADR-0170): its autosaver only says "saved".
    if (!editing) {
      setAutosave(readOnlyAutosaver());
      return;
    }
    // A pointer button held anywhere (a drag, an orbit): the thumbnail waits (ADR-0102 §1).
    let buttons = 0;
    const onPointer = (e: PointerEvent) => {
      buttons = e.buttons;
    };
    for (const type of ['pointerdown', 'pointerup', 'pointercancel'] as const) {
      window.addEventListener(type, onPointer, true);
    }
    const autosaver = createAutosaver({
      store,
      projects: platform.projects,
      thumbnail: () => automaticThumbnail(viewport.getState().snapshot, contextLosses()),
      thumbnailKey: () => {
        const { view, projection, visualStyle } = viewport.getState();
        return [store.getState().doc, view, projection, visualStyle];
      },
      thumbnailReady: () => buttons === 0 && modelSettled(model.getState()),
    });
    setAutosave(autosaver);
    /** Puts the copy if anything is unsaved; false when it could not (storage full). */
    const rescue = () =>
      autosaver.getState().status === 'saved' || platform.rescue.put(store.getState().doc);
    // Not unsubscribed: the last save after closing clears the copy too.
    autosaver.subscribe((s) => {
      if (s.status === 'saved') platform.rescue.clear(store.getState().doc.id);
    });
    const flush = () => {
      // A page that let go on its way into the back/forward cache put its copy then, and writes nothing more.
      if (!pageWrites()) return;
      rescue();
      void autosaver.flush();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', flush);
    const stopRescue = beforeLeaving(rescue);
    // A rescue copy that could not be stored on opening: saved now, or the status says why
    // not, as for any failed save; the copy stays until a save succeeds.
    if (unsaved) void autosaver.store().catch(() => {});
    return () => {
      for (const type of ['pointerdown', 'pointerup', 'pointercancel'] as const) {
        window.removeEventListener(type, onPointer, true);
      }
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', flush);
      stopRescue();
      rescue();
      closeAutosaver(autosaver);
    };
  }, [store, viewport, model, platform, editing, unsaved]);
  return autosave;
}

/**
 * The page's part in the design's editing (ADR-0170). Editing: "Edit here
 * instead" in another tab asks this page to hand over (`storeThenHandOver`:
 * it does once it has checked saving works, and then turns read-only, which
 * closes the editor the way leaving the page closes it: an open feature
 * dialog ends unapplied, an open sketch stays as drawn so far, and the last
 * save and linked write store the rest). Read-only after a take-over: the lock
 * goes once that close has ended. Read-only: once the seat says this page
 * edits ("Edit here", a take-over granted, also late), the stored design is
 * read and edited; if that fails, back to "The other tab was closed." with
 * the reason.
 */
function useEditingRole({
  seat,
  editing,
  handedOver,
  autosave,
  store,
  onHandOver,
  onEdit,
  notify,
}: {
  seat: EditingSeat;
  editing: boolean;
  handedOver: boolean;
  autosave: Autosaver | undefined;
  store: DocumentStore;
  onHandOver(from: DocumentStore): void;
  onEdit(): Promise<void>;
  notify(kind: 'error', message: string): void;
}) {
  useEffect(() => {
    if (!editing || !autosave) return;
    return seat.onTakeOver(storeThenHandOver({ autosave, store, onHandOver }));
  }, [seat, editing, autosave, store, onHandOver]);
  // After the commit that closed the editing editor: its cleanups have
  // registered their saves and linked work, which the lock now waits for.
  // Before the effect below, which must see the role this sets.
  useEffect(() => {
    if (handedOver) seat.handOver();
  }, [seat, handedOver]);
  useEffect(() => {
    if (editing) return;
    const edit = () => {
      onEdit().catch((error: unknown) => {
        takeNoticeFocus();
        seat.back();
        notify('error', describeError(error));
      });
    };
    if (seat.getState().role === 'editing') edit();
    return seat.subscribe((now, before) => {
      if (now.role === 'editing' && before.role !== 'editing') edit();
    });
  }, [seat, editing, onEdit, notify]);
}

/** A project without a thumbnail (a new one) gets one once the viewport has drawn. */
function useFirstThumbnail(
  id: ProjectId,
  hasThumbnail: boolean,
  viewport: ViewportStore,
  platform: Platform,
) {
  useEffect(() => {
    if (hasThumbnail) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const take = (snapshot: (() => Promise<Blob | null>) | undefined) => {
      if (!snapshot || timer) return;
      // Let the first frames settle (fonts, the home-view fit).
      timer = setTimeout(async () => {
        const png = await automaticThumbnail(viewport.getState().snapshot, contextLosses()).catch(
          () => null,
        );
        if (png) await platform.projects.setThumbnail(id, png).catch(() => {});
      }, 500);
    };
    take(viewport.getState().snapshot);
    const unsubscribe = viewport.subscribe((s) => take(s.snapshot));
    return () => {
      unsubscribe();
      clearTimeout(timer);
    };
  }, [id, hasThumbnail, viewport, platform]);
}
