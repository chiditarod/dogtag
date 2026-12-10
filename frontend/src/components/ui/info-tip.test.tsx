import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { InfoTip } from '@/components/ui/info-tip';

describe('InfoTip', () => {
  it('opens on Enter and shows its content', async () => {
    render(<InfoTip label="About the fee">Covers permits.</InfoTip>);
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'About the fee' })).toHaveFocus();
    expect(screen.queryByText('Covers permits.')).not.toBeInTheDocument();
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByText('Covers permits.')).toBeInTheDocument();
  });

  it('opens on Space, and closes on Escape', async () => {
    render(<InfoTip label="About the fee">Covers permits.</InfoTip>);
    await userEvent.tab();
    await userEvent.keyboard(' ');
    expect(await screen.findByText('Covers permits.')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByText('Covers permits.')).not.toBeInTheDocument();
  });

  it('opens on click and closes on outside click', async () => {
    render(
      <div>
        <InfoTip label="About the fee">Covers permits.</InfoTip>
        <p>Elsewhere</p>
      </div>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'About the fee' }));
    expect(await screen.findByText('Covers permits.')).toBeInTheDocument();
    await userEvent.click(screen.getByText('Elsewhere'));
    expect(screen.queryByText('Covers permits.')).not.toBeInTheDocument();
  });

  it('ignores hover unless openOnHover is set', async () => {
    render(<InfoTip label="About the fee">Covers permits.</InfoTip>);
    await userEvent.hover(screen.getByRole('button', { name: 'About the fee' }));
    expect(screen.queryByText('Covers permits.')).not.toBeInTheDocument();
  });

  describe('with openOnHover', () => {
    it('opens on hover without moving focus, and closes on leave', async () => {
      render(
        <div>
          <input aria-label="Name" />
          <InfoTip label="About the fee" openOnHover>
            Covers permits.
          </InfoTip>
        </div>,
      );
      const input = screen.getByRole('textbox', { name: 'Name' });
      input.focus();
      const icon = screen.getByRole('button', { name: 'About the fee' });
      await userEvent.hover(icon);
      expect(await screen.findByText('Covers permits.')).toBeInTheDocument();
      expect(input).toHaveFocus();
      await userEvent.unhover(icon);
      expect(screen.queryByText('Covers permits.')).not.toBeInTheDocument();
      expect(input).toHaveFocus();
    });

    it('pins the blurb open when the hovered icon is clicked, and a second click closes it', async () => {
      render(
        <InfoTip label="About the fee" openOnHover>
          Covers permits.
        </InfoTip>,
      );
      const icon = screen.getByRole('button', { name: 'About the fee' });
      await userEvent.hover(icon);
      await userEvent.click(icon);
      await userEvent.unhover(icon);
      expect(screen.getByText('Covers permits.')).toBeInTheDocument();
      await userEvent.click(icon);
      expect(screen.queryByText('Covers permits.')).not.toBeInTheDocument();
    });

    it('keeps a keyboard-opened blurb open when the mouse passes over the icon', async () => {
      render(
        <InfoTip label="About the fee" openOnHover>
          Covers permits.
        </InfoTip>,
      );
      await userEvent.tab();
      await userEvent.keyboard('{Enter}');
      expect(await screen.findByText('Covers permits.')).toBeInTheDocument();
      const icon = screen.getByRole('button', { name: 'About the fee' });
      await userEvent.hover(icon);
      await userEvent.unhover(icon);
      expect(screen.getByText('Covers permits.')).toBeInTheDocument();
    });
  });
});
