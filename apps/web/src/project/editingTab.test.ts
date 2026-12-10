import type { ProjectId } from '@extrudo/storage';
import { describe, expect, it, vi } from 'vitest';
import { ALWAYS_EDITING, createEditingTabs, type EditingTabs, webEditingTabs } from './editingTab';
import { fakeChannelHub, fakeLockManager } from './editingTabTesting';

const ID = 'p1' as ProjectId;
const LOCK = `extrudo-editing:${ID}`;
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

/** A browser: fake tabs sharing one lock manager and one channel. */
function browser() {
  const manager = fakeLockManager();
  const hub = fakeChannelHub();
  /** What the pages of each tab leave running, resolved by the test. */
  const open = (tails: () => Promise<unknown> = async () => {}) => {
    const locks = manager.tab();
    const tabs = createEditingTabs({
      locks,
      channel: hub.channel(),
      tails,
      answerMs: 60,
    });
    return { tabs, locks };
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

/** A page that hands over the way `ProjectPage` does: it stores, then calls `handOver`. */
function handsOver(tabs: EditingTabs, store: () => Promise<boolean> = async () => true) {
  const seat = tabs.seat(ID);
  seat.onTakeOver(async (request) => {
    if (!(await store()) || !request.inTime()) return false;
    request.accept();
    seat.handOver();
    return true;
  });
  return seat;
}

describe('editing tab (ADR-0170)', () => {
  it('lets the first tab edit and opens the design read-only in a second', async () => {
    const { open, manager } = browser();
    const one = open().tabs.seat(ID);
    const two = open().tabs.seat(ID);
    expect(await one.claim()).toBe(true);
    expect(await two.claim()).toBe(false);
    expect(one.getState().role).toBe('editing');
    expect(two.getState().role).toBe('elsewhere');
    expect(manager.held(LOCK)).toBe(true);
  });

  it('opens the design for editing again in the same tab, also while the closed page still writes', async () => {
    const { open, manager } = browser();
    const tail = gate();
    const { tabs, locks } = open(() => tail.done);
    const other = open().tabs.seat(ID);
    const first = tabs.seat(ID);
    expect(await first.claim()).toBe(true);
    first.close();
    await tick();
    // The closed page's save is still running: the lock stays with this tab,
    // and the same tab reopens the design for editing with no read-only step.
    const again = tabs.seat(ID);
    const roles: string[] = [];
    again.subscribe((s) => roles.push(s.role));
    expect(await again.claim()).toBe(true);
    expect(roles).toEqual(['editing']);
    expect(await other.claim()).toBe(false);
    again.close();
    await tick();
    expect(manager.holder(LOCK)).toBe(locks.client);
    tail.end();
    await tick();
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
    await tick();
    expect(await open().tabs.seat(ID).claim()).toBe(false);
  });

  it('keeps the lock until the closed editing page has stored everything, with no bound', async () => {
    const { open } = browser();
    const tail = gate();
    const one = open(() => tail.done).tabs.seat(ID);
    const two = open().tabs.seat(ID);
    await one.claim();
    await two.claim();
    one.close();
    await tick(30);
    expect(two.getState().role).toBe('elsewhere');
    tail.end();
    await tick();
    expect(two.getState().role).toBe('closed');
  });

  it('tells a read-only tab when the editing tab crashed; it edits only when asked', async () => {
    const { open } = browser();
    const first = open();
    const one = first.tabs.seat(ID);
    const two = open().tabs.seat(ID);
    await one.claim();
    await two.claim();
    first.locks.crash();
    await tick();
    expect(two.getState().role).toBe('closed');
    expect(two.editHere()).toBe(true);
    expect(two.getState().role).toBe('editing');
    // Nobody else can edit now.
    expect(await open().tabs.seat(ID).claim()).toBe(false);
  });

  it('gives the lock to exactly one of several read-only tabs', async () => {
    const { open } = browser();
    const first = open();
    await first.tabs.seat(ID).claim();
    const seats = [open().tabs.seat(ID), open().tabs.seat(ID), open().tabs.seat(ID)];
    for (const seat of seats) await seat.claim();
    first.locks.crash();
    await tick(20);
    expect(seats.map((s) => s.getState().role).sort()).toEqual([
      'closed',
      'elsewhere',
      'elsewhere',
    ]);
  });

  it('hands over on "Edit here instead": the editing tab stores, turns read-only, then the asker edits', async () => {
    const { open, manager } = browser();
    const tail = gate();
    const first = open(() => tail.done);
    const one = handsOver(first.tabs);
    const second = open();
    const two = second.tabs.seat(ID);
    await one.claim();
    await two.claim();
    const asked = two.takeOver();
    expect(two.getState().asking).toBe(true);
    await tick(20);
    // The editing tab turned read-only, but its last save still runs: the
    // asker waits (and never two tabs edit).
    expect(one.getState().role).toBe('elsewhere');
    expect(two.getState().role).toBe('elsewhere');
    expect(manager.holder(LOCK)).toBe(first.locks.client);
    tail.end();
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
    await older.claim();
    const asker = open().tabs.seat(ID);
    await asker.claim();
    expect(await asker.takeOver()).toBe('granted');
    await tick(20);
    expect(asker.getState().role).toBe('editing');
    expect(older.getState().role).toBe('elsewhere');
    expect(one.getState().role).toBe('elsewhere');
  });

  it('refuses a take-over when the editing tab cannot store its changes', async () => {
    const { open, manager } = browser();
    const first = open();
    const one = handsOver(first.tabs, async () => false);
    const two = open().tabs.seat(ID);
    await one.claim();
    await two.claim();
    expect(await two.takeOver()).toBe('cannot-save');
    expect(one.getState().role).toBe('editing');
    expect(two.getState()).toEqual({ role: 'elsewhere', asking: false });
    expect(manager.holder(LOCK)).toBe(first.locks.client);
  });

  it('refuses a take-over the editing tab does not answer in time', async () => {
    const { open, hub } = browser();
    const one = handsOver(open().tabs);
    const two = open().tabs.seat(ID);
    await one.claim();
    await two.claim();
    hub.drop();
    expect(await two.takeOver()).toBe('no-answer');
    expect(one.getState().role).toBe('editing');
    expect(two.getState().role).toBe('elsewhere');
  });

  it('does not hand over when storing took longer than the asker waits (a frozen tab, woken)', async () => {
    const { open, manager } = browser();
    const first = open();
    // Storing takes longer than the asker's 60 ms wait.
    const one = handsOver(first.tabs, () => tick(100).then(() => true));
    const two = open().tabs.seat(ID);
    await one.claim();
    await two.claim();
    expect(await two.takeOver()).toBe('no-answer');
    await tick(150);
    expect(one.getState().role).toBe('editing');
    expect(two.getState().role).toBe('elsewhere');
    expect(manager.holder(LOCK)).toBe(first.locks.client);
  });

  it('does not reuse a handed-over lock in the tab that handed it over', async () => {
    const { open } = browser();
    const tail = gate();
    const { tabs } = open(() => tail.done);
    const one = handsOver(tabs);
    await one.claim();
    const two = open().tabs.seat(ID);
    await two.claim();
    const asked = two.takeOver();
    await tick(20);
    // The person leaves the design in the first tab and opens it again there.
    one.close();
    const again = tabs.seat(ID);
    expect(await again.claim()).toBe(false);
    tail.end();
    expect(await asked).toBe('granted');
    expect(again.getState().role).toBe('elsewhere');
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
