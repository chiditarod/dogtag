import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clearCsrfToken } from '@/lib/api-client';
import { queryConfig } from '@/lib/react-query';
import { t } from '@/locales/en';
import { server } from '@/test/server';
import type { StaffBonusPass, StaffBonusPasses } from '../types';
import { StaffBonusPassesCard } from './staff-bonus-passes-card';

const future = '2099-05-01T12:00:00Z';
const past = '2020-05-01T12:00:00Z';

function pass(overrides: Partial<StaffBonusPass> = {}): StaffBonusPass {
  return {
    id: 1,
    state: 'available',
    note: null,
    granted_by: { id: 3, name: 'Opal Operator' },
    created_at: '2026-12-01T18:00:00Z',
    team: null,
    reserved_at: null,
    used_at: null,
    revoked_at: null,
    revoked_by: null,
    ...overrides,
  };
}

function body(canEdit = true, passes: StaffBonusPass[] = []): StaffBonusPasses {
  return {
    can_edit: canEdit,
    races: [
      {
        race: { id: 10, name: 'Race 2027', final_edits_close: future, time_zone: 'America/Chicago' },
        passes,
      },
      {
        race: { id: 11, name: 'Race 2020', final_edits_close: past, time_zone: 'America/Chicago' },
        passes: [pass({ id: 9, state: 'used', used_at: '2020-04-01T12:00:00Z', team: { id: 5, name: 'Old Crew' } })],
      },
    ],
  };
}

function renderCard() {
  const queryClient = new QueryClient({ defaultOptions: queryConfig });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter basename="/register" initialEntries={["/register/staff/users/7"]}>
        <StaffBonusPassesCard userId={7} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  server.use(http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })));
});
afterEach(() => clearCsrfToken());

describe('StaffBonusPassesCard', () => {
  it('lists each race with counts by state and the passes', async () => {
    const passes = [
      pass({ id: 1 }),
      pass({ id: 2, state: 'reserved', team: { id: 21, name: 'The Rollers' }, note: 'Late sign-up' }),
      pass({ id: 3, state: 'revoked', revoked_at: '2026-12-05T18:00:00Z', revoked_by: { id: 4, name: 'Ann Admin' } }),
    ];
    server.use(http.get('/api/v1/staff/users/7/bonus_passes', () => HttpResponse.json(body(true, passes))));
    renderCard();

    const race = within(await screen.findByRole('region', { name: 'Race 2027' }));
    expect(race.getByText('1 available · 1 reserved · 0 used · 1 revoked')).toBeInTheDocument();
    expect(race.getByRole('link', { name: 'The Rollers' })).toHaveAttribute('href', '/register/teams/21');
    expect(race.getByText('Late sign-up')).toBeInTheDocument();
    expect(race.getByText(/Revoked by Ann Admin/)).toBeInTheDocument();
    // Only available and reserved passes can be revoked.
    expect(race.getAllByRole('button', { name: /^Revoke/ })).toHaveLength(2);
    expect(screen.getByRole('region', { name: 'Race 2020' })).toBeInTheDocument();
  });

  it('grants the chosen count with a note and shows the refreshed list', async () => {
    let current = body(true, []);
    const posts: unknown[] = [];
    server.use(
      http.get('/api/v1/staff/users/7/bonus_passes', () => HttpResponse.json(current)),
      http.post('/api/v1/staff/users/7/bonus_passes', async ({ request }) => {
        posts.push(await request.json());
        current = body(true, [pass({ id: 1 }), pass({ id: 2 })]);
        return HttpResponse.json(current, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderCard();

    const race = within(await screen.findByRole('region', { name: 'Race 2027' }));
    await user.selectOptions(race.getByLabelText(t('staff.bonusPasses.count')), '2');
    await user.type(race.getByLabelText(t('staff.bonusPasses.note')), 'Owed one');
    await user.click(race.getByRole('button', { name: t('staff.bonusPasses.grant') }));

    await waitFor(() => expect(posts).toEqual([{ bonus_pass: { race_id: 10, count: 2, note: 'Owed one' } }]));
    expect(await race.findByText('2 available · 0 reserved · 0 used · 0 revoked')).toBeInTheDocument();
  });

  it('offers no grant form for a race whose final edits have closed', async () => {
    server.use(http.get('/api/v1/staff/users/7/bonus_passes', () => HttpResponse.json(body())));
    renderCard();
    const closed = within(await screen.findByRole('region', { name: 'Race 2020' }));
    expect(closed.queryByRole('button', { name: t('staff.bonusPasses.grant') })).not.toBeInTheDocument();
  });

  it('explains a revoke refused because the reserved team has paid', async () => {
    const reserved = pass({ id: 2, state: 'reserved', team: { id: 21, name: 'The Rollers' } });
    server.use(
      http.get('/api/v1/staff/users/7/bonus_passes', () => HttpResponse.json(body(true, [reserved]))),
      http.delete('/api/v1/staff/bonus_passes/2', () =>
        HttpResponse.json(
          { error: 'In use', errors: {}, code: 'pass_in_use_by_paid_team', can_edit: true },
          { status: 422 },
        ),
      ),
    );
    const user = userEvent.setup();
    renderCard();

    await user.click(await screen.findByRole('button', { name: /^Revoke/ }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: t('staff.bonusPasses.revoke') }));

    expect(await screen.findByRole('alert')).toHaveTextContent(t('staff.bonusPasses.paidTeam'));
  });

  it('removes a revoked pass from the usable count', async () => {
    let current = body(true, [pass({ id: 1 })]);
    server.use(
      http.get('/api/v1/staff/users/7/bonus_passes', () => HttpResponse.json(current)),
      http.delete('/api/v1/staff/bonus_passes/1', () => {
        current = body(true, [pass({ id: 1, state: 'revoked', revoked_at: '2026-12-05T18:00:00Z' })]);
        return HttpResponse.json(current);
      }),
    );
    const user = userEvent.setup();
    renderCard();
    await user.click(await screen.findByRole('button', { name: /^Revoke/ }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: t('staff.bonusPasses.revoke') }));
    expect(await screen.findByText('0 available · 0 reserved · 0 used · 1 revoked')).toBeInTheDocument();
  });

  it('shows a refunder no grant or revoke controls', async () => {
    server.use(
      http.get('/api/v1/staff/users/7/bonus_passes', () => HttpResponse.json(body(false, [pass({ id: 1 })]))),
    );
    renderCard();
    const race = within(await screen.findByRole('region', { name: 'Race 2027' }));
    expect(race.getByText('1 available · 0 reserved · 0 used · 0 revoked')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Grant|Revoke/ })).not.toBeInTheDocument();
  });

  it('lets long values wrap inside a one-column grid', async () => {
    server.use(http.get('/api/v1/staff/users/7/bonus_passes', () => HttpResponse.json(body(true, [pass()]))));
    renderCard();
    const race = await screen.findByRole('region', { name: 'Race 2027' });
    expect(race.querySelector('ul')).toHaveClass('grid-cols-[minmax(0,1fr)]');
  });
});
