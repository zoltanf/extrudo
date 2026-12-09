/**
 * Writing a linked project back to its file in the linked folder (FR-PRJ-06,
 * P4-09, ADR-0065 §3). Pure: the caller says what the file looks like on disk
 * and how to write bytes, and this decides between writing, waiting and
 * saying that the file changed under it. Nothing here knows about toasts,
 * documents or React — the app's glue (see `useLinkedFolder`) reads the
 * outcome.
 *
 * A save writes the archive (`ProjectStore.archiveBytes`, exactly what an
 * export downloads) into the file, at most once every {@link
 * LINK_THROTTLE_MS} and with the throttle trailing, and once more when the
 * project closes if the file is owed anything. Before writing, the file's own
 * `lastModified` is compared with the one recorded in the project index:
 * someone else changed the file, so nothing is written. A time that moved
 * over the same bytes is not a change: a sync client (most likely Google
 * Drive's G: drive) can touch the time of a file it uploads, and every write
 * after that was a false conflict (issue #155).
 * So the link also keeps the bytes' hash, and a file whose hash still matches
 * is written as usual.
 *
 * One thing at a time (amendment of 2026-12-09): writes, the check and the
 * link changes the caller runs through `exclusive` take turns, so a link is
 * always recorded after the write it belongs to and before the next one
 * starts. A save that comes while something runs is owed one trailing write
 * when it ends, through the throttle. The throttle counts from the last write
 * attempt, whatever its outcome (written, refused for a change on disk,
 * failed): no write follows a conflict or an error at once, and the first
 * save after a quiet time writes at once. Owed: a save the file doesn't have
 * yet, a throttled write waiting, or a write attempt that failed (it is not
 * tried again by itself; the next save or the close tries it). A close writes
 * once more only if something is owed, after whatever runs. Every write looks
 * at the file first, against the link as it is when the write starts.
 *
 * Nothing is owed while the file holds the stored design (`holds`: Load
 * from disk read it, or Save As… wrote it, and no other design has been
 * stored since): what was owed before is not written, a save arms nothing
 * and a write writes nothing, so the file stays as it was read or written
 * until the stored design changes, by an edit or by the app itself
 * (amendments of 2026-12-09, Load from disk and Save As…).
 */
import { FILE_EXTENSION } from '@extrudo/core';
import { type LinkedFile, sha256HexAsync } from '@extrudo/storage';
import { safeFileName } from '../platform/files';

/** How long a linked file waits between writes; the last save in a burst gets through. */
export const LINK_THROTTLE_MS = 10_000;

/** The name a project takes in the linked folder, as for an export. */
export const linkedName = (projectName: string): string =>
  safeFileName(projectName, FILE_EXTENSION);

export type LinkOutcome =
  /** The file was written, at `modified`. */
  | { kind: 'written'; file: string; modified: number }
  /** Nothing to do now: no link, or the write was put off (the throttle, a write on its way). */
  | { kind: 'skipped' }
  /** The file on disk isn't the one we wrote (someone else has it). */
  | { kind: 'conflict'; file: string; onDisk: number }
  /** The file is gone, or we may not write it: nothing was written. */
  | { kind: 'error'; file: string; message: string };

/** A timer the throttle schedules through, so a test can run the write itself. */
export interface LinkTimer {
  later(fn: () => void, ms: number): void;
  cancel(handle: unknown): void;
}

const realTimer: LinkTimer = {
  // The handle is what `cancel` needs, so it isn't thrown away.
  later: (fn, ms) => setTimeout(fn, ms),
  cancel: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export interface LinkContext {
  /** The file this project is linked to, or `undefined` when it isn't linked. */
  link(): LinkedFile | undefined;
  /** Records the link (or clears it) in the project index (ADR-0065 §3). */
  saveLink(link: LinkedFile | undefined): Promise<void>;
  /** The file's `lastModified` right now, or `undefined` when it isn't there. */
  onDisk(name: string): Promise<number | undefined>;
  /**
   * The file's bytes, read when its time no longer matches the link's: the
   * same bytes as the link's `sha256` mean only the time moved (issue #155).
   * Without it a moved time is a conflict.
   */
  read?(name: string): Promise<Uint8Array>;
  /**
   * The project's `.extrudo` bytes, built when the write happens: the trailing
   * write then holds the newest state, not the one from ten seconds ago.
   */
  archive(): Promise<Uint8Array>;
  /** Writes the bytes and answers the file's new `lastModified`. */
  write(name: string, bytes: Uint8Array): Promise<number>;
  /**
   * Called with every outcome, **including the one a trailing write gives ten
   * seconds after the last save**: a write the caller didn't await still has to
   * be able to say that the file changed on disk.
   */
  report?(outcome: LinkOutcome): void;
  /**
   * Whether the file already holds the stored design: Load from disk read
   * it, or Save As… wrote it, and no other design has been stored since.
   * Then nothing is owed: what was owed before is not written, a save arms
   * no write and a write writes nothing. Without it, never.
   */
  holds?(): boolean;
  /**
   * Linked work of this design's closed pages still running when the design
   * opened again (amendment of 2026-12-09: opened again): no turn of this
   * sync starts before it has settled, however long that takes, so nothing
   * here writes the file or records a link while a write of a closed page
   * can still land.
   */
  after?: Promise<unknown>;
  /** Clock, for tests. */
  now?(): number;
  /** Timer, for tests. */
  timer?: LinkTimer;
}

export interface LinkSync {
  /**
   * Called after each autosave. Writes at most once every
   * {@link LINK_THROTTLE_MS}, counted from the last write attempt (written,
   * refused for a change on disk, or failed): an earlier call schedules the
   * write for when the throttle is up, with whatever state the project has
   * then. A call while a write or `exclusive` work runs owes one write after
   * it, however many calls come, through the same throttle. While
   * `ctx.holds()`, it arms nothing and drops a throttled write still waiting.
   */
  saved(): Promise<LinkOutcome>;
  /**
   * The project is closing: writes once more if anything is owed, after
   * whatever runs and whatever the throttle says, and resolves when that is
   * done; otherwise resolves, skipped, when what runs has ended. Owed means a
   * save came after the last write built its archive, or a throttled write
   * still waits, or the last write attempt failed (an error, not a conflict),
   * or `unsaved`: the caller stored something no save reported (autosave's
   * last save, which comes after the app stopped listening). A throttled
   * write still waiting is cancelled when this is called; after it, saves do
   * nothing and no timer is armed. While `ctx.holds()` when its turn comes,
   * it writes nothing, owed or `unsaved`, and resolves skipped.
   */
  flush(unsaved?: boolean): Promise<LinkOutcome>;
  /**
   * One write now, owed or not, after whatever runs (Overwrite), unless
   * `ctx.holds()` when its turn comes: then nothing is written (skipped).
   * Overwrite changes the link first, so `holds` is false for its write.
   */
  writeNow(): Promise<LinkOutcome>;
  /**
   * The link moved to a file written elsewhere (Save As…): a write attempt
   * that failed on the old file is no longer owed. Call it in the turn that
   * changes the link.
   */
  forgetFailure(): void;
  /**
   * Starts writing this project to `file`, creating it: the "Save to Linked
   * Folder" command (ADR-0065 §3). Whether a file of that name is already
   * there is the caller's business — it refuses — so this writes whatever is
   * there and records the link with the time the file then says. Skipped,
   * without a write, when the project is linked to `file` by then (a second
   * run that waited for the first).
   */
  link(file: string): Promise<LinkOutcome>;
  /**
   * Whether the file changed on disk since the link last wrote or read it,
   * without writing: a project that opens says so before the first edit
   * (issue #155). Answers the conflict or error a write would meet, else
   * `skipped`; reports nothing.
   */
  check(): Promise<LinkOutcome>;
  /**
   * Runs `fn` when nothing else of this sync runs, and holds every write
   * until it is done, so a link change `fn` makes (the link of Save As…'s new
   * file, Load from disk, Overwrite taking the file over) never interleaves
   * with a write that records its own link (ADR-0065 §3, amendment of
   * 2026-12-09). For Save As… only the link change runs here; its file was
   * written elsewhere. `fn` must not wait for a write of this sync: it would
   * wait for itself. A save during `fn` is owed one write after it.
   */
  exclusive<T>(fn: () => Promise<T>): Promise<T>;
  /** Whether no turn is queued or running (a write, the check, `link`, `exclusive` work). */
  idle(): boolean;
}

export function createLinkSync(ctx: LinkContext): LinkSync {
  const now = ctx.now ?? (() => Date.now());
  const timer = ctx.timer ?? realTimer;
  /** When the last write attempt ended (written, conflict or error): the throttle counts from it. */
  let lastAttempt = Number.NEGATIVE_INFINITY;
  let waiting: unknown;
  /**
   * One owner of the file and the link (amendment of 2026-12-09): writes, the
   * check and `exclusive` work run one at a time, in the order they came.
   */
  let tail: Promise<unknown> = ctx.after
    ? ctx.after.then(
        () => {},
        () => {},
      )
    : Promise.resolve();
  /** Turns queued or running. */
  let busy = 0;
  /**
   * A save came while a turn was queued or running, after the last write
   * built its archive: its state may not be in the file yet. Cleared when a
   * write builds its archive (every save so far is in it), and when the last
   * turn ends and the save is handed to the throttle (which then owes it).
   */
  let dirty = false;
  /** A write queued for its turn (a close, Overwrite, a fired throttle); later calls join it. */
  let queued: Promise<LinkOutcome> | undefined;
  /** Whether the queued write writes even when nothing is owed. */
  let must = false;
  /** The project closed: no more saves, no timers. */
  let closed = false;
  /**
   * The last write attempt ended in an error (the write, the look at the
   * file, the folder's permission): the file may lack the last edits. Not
   * retried by itself; a conflict is not this (the next open's check says it).
   */
  let failed = false;

  /**
   * Something the file doesn't have yet: a save since the last write built its
   * archive, a throttled write still waiting, or a write attempt that failed.
   */
  const owed = () => dirty || waiting !== undefined || failed;

  const cancelWaiting = () => {
    if (waiting !== undefined) {
      timer.cancel(waiting);
      waiting = undefined;
    }
  };

  /**
   * Whether the file already holds the stored design (`ctx.holds`).
   * Then nothing is owed: a save arms nothing, a write (a throttled one, a
   * close's, one owed by an earlier save or a failed attempt) writes nothing,
   * and a throttled write still waiting is dropped.
   */
  const quiet = (): boolean => {
    if (!ctx.holds?.()) return false;
    cancelWaiting();
    return true;
  };

  const turn = <T>(fn: () => Promise<T>): Promise<T> => {
    busy++;
    const result = tail.then(fn);
    tail = result
      .then(
        () => {},
        () => {},
      )
      .then(() => {
        busy--;
        // The saves that came meanwhile, as one save now, through the throttle.
        if (busy === 0 && dirty) {
          dirty = false;
          void sync();
        }
      });
    return result;
  };

  /** Writes the bytes into `file`, recording the link with the file's new time. */
  const writeFile = async (file: string): Promise<LinkOutcome> => {
    try {
      // Every save so far is in these bytes.
      dirty = false;
      const bytes = await ctx.archive();
      // The hash starts before the write and is awaited after it: the digest
      // takes the bytes as they are handed to the write. In Chrome it runs on
      // the page's thread (faster than the TypeScript hash, not in parallel);
      // in Node, the desktop's main process, it runs off the thread while the
      // write proceeds (ADR-0061, amendment of 2026-12-08).
      const hashing = sha256HexAsync(bytes);
      const modified = await ctx.write(file, bytes);
      await ctx.saveLink({ file, modified, sha256: await hashing });
      return { kind: 'written', file, modified };
    } catch (error) {
      // Permission can lapse at any reload, and a file can be removed while the
      // project is open: a message, never an error thrown into autosave.
      return { kind: 'error', file, message: messageOf(error) };
    }
  };

  /** What stops a write to the linked file (a change on disk, an error), or nothing. */
  const blocked = async (link: LinkedFile): Promise<LinkOutcome | undefined> => {
    const { file } = link;
    try {
      const onDisk = await ctx.onDisk(file);
      if (onDisk === undefined) {
        return { kind: 'error', file, message: `${file} isn't in the linked folder any more.` };
      }
      if (onDisk !== link.modified && !(await sameBytes(link, ctx.read))) {
        return { kind: 'conflict', file, onDisk };
      }
    } catch (error) {
      return { kind: 'error', file, message: messageOf(error) };
    }
    return undefined;
  };

  /** One write attempt, in its turn: it reports, and the throttle counts from its end. */
  const attempt = async (run: () => Promise<LinkOutcome>): Promise<LinkOutcome> => {
    const outcome = await run();
    if (outcome.kind !== 'skipped') {
      lastAttempt = now();
      failed = outcome.kind === 'error';
    }
    ctx.report?.(outcome);
    return outcome;
  };

  const write = (): Promise<LinkOutcome> =>
    attempt(async () => {
      // This write holds the newest state: a throttled write still waiting
      // would only write it again.
      cancelWaiting();
      // The link as it is now, when this write starts (a trailing one included).
      const link = ctx.link();
      if (!link || quiet()) return { kind: 'skipped' };
      return (await blocked(link)) ?? writeFile(link.file);
    });

  /** Queues one write for its turn (or joins the one queued); `force` writes even with nothing owed. */
  const queue = (force: boolean): Promise<LinkOutcome> => {
    if (force) must = true;
    queued ??= turn(async () => {
      queued = undefined;
      const writes = must || owed();
      must = false;
      if (!writes) return { kind: 'skipped' };
      return write();
    });
    return queued;
  };

  /** A save: written now, or later through the throttle, or after what runs. */
  const sync = async (): Promise<LinkOutcome> => {
    if (closed) return { kind: 'skipped' };
    if (busy > 0) {
      dirty = true;
      return { kind: 'skipped' };
    }
    if (!ctx.link() || quiet()) return { kind: 'skipped' };
    const wait = LINK_THROTTLE_MS - (now() - lastAttempt);
    if (wait > 0) {
      cancelWaiting();
      waiting = timer.later(() => {
        waiting = undefined;
        void queue(true);
      }, wait);
      return { kind: 'skipped' };
    }
    return queue(true);
  };

  return {
    saved: () => sync(),
    flush: (unsaved = false) => {
      closed = true;
      // A throttled write still waiting is owed: the close writes it, now.
      const owes = unsaved || waiting !== undefined;
      cancelWaiting();
      return queue(owes);
    },
    writeNow: () => queue(true),
    forgetFailure: () => {
      failed = false;
    },
    link: (file: string) =>
      turn(async () => {
        // A second "Save to Linked Folder" that waited for the first: linked.
        if (ctx.link()?.file === file) return { kind: 'skipped' as const };
        return attempt(() => writeFile(file));
      }),
    check: () =>
      turn(async () => {
        const link = ctx.link();
        return (link && (await blocked(link))) ?? { kind: 'skipped' };
      }),
    exclusive: turn,
    idle: () => busy === 0,
  };
}

/** Whether the file still holds the bytes the link last wrote or read. */
async function sameBytes(link: LinkedFile, read: LinkContext['read']): Promise<boolean> {
  if (!link.sha256 || !read) return false;
  return (await sha256HexAsync(await read(link.file))) === link.sha256;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Whether a file of that name is already in the folder: "Save to Linked
 * Folder" refuses rather than overwriting a file nobody made here
 * (ADR-0065 §3).
 */
export function nameTaken(files: readonly { name: string }[], file: string): boolean {
  return files.some((f) => f.name === file);
}
