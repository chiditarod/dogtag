import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HOVER_TIP_DELAY_MS, HoverTip } from './hover-tip';

describe('HoverTip', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
  afterEach(() => vi.useRealTimers());

  const setup = () => {
    render(
      <HoverTip label="Staff">
        <button type="button" aria-label="Staff">
          icon
        </button>
      </HoverTip>,
    );
    return userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  };

  it('shows the label after a one-second hover and hides it on leave', async () => {
    const user = setup();
    await user.hover(screen.getByRole('button', { name: 'Staff' }));
    expect(screen.queryByTestId('hover-tip')).not.toBeInTheDocument();
    act(() => vi.advanceTimersByTime(HOVER_TIP_DELAY_MS));
    expect(screen.getByTestId('hover-tip')).toHaveTextContent('Staff');
    await user.unhover(screen.getByRole('button', { name: 'Staff' }));
    expect(screen.queryByTestId('hover-tip')).not.toBeInTheDocument();
  });

  it('never shows if the pointer leaves first, and Escape dismisses it', async () => {
    const user = setup();
    const button = screen.getByRole('button', { name: 'Staff' });
    await user.hover(button);
    act(() => vi.advanceTimersByTime(HOVER_TIP_DELAY_MS - 100));
    await user.unhover(button);
    act(() => vi.advanceTimersByTime(500));
    expect(screen.queryByTestId('hover-tip')).not.toBeInTheDocument();

    await user.hover(button);
    act(() => vi.advanceTimersByTime(HOVER_TIP_DELAY_MS));
    expect(screen.getByTestId('hover-tip')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByTestId('hover-tip')).not.toBeInTheDocument();
  });
});
