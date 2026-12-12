import { useEffect, useRef, useState } from 'react';

export interface CountdownParts {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
}

const SECOND = 1000;

/**
 * Waits between `onZero` calls once the count is at zero: quick at first, when the server is most
 * likely about to agree, then every 30 seconds (the last value repeats).
 */
export const RETRY_DELAYS_MS = [5, 10, 20, 30].map((s) => s * SECOND);

/**
 * Every open tab reaches zero in the same second (browser clocks are NTP-synced), so the first
 * `onZero` waits a random 0 to 3 seconds and each retry its delay give or take 25%: the server
 * gets the herd spread over seconds instead of all at once.
 */
export const FIRST_CALL_JITTER_MS = 3 * SECOND;
export const RETRY_JITTER = 0.25;

/** A random source like `Math.random`; out-of-range or non-numeric values are clamped to 0..1. */
export type RandomSource = () => number;

const unit = (random: RandomSource) => {
  const value = random();
  return Number.isFinite(value) ? Math.min(Math.max(value, 0), 1) : 0;
};

/** How long after zero the first `onZero` call waits: 0 to `FIRST_CALL_JITTER_MS`. */
export function firstCallDelay(random: RandomSource = Math.random): number {
  return Math.round(FIRST_CALL_JITTER_MS * unit(random));
}

/** The wait after `onZero` call number `attempt + 1`: its `RETRY_DELAYS_MS` value, give or take `RETRY_JITTER`. */
export function retryDelay(attempt: number, random: RandomSource = Math.random): number {
  const base = RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)];
  return Math.round(base * (1 - RETRY_JITTER + 2 * RETRY_JITTER * unit(random)));
}

/** Whole days, hours, minutes and seconds in `ms`; zeros for zero, negative or non-numeric input. */
export function splitCountdown(ms: number): CountdownParts {
  const total = Number.isFinite(ms) && ms > 0 ? Math.floor(ms / SECOND) : 0;
  return {
    days: Math.floor(total / 86400),
    hours: Math.floor((total % 86400) / 3600),
    minutes: Math.floor((total % 3600) / 60),
    seconds: total % 60,
  };
}

/**
 * Time left until `targetIso`, from the browser clock. The count never goes below zero. Once it
 * reaches zero, `onZero` runs within 3 seconds and again after about 5, 10 and 20 seconds, then
 * about every 30 seconds (`firstCallDelay`, `retryDelay`), until the target moves or the component
 * unmounts: the browser clock can run ahead of the server, so the caller confirms the opening with
 * the server and keeps asking until the server agrees. `random` is for tests.
 */
export function useCountdown(
  targetIso: string,
  options: { onZero?: () => void; random?: RandomSource } = {},
): CountdownParts & { done: boolean } {
  const [now, setNow] = useState(() => Date.now());
  const onZeroRef = useRef(options.onZero);
  const randomRef = useRef(options.random ?? Math.random);

  useEffect(() => {
    onZeroRef.current = options.onZero;
    randomRef.current = options.random ?? Math.random;
  });

  useEffect(() => {
    const tick = window.setInterval(() => setNow(Date.now()), SECOND);
    // Timers stop or slow in a sleeping laptop or hidden tab: catch up the moment the tab is back.
    const catchUp = () => setNow(Date.now());
    document.addEventListener('visibilitychange', catchUp);
    return () => {
      window.clearInterval(tick);
      document.removeEventListener('visibilitychange', catchUp);
    };
  }, []);

  const msLeft = Date.parse(targetIso) - now;
  const done = Number.isFinite(msLeft) && msLeft <= 0;

  useEffect(() => {
    if (!done) return;
    let attempt = 0;
    let timer: number | undefined;
    const run = () => {
      onZeroRef.current?.();
      timer = window.setTimeout(run, retryDelay(attempt, randomRef.current));
      attempt += 1;
    };
    timer = window.setTimeout(run, firstCallDelay(randomRef.current));
    return () => window.clearTimeout(timer);
  }, [done]);

  return { ...splitCountdown(msLeft), done };
}
