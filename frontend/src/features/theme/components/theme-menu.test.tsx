import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resetThemeForTests, THEME_KEY } from '../theme';
import { ThemeMenu } from './theme-menu';

const isDark = () => document.documentElement.classList.contains('dark');

describe('ThemeMenu', () => {
  beforeEach(() => {
    resetThemeForTests();
    document.documentElement.classList.remove('dark');
  });
  afterEach(() => document.documentElement.classList.remove('dark'));

  it('names the current choice and opens a menu of three', async () => {
    const user = userEvent.setup();
    render(<ThemeMenu />);
    const button = screen.getByRole('button', { name: 'Theme: System' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveAttribute('title', 'Theme: System');
    await user.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    const items = screen.getAllByRole('menuitemradio');
    expect(items.map((item) => item.textContent)).toEqual(['Light', 'Dark', 'System']);
    expect(screen.getByRole('menuitemradio', { name: 'System' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('menuitemradio', { name: 'System' })).toHaveFocus();
  });

  it('picking Dark darkens the page, remembers it and closes', async () => {
    const user = userEvent.setup();
    render(<ThemeMenu />);
    await user.click(screen.getByRole('button', { name: 'Theme: System' }));
    await user.click(screen.getByRole('menuitemradio', { name: 'Dark' }));
    expect(isDark()).toBe(true);
    expect(localStorage.getItem(THEME_KEY)).toBe('dark');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Theme: Dark' })).toHaveFocus();
  });

  it('works from the keyboard', async () => {
    const user = userEvent.setup();
    localStorage.setItem(THEME_KEY, 'dark');
    render(<ThemeMenu />);
    const button = screen.getByRole('button', { name: 'Theme: Dark' });
    button.focus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitemradio', { name: 'Dark' })).toHaveFocus();
    await user.keyboard('{ArrowUp}');
    expect(screen.getByRole('menuitemradio', { name: 'Light' })).toHaveFocus();
    await user.keyboard('{ArrowUp}');
    expect(screen.getByRole('menuitemradio', { name: 'System' })).toHaveFocus();
    await user.keyboard('{Home}{Enter}');
    expect(localStorage.getItem(THEME_KEY)).toBe('light');
    expect(screen.getByRole('button', { name: 'Theme: Light' })).toHaveFocus();
  });

  it('ArrowUp on the button opens the menu on the last item', async () => {
    const user = userEvent.setup();
    localStorage.setItem(THEME_KEY, 'light');
    render(<ThemeMenu />);
    screen.getByRole('button', { name: 'Theme: Light' }).focus();
    await user.keyboard('{ArrowUp}');
    expect(screen.getByRole('menuitemradio', { name: 'System' })).toHaveFocus();
    await user.keyboard('{Escape}{ArrowDown}');
    expect(screen.getByRole('menuitemradio', { name: 'Light' })).toHaveFocus();
  });

  it('Escape and a click outside close without changing the theme', async () => {
    const user = userEvent.setup();
    render(
      <>
        <ThemeMenu />
        <p>Outside</p>
      </>,
    );
    const button = screen.getByRole('button', { name: 'Theme: System' });
    await user.click(button);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(button).toHaveFocus();
    await user.click(button);
    await user.click(screen.getByText('Outside'));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(localStorage.getItem(THEME_KEY)).toBeNull();
  });
});
