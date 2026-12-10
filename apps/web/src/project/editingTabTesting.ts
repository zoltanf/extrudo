/**
 * Test doubles for the editing tab (ADR-0170): a lock manager shared by fake
 * tabs, with the Web Locks rules the module relies on (exclusive locks, a
 * first-come queue, `ifAvailable`, `signal`, `query`, and a closed tab's locks
 * let go of), and a channel between them that can drop messages. As in the
 * spec's "grantable", a request is granted at once only when nobody holds the
 * lock and nobody waits for it: `ifAvailable` answers null behind a queued
 * request too, and a request with an aborted signal is rejected.
 *
 * Between tabs, a lock grant and a message have no order: a test can hold
 * grants (`holdGrants`) or messages (`hold`) back and let them go in the order
 * it needs, and hold `query` answers back (`holdQueries`, each answering what
 * was held when it was asked), so another tab's message lands while a tab is
 * still deciding whether to keep a lock it was granted. A tab can be frozen
 * (`freeze`, as in the back/forward cache): a lock granted to it is held, but
 * its callback runs only once it is thawed.
 */
import type { TabChannel, TabLocks, TabMessage } from './editingTab';

interface Waiter {
  client: number;
  grant(): void;
}

export function fakeLockManager() {
  const holders = new Map<string, { client: number; release(): void }>();
  const queues = new Map<string, Waiter[]>();
  const dead = new Set<number>();
  let nextClient = 1;
  let grantsHeld: string[] | undefined;
  let queriesHeld: (() => void)[] | undefined;
  const frozen = new Map<number, { thawed: Promise<void>; thaw(): void }>();

  const next = (name: string) => {
    if (holders.has(name)) return;
    if (grantsHeld) {
      grantsHeld.push(name);
      return;
    }
    const queue = queues.get(name) ?? [];
    const waiter = queue.shift();
    waiter?.grant();
  };

  const run = <T>(
    name: string,
    client: number,
    callback: (lock: unknown) => Promise<T> | T,
  ): Promise<T> => {
    let release = () => {};
    const done = new Promise<void>((r) => {
      release = r;
    });
    holders.set(name, { client, release });
    const thawed = frozen.get(client)?.thawed ?? Promise.resolve();
    const result = thawed.then(() => callback({ name }));
    const free = () => {
      if (holders.get(name)?.client === client) holders.delete(name);
      next(name);
    };
    // As in the spec, the lock is let go of when the callback's promise
    // settles, before the request's promise does.
    const ended = Promise.race([
      result.then(
        () => {},
        () => {},
      ),
      done,
    ]).then(free);
    return ended.then(() => result);
  };

  return {
    /** A tab: its own client id, its locks let go of by `crash`. */
    tab(): TabLocks & { crash(): void; freeze(): void; thaw(): void; client: number } {
      const client = nextClient++;
      return {
        client,
        request(name, options, callback) {
          if (dead.has(client)) return new Promise(() => {});
          if (options.signal?.aborted) {
            return Promise.reject(new DOMException('Aborted', 'AbortError'));
          }
          const queue = queues.get(name) ?? [];
          queues.set(name, queue);
          // Grantable (the spec's word): nobody holds it and nobody waits for it.
          if (!holders.has(name) && queue.length === 0) return run(name, client, callback);
          if (options.ifAvailable) return Promise.resolve().then(() => callback(null));
          return new Promise((resolve, reject) => {
            const waiter: Waiter = {
              client,
              grant: () => run(name, client, callback).then(resolve, reject),
            };
            queue.push(waiter);
            options.signal?.addEventListener('abort', () => {
              const at = queue.indexOf(waiter);
              if (at >= 0) {
                queue.splice(at, 1);
                reject(new DOMException('Aborted', 'AbortError'));
              }
            });
          });
        },
        query() {
          const answer = { held: [...holders.keys()].map((name) => ({ name })) };
          if (!queriesHeld) return Promise.resolve(answer);
          const waiting = queriesHeld;
          return new Promise((resolve) => waiting.push(() => resolve(answer)));
        },
        freeze() {
          let thaw = () => {};
          const thawed = new Promise<void>((r) => {
            thaw = r;
          });
          frozen.set(client, { thawed, thaw });
        },
        thaw() {
          frozen.get(client)?.thaw();
          frozen.delete(client);
        },
        crash() {
          dead.add(client);
          for (const queue of queues.values()) {
            for (let i = queue.length - 1; i >= 0; i--) {
              if (queue[i]?.client === client) queue.splice(i, 1);
            }
          }
          for (const [name, holder] of [...holders]) {
            if (holder.client === client) {
              holders.delete(name);
              holder.release();
              next(name);
            }
          }
        },
      };
    },
    held: (name: string) => holders.has(name),
    holder: (name: string) => holders.get(name)?.client,
    /** Grants of released locks wait until `releaseGrants`. */
    holdGrants() {
      grantsHeld ??= [];
    },
    releaseGrants() {
      const names = grantsHeld ?? [];
      grantsHeld = undefined;
      for (const name of names) next(name);
    },
    /** `query` answers wait until `releaseQueries`. */
    holdQueries() {
      queriesHeld ??= [];
    },
    releaseQueries() {
      const waiting = queriesHeld ?? [];
      queriesHeld = undefined;
      for (const answer of waiting) answer();
    },
  };
}

/**
 * A channel between fake tabs; `drop` loses every message from then on,
 * `delay(ms)` delivers each later by that much (a timer), and `hold` keeps
 * messages until `release` delivers them, in order.
 */
export function fakeChannelHub() {
  const tabs = new Set<Set<(message: TabMessage) => void>>();
  let dropping = false;
  let lag = 0;
  let held: (() => void)[] | undefined;
  return {
    channel(): TabChannel & { close(): void } {
      const listeners = new Set<(message: TabMessage) => void>();
      tabs.add(listeners);
      return {
        post(message) {
          if (dropping) return;
          for (const other of tabs) {
            if (other === listeners) continue;
            for (const listener of other) {
              const deliver = () => listener(message);
              if (held) held.push(deliver);
              else if (lag > 0) setTimeout(deliver, lag);
              else queueMicrotask(deliver);
            }
          }
        },
        listen(listener) {
          listeners.add(listener);
          return () => void listeners.delete(listener);
        },
        close: () => void tabs.delete(listeners),
      };
    },
    drop() {
      dropping = true;
    },
    delay(ms: number) {
      lag = ms;
    },
    hold() {
      held ??= [];
    },
    release() {
      const waiting = held ?? [];
      held = undefined;
      for (const deliver of waiting) queueMicrotask(deliver);
    },
  };
}
