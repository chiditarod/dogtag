import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { registrationRow, staffInfo, unrefunded } from './test-fixtures';
import type { RegistrationRow } from './types';
import { useTeamSelection } from './use-team-selection';

const open = (id: number) => registrationRow({ id, name: `Team ${id}` });
const blocked = (id: number) =>
  registrationRow({ id, name: `Team ${id}`, staff: staffInfo({ unrefunded_payments: [unrefunded(id)] }) });

function setup(rows: RegistrationRow[]) {
  return renderHook(({ rows: current }) => useTeamSelection(current), { initialProps: { rows } });
}

const ids = (selected: Set<number>) => [...selected].sort((a, b) => a - b);

describe('useTeamSelection', () => {
  it('toggles a team on and off by id', () => {
    const { result } = setup([open(1), open(2)]);
    act(() => result.current.toggle(1));
    expect(ids(result.current.selected)).toEqual([1]);
    expect(result.current.selectedRows.map((row) => row.id)).toEqual([1]);
    act(() => result.current.toggle(1));
    expect(ids(result.current.selected)).toEqual([]);
  });

  it('never selects a blocked team', () => {
    const { result } = setup([open(1), blocked(2)]);
    expect(result.current.isBlocked(blocked(2))).toBe(true);
    expect(result.current.isBlocked(open(1))).toBe(false);
    act(() => result.current.toggle(2));
    expect(ids(result.current.selected)).toEqual([]);
  });

  it('treats a row with no staff object as not blocked', () => {
    const { result } = setup([]);
    expect(result.current.isBlocked(registrationRow({ staff: null }))).toBe(false);
  });

  it('Select all ticks only the unblocked visible rows and reports how many it skipped', () => {
    const rows = [open(1), blocked(2), open(3), blocked(4), open(5)];
    const { result } = setup(rows);
    let outcome = { skipped: -1 };
    act(() => {
      outcome = result.current.selectAll([rows[0], rows[1], rows[2], rows[3]]);
    });
    expect(outcome).toEqual({ skipped: 2 });
    expect(ids(result.current.selected)).toEqual([1, 3]);
  });

  it('keeps a selection made on another tab or filter when Select all runs on this one', () => {
    const rows = [open(1), open(2), open(3)];
    const { result } = setup(rows);
    act(() => result.current.toggle(3));
    act(() => {
      result.current.selectAll([rows[0]]);
    });
    expect(ids(result.current.selected)).toEqual([1, 3]);
  });

  it('drops a team that left the data or became blocked after a refetch', () => {
    const { result, rerender } = setup([open(1), open(2), open(3)]);
    act(() => {
      result.current.selectAll([open(1), open(2), open(3)]);
    });
    rerender({ rows: [open(1), blocked(2)] });
    expect(ids(result.current.selected)).toEqual([1]);
    expect(result.current.selectedRows.map((row) => row.id)).toEqual([1]);
  });

  it('does not bring back a team that became blocked when it is refunded later', () => {
    const { result, rerender } = setup([open(1), open(2)]);
    act(() => {
      result.current.selectAll([open(1), open(2)]);
    });
    rerender({ rows: [open(1), blocked(2)] });
    rerender({ rows: [open(1), open(2)] });
    expect(ids(result.current.selected)).toEqual([1]);
  });

  it('does not bring back a team that left the data and returned', () => {
    const { result, rerender } = setup([open(1), open(2)]);
    act(() => result.current.toggle(2));
    rerender({ rows: [open(1)] });
    rerender({ rows: [open(1), open(2)] });
    expect(ids(result.current.selected)).toEqual([]);
  });

  it('keeps the ticks through a refetch that changes nothing', () => {
    const { result, rerender } = setup([open(1), open(2)]);
    act(() => result.current.toggle(2));
    rerender({ rows: [open(1), open(2)] });
    expect(ids(result.current.selected)).toEqual([2]);
  });

  it('clears everything', () => {
    const { result } = setup([open(1), open(2)]);
    act(() => {
      result.current.selectAll([open(1), open(2)]);
    });
    act(() => result.current.clear());
    expect(result.current.selected.size).toBe(0);
    expect(result.current.selectedRows).toEqual([]);
  });
});
