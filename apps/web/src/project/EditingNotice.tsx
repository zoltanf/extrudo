/**
 * A read-only tab's notice at the top centre of the 3D view (ADR-0170): not a
 * toast and not dismissible, it stays as long as the tab is read-only.
 * "Open in another tab." with "Edit here instead" (a take-over) while another
 * tab edits the design; "The other tab was closed." with "Edit here" once
 * that tab went away and this one holds the lock.
 */
import { Lock } from 'lucide-react';
import { useStore } from 'zustand';
import { Button } from '../design-system';
import type { EditingSeat } from './editingTab';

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
  if (role !== 'elsewhere' && role !== 'closed') return null;
  const closed = role === 'closed';
  return (
    <div
      role="status"
      data-editing-notice={role}
      className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2 rounded-lg border border-line px-4 py-2 text-base text-ink shadow-lg backdrop-blur-[6px]"
      style={{ background: 'color-mix(in srgb, var(--x-raised) 92%, transparent)' }}
    >
      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
        {closed ? (
          <span className="size-2 shrink-0 rounded-full bg-success" aria-hidden="true" />
        ) : (
          <Lock size={15} strokeWidth={2.25} className="shrink-0 text-warning" aria-hidden="true" />
        )}
        <strong className="font-semibold">
          {closed ? 'The other tab was closed.' : 'Open in another tab.'}
        </strong>
        <span className="text-muted">
          {closed ? 'This tab is still read-only.' : 'This tab is read-only.'}
        </span>
      </span>
      {closed ? (
        <Button variant="primary" onClick={onEditHere}>
          Edit here
        </Button>
      ) : (
        <Button
          variant="ghost"
          className="border border-accent font-semibold text-accent! hover:text-accent!"
          disabled={asking}
          aria-busy={asking || undefined}
          onClick={onTakeOver}
        >
          Edit here instead
        </Button>
      )}
    </div>
  );
}
