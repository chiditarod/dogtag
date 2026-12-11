import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ChicagoStar } from '@/components/ui/chicago-star';
import { t } from '@/locales/en';
import { THEME_CHOICES, type ThemeChoice } from '../theme';
import { useThemeChoice } from '../use-theme-choice';

const LABEL_KEYS = {
  light: 'theme.light',
  dark: 'theme.dark',
  system: 'theme.system',
} as const;

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-5 w-5 shrink-0"
    >
      {children}
    </svg>
  );
}

function ThemeIcon({ choice }: { choice: ThemeChoice }) {
  if (choice === 'light') {
    return (
      <Icon>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
      </Icon>
    );
  }
  if (choice === 'dark') {
    return (
      <Icon>
        <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />
      </Icon>
    );
  }
  return (
    <Icon>
      <rect x="3" y="4.5" width="18" height="12" rx="1.5" />
      <path d="M9 20h6M12 16.5V20" />
    </Icon>
  );
}

/**
 * Header button that picks Light, Dark or System (follow the device). A menu
 * of radio items: on the button, ArrowDown opens on the checked item and
 * ArrowUp on the last; in the menu arrow keys move, Enter or Space picks,
 * Escape closes and returns focus to the button.
 */
export function ThemeMenu() {
  const [choice, setChoice] = useThemeChoice();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const menuId = useId();
  // Which item takes focus when the menu opens: the checked one, or the last (ArrowUp on the button).
  const openOnLast = useRef(false);

  useEffect(() => {
    if (!open) return;
    const items = itemRefs.current.filter((item): item is HTMLButtonElement => item !== null);
    const target = openOnLast.current
      ? items[items.length - 1]
      : (items.find((item) => item.getAttribute('aria-checked') === 'true') ?? items[0]);
    openOnLast.current = false;
    target?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
    // The checked item is read from the DOM so a pick does not re-run this.
  }, [open]);

  const close = () => {
    setOpen(false);
    buttonRef.current?.focus();
  };

  const pick = (next: ThemeChoice) => {
    setChoice(next);
    close();
  };

  const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = itemRefs.current.filter((item): item is HTMLButtonElement => item !== null);
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const focusAt = (i: number) => items[(i + items.length) % items.length]?.focus();
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        focusAt(index + 1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        focusAt(index - 1);
        break;
      case 'Home':
        event.preventDefault();
        focusAt(0);
        break;
      case 'End':
        event.preventDefault();
        focusAt(items.length - 1);
        break;
      case 'Escape':
        event.preventDefault();
        close();
        break;
      case 'Tab':
        setOpen(false);
        break;
    }
  };

  const buttonLabel = t('theme.button', { current: t(LABEL_KEYS[choice]) });

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={buttonLabel}
        title={buttonLabel}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (open || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return;
          event.preventDefault();
          openOnLast.current = event.key === 'ArrowUp';
          setOpen(true);
        }}
        className="flex h-10 w-10 items-center justify-center rounded-md text-navy/80 hover:bg-flag/30 hover:text-navy focus:outline-none focus-visible:ring-2 focus-visible:ring-link aria-expanded:bg-flag/30"
      >
        <ThemeIcon choice={choice} />
      </button>
      {open && (
        <div
          id={menuId}
          role="menu"
          tabIndex={-1}
          aria-label={t('theme.label')}
          onKeyDown={onMenuKeyDown}
          className="absolute right-0 top-full z-50 mt-1 w-44 rounded-md border border-flag bg-card py-1 shadow-lg"
        >
          {THEME_CHOICES.map((option, i) => {
            const checked = option === choice;
            return (
              <button
                key={option}
                ref={(el) => {
                  itemRefs.current[i] = el;
                }}
                type="button"
                role="menuitemradio"
                aria-checked={checked}
                tabIndex={-1}
                onClick={() => pick(option)}
                className="flex min-h-11 w-full items-center gap-3 px-3 text-left text-sm font-semibold text-navy hover:bg-flag/30 focus:bg-flag/30 focus:outline-none"
              >
                <ThemeIcon choice={option} />
                <span className="flex-1">{t(LABEL_KEYS[option])}</span>
                {checked && <ChicagoStar filled className="h-4 w-4" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
