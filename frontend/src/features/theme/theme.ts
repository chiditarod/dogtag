/**
 * Light, dark or follow the device. The choice lives in localStorage under
 * THEME_KEY (absent means "system"); index.html reads the same key before the
 * first paint so a dark page never flashes light. `.dark` on <html> switches
 * the palette (see index.css).
 */
export type ThemeChoice = 'light' | 'dark' | 'system';

export const THEME_CHOICES: readonly ThemeChoice[] = ['light', 'dark', 'system'];

/** Keep in step with the inline script in index.html. */
export const THEME_KEY = 'dogtag:theme';

const DARK_QUERY = '(prefers-color-scheme: dark)';

// Used when storage cannot be read or written (blocked cookies, private mode):
// the choice then lasts until the page is reloaded.
let fallback: ThemeChoice | null = null;
const listeners = new Set<() => void>();

function parse(value: string | null): ThemeChoice {
  return value === 'light' || value === 'dark' ? value : 'system';
}

export function getThemeChoice(): ThemeChoice {
  if (fallback) return fallback;
  try {
    return parse(localStorage.getItem(THEME_KEY));
  } catch {
    return 'system';
  }
}

function systemPrefersDark(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(DARK_QUERY).matches;
}

export function resolveTheme(choice: ThemeChoice, prefersDark: boolean): 'light' | 'dark' {
  if (choice === 'system') return prefersDark ? 'dark' : 'light';
  return choice;
}

export function applyTheme(): void {
  const dark = resolveTheme(getThemeChoice(), systemPrefersDark()) === 'dark';
  document.documentElement.classList.toggle('dark', dark);
}

function changed(): void {
  applyTheme();
  listeners.forEach((listener) => listener());
}

export function setThemeChoice(choice: ThemeChoice): void {
  try {
    if (choice === 'system') localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, choice);
    fallback = null;
  } catch {
    fallback = choice;
  }
  changed();
}

export function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Applies the theme and keeps it current when the device setting changes or
 * another tab picks a theme. Returns a cleanup for tests.
 */
export function startTheme(): () => void {
  applyTheme();
  const media = typeof window.matchMedia === 'function' ? window.matchMedia(DARK_QUERY) : null;
  const onStorage = (event: StorageEvent) => {
    if (event.key === THEME_KEY || event.key === null) changed();
  };
  media?.addEventListener('change', changed);
  window.addEventListener('storage', onStorage);
  return () => {
    media?.removeEventListener('change', changed);
    window.removeEventListener('storage', onStorage);
  };
}

/** Test hook: forget an in-memory choice. */
export function resetThemeForTests(): void {
  fallback = null;
}
