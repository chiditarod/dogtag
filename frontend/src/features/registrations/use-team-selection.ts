import { useCallback, useMemo, useState } from 'react';
import type { RegistrationRow } from './types';

/** A team still holding money (paid, or a refund queued) cannot be picked for deletion. */
export function isBlocked(row: RegistrationRow): boolean {
  return (row.staff?.unrefunded_payments.length ?? 0) > 0;
}

/** `ticked` without the ids that are gone from `rows` or blocked there; `ticked` itself when nothing goes. */
function prune(ticked: ReadonlySet<number>, rows: RegistrationRow[]): ReadonlySet<number> {
  const open = new Set(rows.filter((row) => !isBlocked(row)).map((row) => row.id));
  const kept = [...ticked].filter((id) => open.has(id));
  return kept.length === ticked.size ? ticked : new Set(kept);
}

/**
 * The teams an admin ticked for deletion, held by id so a pick survives a tab change, a search or a filter.
 * `rows` is every team of the race (both tabs). A ticked team that leaves the data or becomes blocked after a
 * refetch is unticked for good, so it does not come back by itself if it is refunded later; `selected` and
 * `selectedRows` keep the order of `rows`.
 */
export function useTeamSelection(rows: RegistrationRow[]) {
  const [ticked, setTicked] = useState<ReadonlySet<number>>(() => new Set());
  // New data prunes the ticks during render (React's "adjust state when a prop changes"), before any paint.
  const [prunedFor, setPrunedFor] = useState(rows);
  if (prunedFor !== rows) {
    setPrunedFor(rows);
    setTicked((previous) => prune(previous, rows));
  }

  const byId = useMemo(() => new Map(rows.map((row) => [row.id, row])), [rows]);

  const selectedRows = useMemo(() => rows.filter((row) => ticked.has(row.id) && !isBlocked(row)), [rows, ticked]);
  const selected = useMemo(() => new Set(selectedRows.map((row) => row.id)), [selectedRows]);

  const toggle = useCallback(
    (id: number) => {
      setTicked((previous) => {
        const next = new Set(previous);
        if (next.has(id)) next.delete(id);
        else {
          const row = byId.get(id);
          if (!row || isBlocked(row)) return previous;
          next.add(id);
        }
        return next;
      });
    },
    [byId],
  );

  /** Ticks every unblocked row given (the rows on screen) and keeps earlier picks. */
  const selectAll = useCallback((visibleRows: RegistrationRow[]) => {
    const open = visibleRows.filter((row) => !isBlocked(row));
    setTicked((previous) => new Set([...previous, ...open.map((row) => row.id)]));
    return { skipped: visibleRows.length - open.length };
  }, []);

  const clear = useCallback(() => setTicked(new Set()), []);

  return { selected, selectedRows, toggle, selectAll, clear, isBlocked };
}
