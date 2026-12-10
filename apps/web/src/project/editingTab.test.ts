import type { ProjectId } from '@extrudo/storage';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ALWAYS_EDITING,
  createEditingTabs,
  type EditingTabs,
  type HandOver,
  webEditingTabs,
} from './editingTab';
import { fakeChannelHub, fakeLockManager } from './editingTabTesting';

const ID = 'p1' as ProjectId;
const LOCK = `extrudo-editing:${ID}`;
const ANSWER_MS = 60;
const OPEN_MS = 40;
/** Lets timers up to `ms` from now run, with every promise they lead to. */
const run = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

/** A browser: fake tabs sharing one lock manager and one channel. */
function browser() {
  const manager = fakeLockManager();
  const hub = fakeChannelHub();
  /** A tab (or a reloaded one: a new document); `tails` is what its closed pages leave running. */
  const open = (tails: () => Promise<unknown> = async () => {}) => {
    const locks = manager.tab();
    const channel = hub.channel();
    const tabs = createEditingTabs({ locks, channel, tails, answerMs: ANSWER_MS, openMs: OPEN_MS });
    /** The tab's document goes (closed, reloaded, crashed): its locks and its messages. */
    const crash = () => {
      locks.crash();
      channel.close();
    };
    return { tabs, locks, crash };
  };
  return { manager, hub, open };
}

/** A tail the test ends by hand. */
function gate() {
  let end = () => {};
  const done = new Promise<void>((r) => {
    end = r;
  });
  return { done, end };
}

/**
 * A page that hands over the way `ProjectPage` does: it stores (`store` says
 * how that went), and while the asker waits accepts and calls `handOver`.
 */
function handsOver(
  tabs: EditingTabs,
  store: () => Promise<HandOver | 'stored'> = async () => 'stored',
) {
  const seat = tabs.seat(ID);
  seat.onTakeOver(async (request) => {
    const stored = await store();
    if (stored !== 'stored') return stored;
    if (!request.inTime()) return 'kept';
    request.accept();
    seat.handOver();
    return 'handed';
  });
  return seat;
}

describe('editing tab (ADR-0170)', () => {
  it('lets the first tab edit and opens the design read-only in a second, at once', async () => {
    const { open, manager } = browser();
    const one = open().tabs.seat(ID);
    const two = open().tabs.seat(ID);
    expect(await one.claim()).toBe(true);
    // The editing tab says so: the second doesn't wait out its open bound.
    let answer: boolean | undefined;
    void two.claim().then((editing) => {
      answer = editing;
    });
    await run(1);
    expect(answer).toBe(false);
    expect(one.getState().role).toBe('editing');
    expect(two.getState().role).toBe('elsewhere');
    expect(manager.held(LOCK)).toBe(true);
  });

  it('opens read-only after the open bound when the editing tab says nothing', async () => {
    const { open, hub } = browser();
    const one = open().tabs.seat(ID);
    expect(await one.claim()).toBe(true);
    hub.drop();
    const two = open().tabs.seat(ID);
    let answer: boolean | undefined;
    void two.claim().then((editing) => {
      answer = editing;
    });
    await run(OPEN_MS - 1);
    expect(answer).toBeUndefined();
    await run(1);
    expect(answer).toBe(false);
    expect(one.getState().role).toBe('editing');
  });

  it('opens the design for editing again in the same tab, also while the closed page still writes', async () => {
    const { open, manager } = browser();
    const tail = gate();
    const { tabs, locks } = open(() => tail.done);
    const other = open().tabs.seat(ID);
    const first = tabs.seat(ID);
    expect(await first.claim()).toBe(true);
    first.close();
    await run(5);
    // The closed page's save is still running: the lock stays with this tab,
    // and the same tab reopens the design for editing with no read-only step.
    const again = tabs.seat(ID);
    const roles: string[] = [];
    again.subscribe((s) => roles.push(s.role));
    expect(await again.claim()).toBe(true);
    expect(roles).toEqual(['editing']);
    const claimed = other.claim();
    await run(OPEN_MS);
    expect(await claimed).toBe(false);
    again.close();
    await run(5);
    expect(manager.holder(LOCK)).toBe(locks.client);
    tail.end();
    await run(5);
    // Let go of only now; the waiting read-only tab gets it.
    expect(manager.holder(LOCK)).not.toBe(locks.client);
    expect(other.getState().role).toBe('closed');
  });

  it("survives StrictMode's mount, unmount, mount: the second mount edits", async () => {
    const { open } = browser();
    const { tabs } = open();
    const a = tabs.seat(ID);
    const claimA = a.claim();
    a.close();
    const b = tabs.seat(ID);
    expect(await b.claim()).toBe(true);
    await claimA;
    await run(5);
    const later = open().tabs.seat(ID).claim();
    await run(OPEN_MS);
    expect(await later).toBe(false);
  });

  it('keeps the lock until the closed editing page has stored everything, with no bound', async () => {
    const { open } = browser();
    const tail = gate();
    const one = open(() => tail.done).tabs.seat(ID);
    const two = open().tabs.seat(ID);
    await one.claim();
    void two.claim();
    await run(OPEN_MS);
    one.close();
    await run(60_000);
    expect(two.getState().role).toBe('elsewhere');
    tail.end();
    await run(5);
    expect(two.getState().role).toBe('closed');
  });

  it('tells a read-only tab when the editing tab crashed; it edits only when asked, and goes back if loading fails', async () => {
    const { open, manager } = browser();
    const first = open();
    const one = first.tabs.seat(ID);
    const second = open();
    const two = second.tabs.seat(ID);
    await one.claim();
    void two.claim();
    await run(OPEN_MS);
    first.crash();
    await run(5);
    expect(two.getState().role).toBe('closed');
    expect(two.editHere()).toBe(true);
    expect(two.getState().role).toBe('editing');
    // Reading the design failed: back to "The other tab was closed.", lock kept, and again.
    two.back();
    expect(two.getState().role).toBe('closed');
    expect(manager.holder(LOCK)).toBe(second.locks.client);
    expect(two.editHere()).toBe(true);
    // An editing tab answers a tab that opens the design: nobody else edits now.
    const third = open().tabs.seat(ID).claim();
    await run(1);
    expect(await third).toBe(false);
  });

  it('gives the lock to exactly one of several read-only tabs', async () => {
    const { open } = browser();
    const first = open();
    await first.tabs.seat(ID).claim();
    const seats = [open().tabs.seat(ID), open().tabs.seat(ID), open().tabs.seat(ID)];
    for (const seat of seats) void seat.claim();
    await run(OPEN_MS);
    first.crash();
    await run(20);
    expect(seats.map((s) => s.getState().role).sort()).toEqual([
      'closed',
      'elsewhere',
      'elsewhere',
    ]);
  });

  it('opens for editing, at once, a design whose lock a tab holds without editing (a reload of the editing tab)', async () => {
    const { open, manager } = browser();
    const first = open();
    await first.tabs.seat(ID).claim();
    const second = open();
    const two = second.tabs.seat(ID);
    const third = open();
    const three = third.tabs.seat(ID);
    void two.claim();
    void three.claim();
    await run(OPEN_MS);
    // The editing tab reloads: its document goes, one waiting tab gets the lock.
    first.crash();
    await run(5);
    expect([two.getState().role, three.getState().role].sort()).toEqual(['closed', 'elsewhere']);
    // The reloaded tab opens the design: it edits, well within the open bound.
    const reloaded = open();
    const back = reloaded.tabs.seat(ID);
    let answer: boolean | undefined;
    void back.claim().then((editing) => {
      answer = editing;
    });
    await run(OPEN_MS / 2);
    expect(answer).toBe(true);
    expect(back.getState().role).toBe('editing');
    expect(manager.holder(LOCK)).toBe(reloaded.locks.client);
    // Both others wait read-only ("Open in another tab."), none holds the lock.
    await run(200);
    expect([two.getState().role, three.getState().role]).toEqual(['elsewhere', 'elsewhere']);
    expect(manager.holder(LOCK)).toBe(reloaded.locks.client);
    // The editing tab goes away again: exactly one of them hears of it.
    reloaded.crash();
    await run(200);
    expect([two.getState().role, three.getState().role].sort()).toEqual(['closed', 'elsewhere']);
  });

  it('opens for editing a design the same tab left while a read-only tab waited (home screen and back)', async () => {
    const { open, manager } = browser();
    const first = open();
    const one = first.tabs.seat(ID);
    await one.claim();
    const two = open().tabs.seat(ID);
    void two.claim();
    await run(OPEN_MS);
    one.close();
    await run(5);
    expect(two.getState().role).toBe('closed');
    const again = first.tabs.seat(ID);
    const claimed = again.claim();
    await run(OPEN_MS / 2);
    expect(await claimed).toBe(true);
    expect(manager.holder(LOCK)).toBe(first.locks.client);
    expect(two.getState().role).toBe('elsewhere');
  });

  it('hands over at once on "Edit here instead" from a tab that holds the lock without editing', async () => {
    const { open, manager } = browser();
    const first = open();
    await first.tabs.seat(ID).claim();
    const second = open();
    const two = second.tabs.seat(ID);
    const third = open();
    const three = third.tabs.seat(ID);
    void two.claim();
    await run(OPEN_MS);
    void three.claim();
    await run(OPEN_MS);
    first.crash();
    await run(5);
    expect(two.getState().role).toBe('closed');
    let result: string | undefined;
    void three.takeOver().then((r) => {
      result = r;
    });
    await run(5);
    expect(result).toBe('granted');
    expect(three.getState()).toEqual({ role: 'editing', asking: false });
    expect(two.getState().role).toBe('elsewhere');
    expect(manager.holder(LOCK)).toBe(third.locks.client);
  });

  it('hands over on "Edit here instead": the editing tab stores, turns read-only, then the asker edits', async () => {
    const { open, manager } = browser();
    const tail = gate();
    const first = open(() => tail.done);
    const one = handsOver(first.tabs);
    const second = open();
    const two = second.tabs.seat(ID);
    await one.claim();
    void two.claim();
    await run(OPEN_MS);
    const asked = two.takeOver();
    expect(two.getState().asking).toBe(true);
    await run(10_000);
    // The editing tab turned read-only, but its last save still runs: the
    // asker waits (and never two tabs edit).
    expect(one.getState().role).toBe('elsewhere');
    expect(two.getState().role).toBe('elsewhere');
    expect(manager.holder(LOCK)).toBe(first.locks.client);
    tail.end();
    await run(5);
    expect(await asked).toBe('granted');
    expect(two.getState()).toEqual({ role: 'editing', asking: false });
    expect(manager.holder(LOCK)).toBe(second.locks.client);
    expect(one.getState().role).toBe('elsewhere');
  });

  it('gives a take-over to the asker, not to a read-only tab that waited longer', async () => {
    const { open } = browser();
    const one = handsOver(open().tabs);
    await one.claim();
    const older = open().tabs.seat(ID);
    void older.claim();
    await run(OPEN_MS);
    const asker = open().tabs.seat(ID);
    void asker.claim();
    await run(OPEN_MS);
    const asked = asker.takeOver();
    await run(200);
    expect(await asked).toBe('granted');
    expect(asker.getState().role).toBe('editing');
    expect(older.getState().role).toBe('elsewhere');
    expect(one.getState().role).toBe('elsewhere');
  });

  it('refuses a take-over when the editing tab cannot store its changes', async () => {
    const { open, manager } = browser();
    const first = open();
    const one = handsOver(first.tabs, async () => 'cannot-save');
    const two = open().tabs.seat(ID);
    await one.claim();
    void two.claim();
    await run(OPEN_MS);
    const asked = two.takeOver();
    await run(1);
    expect(await asked).toBe('cannot-save');
    expect(one.getState().role).toBe('editing');
    expect(two.getState()).toEqual({ role: 'elsewhere', asking: false });
    expect(manager.holder(LOCK)).toBe(first.locks.client);
  });

  it('says "no answer", never "can\'t save", when the editing tab throws or keeps editing', async () => {
    const { open } = browser();
    const one = handsOver(open().tabs, async () => {
      throw new Error('broken');
    });
    const two = open().tabs.seat(ID);
    await one.claim();
    void two.claim();
    await run(OPEN_MS);
    const asked = two.takeOver();
    await run(ANSWER_MS);
    expect(await asked).toBe('no-answer');
    expect(one.getState().role).toBe('editing');
    // And it can be asked again.
    const again = two.takeOver();
    await run(ANSWER_MS);
    expect(await again).toBe('no-answer');
  });

  it('refuses a take-over the editing tab does not answer in time', async () => {
    const { open, hub } = browser();
    const one = handsOver(open().tabs);
    const two = open().tabs.seat(ID);
    await one.claim();
    void two.claim();
    await run(OPEN_MS);
    hub.drop();
    const asked = two.takeOver();
    await run(ANSWER_MS);
    expect(await asked).toBe('no-answer');
    expect(one.getState().role).toBe('editing');
    expect(two.getState().role).toBe('elsewhere');
  });

  it('does not hand over when storing took longer than the asker waits (a frozen tab, woken)', async () => {
    const { open, manager } = browser();
    const first = open();
    // Storing takes longer than the asker's wait.
    const one = handsOver(first.tabs, async () => {
      await new Promise((r) => setTimeout(r, ANSWER_MS * 2));
      return 'stored';
    });
    const two = open().tabs.seat(ID);
    await one.claim();
    void two.claim();
    await run(OPEN_MS);
    const asked = two.takeOver();
    await run(ANSWER_MS);
    expect(await asked).toBe('no-answer');
    await run(ANSWER_MS * 3);
    expect(one.getState().role).toBe('editing');
    expect(two.getState().role).toBe('elsewhere');
    expect(manager.holder(LOCK)).toBe(first.locks.client);
  });

  it("never lets an earlier request's answer end a later one", async () => {
    const { open } = browser();
    // The first request's "can't save" comes after the asker gave up on it.
    const one = handsOver(open().tabs, async () => {
      await new Promise((r) => setTimeout(r, ANSWER_MS + 20));
      return 'cannot-save';
    });
    const two = open().tabs.seat(ID);
    await one.claim();
    void two.claim();
    await run(OPEN_MS);
    const first = two.takeOver();
    await run(ANSWER_MS);
    expect(await first).toBe('no-answer');
    const second = two.takeOver();
    // The first request's answer lands while the second waits: it ends nothing.
    await run(30);
    let result: string | undefined;
    void second.then((r) => {
      result = r;
    });
    await run(1);
    expect(result).toBeUndefined();
    await run(ANSWER_MS);
    expect(result).toBe('no-answer');
  });

  it('makes the asker the editing tab when the hand-over answer comes late but the hand-over happens', async () => {
    const { open, hub, manager } = browser();
    const tail = gate();
    const first = open(() => tail.done);
    const one = handsOver(first.tabs);
    const second = open();
    const two = second.tabs.seat(ID);
    await one.claim();
    void two.claim();
    await run(OPEN_MS);
    // Each message takes 40 ms: the request arrives in time, the answer after the asker gave up.
    hub.delay(40);
    const asked = two.takeOver();
    await run(ANSWER_MS);
    expect(await asked).toBe('no-answer');
    await run(30);
    // The editing tab handed over; its late answer has the asker wait for the lock.
    expect(one.getState().role).toBe('elsewhere');
    expect(two.getState()).toEqual({ role: 'elsewhere', asking: true });
    tail.end();
    await run(5);
    expect(two.getState()).toEqual({ role: 'editing', asking: false });
    expect(manager.holder(LOCK)).toBe(second.locks.client);
  });

  it('does not reuse a handed-over lock in the tab that handed it over', async () => {
    const { open } = browser();
    const tail = gate();
    const { tabs } = open(() => tail.done);
    const one = handsOver(tabs);
    await one.claim();
    const two = open().tabs.seat(ID);
    void two.claim();
    await run(OPEN_MS);
    const asked = two.takeOver();
    await run(20);
    // The person leaves the design in the first tab and opens it again there.
    one.close();
    const again = tabs.seat(ID);
    const claimed = again.claim();
    await run(OPEN_MS);
    expect(await claimed).toBe(false);
    tail.end();
    await run(5);
    expect(await asked).toBe('granted');
    expect(again.getState().role).toBe('elsewhere');
  });

  it('lets every lock go at once when the page goes into the back/forward cache', async () => {
    const { open, manager } = browser();
    const tail = gate();
    const first = open(() => tail.done);
    const one = first.tabs.seat(ID);
    await one.claim();
    const second = open();
    const two = second.tabs.seat(ID);
    void two.claim();
    await run(OPEN_MS);
    // Its last save still runs, but a cached page runs nothing: the lock goes now.
    one.close();
    await run(5);
    expect(first.tabs.leave()).toBe(true);
    await run(5);
    expect(two.getState().role).toBe('closed');
    expect(manager.holder(LOCK)).toBe(second.locks.client);
    expect(open().tabs.leave()).toBe(false);
  });

  it('runs the start-up recovery of a design only while no tab holds it', async () => {
    const { open } = browser();
    const first = open();
    const work = vi.fn(async () => {});
    expect(await first.tabs.ifFree(ID, work)).toBe(true);
    expect(work).toHaveBeenCalledTimes(1);
    await first.tabs.seat(ID).claim();
    expect(await open().tabs.ifFree(ID, work)).toBe(false);
    expect(work).toHaveBeenCalledTimes(1);
  });

  it('has no editing tabs where the browser has no Web Locks: every page edits, as before', () => {
    vi.stubGlobal('navigator', { ...globalThis.navigator, locks: undefined });
    try {
      expect(webEditingTabs(async () => {})).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('lets every page edit where there are no Web Locks', async () => {
    const one = ALWAYS_EDITING.seat(ID);
    const two = ALWAYS_EDITING.seat(ID);
    expect(await one.claim()).toBe(true);
    expect(await two.claim()).toBe(true);
    expect(two.getState().role).toBe('editing');
  });
});
