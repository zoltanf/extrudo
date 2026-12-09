/**
 * Linked-file work a closed page left running, by design (ADR-0065,
 * amendment of 2026-12-09: opened again). A linked design's close writes its
 * file once more, after whatever of it still runs (a write, a Load from
 * disk), and the page does not wait for it. A design opened again meanwhile
 * would read the stored design and the link before that work recorded its
 * own: then its next save says "changed on disk" for its own file, or (a load)
 * it holds the old design with the link on the loaded file, and writes that
 * design over it. So a design opens only once the linked work of its closed
 * pages has ended (at most `LINKED_CLOSE_WAIT_MS`), the way `allSaved` waits
 * for closing autosavers, and it reads the link and starts its own
 * linked-file work only once that work has ended, with no bound
 * (`linkedEnded`). Another design, the home
 * screen and a design that is not linked don't wait.
 */
import type { ProjectId } from '@extrudo/storage';
import { allSaved } from './autosave';

/**
 * How long a design waits to open for linked work of its closed page that
 * hasn't ended: a write hung on a network drive must not keep the design shut
 * for good. As long as the throttle (the longest the app already lets a write
 * wait), and well beyond a normal write. After it the design opens and that
 * work is overtaken: a Load from disk still running stores and records
 * nothing more; a close write or a Save to Linked Folder still writes and
 * records its link when it lands. The new page reads the link, and starts any
 * linked-file work, only once that work has ended (`linkedEnded`), so it has
 * the link that work recorded.
 */
export const LINKED_CLOSE_WAIT_MS = 10_000;

interface Closing {
  done: Promise<unknown>;
  overtaken: boolean;
}

/** The linked work of closed pages still running, by design. */
const closing = new Map<ProjectId, Set<Closing>>();

/**
 * Registers a closing page's linked work (`done`, which settles when it has
 * ended): a later open of `id` waits for it, unless it is overtaken. The
 * answer says whether it is: a later page opened without waiting for it to
 * end (`LINKED_CLOSE_WAIT_MS` passed), or it was registered while overtaken
 * work of this design still ran.
 */
export function closingLinked(id: ProjectId, done: Promise<unknown>): { overtaken(): boolean } {
  let entries = closing.get(id);
  // Work registered while overtaken work of this design still runs cannot end
  // before it: the page it closes waited for that work before its own
  // linked-file work (`linkedEnded`). So it counts as overtaken too, and the
  // next open does not wait 10 s for it again. No load is ever in that
  // position: a load starts from a conflict an open check or a write found,
  // and none of that page's turns ran before the overtaken work ended.
  const entry: Closing = { done, overtaken: [...(entries ?? [])].some((e) => e.overtaken) };
  if (!entries) {
    entries = new Set();
    closing.set(id, entries);
  }
  entries.add(entry);
  const own = entries;
  void done
    .catch(() => {})
    .then(() => {
      own.delete(entry);
      if (own.size === 0 && closing.get(id) === own) closing.delete(id);
    });
  return { overtaken: () => entry.overtaken };
}

/** For tests: whether linked work of a closed page of `id` is still running (overtaken or not). */
export const linkedClosing = (id: ProjectId): boolean => (closing.get(id)?.size ?? 0) > 0;

/**
 * Settles when every piece of linked work of `id`'s closed pages registered so
 * far has ended, overtaken or not, with no bound; `undefined` when there is
 * none. A linked project's sync starts no turn before it (`LinkContext.after`).
 */
export function linkedEnded(id: ProjectId): Promise<void> | undefined {
  const entries = [...(closing.get(id) ?? [])];
  if (entries.length === 0) return undefined;
  return Promise.all(entries.map((entry) => entry.done.catch(() => {}))).then(() => {});
}

/**
 * Resolves once the linked work of `id`'s closed pages has ended, or after
 * `LINKED_CLOSE_WAIT_MS`. Then, if `goesOn()` still says the caller reads the
 * design (its page is still there), whatever of that work still runs is
 * overtaken, and no open waits for it again; a caller that went away
 * overtakes nothing. At once when there is none.
 */
export async function linkedSettled(
  id: ProjectId,
  goesOn: () => boolean = () => true,
): Promise<void> {
  const entries = [...(closing.get(id) ?? [])].filter((entry) => !entry.overtaken);
  if (entries.length === 0) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const ended = Promise.all(entries.map((entry) => entry.done.catch(() => {}))).then(() => true);
  const late = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), LINKED_CLOSE_WAIT_MS);
  });
  const settled = await Promise.race([ended, late]);
  clearTimeout(timer);
  if (!settled && goesOn()) for (const entry of entries) entry.overtaken = true;
}

/**
 * What a design waits for before it reads anything to open (`ProjectPage`):
 * closing autosavers (`allSaved`), then its own closed pages' linked work.
 * `goesOn` says whether the page is still there to read (see `linkedSettled`).
 */
export async function settledForOpen(
  id: ProjectId,
  goesOn: () => boolean = () => true,
): Promise<void> {
  await allSaved();
  await linkedSettled(id, goesOn);
}
