import { afterEach, describe, expect, it, vi } from 'vitest';
import { beforeLeaving, pageWrites, resetLeaving, watchLeaving } from './leaving';

afterEach(() => {
  resetLeaving();
});

/** A window to dispatch page events at. */
function page() {
  const target = new EventTarget();
  let visible = true;
  const reload = vi.fn();
  const fire = (type: string, persisted = false) => {
    const event = new Event(type);
    Object.defineProperty(event, 'persisted', { value: persisted });
    target.dispatchEvent(event);
  };
  return {
    target: Object.assign(target, { reload }),
    reload,
    fire,
    setVisible: (now: boolean) => {
      visible = now;
      fire('visibilitychange');
    },
    visible: () => visible,
  };
}

describe('a page going into the back/forward cache (ADR-0170 rule 10)', () => {
  it('puts the rescue copies, then stops writing, then lets its locks go', () => {
    const { target, fire, visible } = page();
    const order: string[] = [];
    beforeLeaving(() => order.push(`rescue, writing ${pageWrites()}`));
    watchLeaving(
      (first) => {
        first();
        order.push(`let go, writing ${pageWrites()}`);
        return true;
      },
      target,
      visible,
    );
    // A plain pagehide (the page unloads) is not this.
    fire('pagehide');
    expect(order).toEqual([]);
    fire('pagehide', true);
    expect(order).toEqual(['rescue, writing true', 'let go, writing false']);
    expect(pageWrites()).toBe(false);
  });

  it('reloads whatever brings it back: pageshow from the cache, or turning visible without one', () => {
    const first = page();
    watchLeaving(() => true, first.target, first.visible);
    first.setVisible(false);
    first.fire('pagehide', true);
    first.fire('pageshow', true);
    expect(first.reload).toHaveBeenCalledTimes(1);

    const second = page();
    watchLeaving(() => true, second.target, second.visible);
    second.setVisible(false);
    second.fire('pagehide', true);
    second.setVisible(true);
    expect(second.reload).toHaveBeenCalledTimes(1);
  });

  it('does nothing in a page with no lock to let go: it writes on and does not reload', () => {
    const { target, fire, reload, visible } = page();
    const rescue = vi.fn();
    beforeLeaving(rescue);
    watchLeaving(() => false, target, visible);
    fire('pagehide', true);
    fire('pageshow', true);
    expect(rescue).not.toHaveBeenCalled();
    expect(pageWrites()).toBe(true);
    expect(reload).not.toHaveBeenCalled();
  });
});
