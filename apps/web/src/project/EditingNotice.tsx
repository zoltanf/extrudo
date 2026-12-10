/**
 * A read-only tab's notice at the top centre of the 3D view (ADR-0170): not a
 * toast and not dismissible, it stays as long as the tab is read-only.
 * "Open in another tab." with "Edit here instead" (a take-over) while another
 * tab holds the design; "The other tab was closed." with "Edit here" once
 * that tab went away and this one holds the lock.
 *
 * For screen readers it is a polite live region that is there, empty, before
 * its text comes (a frame later), so the text is announced when it appears
 * and each time it changes. Focus on its button that goes away (the notice
 * changes, or hides while the design loads for editing) comes back to the
 * button that replaces it; once the tab edits, it goes to the design's name.
 */
import { Lock } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { Button } from '../design-system';
import type { EditingSeat } from './editingTab';

/** Set when the notice's button was used: the editing page focuses the design's name. */
let focusAfterEdit = false;

/** Whether the page just became the editing one from the notice's button (asked once). */
export function takeNoticeFocus(): boolean {
  const was = focusAfterEdit;
  focusAfterEdit = false;
  return was;
}

/** The page became the editing one from the notice's button after all (a late answer). */
export function noticeFocusAfterEdit(): void {
  focusAfterEdit = true;
}

export function EditingNotice({
  seat,
  onTakeOver,
  onEditHere,
}: {
  seat: EditingSeat;
  /** "Edit here instead": asks the editing tab to hand over. */
  onTakeOver(): void;
  /** "Edit here": this tab holds the lock and opens the stored design for editing. */
  onEditHere(): void;
}) {
  const { role, asking } = useStore(seat);
  // The live region comes first, its text a frame later: announced as it appears.
  const [filled, setFilled] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setFilled(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  const button = useRef<HTMLButtonElement>(null);
  /** Focus was on the notice's button, and not moved elsewhere since. */
  const focused = useRef(false);
  const shown = role === 'elsewhere' || role === 'closed';
  // The button that had focus went away (and focus with it, to the body): the new one takes it.
  useLayoutEffect(() => {
    const showing = role === 'elsewhere' || role === 'closed';
    if (!showing || !focused.current || !button.current) return;
    if (document.activeElement === document.body || document.activeElement === null) {
      button.current.focus();
    }
  }, [role]);
  const closed = role === 'closed';
  const use = (action: () => void) => () => {
    focusAfterEdit = true;
    action();
  };
  const tracking = {
    onFocus: () => {
      focused.current = true;
    },
    // Moved elsewhere on purpose; a button that went away blurs with no target.
    onBlur: (event: { relatedTarget: EventTarget | null }) => {
      if (event.relatedTarget) focused.current = false;
    },
  };
  return (
    <div role="status" aria-live="polite" data-editing-notice={shown ? role : undefined}>
      {shown && filled && (
        <div
          className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2 rounded-lg border border-line px-4 py-2 text-base text-ink shadow-lg backdrop-blur-[6px]"
          style={{ background: 'color-mix(in srgb, var(--x-raised) 92%, transparent)' }}
        >
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
            {closed ? (
              <span className="size-2 shrink-0 rounded-full bg-success" aria-hidden="true" />
            ) : (
              <Lock
                size={15}
                strokeWidth={2.25}
                className="shrink-0 text-warning"
                aria-hidden="true"
              />
            )}
            <strong className="font-semibold">
              {closed ? 'The other tab was closed.' : 'Open in another tab.'}
            </strong>
            <span className="text-muted">
              {closed ? 'This tab is still read-only.' : 'This tab is read-only.'}
            </span>
          </span>
          {closed ? (
            <Button ref={button} variant="primary" onClick={use(onEditHere)} {...tracking}>
              Edit here
            </Button>
          ) : (
            <Button
              ref={button}
              variant="ghost"
              className="border border-accent font-semibold text-accent! hover:text-accent! aria-disabled:opacity-60"
              // Not `disabled`: the button keeps focus while the take-over is on its way.
              aria-disabled={asking || undefined}
              aria-busy={asking || undefined}
              onClick={asking ? undefined : use(onTakeOver)}
              {...tracking}
            >
              Edit here instead
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
