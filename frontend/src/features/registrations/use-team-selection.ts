import { useCallback, useMemo, useState } from 'react';
import type { RegistrationRow } from './types';

/** A team still holding money (paid, or a refund queued) cannot be picked for deletion. */
export function isBlocked(row: RegistrationRow): boolean {
  return (row.staff?.unrefunded_payments.length ?? 0) > 0;
}

/**
 * The teams an admin ticked for deletion, held by id so a pick survives a tab change, a search or a filter.
 * `rows` is every team of the race (both tabs). A ticked team that leaves the data or becomes blocked after a
 * refetch drops out of `selected` and `selectedRows`, which keep the order of `rows`.
 */
export function useTeamSelection(rows: RegistrationRow[]) {
  const [ticked, setTicked] = useState<ReadonlySet<number>>(() => new Set());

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
