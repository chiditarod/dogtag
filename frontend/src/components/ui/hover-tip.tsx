import { useEffect, useRef, useState, type ReactNode } from 'react';

/** Hover waits this long before the label shows, so passing the mouse over a row of icons stays quiet. */
export const HOVER_TIP_DELAY_MS = 1000;

interface HoverTipProps {
  /** The visible label. The wrapped control keeps its own accessible name. */
  label: string;
  children: ReactNode;
}

/**
 * Text label for an icon control: mouse hover shows it after one second, keyboard
 * focus (focus-visible) at once, and Escape dismisses it (WCAG 1.4.13). The
 * label stays up while the pointer is over it. It is `aria-hidden` because the
 * control's own `aria-label` already says the same thing.
 */
export function HoverTip({ label, children }: HoverTipProps) {
  const [shown, setShown] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const clear = () => clearTimeout(timer.current);
  const hide = () => {
    clear();
    setShown(false);
  };
  useEffect(() => clear, []);
  useEffect(() => {
    if (!shown) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setShown(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [shown]);

  return (
    <span
      className="relative inline-flex"
      onPointerEnter={(event) => {
        if (event.pointerType === 'touch') return;
        clear();
        timer.current = setTimeout(() => setShown(true), HOVER_TIP_DELAY_MS);
      }}
      onPointerLeave={hide}
      onFocus={(event) => {
        if (event.target.matches(':focus-visible')) setShown(true);
      }}
      onBlur={hide}
    >
      {children}
      {shown && (
        <span
          aria-hidden="true"
          data-testid="hover-tip"
          className="absolute right-0 top-full z-50 mt-1 whitespace-nowrap rounded-md bg-navy px-2.5 py-1 text-xs font-semibold text-page shadow-lg"
        >
          {label}
        </span>
      )}
    </span>
  );
}
