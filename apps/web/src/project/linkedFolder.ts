/**
 * A linked project's end of the linked folder (FR-PRJ-06, P4-09, ADR-0065
 * §3): the browser's copy stays primary and this file is written beside it —
 * after each autosave (throttled, see `linkedSync`), once more when the
 * project closes if the file is owed anything, and once for the first time
 * from the "Save to Linked Folder" command.
 *
 * Not React: the two answers a conflict toast offers are clicked from the
 * notification store, long after the render that made the toast, so what the
 * toast needs is a plain object with a `LinkSync` inside. The decisions are
 * `linkedSync`'s (pure, tested); this is the part that knows about documents,
 * the project index and toasts.
 */
import {
  attachmentHashes,
  type DocumentStore,
  type ExtrudoDocument,
  loadNotice,
} from '@extrudo/core';
import {
  assertAttachmentBudget,
  damagedNotice,
  type LinkedFile,
  missingFontsNotice,
  type ProjectStore,
  readArchive,
  sha256HexAsync,
} from '@extrudo/storage';
import type { ToastOptions } from '../design-system';
import type { ExternalFiles, FolderLink, LinkedFolders } from '../platform';
import { describeError, NOTICE_LIFETIME_MS } from './actions';
import type { Autosaver } from './autosave';
import { closingLinked, linkedEnded } from './linkedClosing';
import {
  createLinkSync,
  type LinkContext,
  type LinkOutcome,
  type LinkTimer,
  linkedName,
  nameTaken,
} from './linkedSync';
import { endBeforeRestore } from './restoreGuard';
import { sameDesign } from './versions';

export interface LinkedContext {
  /** The folder this browser has linked (ADR-0065 §3). */
  folders: LinkedFolders;
  /**
   * Where an `external` link writes (P6-01 slice 2, finding 3). Desktop only;
   * an external link with no `externalFiles` (the web) reads as "not in the
   * linked folder", as it did before.
   */
  externalFiles?: ExternalFiles;
  projects: ProjectStore;
  store: DocumentStore;
  /**
   * The browser's own save, flushed before the file is written so the two
   * agree; Load from disk stores the loaded design through it (`store`).
   */
  autosave: Pick<Autosaver, 'flush' | 'getState' | 'store' | 'lastStored' | 'storesSettled'>;
  /** The link in the project index, as the app read it while opening. */
  link?: LinkedFile;
  /** Says something to the user. */
  notify(tone: 'info' | 'success' | 'error', text: string, options?: ToastOptions): void;
  /** Brings a document into the open design as one undo step (ADR-0036's path). */
  restore(doc: ExtrudoDocument, label: string): Promise<void>;
  /** Clock and timer, for tests. */
  now?(): number;
  timer?: LinkTimer;
}

export interface LinkedProject {
  /** The file this project is linked to, or undefined. */
  link(): LinkedFile | undefined;
  /**
   * The link once it has been read from the index, after the linked work of
   * this design's closed pages has ended (`undefined`: not linked).
   */
  known(): Promise<LinkedFile | undefined>;
  /**
   * Called once the project is open: a file that changed on disk since the
   * project last wrote or read it (another computer, through a synced folder)
   * gets its conflict toast now, not at the first edit (issue #155).
   */
  opened(): Promise<void>;
  /** Called after each successful autosave; writes at most once every 10 s. */
  afterSave(): Promise<void>;
  /**
   * The project is closing: one last write, whatever the throttle says, if
   * the file is owed anything (see `LinkSync.flush`); after it, saves and a
   * conflict toast's buttons do nothing.
   */
  close(): Promise<LinkOutcome>;
  /**
   * Links the open project to a file written elsewhere (desktop Save As…), in
   * the index and here, so the next autosave writes it. The link is otherwise
   * read only when the project opens. `exported` is the document the new file
   * was built from: `Autosaver.lastStored()` taken before the export
   * (`undefined`: autosave had stored nothing yet). While the stored design is
   * still that document, the new file holds it and nothing is owed to it; a
   * design stored since (while Save As… was finishing) is owed to it. The
   * index is written first: if that fails, nothing here changes, what was
   * owed to the old file stays owed to it, and the error is thrown.
   */
  adopt(next: LinkedFile, exported: ExtrudoDocument | undefined): Promise<void>;
  /**
   * Writes `<project name>.extrudo` into the folder and links the project to
   * it. Refuses a name that is already there (ADR-0065 §3).
   */
  linkNow(): Promise<LinkOutcome>;
}

/** The folder we may write, or a message saying why we may not. */
async function writable(folders: LinkedFolders): Promise<FolderLink> {
  const folder = await folders.current();
  if (!folder) {
    throw new Error('There is no linked folder. Link one on the home screen.');
  }
  if ((await folder.permission()) !== 'granted') {
    throw new Error(
      `Extrudo may not write to ${folder.name} yet. Reconnect it on the home screen.`,
    );
  }
  return folder;
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export function createLinkedProject(ctx: LinkedContext): LinkedProject {
  const id = ctx.store.getState().doc.id;
  let link: LinkedFile | undefined = ctx.link;
  /** The file that changed on disk, and what was on it: what a conflict toast answers. */
  let conflict: { file: string; onDisk: number } | undefined;
  /**
   * The error last said, so a write-back that keeps failing (every autosave
   * tries again) says it once, not a toast per save; a written file clears it.
   */
  let lastError: string | undefined;
  /** The project closed: a conflict toast's buttons no longer act on it. */
  let closed = false;
  /**
   * A document the linked file holds and the link that says so: the design
   * Load from disk put in and the link it recorded, kept when that design is
   * the file's (`sameDesign`) or when the read left keys out (the load's own
   * save would take them from the file), or the document Save As… exported
   * and the link to its new file (`adopt`). While the stored design
   * (autosave's last save) and the link are both still these, the file holds
   * the stored design, and nothing is owed to it (`LinkContext.holds`). A
   * document is replaced, never changed in place, so a change after the load
   * or the export (an edit, or one the app makes itself) is another document
   * once autosave stores it.
   */
  let holding: { doc: ExtrudoDocument; link: LinkedFile } | undefined;
  /** Whether the link has been read from the index. */
  let known = false;
  /**
   * Set at the close when it leaves linked work running: whether a later page
   * of this design opened without waiting for it (`linkedClosing`).
   */
  let closing: { overtaken(): boolean } | undefined;
  const overtaken = () => closing?.overtaken() ?? false;
  /**
   * "Save to Linked Folder" runs on its way to its turn (it reads the link and
   * the folder first): a close waits for them as for its own write.
   */
  const linking = new Set<Promise<unknown>>();
  /**
   * Linked work of this design's closed pages registered by now, overtaken at
   * the open or not (amendment of 2026-12-09: opened again). The link is read
   * only once it has ended, and no turn of the sync starts before.
   */
  const prior = linkedEnded(id);
  /**
   * The link is in the project index, not the document (ADR-0065 §3), so it is
   * read when the project opens. A write waits for it: the first autosave must
   * not be the one that finds no link and does nothing. Read once `prior` has
   * ended, with no bound, so it is the link that work recorded, even when the
   * page opened before (past `LINKED_CLOSE_WAIT_MS`).
   */
  const ready: Promise<void> = (prior ?? Promise.resolve())
    .then(() => ctx.projects.get(id))
    .then((summary) => {
      link ??= summary?.linked;
    })
    .catch(() => {})
    .finally(() => {
      known = true;
    });

  /** Whether the current link is to a real path main issued (P6-01 slice 2). */
  const isExternal = () => link?.external === true;

  /** The file's time on disk: an external path through main, else the folder. */
  const onDisk = async (name: string): Promise<number | undefined> => {
    if (isExternal()) {
      const external = ctx.externalFiles;
      // The web has no path write-back: an external link reads as gone.
      if (!external) return undefined;
      return (await external.stat(name))?.modified;
    }
    const folder = await writable(ctx.folders);
    return (await folder.list()).find((f) => f.name === name)?.modified;
  };

  /** The file's bytes: an external path through main, else the folder. */
  const readFile = async (name: string): Promise<{ bytes: Uint8Array; modified: number }> => {
    if (isExternal()) {
      const external = ctx.externalFiles;
      if (!external) throw new Error(`${name} isn't in the linked folder any more.`);
      return external.read(name);
    }
    return writable(ctx.folders).then((folder) => folder.read(name));
  };

  const sync = createLinkSync({
    link: () => link,
    saveLink: async (next) => {
      // The external flag is the link's, not the write's: carry it through.
      link = next && isExternal() ? { ...next, external: true } : next;
      await ctx.projects.link(id, link);
    },
    onDisk,
    read: async (name) => (await readFile(name)).bytes,
    archive: () => ctx.projects.archiveBytes(id),
    write: async (name, bytes) => {
      if (isExternal()) {
        const external = ctx.externalFiles;
        if (!external) throw new Error(`${name} isn't in the linked folder any more.`);
        return (await external.write(name, bytes)).modified;
      }
      return (await writable(ctx.folders)).write(name, bytes).then((w) => w.modified);
    },
    // Every outcome, including the one a trailing write gives ten seconds
    // later: a conflict the user never hears about is data they can lose.
    report: say,
    // By identity alone: "Save version" stores through the autosaver
    // (`storeWith`), so a design it stored is `lastStored()` too (amendment
    // of 2026-12-09: what reading the file left out).
    holds: () =>
      holding !== undefined && holding.link === link && holding.doc === ctx.autosave.lastStored(),
    // No write, check, link change or load here starts before `prior` has
    // ended (amendment of 2026-12-09: opened again).
    after: prior,
    now: ctx.now,
    timer: ctx.timer,
  } satisfies LinkContext);

  /** A conflict only matters while the file is still linked and still differs. */
  const applies = () => !closed && conflict !== undefined && link?.file === conflict?.file;

  /** What an outcome means to the user: a conflict with two answers, or a message. */
  function say(outcome: LinkOutcome): LinkOutcome {
    if (outcome.kind === 'conflict') {
      // Every save until it is answered finds the same change: one toast for
      // it (its buttons stay in the history), not one per save (issue #155).
      const known = conflict?.file === outcome.file && conflict.onDisk === outcome.onDisk;
      conflict = { file: outcome.file, onDisk: outcome.onDisk };
      if (known) return outcome;
      ctx.notify('error', `${outcome.file} changed on disk.`, {
        // Errors stay until dismissed: someone else has the file, and only the
        // user can say which side wins.
        actions: [
          { label: 'Load from disk', run: () => void loadFromDisk(), available: applies },
          { label: 'Overwrite', run: () => void overwrite(), available: applies },
        ],
      });
    } else if (outcome.kind === 'error') {
      if (outcome.message !== lastError) ctx.notify('error', outcome.message);
      lastError = outcome.message;
    } else if (outcome.kind === 'written') {
      lastError = undefined;
      // The file now holds this design: a conflict toast still up (one a
      // write found while Overwrite waited for its turn) no longer applies.
      conflict = undefined;
    }
    return outcome;
  }

  /**
   * Puts the file's document into the design, one undo step (ADR-0065 §3).
   * Exclusive: a write-back that comes meanwhile (the restore's own save among
   * them) waits until the link is on the loaded file (amendment of 2026-12-09).
   * Once loaded, and the restored design being the file's, nothing is owed
   * to the file until the stored design changes again, by an edit or by the
   * app itself (body names after a recompute, a folded group opened at the
   * marker): until then nothing is written.
   */
  const loadFromDisk = (): Promise<void> => sync.exclusive(loadNow);
  const loadNow = async (): Promise<void> => {
    const current = conflict;
    if (!current || !applies()) return;
    conflict = undefined;
    let read: { modified: number; sha256: string };
    /** The design as the restore put it in, before any later change. */
    let doc: ExtrudoDocument;
    /** The file's design, as read. */
    let file: ExtrudoDocument;
    /**
     * What reading the file left out (a file from a newer Extrudo, damaged or
     * missing fonts), said once the page holds the file's design, as opening a
     * file says it.
     */
    let notices: string[];
    /** Keys or sheet items this version doesn't know were left out of the design. */
    let leftOut: boolean;
    try {
      const { bytes, modified } = await readFile(current.file);
      // No write-back runs until the link is on the loaded file: this is an
      // exclusive turn, which every write waits for.
      read = { modified, sha256: await sha256HexAsync(bytes) };
      const archive = readArchive(bytes);
      leftOut = archive.dropped.length > 0;
      // The bytes before the document that names them (ADR-0061 §2), so
      // their total is checked first.
      assertAttachmentBudget(archive.doc, archive.attachments);
      for (const [sha256, file] of archive.attachments) {
        if (!(await ctx.projects.readAttachment(id, sha256))) {
          await ctx.projects.writeAttachment(id, sha256, file);
        }
      }
      // A font is missing only if the loaded document names it and neither
      // the file nor this project holds it (the load takes the document, not
      // the file's versions, into storage that may have the font already).
      let missing = 0;
      for (const hash of attachmentHashes(archive.doc)) {
        if (!archive.attachments.has(hash) && !(await ctx.projects.readAttachment(id, hash))) {
          missing++;
        }
      }
      notices = [
        // 'drops': the next write-back writes this design over the file, as a
        // save over a stored project does (amendment of 2026-12-09: what
        // reading the file left out).
        loadNotice(archive, 'drops'),
        damagedNotice(archive),
        missingFontsNotice(missing),
      ].filter((notice): notice is string => notice !== undefined);
      // Closed meanwhile (during the read): the design is not restored or
      // stored and the link stays, so the next open's check finds the change
      // again. Only the file's attachments are in storage by now, named by
      // nothing.
      if (closed) return;
      // A whole document in one undo step: end whatever holds a transaction.
      endBeforeRestore();
      await ctx.restore({ ...archive.doc, id }, current.file);
      doc = ctx.store.getState().doc;
      file = archive.doc;
      // Closed meanwhile, and the design opened again without waiting for
      // this load (it ran past `LINKED_CLOSE_WAIT_MS`): that page read the
      // design as it was, and reads the link once this load has ended, so
      // neither changes now. Only the closed page's own design was restored.
      if (overtaken()) return;
    } catch (error) {
      ctx.notify('error', `Couldn't load ${current.file}: ${describeError(error)}`);
      return;
    }
    /**
     * What the read left out, said wherever the load says "Loaded …" (its
     * message, its "couldn't store", its "couldn't record"), a page closed
     * meanwhile included (toasts are app-wide, and nothing says it later);
     * never for an overtaken load, which says nothing.
     */
    const sayLeftOut = () => {
      if (overtaken()) return;
      for (const notice of notices) ctx.notify('info', notice, { lifetime: NOTICE_LIFETIME_MS });
    };
    // Whether the restored design is the file's. Outside the try above: the
    // design is restored by now. Both are documents read from JSON, so the
    // comparison has nothing to throw on; if it ever did, they count as
    // different, and one write stays owed.
    let same = false;
    try {
      same = sameDesign(doc, file);
    } catch {}
    try {
      // The stored design is the loaded one before the link moves to the
      // file: the restore may have stored the design as it was (keeping it as
      // a version flushes autosave), autosave would store the loaded one only
      // after its delay, and a write-back owed by an edit after the restore
      // builds its archive from the stored design. Through
      // autosave's own path, so no save of it lands after this one, and with
      // no forced thumbnail: the model hasn't computed the loaded design yet.
      await ctx.autosave.store();
    } catch (error) {
      // On screen but not stored: the link stays, so the next write finds the
      // change again rather than writing the old stored design over the file.
      ctx.notify(
        'error',
        `Loaded ${current.file}, but couldn't store it in this browser: ${describeError(error)}`,
      );
      sayLeftOut();
      return;
    }
    // Overtaken during the store (see above): the page opened meanwhile
    // reads the link as it was once this load has ended, so it still finds
    // the change.
    if (overtaken()) return;
    try {
      // The file as read is now ours, so the next edit's write-back writes it
      // rather than finding the same change again. The index first, so here the link in
      // memory never runs ahead of it.
      const next: LinkedFile = {
        file: current.file,
        ...read,
        ...(link?.external ? { external: true as const } : {}),
      };
      await ctx.projects.link(id, next);
      link = next;
      // The file is what the user chose: when the restored design is the
      // file's, nothing is owed to it until autosave stores another design
      // (the saves of the design as it was and the load's own store are owed
      // nothing). When it is not (the restore never lowers the annotation
      // counter, normalizes groups and takes no blank name), the load's own
      // save stays owed, so the file gets the design. Unless the read left
      // keys out: then that write would take them from the file before the
      // user could read the notice, for differences nothing of the user's
      // made; they reach the file with the next stored design (amendment of
      // 2026-12-09: what reading the file left out).
      if (same || leftOut) holding = { doc, link: next };
    } catch (error) {
      // Loaded and stored, but still linked as before: the next write finds
      // the change again.
      ctx.notify(
        'error',
        `Loaded ${current.file}, but couldn't record it as the linked file: ${describeError(error)}`,
      );
      sayLeftOut();
      return;
    }
    ctx.notify('success', `Loaded ${current.file} from the linked folder.`);
    sayLeftOut();
  };

  /** Takes the file as it is now and writes over it. */
  const overwrite = async (): Promise<void> => {
    const current = conflict;
    if (!current || !applies()) return;
    // The buttons are spent at the click.
    conflict = undefined;
    const clickedOn = link;
    // The file as it is on disk is what we take over, so the write doesn't see
    // its own change as someone else's. Only if the project is still linked
    // as it was at the click: a Save As… or a close that came first wins.
    try {
      const takes = await sync.exclusive(async () => {
        if (closed || link !== clickedOn) return false;
        const next: LinkedFile = {
          file: current.file,
          modified: current.onDisk,
          ...(link?.external ? { external: true as const } : {}),
        };
        // The index first, so here the link in memory never runs ahead of it.
        await ctx.projects.link(id, next);
        link = next;
        return true;
      });
      if (takes) await sync.writeNow();
    } catch (error) {
      // The link is as it was, so the next write finds the change again.
      ctx.notify('error', `Couldn't overwrite ${current.file}: ${describeError(error)}`);
    }
  };

  return {
    link: () => link,
    known: () => ready.then(() => link),
    async opened() {
      await ready;
      const outcome = await sync.check();
      // Only a change is worth a toast here: an error (a folder not
      // reconnected yet) is said by the first write, as it was.
      if (outcome.kind === 'conflict') say(outcome);
    },
    async afterSave() {
      await ready;
      await sync.saved();
    },
    close(): Promise<LinkOutcome> {
      closed = true;
      // The app stops listening to autosave before it closes the project
      // (`useLinkedFolder`), so a design autosave stores now reports no save:
      // it is owed all the same. Read now: `ready` can wait for a closed
      // page's work long after autosave has stored it.
      const unsaved = ctx.autosave.getState().status !== 'saved';
      const done = (async () => {
        await ready;
        await ctx.autosave.flush();
        // A version still being stored (Save version, the page closing
        // meanwhile): its design is `lastStored()` once it has, so the file
        // is owed it when it differs from the one the file holds.
        await ctx.autosave.storesSettled();
        const outcome = await sync.flush(unsaved);
        await Promise.allSettled(linking);
        return outcome;
      })();
      // The close write, and a load or write still running, can end after the
      // page has gone: the next open of this design waits for them (amendment
      // of 2026-12-09: opened again). A design known not to be linked, with
      // nothing running, leaves nothing to wait for.
      if (!known || link !== undefined || !sync.idle() || linking.size > 0) {
        closing = closingLinked(id, done);
      }
      return done;
    },
    async adopt(next, exported) {
      await ready;
      // After a write to the old file that is on its way, whose link would
      // otherwise land after this one (amendment of 2026-12-09).
      await sync.exclusive(async () => {
        // The index first, so the link in memory never runs ahead of it (as
        // in Load from disk and Overwrite): if the record fails, nothing
        // below changes, and whatever was owed is still owed to the old file.
        await ctx.projects.link(id, next);
        link = next;
        // What was said about the old file no longer applies to the new one.
        conflict = undefined;
        lastError = undefined;
        // Save As… just wrote the new file: a failed write to the old one is
        // owed to nobody.
        sync.forgetFailure();
        // The new file holds the design Save As… exported: while that is
        // still the stored design, nothing is owed to it (a save owed to the
        // old file, a throttled write waiting), and the first write comes
        // with the next design autosave stores. A design stored since the
        // export (while the file was written and hashed, or this waited for
        // its turn: the app's own changes after a recompute, an edit through
        // the agent bridge, an edit right after the dialog closed) is not in
        // the new file: owed, as a save during this turn, one write after it,
        // through the throttle, even when its own write-back went to the old
        // file or found a change there.
        const stored = ctx.autosave.lastStored();
        if (exported !== undefined && stored === exported) {
          holding = { doc: exported, link: next };
        } else if (stored !== exported) {
          void sync.saved();
        }
      });
    },
    linkNow() {
      const running = linkNow();
      linking.add(running);
      const done = () => void linking.delete(running);
      void running.then(done, done);
      return running;
    },
  };

  async function linkNow(): Promise<LinkOutcome> {
    const file = linkedName(ctx.store.getState().doc.name);
    await ready;
    // Linked meanwhile: a closed page's Save to Linked Folder recorded its
    // link while this one waited. Nothing to do, and nothing to say.
    if (link) return { kind: 'skipped' };
    await ctx.autosave.flush();
    try {
      const folder = await writable(ctx.folders);
      if (nameTaken(await folder.list(), file)) {
        const message = `A file named ${file} is already there.`;
        ctx.notify('error', message);
        return { kind: 'error', file, message };
      }
      const outcome = await sync.link(file);
      // The command ran once on purpose, so it says it worked (an export does).
      if (outcome.kind === 'written') {
        ctx.notify('success', `Saved ${file} to the linked folder.`);
      }
      return outcome;
    } catch (error) {
      const message = messageOf(error);
      ctx.notify('error', message);
      return { kind: 'error', file, message };
    }
  }
}
