/**
 * Test doubles for the editing tab (ADR-0170): a lock manager shared by fake
 * tabs, with the Web Locks rules the module relies on (exclusive locks, a
 * first-come queue, `ifAvailable`, `signal`, `query`, and a closed tab's locks
 * let go of), and a channel between them that can drop messages.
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

  const next = (name: string) => {
    if (holders.has(name)) return;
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
    const result = Promise.resolve().then(() => callback({ name }));
    const free = () => {
      if (holders.get(name)?.client === client) holders.delete(name);
      next(name);
    };
    void Promise.race([
      result.then(
        () => {},
        () => {},
      ),
      done,
    ]).then(free);
    return result;
  };

  return {
    /** A tab: its own client id, its locks let go of by `crash`. */
    tab(): TabLocks & { crash(): void; client: number } {
      const client = nextClient++;
      return {
        client,
        request(name, options, callback) {
          if (dead.has(client)) return new Promise(() => {});
          if (!holders.has(name)) return run(name, client, callback);
          if (options.ifAvailable) return Promise.resolve().then(() => callback(null));
          return new Promise((resolve, reject) => {
            const queue = queues.get(name) ?? [];
            queues.set(name, queue);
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
        async query() {
          return { held: [...holders.keys()].map((name) => ({ name })) };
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
  };
}

/** A channel between fake tabs; `drop` loses every message from then on. */
export function fakeChannelHub() {
  const tabs = new Set<Set<(message: TabMessage) => void>>();
  let dropping = false;
  return {
    channel(): TabChannel & { close(): void } {
      const listeners = new Set<(message: TabMessage) => void>();
      tabs.add(listeners);
      return {
        post(message) {
          if (dropping) return;
          for (const other of tabs) {
            if (other === listeners) continue;
            for (const listener of other) queueMicrotask(() => listener(message));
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
  };
}
