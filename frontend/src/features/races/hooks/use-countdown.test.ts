import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { splitCountdown, useCountdown } from './use-countdown';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe('splitCountdown', () => {
  it('splits milliseconds into days, hours, minutes and seconds', () => {
    expect(splitCountdown(12 * DAY + 4 * HOUR + 31 * MINUTE + 9 * SECOND)).toEqual({
      days: 12,
      hours: 4,
      minutes: 31,
      seconds: 9,
    });
  });

  it('floors partial seconds', () => {
    expect(splitCountdown(1999)).toEqual({ days: 0, hours: 0, minutes: 0, seconds: 1 });
  });

  it('is all zeros for zero, negative and non-numeric input', () => {
    const zeros = { days: 0, hours: 0, minutes: 0, seconds: 0 };
    expect(splitCountdown(0)).toEqual(zeros);
    expect(splitCountdown(-5 * MINUTE)).toEqual(zeros);
    expect(splitCountdown(Number.NaN)).toEqual(zeros);
  });
});

describe('useCountdown', () => {
  const start = new Date('2026-12-01T12:00:00Z');

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(start);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const target = (ms: number) => new Date(start.getTime() + ms).toISOString();

  it('counts down once a second', () => {
    const { result } = renderHook(() => useCountdown(target(2 * DAY + 3 * SECOND)));
    expect(result.current).toMatchObject({ days: 2, hours: 0, minutes: 0, seconds: 3, done: false });

    act(() => {
      vi.advanceTimersByTime(SECOND);
    });
    expect(result.current.seconds).toBe(2);
  });

  it('recomputes at once when the tab becomes visible after a long sleep', () => {
    const { result } = renderHook(() => useCountdown(target(DAY)));
    expect(result.current.days).toBe(1);

    // The clock moves 10 minutes while no timer fires (a sleeping laptop).
    vi.setSystemTime(start.getTime() + 10 * MINUTE);
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(result.current).toMatchObject({ days: 0, hours: 23, minutes: 50, seconds: 0 });
  });

  it('is done at zero with zeros, never negative numbers', () => {
    const { result } = renderHook(() => useCountdown(target(2 * SECOND)));

    act(() => {
      vi.advanceTimersByTime(10 * SECOND);
    });

    expect(result.current).toEqual({ days: 0, hours: 0, minutes: 0, seconds: 0, done: true });
  });

  it('calls onZero at zero and again every 5 seconds while the server still disagrees', () => {
    const onZero = vi.fn();
    renderHook(() => useCountdown(target(2 * SECOND), { onZero }));
    expect(onZero).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(2 * SECOND);
    });
    expect(onZero).toHaveBeenCalledTimes(1);

    act(() => {
      vi.advanceTimersByTime(10 * SECOND);
    });
    expect(onZero).toHaveBeenCalledTimes(3);
  });

  it('stops calling onZero once the target moves into the future', () => {
    const onZero = vi.fn();
    const { rerender } = renderHook(({ iso }) => useCountdown(iso, { onZero }), {
      initialProps: { iso: target(SECOND) },
    });
    act(() => {
      vi.advanceTimersByTime(SECOND);
    });
    expect(onZero).toHaveBeenCalledTimes(1);

    rerender({ iso: target(DAY) });
    act(() => {
      vi.advanceTimersByTime(30 * SECOND);
    });
    expect(onZero).toHaveBeenCalledTimes(1);
  });

  it('clears its timers on unmount', () => {
    const onZero = vi.fn();
    const { unmount } = renderHook(() => useCountdown(target(SECOND), { onZero }));
    act(() => {
      vi.advanceTimersByTime(SECOND);
    });
    unmount();

    vi.advanceTimersByTime(30 * SECOND);
    expect(onZero).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
