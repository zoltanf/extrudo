/**
 * The linked folder as an open project sees it (P4-09, ADR-0065 §3): one
 * `LinkedProject` per open design, kept beside the project page rather than
 * the shell, because it owns autosave. Where the browser has no folder to link
 * (`platform.folders`), nothing here exists and the app behaves as it did.
 */
import type { DocumentStore, ExtrudoDocument } from '@extrudo/core';
import type { LinkedFile, ProjectId } from '@extrudo/storage';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ToastOptions } from '../design-system';
import type { Platform } from '../platform';
import type { Autosaver } from './autosave';
import { createLinkedProject, type LinkedProject } from './linkedFolder';
import { restoreDocument } from './versions';

export interface LinkedFolderProps {
  id: ProjectId;
  store: DocumentStore;
  autosave?: Autosaver;
  platform: Platform;
  notify(tone: 'info' | 'success' | 'error', text: string, options?: ToastOptions): void;
}

export interface LinkedFolderHandle {
  /**
   * Writes the file for the first time and links the project to it. Absent
   * while no folder is linked, while the link isn't known yet, and once the
   * project is linked: the command is offered only when it can run (ADR-0065
   * §3).
   */
  linkNow?: () => void;
  /**
   * Links the open project to a file Save As… wrote, so it is written back
   * from the next autosave on; `exported` is the document the file was built
   * from (`LinkedProject.adopt`). Absent where there is no linked project.
   */
  adopt?: (link: LinkedFile, exported: ExtrudoDocument | undefined) => Promise<void>;
}

export function useLinkedFolder(props: LinkedFolderProps): LinkedFolderHandle {
  const { store, autosave, platform, notify } = props;
  const folders = platform.folders;
  /** A folder is linked, and this project is not linked to a file in it. */
  const [canLink, setCanLink] = useState(false);

  const project = useMemo<LinkedProject | undefined>(
    () =>
      folders && autosave
        ? createLinkedProject({
            folders,
            externalFiles: platform.externalFiles,
            projects: platform.projects,
            store,
            autosave,
            notify,
            restore: async (doc, label) => {
              await restoreDocument({ store, autosave, projects: platform.projects }, doc, label);
            },
          })
        : undefined,
    [folders, platform, store, autosave, notify],
  );

  // The link is in the project index, not the document (ADR-0065 §3), so it is
  // read once the project is open; the design itself says nothing about it.
  // The linked project's own read: it waits for the linked work of this
  // design's closed pages, so a Save to Linked Folder of a closed page that
  // is still writing is not offered again here (amendment of 2026-12-09:
  // opened again).
  useEffect(() => {
    if (!folders || !project) return;
    let cancelled = false;
    (async () => {
      const [folder, linked] = await Promise.all([folders.current(), project.known()]);
      if (cancelled) return;
      setCanLink(!!folder && !linked);
    })().catch(() => {
      if (!cancelled) setCanLink(false);
    });
    return () => {
      cancelled = true;
    };
  }, [folders, project]);

  // A last write when the project closes (ADR-0065 §3): the design may have
  // moved since the last autosave, or the trailing write may still be waiting.
  // And a check when it opens: the file may have changed since (issue #155).
  // The close here is final: this relies on the autosaver, and with it the
  // project, existing only after the page's first mount (`useAutosave` makes
  // it in an effect), so StrictMode's extra cleanup on that mount has no project to close.
  useEffect(() => {
    if (!project || !autosave) return;
    void project.opened();
    const unsubscribe = autosave.subscribe((state, previous) => {
      if (state.status === 'saved' && previous.status !== 'saved') void project.afterSave();
    });
    return () => {
      unsubscribe();
      void project.close();
    };
  }, [project, autosave]);

  // A Save As… link (issue #155): the project now has a file, so the folder's
  // "Save to Linked Folder" is no longer offered either.
  const adopt = useCallback(
    async (link: LinkedFile, exported: ExtrudoDocument | undefined) => {
      await project?.adopt(link, exported);
      setCanLink(false);
    },
    [project],
  );

  if (!project) return {};
  if (!canLink) return { adopt };
  return {
    adopt,
    linkNow: () => {
      void project.linkNow().then((outcome) => {
        if (outcome.kind === 'written') setCanLink(false);
      });
    },
  };
}
