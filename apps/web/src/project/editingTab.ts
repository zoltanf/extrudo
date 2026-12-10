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
 * A tab that holds the lock without editing never stands in the way: another
 * tab that opens the design, or asks to edit it, gets the lock from it at once
 * (`ask`, answered by letting go), and it waits read-only again.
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
   * A tab asks for the lock: one opening the design (`takeOver` false), or
   * "Edit here instead" (true). Answers count until `until` (`Date.now()`
   * time), a little before the asking tab gives up; `req` names the request,
   * and every answer carries it.
   */
  | { type: 'ask'; id: string; from: string; req: string; until: number; takeOver: boolean }
  /**
   * The lock comes: the editing tab stored its changes and hands over, or a
   * tab that held the lock without editing let it go.
   */
  | { type: 'handing-over'; id: string; to: string; req: string }
  /** The editing tab can't store its changes (a save failed): it keeps editing. */
  | { type: 'cannot-save'; id: string; to: string; req: string }
  /** To a tab opening the design: it is edited here, so it opens read-only. */
  | { type: 'editing'; id: string; to: string; req: string };

export interface TabChannel {
  post(message: TabMessage): void;
  /** Returns the unsubscribe. */
  listen(listener: (message: TabMessage) => void): () => void;
}

/**
 * - `pending`: not known yet (the claim is on its way).
 * - `editing`: this page edits the design (or is loading it to).
 * - `elsewhere`: another tab holds the lock; this page shows it read-only.
 * - `closed`: the editing tab went away and this page holds the lock, read-only
 *   until the person asks to edit here.
 */
export type SeatRole = 'pending' | 'editing' | 'elsewhere' | 'closed';

export interface SeatState {
  role: SeatRole;
  /** A take-over is on its way ("Edit here instead" was clicked, or its answer came late). */
  asking: boolean;
}

/** How a take-over ended. */
export type TakeOver =
  /** This page holds the lock now (its role is `editing`): it loads the stored design and edits. */
  | 'granted'
  /** The editing tab can't store its changes: it keeps editing. */
  | 'cannot-save'
  /** No answer in time (a frozen background tab, a lost message): nothing changed here. */
  | 'no-answer'
  /** Nothing to take over (this page edits, or holds the lock), or it went away. */
  | 'none';

/** What the editing page did with a take-over (`TakeOverHandler`). */
export type HandOver =
  /** It called `accept` and stopped editing. */
  | 'handed'
  /** Storing failed: the asking tab hears "can't save"; this page keeps editing. */
  | 'cannot-save'
  /** Too late, or it couldn't (a throw): it keeps editing, and says nothing. */
  | 'kept';

/** One project page's place in the design's editing (one per page, `ProjectPage`). */
export interface EditingSeat extends StoreApi<SeatState> {
  /**
   * Claims the design for editing in this tab: true when this page edits it.
   * Held by a tab that doesn't edit it, the lock is asked for and comes within
   * `OPEN_ANSWER_MS`; held by an editing tab, the answer is false at once.
   */
  claim(): Promise<boolean>;
  /** In `closed`: this page becomes the editing tab (it holds the lock). */
  editHere(): boolean;
  /**
   * In `elsewhere`: asks the holder to hand over. When it does, the role
   * turns `editing` once the lock is here, also after a late answer.
   */
  takeOver(): Promise<TakeOver>;
  /** Back from `editing` to `closed`: loading the design to edit it failed. */
  back(): void;
  /**
   * While this page edits: what a take-over asks of it. `handler` checks it
   * can store the design and, while `request.inTime()` still says the asking
   * tab waits, calls `request.accept()`, ends this page's editing and calls
   * `handOver`. Returns the unsubscribe.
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
}) => Promise<HandOver>;

export interface EditingTabs {
  seat(id: ProjectId): EditingSeat;
  /**
   * Runs `work` while holding `id`'s lock, if no tab holds it now; false
   * without running it otherwise (the start-up recovery of rescue copies).
   */
  ifFree(id: ProjectId, work: () => Promise<void>): Promise<boolean>;
  /**
   * The page goes into the back/forward cache: every lock of the tab goes
   * now and every page stops waiting, tails or not (a cached page runs
   * nothing). True when there was any; the page reloads when it comes back.
   */
  leave(): boolean;
}

/** What the asking tab says when a take-over is refused (a toast; it stays read-only). */
export const TAKE_OVER_REFUSED = {
  'cannot-save':
    "The other tab can't save its changes right now, so it keeps editing. This tab stays read-only.",
  'no-answer': "The other tab didn't answer. This tab stays read-only.",
} as const;

/**
 * How long an editing tab has to store its changes and answer a take-over
 * before it counts as not answering; it stops trying `TAKE_OVER_MARGIN_MS`
 * before, so an answer on its way doesn't cross the asking tab's give-up.
 */
export const TAKE_OVER_ANSWER_MS = 3000;
/**
 * How long a page opening a design held by another tab waits to hear whether
 * that tab edits it (then it opens read-only at once) or not (then the lock
 * comes): only a tab that can't answer (frozen, gone mid-message) costs it.
 */
export const OPEN_ANSWER_MS = 1500;
const TAKE_OVER_MARGIN_MS = 500;
/** A waiting page that let the lock go for another tab's request queues again after this. */
const YIELD_MS = 50;

const lockName = (id: string) => `extrudo-editing:${id}`;
/** Held by a tab while it asks for the lock: a waiting tab granted it meanwhile lets it go. */
const askName = (id: string) => `extrudo-editing-ask:${id}`;
const randomId = () => Math.random().toString(36).slice(2);
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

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
   * closing autosaver's last save and versions (`allStored(id)`) and its
   * linked-file work (`linkedEnded`). Read a task after the page went away,
   * once its cleanups have registered them.
   */
  tails(id: ProjectId): Promise<unknown>;
  /** This tab's name in messages. */
  tabId?: string;
  answerMs?: number;
  openMs?: number;
}

export function createEditingTabs(options: EditingTabsOptions): EditingTabs {
  const { locks, channel, tails } = options;
  const tabId = options.tabId ?? randomId();
  const answerMs = options.answerMs ?? TAKE_OVER_ANSWER_MS;
  const openMs = options.openMs ?? OPEN_ANSWER_MS;
  const held = new Map<string, Holding>();
  const claiming = new Map<string, Promise<Holding | undefined>>();
  /** How each live seat stops when the page goes into the back/forward cache. */
  const seats = new Set<() => void>();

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
    leave() {
      const any = seats.size > 0 || held.size > 0;
      for (const stop of [...seats]) stop();
      for (const [id, holding] of [...held]) {
        holding.gone = true;
        held.delete(id);
        holding.letGo();
      }
      return any;
    },
    async ifFree(id, work) {
      return locks.request(lockName(id), { ifAvailable: true }, async (lock) => {
        if (!lock) return false;
        await work();
        return true;
      });
    },
    seat(id) {
      const state = createStore<SeatState>()(() => ({ role: 'pending', asking: false }));
      let holding: Holding | undefined;
      let closed = false;
      let watching: AbortController | undefined;
      /** This page's request on its way: its id, how it ends, and "an answer came". */
      let asking:
        | { req: string; end(result: TakeOver | 'editing'): void; answered(): void }
        | undefined;
      /** Ids of this page's requests. */
      const mine = new Set<string>();
      /** Requests answered "handing over": the lock comes, and makes this page the editing one. */
      const promised = new Set<string>();
      /** Other tabs' requests heard, until they stop waiting. */
      const heard = new Map<string, number>();
      let handler: TakeOverHandler | undefined;
      let handing = false;

      const use = (h: Holding) => {
        h.users++;
        holding = h;
      };
      const reply = (type: 'handing-over' | 'cannot-save' | 'editing', to: TabMessage) => {
        if (to.type === 'ask') channel.post({ type, id, to: to.from, req: to.req });
      };
      /** Whether the lock, granted now, is this page's to edit with. */
      const forMe = () => !!asking || promised.size > 0;
      /** Whether another tab asks for the lock now: then a waiting page lets it go. */
      const othersAsk = async () => {
        const now = Date.now();
        for (const [req, until] of heard) if (until < now) heard.delete(req);
        if (heard.size > 0) return true;
        const { held: locked = [] } = await locks.query();
        return locked.some((lock) => lock.name === askName(id));
      };
      /** The lock is here and this page edits with it. */
      const granted = () => {
        promised.clear();
        state.setState({ role: 'editing', asking: false });
        asking?.end('granted');
      };

      /** Waits in the lock's queue while this page is read-only. */
      const watch = () => {
        const controller = new AbortController();
        watching = controller;
        // A request elsewhere goes first: a page granted the lock while
        // another tab asks for it lets it go and queues again, behind it.
        const keep = async () => forMe() || !(await othersAsk());
        void (async () => {
          for (;;) {
            const got = await acquire(id, { signal: controller.signal }, keep).catch(
              () => undefined,
            );
            const stale = closed || watching !== controller || controller.signal.aborted;
            if (got && stale) {
              settle(id, got);
              return;
            }
            if (stale) return;
            if (!got) {
              await pause(YIELD_MS);
              continue;
            }
            watching = undefined;
            use(got);
            if (forMe()) granted();
            else state.setState({ role: 'closed' });
            return;
          }
        })();
      };

      /** Holding the lock without editing (`closed`): another tab asked, so it goes at once. */
      const yieldTo = (message: TabMessage) => {
        const h = holding;
        if (!h) return;
        holding = undefined;
        state.setState({ role: 'elsewhere' });
        // Nothing of an editing page runs on it: no tails to wait for.
        h.users--;
        settle(id, h);
        reply('handing-over', message);
        watch();
      };

      /**
       * Asks for the lock (`takeOver`: "Edit here instead"; else opening) and
       * waits up to `bound` for an answer, the wait for the ask lock included.
       * "Handing over" ends the bound: then it waits for the lock.
       */
      const ask = (takeOver: boolean, bound: number): Promise<TakeOver | 'editing'> => {
        const started = Date.now();
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), bound);
        return locks
          .request(askName(id), { signal: controller.signal }, () => {
            clearTimeout(timer);
            const role = state.getState().role;
            if (closed || (role !== 'elsewhere' && role !== 'pending')) return 'none' as const;
            const left = Math.max(0, started + bound - Date.now());
            return new Promise<TakeOver | 'editing'>((resolve) => {
              const req = randomId();
              mine.add(req);
              let wait: ReturnType<typeof setTimeout> | undefined;
              const current = {
                req,
                end: (result: TakeOver | 'editing') => {
                  clearTimeout(wait);
                  if (asking === current) asking = undefined;
                  resolve(result);
                },
                answered: () => clearTimeout(wait),
              };
              asking = current;
              wait = setTimeout(() => current.end('no-answer'), left);
              const margin = Math.min(TAKE_OVER_MARGIN_MS, left / 4);
              channel.post({
                type: 'ask',
                id,
                from: tabId,
                req,
                until: Date.now() + left - margin,
                takeOver,
              });
            });
          })
          .catch(() => 'no-answer' as const)
          .finally(() => clearTimeout(timer));
      };

      const stopListening = channel.listen((message) => {
        if (message.id !== id || closed) return;
        if (message.type === 'ask') {
          if (message.from === tabId) return;
          heard.set(message.req, message.until);
          const { role } = state.getState();
          if (role === 'closed' && holding) {
            yieldTo(message);
            return;
          }
          if (role !== 'editing') return;
          if (!message.takeOver) {
            reply('editing', message);
            return;
          }
          if (!handler || handing) return;
          // Heard too late (a tab the browser froze, woken): the asker gave up.
          const inTime = () => Date.now() <= message.until;
          if (!inTime()) return;
          const run = handler;
          handing = true;
          void run({ inTime, accept: () => reply('handing-over', message) })
            .catch((): HandOver => 'kept')
            .then((result) => {
              handing = false;
              if (result === 'cannot-save') reply('cannot-save', message);
            });
          return;
        }
        if (message.to !== tabId || !mine.has(message.req)) return;
        if (message.type === 'handing-over') {
          promised.add(message.req);
          if (asking?.req === message.req) asking.answered();
          // A late answer: the lock still comes, and makes this page the editing one.
          else if (state.getState().role === 'closed' && holding) granted();
          else if (state.getState().role === 'elsewhere') state.setState({ asking: true });
          return;
        }
        if (asking?.req !== message.req) return;
        asking.end(message.type === 'cannot-save' ? 'cannot-save' : 'editing');
      });

      /** The page went into the back/forward cache: it does nothing more (the tab lets go). */
      const stop = () => {
        closed = true;
        stopListening();
        watching?.abort();
        watching = undefined;
        asking?.end('none');
        promised.clear();
        handler = undefined;
        holding = undefined;
        seats.delete(stop);
      };
      seats.add(stop);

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
          if (closed) return false;
          // Held elsewhere: by an editing tab (it says so: read-only here), or
          // by one that doesn't edit (it lets go: this page edits).
          watch();
          await ask(false, openMs);
          if (closed) return false;
          const { role } = state.getState();
          if (role === 'editing') return true;
          // Granted while asking began: nobody edits, and this page opens the design.
          if (role === 'closed' && holding) {
            state.setState({ role: 'editing' });
            return true;
          }
          if (role === 'pending') state.setState({ role: 'elsewhere' });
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
            const result = await ask(true, answerMs);
            return result === 'editing' ? 'no-answer' : result;
          } finally {
            if (promised.size === 0 && !closed) state.setState({ asking: false });
          }
        },
        back() {
          if (state.getState().role === 'editing' && holding) state.setState({ role: 'closed' });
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
          state.setState({ role: 'elsewhere', asking: false });
          release(id, h);
          watch();
        },
        close() {
          if (closed) return;
          seats.delete(stop);
          closed = true;
          stopListening();
          watching?.abort();
          watching = undefined;
          asking?.end('none');
          promised.clear();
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
  leave: () => false,
  ifFree: async (_id, work) => {
    await work();
    return true;
  },
  seat() {
    const state = createStore<SeatState>()(() => ({ role: 'pending', asking: false }));
    return Object.assign(state, {
      async claim() {
        state.setState({ role: 'editing' });
        return true;
      },
      editHere: () => false,
      takeOver: async (): Promise<TakeOver> => 'none',
      back() {},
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
  const tabs = createEditingTabs({
    locks: {
      request: (name, options, callback) => locks.request(name, options, callback),
      query: () => locks.query(),
    },
    channel: broadcastChannel(),
    tails,
  });
  // The back/forward cache keeps a page's locks, and tabs already waiting for
  // one never get it while the page sits there (only a request made after it
  // went in evicts it): so a page going in lets go, and reloads coming back.
  let left = false;
  window.addEventListener('pagehide', (event) => {
    if (event.persisted) left = tabs.leave() || left;
  });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted && left) location.reload();
  });
  return tabs;
}
