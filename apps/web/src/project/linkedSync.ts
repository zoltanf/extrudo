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
 * project closes. Before writing, the file's own `lastModified` is compared
 * with the one recorded in the project index: someone else changed the file,
 * so nothing is written. A time that moved over the same bytes is not a
 * change: a sync client (most likely Google Drive's G: drive) can touch the
 * time of a file it uploads, and every write after that was a false conflict
 * (issue #155).
 * So the link also keeps the bytes' hash, and a file whose hash still matches
 * is written as usual.
 *
 * One thing at a time (amendment of 2026-12-09): writes, the check and the
 * link changes the caller runs through `exclusive` take turns, so a link is
 * always recorded after the write it belongs to and before the next one
 * starts. A save that comes while something runs is owed one trailing write
 * when it ends (through the throttle, counted from that write's end); a close
 * that comes then queues one write right after it, and resolves when that is
 * written. Every write looks at the file first, against the link as it is
 * when the write starts.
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
  /** Clock, for tests. */
  now?(): number;
  /** Timer, for tests. */
  timer?: LinkTimer;
}

export interface LinkSync {
  /**
   * Called after each autosave. Writes at most once every
   * {@link LINK_THROTTLE_MS}: an earlier call than that schedules the write
   * for when the throttle is up, with whatever state the project has then.
   * A call while a write (or `exclusive` work) runs owes one trailing write
   * after it, however many calls come.
   */
  saved(): Promise<LinkOutcome>;
  /**
   * A last write, whatever the throttle says (the project is closing). While
   * a write runs, one more is queued right after it, and this resolves when
   * that one is done.
   */
  flush(): Promise<LinkOutcome>;
  /**
   * Starts writing this project to `file`, creating it: the "Save to Linked
   * Folder" command (ADR-0065 §3). Whether a file of that name is already
   * there is the caller's business — it refuses — so this writes whatever is
   * there and records the link with the time the file then says.
   */
  link(file: string): Promise<LinkOutcome>;
  /**
   * Whether the file changed on disk since the link last wrote or read it,
   * without writing: a project that opens says so before the first edit
   * (issue #155). Answers the conflict or error a write would meet, else
   * `skipped`; reports nothing.
   */
  check(): Promise<LinkOutcome>;
  /** Whether a trailing write is waiting. */
  readonly pending: () => boolean;
  /**
   * Runs `fn` when no write runs, and holds every write until it is done: the
   * link changes it makes (Save As…, Load from disk, Overwrite) never
   * interleave with a write that would record its own link (ADR-0065 §3,
   * amendment of 2026-12-09). `fn` must not wait for a write of this sync.
   */
  exclusive<T>(fn: () => Promise<T>): Promise<T>;
}

export function createLinkSync(ctx: LinkContext): LinkSync {
  const now = ctx.now ?? (() => Date.now());
  const timer = ctx.timer ?? realTimer;
  let lastWrite = Number.NEGATIVE_INFINITY;
  let waiting: unknown;
  /**
   * One owner of the file and the link (amendment of 2026-12-09): writes, the
   * check and `exclusive` work run one at a time, in the order they came.
   */
  let tail: Promise<unknown> = Promise.resolve();
  /** Turns queued or running. */
  let busy = 0;
  /** A save came after the running write built its archive: one trailing write is owed. */
  let dirty = false;
  /** A forced write (a close, a fired throttle) waiting for its turn; later ones join it. */
  let forced: Promise<LinkOutcome> | undefined;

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
        // The saves that came meanwhile, as one save now: through the
        // throttle, which counts from the write that just ended.
        if (busy === 0 && dirty) {
          dirty = false;
          void sync(false);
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
      lastWrite = now();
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

  const write = async (): Promise<LinkOutcome> => {
    // This write holds the newest state: a trailing write still waiting for
    // the throttle would only write it again.
    if (waiting !== undefined) {
      timer.cancel(waiting);
      waiting = undefined;
    }
    // The link as it is now, when this write starts (a trailing one included).
    const link = ctx.link();
    if (!link) return { kind: 'skipped' };
    return (await blocked(link)) ?? writeFile(link.file);
  };

  const settle = async (write: Promise<LinkOutcome>): Promise<LinkOutcome> => {
    const outcome = await write;
    ctx.report?.(outcome);
    return outcome;
  };

  const sync = async (force: boolean): Promise<LinkOutcome> => {
    if (busy > 0) {
      // A save while something runs is owed one trailing write after it; a
      // close (or a fired throttle) queues one write now, which later ones join.
      if (!force) {
        dirty = true;
        return { kind: 'skipped' };
      }
      forced ??= turn(async () => {
        forced = undefined;
        return settle(write());
      });
      return forced;
    }
    const link = ctx.link();
    if (!link) return { kind: 'skipped' };
    const wait = LINK_THROTTLE_MS - (now() - lastWrite);
    if (!force && wait > 0) {
      if (waiting !== undefined) timer.cancel(waiting);
      waiting = timer.later(() => {
        waiting = undefined;
        void sync(true);
      }, wait);
      return { kind: 'skipped' };
    }
    return turn(() => settle(write()));
  };

  return {
    saved: () => sync(false),
    flush: () => sync(true),
    link: (file: string) =>
      turn(async () => {
        // A second "Save to Linked Folder" that waited for the first: linked.
        if (ctx.link()?.file === file) return { kind: 'skipped' as const };
        return settle(writeFile(file));
      }),
    check: () =>
      turn(async () => {
        const link = ctx.link();
        return (link && (await blocked(link))) ?? { kind: 'skipped' };
      }),
    pending: () => waiting !== undefined || dirty || forced !== undefined,
    exclusive: turn,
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
