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

  const advance = (ms: number) =>
    act(() => {
      vi.advanceTimersByTime(ms);
    });
  // The middle of every jitter range: the first call 1.5 s after zero, retries on their base delays.
  const middle = () => 0.5;

  it('calls onZero shortly after zero, then after 5, 10 and 20 seconds, then every 30 seconds', () => {
    const onZero = vi.fn();
    renderHook(() => useCountdown(target(2 * SECOND), { onZero, random: middle }));
    advance(2 * SECOND);
    advance(1499);
    expect(onZero).not.toHaveBeenCalled();
    advance(1);
    expect(onZero).toHaveBeenCalledTimes(1);

    const callsAfter = (ms: number) => {
      advance(ms - 1);
      const before = onZero.mock.calls.length;
      advance(1);
      return [before, onZero.mock.calls.length];
    };
    expect(callsAfter(5 * SECOND)).toEqual([1, 2]);
    expect(callsAfter(10 * SECOND)).toEqual([2, 3]);
    expect(callsAfter(20 * SECOND)).toEqual([3, 4]);
    expect(callsAfter(30 * SECOND)).toEqual([4, 5]);
    expect(callsAfter(30 * SECOND)).toEqual([5, 6]);
  });

  it('spreads the calls of tabs that reach zero together over the jitter range', () => {
    const callTimes = (random: () => number) => {
      const mounted = Date.now();
      const calls: number[] = [];
      const onZero = () => calls.push(Date.now() - mounted);
      const iso = new Date(mounted + SECOND).toISOString();
      const { unmount } = renderHook(() => useCountdown(iso, { onZero, random }));
      advance(SECOND);
      advance(15 * SECOND);
      unmount();
      return calls;
    };
    // The earliest tab asks at zero, then 3.75 and 7.5 s later; the latest 3 s after zero, then
    // 6.25 s later. Out-of-range values from the random source are clamped.
    expect(callTimes(() => 0)).toEqual([SECOND, 4750, 12_250]);
    expect(callTimes(() => 1)).toEqual([4 * SECOND, 10_250]);
    expect(callTimes(() => 7)).toEqual(callTimes(() => 1));
    expect(callTimes(() => Number.NaN)).toEqual(callTimes(() => 0));
  });

  it('stops calling onZero once the target moves into the future', () => {
    const onZero = vi.fn();
    const { rerender } = renderHook(({ iso }) => useCountdown(iso, { onZero, random: () => 0 }), {
      initialProps: { iso: target(SECOND) },
    });
    advance(SECOND);
    advance(0);
    expect(onZero).toHaveBeenCalledTimes(1);

    rerender({ iso: target(DAY) });
    advance(30 * SECOND);
    expect(onZero).toHaveBeenCalledTimes(1);
  });

  it('clears its timers on unmount', () => {
    const onZero = vi.fn();
    const { unmount } = renderHook(() => useCountdown(target(SECOND), { onZero, random: () => 0 }));
    advance(SECOND);
    advance(0);
    unmount();

    vi.advanceTimersByTime(30 * SECOND);
    expect(onZero).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
