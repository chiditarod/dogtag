import { describe, expect, it } from 'vitest';
import type { RegistrationStatus } from '@/types/api';
import { raceStatusLabel } from './utils';

describe('raceStatusLabel', () => {
  it('names each status', () => {
    expect(raceStatusLabel('open')).toBe('open');
    expect(raceStatusLabel('full')).toBe('full');
    expect(raceStatusLabel('closed')).toBe('closed');
    expect(raceStatusLabel('not_yet_open')).toBe('not yet open');
  });

  it('shows a status from an old cached payload as closed', () => {
    expect(raceStatusLabel('waitlist' as RegistrationStatus)).toBe('closed');
  });
});
