/**
 * One editing tab per design (ADR-0170). A design open in two tabs of one
 * browser (or a tab and the installed app's window) is edited in one of them,
 * the **editing tab**; the others show it read-only. The truth is a Web Lock
 * per design, `extrudo-editing:<id>`, which every tab of the origin sees and
 * the browser lets go of when a tab closes or crashes. Messages between tabs
 * (a `BroadcastChannel`) are only hints: a take-over asks through one, but
 * what decides is who holds the lock. The lock is never stolen.
 *
 * The lock is held by the tab, not by a page: a design left and opened again
 * in the same tab (or mounted twice by React's StrictMode) keeps it, and it is
 * let go of only once no page of the tab shows the design for editing and the
 * last saves and linked-file work of the pages that did have ended (`tails`),
 * with no bound, so a tab that stopped editing never writes beside the next.
 *
 * A read-only tab waits in the lock's queue: when it is granted, the editing
 * tab went away, and the read-only tab keeps the lock (so exactly one of
 * several read-only tabs hears of it) and says so; it becomes the editing tab
 * only once the person asks ("Edit here"), and loads the design as stored then.
 *
 * Where the browser has no Web Locks (`webLock` falls back to a lock within the
 * tab), on the desktop and in the in-memory platform, every page edits
 * (`ALWAYS_EDITING`): the app behaves as before.
 */
import type { ProjectId } from '@extrudo/storage';
import { createStore, type StoreApi } from 'zustand/vanilla';

/** What of the Web Locks API the editing tab uses: `navigator.locks`, or a fake in tests. */
export interface TabLocks {
  request<T>(
    name: string,
    options: { ifAvailable?: boolean; signal?: AbortSignal },
    callback: (lock: unknown) => Promise<T> | T,
  ): Promise<T>;
  query(): Promise<{ held?: readonly { name?: string }[] }>;
}

/** The messages tabs send each other about a design: hints, never the truth. */
export type TabMessage =
  /**
   * "Edit here instead": the asking tab wants the editing tab to hand over. The
   * editing tab may answer until `until` (`Date.now()` time), a little before
   * the asking tab gives up.
   */
  | { type: 'take-over'; id: string; from: string; until: number }
  /** The editing tab has stored its changes in time and hands over now. */
  | { type: 'working'; id: string; to: string }
  /** The editing tab can't store its changes (autosave in error): it keeps editing. */
  | { type: 'cannot-save'; id: string; to: string };

export interface TabChannel {
  post(message: TabMessage): void;
  /** Returns the unsubscribe. */
  listen(listener: (message: TabMessage) => void): () => void;
}

/**
 * - `pending`: not known yet (the claim is on its way).
 * - `editing`: this page edits the design.
 * - `elsewhere`: another tab edits it; this page shows it read-only.
 * - `closed`: the editing tab went away and this page holds the lock, read-only
 *   until the person asks to edit here.
 */
export type SeatRole = 'pending' | 'editing' | 'elsewhere' | 'closed';

export interface SeatState {
  role: SeatRole;
  /** A take-over is on its way ("Edit here instead" was clicked). */
  asking: boolean;
}

/** How a take-over ended. */
export type TakeOver =
  /** This page holds the lock now: it loads the stored design and edits. */
  | 'granted'
  /** The editing tab can't store its changes: it keeps editing. */
  | 'cannot-save'
  /** The editing tab didn't answer in time (a frozen background tab): it keeps editing. */
  | 'no-answer'
  /** Nothing to take over (this page edits, or holds the lock), or it went away. */
  | 'none';

/** One project page's place in the design's editing (one per page, `ProjectPage`). */
export interface EditingSeat extends StoreApi<SeatState> {
  /** Claims the design for editing in this tab: true when this page edits it. */
  claim(): Promise<boolean>;
  /** In `closed`: this page becomes the editing tab (it holds the lock). */
  editHere(): boolean;
  /** In `elsewhere`: asks the editing tab to hand over, and waits for the lock. */
  takeOver(): Promise<TakeOver>;
  /**
   * While this page edits: what a take-over asks of it. `handler` stores the
   * design (or says it can't: false); when it has, and `request.inTime()`
   * still says the asking tab waits, it calls `request.accept()`, ends this
   * page's editing and calls `handOver`. Returns the unsubscribe.
   */
  onTakeOver(handler: TakeOverHandler): () => void;
  /**
   * This page stopped editing for a take-over: the lock goes once the editing
   * page's saves and linked work have ended (`tails`), and no other page of
   * this tab may reuse it meanwhile; then this page waits as a read-only one.
   */
  handOver(): void;
  /** The page went away: its claim ends (after `tails`), its waiting stops. */
  close(): void;
}

/** What a take-over asks of the editing page (`EditingSeat.onTakeOver`). */
export type TakeOverHandler = (request: {
  /** Whether the asking tab still waits for the answer. */
  inTime(): boolean;
  /** Says the page hands over now (the answer the asking tab waits for). */
  accept(): void;
}) => Promise<boolean>;

export interface EditingTabs {
  seat(id: ProjectId): EditingSeat;
}

/** What the asking tab says when a take-over is refused (a toast; it stays read-only). */
export const TAKE_OVER_REFUSED = {
  'cannot-save':
    "The other tab can't save its changes right now, so it keeps editing. This tab stays read-only.",
  'no-answer': "The other tab didn't answer, so it keeps editing. This tab stays read-only.",
} as const;

/**
 * How long an editing tab has to store its changes and answer a take-over
 * before it counts as not answering; it stops trying `TAKE_OVER_MARGIN_MS`
 * before, so an answer on its way doesn't cross the asking tab's give-up.
 */
export const TAKE_OVER_ANSWER_MS = 3000;
const TAKE_OVER_MARGIN_MS = 500;

const lockName = (id: string) => `extrudo-editing:${id}`;
/** Held by a tab while it takes over: a read-only tab granted the lock meanwhile lets it go. */
const askName = (id: string) => `extrudo-editing-ask:${id}`;

/** The tab's hold on a design's lock, shared by the pages of the tab. */
interface Holding {
  /** Pages of this tab that edit with it (or, read-only, hold it in `closed`). */
  users: number;
  /** Saves and linked work of pages that stopped using it, still running. */
  tails: Set<Promise<unknown>>;
  /** Handed over: no page of this tab may reuse it. */
  promised: boolean;
  gone: boolean;
  letGo(): void;
}

export interface EditingTabsOptions {
  locks: TabLocks;
  channel: TabChannel;
  /**
   * What a page that stopped editing `id` leaves running: in the app its
   * closing autosaver's last save (`allSaved`) and its linked-file work
   * (`linkedEnded`). Read a task after the page went away, once its cleanups
   * have registered them.
   */
  tails(id: ProjectId): Promise<unknown>;
  /** This tab's name in messages. */
  tabId?: string;
  answerMs?: number;
}

export function createEditingTabs(options: EditingTabsOptions): EditingTabs {
  const { locks, channel, tails } = options;
  const tabId = options.tabId ?? Math.random().toString(36).slice(2);
  const answerMs = options.answerMs ?? TAKE_OVER_ANSWER_MS;
  const held = new Map<string, Holding>();
  const claiming = new Map<string, Promise<Holding | undefined>>();

  /**
   * Requests the lock; resolves with the tab's new hold once granted, or
   * undefined: not available (`ifAvailable`), or `keep` said to let it go.
   */
  const acquire = (
    id: string,
    request: { ifAvailable?: boolean; signal?: AbortSignal },
    keep: () => Promise<boolean> | boolean = () => true,
  ) =>
    new Promise<Holding | undefined>((resolve, reject) => {
      locks
        .request(lockName(id), request, async (lock) => {
          if (!lock || request.signal?.aborted || !(await keep())) {
            resolve(undefined);
            return;
          }
          let letGo = () => {};
          const kept = new Promise<void>((r) => {
            letGo = r;
          });
          const holding: Holding = {
            users: 0,
            tails: new Set(),
            promised: false,
            gone: false,
            letGo,
          };
          held.set(id, holding);
          resolve(holding);
          await kept;
        })
        .catch(reject);
    });

  const settle = (id: string, holding: Holding) => {
    if (holding.gone || holding.users > 0 || holding.tails.size > 0) return;
    holding.gone = true;
    if (held.get(id) === holding) held.delete(id);
    holding.letGo();
  };

  /** A page stops using `holding`: it goes once nothing of that page runs any more. */
  const release = (id: ProjectId, holding: Holding) => {
    // A task later: the page's own cleanups (its autosaver's close, its linked
    // project's close) run in the same commit, maybe after this one.
    setTimeout(() => {
      const tail = tails(id).catch(() => {});
      holding.tails.add(tail);
      holding.users--;
      void tail.then(() => {
        holding.tails.delete(tail);
        settle(id, holding);
      });
    }, 0);
  };

  /** The tab's hold for a new editing page: its own, or the lock if nobody holds it. */
  const take = (id: ProjectId): Promise<Holding | undefined> => {
    const known = held.get(id);
    if (known) return Promise.resolve(known.promised ? undefined : known);
    let inflight = claiming.get(id);
    if (!inflight) {
      const request = acquire(id, { ifAvailable: true });
      inflight = request;
      claiming.set(id, request);
      const done = () => {
        if (claiming.get(id) === request) claiming.delete(id);
      };
      request.then(done, done);
    }
    return inflight;
  };

  return {
    seat(id) {
      const state = createStore<SeatState>()(() => ({ role: 'pending', asking: false }));
      let holding: Holding | undefined;
      let closed = false;
      let watching: AbortController | undefined;
      let asking: { granted(): void; end(result: TakeOver): void } | undefined;
      let handler: TakeOverHandler | undefined;
      let handing = false;
      /** Set while asking: the editing tab answered, so the short wait ends. */
      let answered = () => {};

      const use = (h: Holding) => {
        h.users++;
        holding = h;
      };

      /** Waits in the lock's queue while this page is read-only. */
      const watch = () => {
        const controller = new AbortController();
        watching = controller;
        // A take-over elsewhere goes first: a page granted the lock while
        // another tab asks for it lets it go and queues again, behind it.
        const keep = async () => {
          if (asking) return true;
          const { held: locked = [] } = await locks.query();
          return !locked.some((lock) => lock.name === askName(id));
        };
        void (async () => {
          for (;;) {
            const got = await acquire(id, { signal: controller.signal }, keep).catch(
              () => undefined,
            );
            const stale = closed || watching !== controller || controller.signal.aborted;
            if (!got) {
              if (stale) return;
              continue;
            }
            if (stale) {
              settle(id, got);
              return;
            }
            watching = undefined;
            use(got);
            if (asking) {
              state.setState({ role: 'editing' });
              asking.granted();
            } else {
              state.setState({ role: 'closed' });
            }
            return;
          }
        })();
      };

      const stopListening = channel.listen((message) => {
        if (message.id !== id || closed) return;
        if (message.type === 'take-over') {
          if (state.getState().role !== 'editing' || !handler || handing) return;
          // Heard too late (a tab the browser froze, woken): the asker gave up.
          const inTime = () => Date.now() <= message.until;
          if (!inTime()) return;
          const run = handler;
          handing = true;
          void run({
            inTime,
            accept: () => channel.post({ type: 'working', id, to: message.from }),
          })
            .catch(() => false)
            .then((handed) => {
              handing = false;
              if (!handed) channel.post({ type: 'cannot-save', id, to: message.from });
            });
          return;
        }
        if (message.to !== tabId || !asking) return;
        if (message.type === 'cannot-save') asking.end('cannot-save');
        else if (message.type === 'working') answered();
      });

      const seat: EditingSeat = Object.assign(state, {
        async claim() {
          const got = await take(id);
          if (got) {
            use(got);
            if (closed) {
              holding = undefined;
              release(id, got);
              return true;
            }
            state.setState({ role: 'editing' });
            return true;
          }
          if (!closed) {
            state.setState({ role: 'elsewhere' });
            watch();
          }
          return false;
        },
        editHere() {
          if (state.getState().role !== 'closed' || !holding) return false;
          state.setState({ role: 'editing' });
          return true;
        },
        async takeOver(): Promise<TakeOver> {
          if (state.getState().role !== 'elsewhere' || asking || closed) return 'none';
          state.setState({ asking: true });
          try {
            return await locks.request(askName(id), {}, () => {
              if (closed) return 'none' as TakeOver;
              if (state.getState().role !== 'elsewhere') return 'none' as TakeOver;
              return new Promise<TakeOver>((resolve) => {
                let timer: ReturnType<typeof setTimeout> | undefined = setTimeout(
                  () => end('no-answer'),
                  answerMs,
                );
                const end = (result: TakeOver) => {
                  clearTimeout(timer);
                  timer = undefined;
                  asking = undefined;
                  answered = () => {};
                  resolve(result);
                };
                answered = () => {
                  clearTimeout(timer);
                  timer = undefined;
                };
                asking = { granted: () => end('granted'), end };
                // The editing tab stops trying a little before this tab gives up.
                const margin = Math.min(TAKE_OVER_MARGIN_MS, answerMs / 4);
                const until = Date.now() + answerMs - margin;
                channel.post({ type: 'take-over', id, from: tabId, until });
              });
            });
          } finally {
            asking = undefined;
            state.setState({ asking: false });
          }
        },
        onTakeOver(next: TakeOverHandler) {
          handler = next;
          return () => {
            if (handler === next) handler = undefined;
          };
        },
        handOver() {
          const h = holding;
          if (!h || closed) return;
          h.promised = true;
          holding = undefined;
          handler = undefined;
          state.setState({ role: 'elsewhere' });
          release(id, h);
          watch();
        },
        close() {
          if (closed) return;
          closed = true;
          stopListening();
          watching?.abort();
          watching = undefined;
          asking?.end('none');
          handler = undefined;
          if (holding) {
            const h = holding;
            holding = undefined;
            release(id, h);
          }
        },
      });
      return seat;
    },
  };
}

/** Every page edits (no Web Locks, the desktop, the in-memory platform). */
export const ALWAYS_EDITING: EditingTabs = {
  seat() {
    const state = createStore<SeatState>()(() => ({ role: 'pending', asking: false }));
    return Object.assign(state, {
      async claim() {
        state.setState({ role: 'editing' });
        return true;
      },
      editHere: () => false,
      takeOver: async (): Promise<TakeOver> => 'none',
      onTakeOver: () => () => {},
      handOver() {},
      close() {},
    });
  },
};

/** A `BroadcastChannel` as the tabs' channel; where there is none, messages go nowhere. */
export function broadcastChannel(name = 'extrudo-editing'): TabChannel {
  if (typeof BroadcastChannel === 'undefined') return { post() {}, listen: () => () => {} };
  const channel = new BroadcastChannel(name);
  const listeners = new Set<(message: TabMessage) => void>();
  channel.onmessage = (event: MessageEvent<TabMessage>) => {
    for (const listener of listeners) listener(event.data);
  };
  return {
    post: (message) => channel.postMessage(message),
    listen(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

/**
 * The web's editing tabs, or undefined where the browser has no Web Locks (the
 * same test as `webLock`): then every tab edits, as before.
 */
export function webEditingTabs(
  tails: (id: ProjectId) => Promise<unknown>,
): EditingTabs | undefined {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  if (!locks) return undefined;
  return createEditingTabs({
    locks: {
      request: (name, options, callback) => locks.request(name, options, callback),
      query: () => locks.query(),
    },
    channel: broadcastChannel(),
    tails,
  });
}
