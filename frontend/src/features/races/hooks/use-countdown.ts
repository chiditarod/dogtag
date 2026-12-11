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
 * reaches zero, `onZero` runs at once and again after 5, 10 and 20 seconds, then every 30 seconds
 * (`RETRY_DELAYS_MS`), until the target moves or the component unmounts: the browser clock can run ahead of the server, so the caller confirms the
 * opening with the server and keeps asking until the server agrees.
 */
export function useCountdown(
  targetIso: string,
  options: { onZero?: () => void } = {},
): CountdownParts & { done: boolean } {
  const [now, setNow] = useState(() => Date.now());
  const onZeroRef = useRef(options.onZero);

  useEffect(() => {
    onZeroRef.current = options.onZero;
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
      timer = window.setTimeout(run, RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)]);
      attempt += 1;
    };
    run();
    return () => window.clearTimeout(timer);
  }, [done]);

  return { ...splitCountdown(msLeft), done };
}
