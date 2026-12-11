import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SuperBonusTicket } from '@/features/bonus-passes/components/super-bonus-ticket';
import { t } from '@/locales/en';

describe('SuperBonusTicket', () => {
  it('shows the count with a plural label', () => {
    render(<SuperBonusTicket available={2} inUse={false} />);
    const ticket = screen.getByLabelText('2 Super Bonus Passes for this race');
    expect(ticket).toHaveTextContent('SUPER BONUS PASS × 2');
  });

  it('uses the singular label for one pass', () => {
    render(<SuperBonusTicket available={1} inUse={false} />);
    expect(screen.getByLabelText('1 Super Bonus Pass for this race')).toBeInTheDocument();
  });

  it('says a reserved pass is in use', () => {
    render(<SuperBonusTicket available={0} inUse />);
    expect(screen.getByText(t('bonusPass.inUse'))).toBeInTheDocument();
  });

  it('renders nothing with no passes and none in use', () => {
    const { container } = render(<SuperBonusTicket available={0} inUse={false} />);
    expect(container).toBeEmptyDOMElement();
  });
});
