import {
  createDocumentStore,
  createModelStore,
  createSessionStore,
  type DocumentStore,
  type ExtrudoDocument,
  FILE_EXTENSION,
  type ModelStore,
} from '@extrudo/core';
import type { BodyMesh } from '@extrudo/kernel';
import { type ProjectId, sha256HexAsync } from '@extrudo/storage';
import { useEffect, useMemo, useState } from 'react';
import { startLongTaskObserver } from '../debug/longTasks';
import { Button, LogoMark, useToasts } from '../design-system';
import { requestTutorial } from '../onboarding/state';
import { type Platform, safeFileName } from '../platform';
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
  loadProject,
  takeOpenNotices,
} from './actions';
import {
  type Autosaver,
  automaticThumbnail,
  closeAutosaver,
  createAutosaver,
  modelSettled,
} from './autosave';
import { settledForOpen } from './linkedClosing';
import { useLinkedFolder } from './useLinkedFolder';
import { useModelCache } from './useModelCache';
import { useRecompute } from './useRecompute';

/** How long a notice about the opened file stays (it is long, and it is in the history after). */
const NOTICE_LIFETIME_MS = 20_000;

type Loaded =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; doc: ExtrudoDocument; hasThumbnail: boolean };

/** `#/p/<id>`: loads a project and opens it in the shell, with autosave (P0-08). */
export function ProjectPage({ id, platform }: { id: string; platform: Platform }) {
  const [loaded, setLoaded] = useState<Loaded>({ kind: 'loading' });

  useEffect(() => {
    let cancelled = false;
    setLoaded({ kind: 'loading' });
    (async () => {
      const projectId = id as ProjectId;
      // A project that was just closed may still be saving, and writing its
      // linked file (ADR-0065, amendment of 2026-12-09: opened again). A page
      // that went away meanwhile overtakes nothing.
      await settledForOpen(projectId, () => !cancelled);
      const [doc, summary] = await Promise.all([
        loadProject(platform, projectId),
        platform.projects.get(projectId),
      ]);
      if (!cancelled) setLoaded({ kind: 'ready', doc, hasThumbnail: !!summary?.hasThumbnail });
    })().catch((error: unknown) => {
      if (!cancelled) setLoaded({ kind: 'error', message: describeError(error) });
    });
    return () => {
      cancelled = true;
    };
  }, [id, platform]);

  if (loaded.kind === 'loading') {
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
      key={loaded.doc.id}
      doc={loaded.doc}
      hasThumbnail={loaded.hasThumbnail}
      platform={platform}
    />
  );
}

function ProjectEditor({
  doc,
  hasThumbnail,
  platform,
}: {
  doc: ExtrudoDocument;
  hasThumbnail: boolean;
  platform: Platform;
}) {
  const store = useMemo(() => createDocumentStore(doc), [doc]);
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
  const autosave = useAutosave(store, viewport, model, platform);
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
  useFirstThumbnail(doc.id, hasThumbnail, viewport, platform);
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
          const saveAs = platform.files.saveAs;
          if (!saveAs) return;
          (async () => {
            await autosave?.flush();
            const fileName = safeFileName(store.getState().doc.name, FILE_EXTENSION);
            const bytes = await platform.projects.exportFile(doc.id);
            const result = await saveAs(bytes, fileName);
            if (!result) return;
            const link = {
              file: result.path,
              modified: result.modified,
              sha256: await sha256HexAsync(new Uint8Array(await bytes.arrayBuffer())),
              external: true as const,
            };
            // Through the open project where there is one, or the file isn't
            // written back until the design is opened again (issue #155).
            await (adopt ? adopt(link) : platform.projects.link(doc.id, link));
            const chosen = result.path.split(/[\\/]/).pop() ?? fileName;
            push('success', `Saved ${chosen}.`);
          })().catch((error: unknown) => push('error', describeError(error)));
        },
      }),
      // Only where a folder is linked and this project isn't linked yet (P4-09).
      ...(linkNow && { saveToLinkedFolder: linkNow }),
    }),
    [platform, autosave, doc.id, store, push, linkNow, adopt],
  );

  if (!autosave) return null;
  return (
    <AppShell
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
) {
  const [autosave, setAutosave] = useState<Autosaver>();
  useEffect(() => {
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
    const rescue = () => {
      if (autosaver.getState().status !== 'saved') platform.rescue.put(store.getState().doc);
    };
    // Not unsubscribed: the last save after closing clears the copy too.
    autosaver.subscribe((s) => {
      if (s.status === 'saved') platform.rescue.clear(store.getState().doc.id);
    });
    const flush = () => {
      rescue();
      void autosaver.flush();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', flush);
    return () => {
      for (const type of ['pointerdown', 'pointerup', 'pointercancel'] as const) {
        window.removeEventListener(type, onPointer, true);
      }
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', flush);
      rescue();
      closeAutosaver(autosaver);
    };
  }, [store, viewport, model, platform]);
  return autosave;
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
