import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getThemeChoice,
  resetThemeForTests,
  resolveTheme,
  setThemeChoice,
  startTheme,
  subscribeTheme,
  THEME_KEY,
} from './theme';

type Listener = () => void;

function mockMatchMedia(initial: boolean) {
  let matches = initial;
  const listeners = new Set<Listener>();
  const media = {
    get matches() {
      return matches;
    },
    addEventListener: (_: string, fn: Listener) => listeners.add(fn),
    removeEventListener: (_: string, fn: Listener) => listeners.delete(fn),
  };
  vi.stubGlobal('matchMedia', vi.fn(() => media));
  return {
    set(next: boolean) {
      matches = next;
      listeners.forEach((fn) => fn());
    },
  };
}

const isDark = () => document.documentElement.classList.contains('dark');

describe('theme', () => {
  let stop: () => void = () => {};

  beforeEach(() => {
    resetThemeForTests();
    document.documentElement.classList.remove('dark');
  });

  afterEach(() => {
    stop();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.documentElement.classList.remove('dark');
  });

  it('resolves system against the device setting', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });

  it('defaults to system and ignores junk in storage', () => {
    expect(getThemeChoice()).toBe('system');
    localStorage.setItem(THEME_KEY, 'purple');
    expect(getThemeChoice()).toBe('system');
  });

  it('stores light and dark, and clears the key for system', () => {
    mockMatchMedia(false);
    stop = startTheme();
    setThemeChoice('dark');
    expect(localStorage.getItem(THEME_KEY)).toBe('dark');
    expect(isDark()).toBe(true);
    setThemeChoice('light');
    expect(localStorage.getItem(THEME_KEY)).toBe('light');
    expect(isDark()).toBe(false);
    setThemeChoice('system');
    expect(localStorage.getItem(THEME_KEY)).toBeNull();
    expect(isDark()).toBe(false);
  });

  it('follows the device while on system, and not after a fixed choice', () => {
    const device = mockMatchMedia(false);
    stop = startTheme();
    expect(isDark()).toBe(false);
    device.set(true);
    expect(isDark()).toBe(true);
    setThemeChoice('light');
    device.set(true);
    expect(isDark()).toBe(false);
  });

  it('picks up a choice made in another tab', () => {
    mockMatchMedia(false);
    stop = startTheme();
    const listener = vi.fn();
    const unsubscribe = subscribeTheme(listener);
    localStorage.setItem(THEME_KEY, 'dark');
    window.dispatchEvent(new StorageEvent('storage', { key: THEME_KEY }));
    expect(isDark()).toBe(true);
    expect(listener).toHaveBeenCalled();
    unsubscribe();
  });

  it('keeps the choice in memory when storage is blocked', () => {
    mockMatchMedia(false);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    setThemeChoice('dark');
    expect(getThemeChoice()).toBe('dark');
    expect(isDark()).toBe(true);
  });

  it('works without matchMedia', () => {
    vi.stubGlobal('matchMedia', undefined);
    stop = startTheme();
    expect(isDark()).toBe(false);
  });

  it('index.html sets the theme before paint from the same key', () => {
    const html = readFileSync(resolve(__dirname, '../../../index.html'), 'utf8');
    expect(html).toContain(`localStorage.getItem("${THEME_KEY}")`);
    expect(html).toContain('(prefers-color-scheme: dark)');
  });
});
