import { describe, expect, it } from 'vitest';
import type { RegistrationRow } from './types';
import {
  activeAnswers,
  blockedReasons,
  deleteConfirmationPhrase,
  filterOptions,
  filterRows,
  mailtoHref,
  matchesDeleteConfirmation,
} from './utils';
import { unrefunded } from './test-fixtures';

function row(id: number, name: string, answers: Record<string, string | null> = {}): RegistrationRow {
  return {
    id,
    name,
    description: null,
    mine: false,
    can_show: false,
    deletable: false,
    percent_complete: 100,
    experience_label: 'Rookie',
    racer_years: 0,
    answers,
    created_at: '2026-11-01T00:00:00Z',
    staff: null,
  };
}

const rows = [
  row(1, 'Doge Sled', { 'racer-type': 'Racer', theme: 'Dogs' }),
  row(2, 'Cart Wheels', { 'racer-type': 'Mixed', theme: 'Dogs' }),
  row(3, 'Plain Team', { 'racer-type': null }),
];

describe('filterRows', () => {
  it('matches the name case-insensitively by substring', () => {
    expect(filterRows(rows, 'doge', {}).map((r) => r.id)).toEqual([1]);
  });

  it('ignores surrounding spaces', () => {
    expect(filterRows(rows, '  doge  ', {}).map((r) => r.id)).toEqual([1]);
  });

  it('ANDs the answer filters', () => {
    expect(filterRows(rows, '', { 'racer-type': 'Racer', theme: 'Dogs' }).map((r) => r.id)).toEqual([1]);
    expect(filterRows(rows, '', { theme: 'Dogs' }).map((r) => r.id)).toEqual([1, 2]);
    expect(filterRows(rows, 'wheels', { 'racer-type': 'Racer' })).toEqual([]);
  });

  it('returns every row without filters', () => {
    expect(filterRows(rows, '', {})).toHaveLength(3);
  });
});

describe('filterOptions', () => {
  it('drops nulls and duplicates and sorts', () => {
    expect(filterOptions(rows, 'racer-type')).toEqual(['Mixed', 'Racer']);
    expect(filterOptions(rows, 'missing')).toEqual([]);
  });
});

describe('activeAnswers', () => {
  it('drops a filter whose value is no longer an option', () => {
    expect(
      activeAnswers({ 'racer-type': 'Gone', theme: 'Dogs' }, { 'racer-type': ['Racer'], theme: ['Dogs'] }),
    ).toEqual({ theme: 'Dogs' });
  });
});

describe('mailtoHref', () => {
  it('puts the recipients in bcc', () => {
    expect(mailtoHref('dogtag@chiditarod.org', ['a@x.com', 'b@y.com'])).toBe(
      'mailto:dogtag@chiditarod.org?bcc=a%40x.com%2Cb%40y.com',
    );
  });
});

describe('matchesDeleteConfirmation', () => {
  it('is DELETE, the count and TEAMS (TEAM for one), ignoring case and spaces around and between the words', () => {
    expect(deleteConfirmationPhrase(3)).toBe('DELETE 3 TEAMS');
    expect(deleteConfirmationPhrase(1)).toBe('DELETE 1 TEAM');
    expect(matchesDeleteConfirmation('DELETE 3 TEAMS', 3)).toBe(true);
    expect(matchesDeleteConfirmation('  delete   3 teams ', 3)).toBe(true);
    expect(matchesDeleteConfirmation('Delete 1 Team', 1)).toBe(true);
  });

  it('refuses a wrong count, a missing word or extra text', () => {
    expect(matchesDeleteConfirmation('DELETE 2 TEAMS', 3)).toBe(false);
    expect(matchesDeleteConfirmation('DELETE 30 TEAMS', 3)).toBe(false);
    expect(matchesDeleteConfirmation('DELETE 3', 3)).toBe(false);
    expect(matchesDeleteConfirmation('DELETE 1 TEAMS', 1)).toBe(false);
    expect(matchesDeleteConfirmation('DELETE3TEAMS', 3)).toBe(false);
    expect(matchesDeleteConfirmation('DELETE 3 TEAMS now', 3)).toBe(false);
  });
});

describe('blockedReasons', () => {
  it('sums the paid amounts into one line', () => {
    expect(blockedReasons([unrefunded(1), unrefunded(1, { amount_cents: 2500 })])).toEqual(['Paid $100, refund first']);
  });

  it('says a refund is in progress, alone or beside a paid amount', () => {
    expect(blockedReasons([unrefunded(1, { status: 'refunding' })])).toEqual(['Refund in progress']);
    expect(blockedReasons([unrefunded(1, { amount_cents: 7550 }), unrefunded(1, { status: 'refunding' })])).toEqual([
      'Paid $75.50, refund first',
      'Refund in progress',
    ]);
  });

  it('falls back to a generic reason when a paid payment totals nothing', () => {
    expect(blockedReasons([unrefunded(1, { amount_cents: 0 })])).toEqual(['Payment recorded, refund first']);
  });

  it('is empty with nothing unrefunded', () => {
    expect(blockedReasons([])).toEqual([]);
  });
});
