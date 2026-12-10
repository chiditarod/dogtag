import { useEffect, useRef, useState } from 'react';

export interface CountdownParts {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
}

const SECOND = 1000;
const RETRY_AFTER_ZERO_MS = 5 * SECOND;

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
 * reaches zero, `onZero` runs at once and again every 5 seconds until the target moves or the
 * component unmounts: the browser clock can run ahead of the server, so the caller confirms the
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
    onZeroRef.current?.();
    const retry = window.setInterval(() => onZeroRef.current?.(), RETRY_AFTER_ZERO_MS);
    return () => window.clearInterval(retry);
  }, [done]);

  return { ...splitCountdown(msLeft), done };
}
