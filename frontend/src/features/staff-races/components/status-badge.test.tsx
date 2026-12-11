import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { t } from '@/locales/en';
import type { StaffRaceSummary } from '../api/types';
import { StatusBadge } from './status-badge';

describe('StatusBadge', () => {
  it('says Full for a full race', () => {
    render(<StatusBadge status="full" />);
    expect(screen.getByText(t('races.full'))).toBeInTheDocument();
  });

  it('shows a status from an old cached payload as Closed', () => {
    render(<StatusBadge status={'waitlist' as StaffRaceSummary['registration_status']} />);
    expect(screen.getByText(t('races.closed'))).toBeInTheDocument();
  });
});
