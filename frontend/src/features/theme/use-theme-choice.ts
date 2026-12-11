import { useSyncExternalStore } from 'react';
import { getThemeChoice, setThemeChoice, subscribeTheme, type ThemeChoice } from './theme';

export function useThemeChoice(): [ThemeChoice, (choice: ThemeChoice) => void] {
  const choice = useSyncExternalStore(subscribeTheme, getThemeChoice);
  return [choice, setThemeChoice];
}

function isDark(): boolean {
  return document.documentElement.classList.contains('dark');
}

/** The theme in effect (a "system" choice resolved against the device). */
export function useIsDark(): boolean {
  return useSyncExternalStore(subscribeTheme, isDark);
}
