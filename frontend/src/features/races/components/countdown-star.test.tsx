import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CountdownStar } from './countdown-star';

describe('CountdownStar', () => {
  it('shows the number inside a decorative star', () => {
    const { container, getByText } = render(<CountdownStar value="12" />);
    expect(getByText('12')).toBeInTheDocument();
    expect(container.querySelector('svg polygon')).toBeInTheDocument();
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });

  it('only pulses when asked to', () => {
    expect(render(<CountdownStar value="09" />).container.querySelector('.tick-pulse')).toBeNull();
    expect(render(<CountdownStar value="09" pulse />).container.querySelector('.tick-pulse')).toBeInTheDocument();
  });

  it('restarts the pulse each time the number changes', () => {
    const { container, rerender } = render(<CountdownStar value="09" pulse />);
    const before = container.querySelector('.tick-pulse');
    rerender(<CountdownStar value="08" pulse />);
    expect(container.querySelector('.tick-pulse')).not.toBe(before);
  });

  it('shrinks the digits for three-digit day counts so they stay inside the star', () => {
    const two = render(<CountdownStar value="99" />).getByText('99');
    const three = render(<CountdownStar value="120" />).getByText('120');
    expect(two.className).toContain('[font-size:30cqw]');
    expect(three.className).toContain('[font-size:22cqw]');
  });
});
