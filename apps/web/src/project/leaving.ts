/**
 * A page going into the back/forward cache while it holds or waits for a
 * design's editing lock (ADR-0170 rule 10). A cached page keeps its Web Locks,
 * and a tab already waiting for one never gets it while the page sits there,
 * so the page lets go on the way in, in this order: every editing page puts
 * its rescue copy (`beforeLeaving`); then the page stops writing
 * (`pageWrites()` turns false: the storage, the linked folder and the rescue
 * store start no write and land none still open at their next step); then
 * its locks go. What it had not stored is in the rescue copy, which the next
 * tab to edit the design puts in first. If any copy could not be put, the page
 * does none of this: it keeps writing and keeps its locks, as a cached page
 * did before. A page that let go never goes on as if it edited: whatever
 * brings it back (`pageshow`, or turning visible without one) reloads it.
 */

const rescuers = new Set<() => boolean>();
let writing = true;

/** Whether this page still writes anything (false once it let go on the way into the cache). */
export const pageWrites = (): boolean => writing;

/**
 * `rescue` puts an editing page's rescue copy if it has anything unsaved, and
 * says whether what it has is safe (false: the copy could not be put); it runs
 * before the page lets go.
 */
export function beforeLeaving(rescue: () => boolean): () => void {
  rescuers.add(rescue);
  return () => void rescuers.delete(rescue);
}

/**
 * Has the page let go of its locks (`leave`, given what it does first) on its
 * way into the back/forward cache, and reload whenever it comes back from that.
 */
export function watchLeaving(
  leave: (first: () => boolean) => boolean,
  target: Pick<Window, 'addEventListener'> & { reload(): void } = {
    addEventListener: (...args: Parameters<Window['addEventListener']>) =>
      window.addEventListener(...args),
    reload: () => location.reload(),
  },
  visible: () => boolean = () => document.visibilityState === 'visible',
): void {
  let left = false;
  let reloading = false;
  target.addEventListener('pagehide', (event) => {
    if (!(event as PageTransitionEvent).persisted || left) return;
    left = leave(() => {
      // Every copy is tried; one that failed keeps the page as it is.
      const safe = [...rescuers].map((rescue) => rescue()).every(Boolean);
      if (safe) writing = false;
      return safe;
    });
  });
  const back = () => {
    if (!left || reloading) return;
    reloading = true;
    target.reload();
  };
  target.addEventListener('pageshow', (event) => {
    if ((event as PageTransitionEvent).persisted) back();
  });
  target.addEventListener('visibilitychange', () => {
    if (visible()) back();
  });
}

/** For tests: a page that writes again, with no rescuers. */
export function resetLeaving(): void {
  rescuers.clear();
  writing = true;
}
