import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearCsrfToken } from '@/lib/api-client';
import { t } from '@/locales/en';
import { user } from '@/test/fixtures';
import { renderApp } from '@/test/render-app';
import { server } from '@/test/server';
import { staffInfo, unrefunded } from '../test-fixtures';
import type { RegistrationRow, RegistrationStaffInfo, RegistrationsResponse } from '../types';
import { mailtoHref } from '../utils';

function row(overrides: Partial<RegistrationRow> = {}): RegistrationRow {
  return {
    id: 1,
    name: 'Doge Sled',
    description: 'Shibas pulling a cart.',
    mine: false,
    can_show: false,
    deletable: false,
    percent_complete: 100,
    experience_label: 'Twice',
    racer_years: 14,
    answers: {},
    created_at: '2026-01-07T15:00:00Z',
    staff: null,
    ...overrides,
  };
}

function response(overrides: Partial<RegistrationsResponse> = {}): RegistrationsResponse {
  return {
    race: {
      id: 7,
      name: 'CHIditarod 2027',
      time_zone: 'America/Chicago',
      max_teams: 150,
      finalized_count: 2,
      full: false,
      open_for_registration: true,
    },
    filter_fields: [],
    viewer: { staff: false, can_email: false, can_force_destroy: false, delete_limit: 50 },
    finalized: [
      row({ id: 1, name: 'Doge Sled', answers: { 'racer-type': 'Racer' } }),
      row({ id: 2, name: 'Mush Hour', mine: true, can_show: true, answers: { 'racer-type': 'Art Cart' } }),
    ],
    registering: [row({ id: 3, name: 'Late Starters', percent_complete: 60, experience_label: 'First year' })],
    emails: null,
    ...overrides,
  };
}

const staff = (overrides: Partial<RegistrationStaffInfo> = {}) => staffInfo(overrides);

function serve(data: RegistrationsResponse | (() => RegistrationsResponse), roles: string[] = []) {
  server.use(
    http.get('/api/v1/me', () => HttpResponse.json({ user: { ...user, roles } })),
    http.get('/api/v1/races/7/registrations', () =>
      HttpResponse.json(typeof data === 'function' ? data() : data),
    ),
  );
}

afterEach(() => clearCsrfToken());

describe('RegistrationsPage', () => {
  it("shows registered teams with the viewer's own team linked and others plain", async () => {
    serve(response());
    renderApp('/races/7/registrations');

    expect(await screen.findByRole('heading', { name: t('registrations.heading') })).toBeInTheDocument();
    expect(screen.getByText('CHIditarod 2027 · 2 of 150 spots taken')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: `‹ ${t('registrations.allRaces')}` })).toHaveAttribute(
      'href',
      '/register',
    );
    const mine = screen.getByRole('link', { name: 'Mush Hour' });
    expect(mine).toHaveAttribute('href', '/register/teams/2');
    expect(screen.getByText(t('registrations.mine'))).toBeInTheDocument();
    expect(screen.getByText('Doge Sled')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Doge Sled' })).toBeNull();
    expect(screen.getByRole('tab', { name: 'Registered (2)' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('status')).toHaveTextContent('2 teams');
  });

  it('hides staff columns, team numbers and email links from a racer', async () => {
    serve(response());
    renderApp('/races/7/registrations');
    await screen.findByText('Doge Sled');

    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent);
    expect(headers).toEqual(['Team', 'Team experience', "Racers' years"]);
    expect(screen.queryByText(t('registrations.col.payments'))).toBeNull();
    expect(screen.queryByRole('link', { name: /bcc/ })).toBeNull();
  });

  it('switches to Still registering and shows progress', async () => {
    serve(response());
    const click = userEvent.setup();
    const { router } = renderApp('/races/7/registrations');
    await click.click(await screen.findByRole('tab', { name: 'Still registering (1)' }));

    expect(screen.getByRole('tab', { name: 'Still registering (1)' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '60');
    expect(screen.getByText('60% done')).toBeInTheDocument();
    expect(screen.getByText('Late Starters')).toBeInTheDocument();
    expect(screen.queryByText('Doge Sled')).toBeNull();
    expect(router.state.location.search).toContain('tab=registering');
    expect(screen.getByRole('tabpanel')).toBeInTheDocument();
  });

  it('keeps Still registering, with progress and no waitlist, when the race is full', async () => {
    serve(
      response({
        race: { ...response().race, full: true, finalized_count: 150 },
        registering: [row({ id: 4, name: 'Mush Hour 2', percent_complete: 40 })],
      }),
    );
    const click = userEvent.setup();
    renderApp('/races/7/registrations');
    await click.click(await screen.findByRole('tab', { name: 'Still registering (1)' }));

    expect(screen.queryByRole('tab', { name: /waitlist/i })).toBeNull();
    expect(screen.getByText('40% done')).toBeInTheDocument();
    expect(screen.queryByText(/waitlist/i)).toBeNull();
  });

  it('search and a filter narrow both tab counts and write the URL', async () => {
    serve(
      response({
        filter_fields: [{ key: 'racer-type', label: 'Team type' }],
        registering: [row({ id: 3, name: 'Doge Pups', answers: { 'racer-type': 'Racer' } })],
      }),
    );
    const click = userEvent.setup();
    const { router } = renderApp('/races/7/registrations');
    await screen.findByText('Doge Sled');

    await click.type(screen.getByRole('searchbox', { name: t('registrations.search') }), 'doge');
    expect(await screen.findByRole('tab', { name: 'Registered (1)' }, { timeout: 1500 })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Still registering (1)' })).toBeInTheDocument();

    await click.selectOptions(screen.getByLabelText('Team type'), 'Racer');
    expect(router.state.location.search).toContain('f_racer-type=Racer');
    expect(router.state.location.search).toContain('q=doge');
  });

  it('has no Filters button or selects when the race has no filter fields', async () => {
    serve(response());
    renderApp('/races/7/registrations');
    await screen.findByText('Doge Sled');
    expect(screen.queryByRole('button', { name: /^Filters/ })).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('opens a Filters sheet with the count of active filters', async () => {
    serve(response({ filter_fields: [{ key: 'racer-type', label: 'Team type' }] }));
    const click = userEvent.setup();
    renderApp('/races/7/registrations?f_racer-type=Racer');
    await click.click(await screen.findByRole('button', { name: 'Filters (1)' }));

    const sheet = screen.getByRole('dialog');
    expect(within(sheet).getByLabelText('Team type')).toHaveValue('Racer');
    await click.click(within(sheet).getByRole('button', { name: t('registrations.clearFilters') }));
    expect(within(sheet).getByLabelText('Team type')).toHaveValue('');
    await click.click(within(sheet).getByRole('button', { name: t('registrations.done') }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Filters' })).toBeInTheDocument();
  });

  it('shows staff columns and per-tab bcc links for an operator', async () => {
    const emails = {
      to: 'dogtag@chiditarod.org',
      finalized: { owners: ['o1@example.com'], racers: ['r1@example.com', 'r2@example.com'] },
      registering: { owners: ['o3@example.com'], racers: [] },
    };
    serve(
      response({
        viewer: { staff: true, can_email: true, can_force_destroy: false, delete_limit: 50 },
        emails,
        finalized: [
          row({ id: 1, name: 'Doge Sled', can_show: true, staff: staff({ new_team: true }) }),
          row({ id: 2, name: 'Mush Hour', can_show: true, staff: staff({ assigned_team_number: null, payments_paid: 1 }) }),
        ],
        registering: [row({ id: 3, name: 'Late Starters', staff: staff({ payments_paid: 0 }) })],
      }),
      ['operator'],
    );
    const click = userEvent.setup();
    renderApp('/races/7/registrations');
    await screen.findByText('Doge Sled');

    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      '#',
      'Team',
      'Experience',
      'Payments',
      'New team',
    ]);
    expect(screen.getAllByText('Team: Twice')).toHaveLength(2);
    expect(screen.getAllByText('Racers: 14')).toHaveLength(2);
    expect(screen.getByText('2 of 2 paid')).toBeInTheDocument();
    expect(screen.getByText('1 of 2 paid')).toBeInTheDocument();
    expect(screen.getAllByText('Jan 8')).toHaveLength(2);
    expect(screen.getByText('New team', { selector: 'span.rounded-full' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Doge Sled' })).toHaveAttribute('href', '/register/teams/1');

    expect(screen.getByRole('link', { name: t('registrations.emailOwners') })).toHaveAttribute(
      'href',
      mailtoHref(emails.to, emails.finalized.owners),
    );
    expect(screen.getByRole('link', { name: t('registrations.emailRacers') })).toHaveAttribute(
      'href',
      mailtoHref(emails.to, emails.finalized.racers),
    );

    await click.click(screen.getByRole('tab', { name: 'Still registering (1)' }));
    expect(screen.getByRole('link', { name: t('registrations.emailOwners') })).toHaveAttribute(
      'href',
      mailtoHref(emails.to, emails.registering.owners),
    );
    // No racers on that tab, so no racers link.
    expect(screen.queryByRole('link', { name: t('registrations.emailRacers') })).toBeNull();
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'Team',
      'Team experience',
      'Progress',
      'Payments',
      'New team',
    ]);
  });

  it('keeps one cell per column when a staff row has no new-team tag and another row is deletable', async () => {
    serve(
      response({
        viewer: { staff: true, can_email: false, can_force_destroy: false, delete_limit: 50 },
        finalized: [
          row({ id: 1, name: 'Doge Sled', staff: staff({ new_team: null }) }),
          row({ id: 2, name: 'Mush Hour', deletable: true, staff: staff({ new_team: true }) }),
        ],
      }),
      ['admin'],
    );
    renderApp('/races/7/registrations');
    await screen.findByText('Doge Sled');

    const headers = screen.getAllByRole('columnheader');
    expect(headers.map((h) => h.textContent)).toEqual([
      '#',
      'Team',
      'Experience',
      'Payments',
      'New team',
      'Actions',
    ]);
    // The first row has no tag and no Delete button; its cells must still line up under the headers.
    for (const rowEl of screen.getAllByRole('row').slice(1)) {
      expect(within(rowEl).getAllByRole('cell')).toHaveLength(headers.length);
    }
    // Hiding an empty cell is for cards only (below sm), never for the table.
    const emptyCells = screen.getAllByRole('cell').filter((cell) => cell.textContent === '');
    expect(emptyCells.length).toBeGreaterThan(0);
    for (const cell of emptyCells) expect(cell.className).toContain('max-sm:empty:hidden');
  });

  it('refunder sees staff columns but no email links', async () => {
    serve(
      response({
        viewer: { staff: true, can_email: false, can_force_destroy: false, delete_limit: 50 },
        emails: null,
        finalized: [row({ id: 1, name: 'Doge Sled', staff: staff() })],
      }),
      ['refunder'],
    );
    renderApp('/races/7/registrations');
    await screen.findByText('Doge Sled');
    expect(screen.getByText('2 of 2 paid')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /bcc/ })).toBeNull();
  });

  it('deletes a deletable team and refetches the list', async () => {
    let deleted = false;
    serve(() =>
      response({
        finalized: [
          row({ id: 1, name: 'Doge Sled' }),
          ...(deleted ? [] : [row({ id: 2, name: 'Mush Hour', deletable: true })]),
        ],
        registering: [],
      }),
    );
    server.use(
      http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
      http.delete('/api/v1/teams/2', () => {
        deleted = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const click = userEvent.setup();
    const { router } = renderApp('/races/7/registrations');
    await click.click(await screen.findByRole('button', { name: 'Delete Mush Hour' }));
    expect(screen.getByRole('dialog')).toHaveAccessibleName('Delete Mush Hour?');
    await click.click(screen.getByRole('button', { name: t('team.deleteConfirm') }));

    await waitFor(() => expect(screen.queryByText('Mush Hour')).toBeNull());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Doge Sled')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/register/races/7/registrations');
  });

  it('shows Race not found for an unknown race and for a non-numeric id', async () => {
    server.use(
      http.get('/api/v1/me', () => HttpResponse.json({ user })),
      http.get('/api/v1/races/99/registrations', () =>
        HttpResponse.json({ error: 'not_found', errors: {} }, { status: 404 }),
      ),
    );
    const first = renderApp('/races/99/registrations');
    expect(await screen.findByText(t('registrations.raceNotFound'))).toBeInTheDocument();
    expect(screen.getByRole('link', { name: t('registrations.allRaces') })).toHaveAttribute('href', '/register');
    first.unmount();

    renderApp('/races/abc/registrations');
    expect(await screen.findByText(t('registrations.raceNotFound'))).toBeInTheDocument();
  });

  it('shows an error with a retry for other failures', async () => {
    server.use(
      http.get('/api/v1/me', () => HttpResponse.json({ user })),
      http.get('/api/v1/races/7/registrations', () =>
        HttpResponse.json({ error: 'boom', errors: {} }, { status: 500 }),
      ),
    );
    renderApp('/races/7/registrations');
    expect(await screen.findByRole('alert')).toHaveTextContent(t('common.genericError'));
    expect(screen.getByRole('button', { name: t('common.retry') })).toBeInTheDocument();
  });

  describe('copy addresses', () => {
    const emails = {
      to: 'dogtag@chiditarod.org',
      finalized: { owners: ['o1@example.com', 'o2@example.com'], racers: ['r1@example.com'] },
      registering: { owners: [], racers: [] },
    };
    const operatorResponse = () => response({ viewer: { staff: true, can_email: true, can_force_destroy: false, delete_limit: 50 }, emails });

    it('copies the owner addresses and confirms in a polite live region', async () => {
      serve(operatorResponse(), ['operator']);
      const click = userEvent.setup();
      const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
      renderApp('/races/7/registrations');
      await click.click(await screen.findByRole('button', { name: t('registrations.copyOwners') }));

      expect(writeText).toHaveBeenCalledWith('o1@example.com, o2@example.com');
      expect(await screen.findByText(t('registrations.copied'))).toBeInTheDocument();
      expect(screen.getByText(t('registrations.copied')).closest('[aria-live]')).toHaveAttribute('aria-live', 'polite');

      await click.click(screen.getByRole('button', { name: t('registrations.copyRacers') }));
      expect(writeText).toHaveBeenLastCalledWith('r1@example.com');
    });

    it('says when the copy failed', async () => {
      serve(operatorResponse(), ['operator']);
      const click = userEvent.setup();
      vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
      renderApp('/races/7/registrations');
      await click.click(await screen.findByRole('button', { name: t('registrations.copyOwners') }));

      expect(await screen.findByText(t('registrations.copyFailed'))).toBeInTheDocument();
    });

    it('leaves out the copy buttons for empty lists', async () => {
      serve(operatorResponse(), ['operator']);
      const click = userEvent.setup();
      renderApp('/races/7/registrations?tab=registering');
      await screen.findByText('Late Starters');
      expect(screen.queryByRole('button', { name: t('registrations.copyOwners') })).toBeNull();
      expect(screen.queryByRole('button', { name: t('registrations.copyRacers') })).toBeNull();
      await click.click(screen.getByRole('tab', { name: 'Registered (2)' }));
      expect(screen.getByRole('button', { name: t('registrations.copyRacers') })).toBeInTheDocument();
    });
  });

  it('clears the active filter from the inline controls', async () => {
    serve(response({ filter_fields: [{ key: 'racer-type', label: 'Team type' }] }));
    const click = userEvent.setup();
    const { router } = renderApp('/races/7/registrations?q=doge&f_racer-type=Racer');
    await screen.findByText('Doge Sled');
    const inline = screen.getAllByRole('button', { name: t('registrations.clearFilters') });
    expect(inline).toHaveLength(1);

    await click.click(inline[0]);
    expect(router.state.location.search).not.toContain('f_racer-type');
    expect(router.state.location.search).toContain('q=doge');
    expect(screen.queryByRole('button', { name: t('registrations.clearFilters') })).toBeNull();
  });

  it('says when no teams match a search', async () => {
    serve(response({ registering: [] }));
    renderApp('/races/7/registrations?q=zzz');
    expect(await screen.findByText(t('registrations.noMatches'))).toBeInTheDocument();
  });

  it('says so when a tab has no teams at all', async () => {
    serve(response({ finalized: [], registering: [] }));
    const click = userEvent.setup();
    renderApp('/races/7/registrations');
    expect(await screen.findByText(t('registrations.emptyRegistered'))).toBeInTheDocument();
    await click.click(screen.getByRole('tab', { name: 'Still registering (0)' }));
    expect(screen.getByText(t('registrations.emptyRegistering'))).toBeInTheDocument();
  });
});

describe('RegistrationsPage select mode (admin team deletion)', () => {
  const adminViewer = { staff: true, can_email: false, can_force_destroy: true, delete_limit: 50 };
  const blockedPath = '/staff/payments?race_id=7&team_id=2&status=all';

  function adminResponse(overrides: Partial<RegistrationsResponse> = {}) {
    return response({
      viewer: adminViewer,
      finalized: [
        row({ id: 1, name: 'Doge Sled', can_show: true, staff: staff({ payment_rows: 1 }) }),
        row({
          id: 2,
          name: 'Mush Hour',
          can_show: true,
          staff: staff({ assigned_team_number: 8, payment_rows: 1, unrefunded_payments: [unrefunded(2)] }),
        }),
        row({ id: 4, name: 'Cart Wheels', can_show: true, staff: staff({ assigned_team_number: 9, payment_rows: 3 }) }),
      ],
      registering: [
        row({ id: 3, name: 'Late Starters', staff: staff({ assigned_team_number: null, finalized: false, racers: 2 }) }),
      ],
      ...overrides,
    });
  }

  const checkbox = (name: string) => screen.getByRole('checkbox', { name: `Select ${name}` });

  it('offers Select teams to an admin only', async () => {
    serve(adminResponse(), ['admin']);
    const first = renderApp('/races/7/registrations');
    expect(await screen.findByRole('button', { name: t('registrations.select.enter') })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).toBeNull();
    first.unmount();

    for (const role of ['operator', 'refunder']) {
      serve(adminResponse({ viewer: { ...adminViewer, can_force_destroy: false, delete_limit: 50 } }), [role]);
      const view = renderApp('/races/7/registrations');
      await screen.findByText('Doge Sled');
      expect(screen.queryByRole('button', { name: t('registrations.select.enter') })).toBeNull();
      view.unmount();
    }
  });

  it('disables a blocked row with a visible reason and a Payments link tied to its checkbox', async () => {
    serve(adminResponse(), ['admin']);
    const click = userEvent.setup();
    renderApp('/races/7/registrations');
    await click.click(await screen.findByRole('button', { name: t('registrations.select.enter') }));

    expect(screen.getAllByRole('columnheader')[0]).toHaveTextContent(t('registrations.select.column'));
    const blocked = checkbox('Mush Hour');
    expect(blocked).toBeDisabled();
    expect(blocked).not.toHaveAttribute('title');
    expect(blocked).toHaveAccessibleDescription('Paid $75, refund first');
    expect(screen.getByText('Paid $75, refund first')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Payments for Mush Hour' })).toHaveAttribute(
      'href',
      `/register${blockedPath}`,
    );
    expect(checkbox('Doge Sled')).toBeEnabled();
    // The select cell is never empty, so every row still has one cell per column.
    const headers = screen.getAllByRole('columnheader');
    for (const rowEl of screen.getAllByRole('row').slice(1)) {
      expect(within(rowEl).getAllByRole('cell')).toHaveLength(headers.length);
    }
  });

  it('gives a blocked row with a $0 paid payment a visible reason', async () => {
    serve(
      adminResponse({
        finalized: [
          row({
            id: 5,
            name: 'Zero Dollar',
            can_show: true,
            staff: staff({ payment_rows: 1, unrefunded_payments: [unrefunded(5, { amount_cents: 0 })] }),
          }),
        ],
      }),
      ['admin'],
    );
    const click = userEvent.setup();
    renderApp('/races/7/registrations');
    await click.click(await screen.findByRole('button', { name: t('registrations.select.enter') }));

    expect(checkbox('Zero Dollar')).toBeDisabled();
    expect(checkbox('Zero Dollar')).toHaveAccessibleDescription(t('registrations.select.paymentRecorded'));
    expect(screen.getByText(t('registrations.select.paymentRecorded'))).toBeVisible();
  });

  it('warns past the delete limit from the API and disables Delete selected until enough are unticked', async () => {
    serve(adminResponse({ viewer: { ...adminViewer, delete_limit: 1 } }), ['admin']);
    const click = userEvent.setup();
    renderApp('/races/7/registrations');
    await click.click(await screen.findByRole('button', { name: t('registrations.select.enter') }));
    await click.click(screen.getByRole('button', { name: t('registrations.select.all') }));

    const review = screen.getByRole('button', { name: 'Delete selected (2)' });
    expect(review).toBeDisabled();
    expect(screen.getByText(t('registrations.select.overLimit', { limit: 1, n: 1 }))).toBeVisible();

    await click.click(checkbox('Cart Wheels'));
    expect(screen.getByRole('button', { name: 'Delete selected (1)' })).toBeEnabled();
    expect(screen.queryByText(t('registrations.select.overLimit', { limit: 1, n: 1 }))).toBeNull();
  });

  it('Select all ticks only the unblocked rows on this view and says how many it skipped', async () => {
    serve(adminResponse(), ['admin']);
    const click = userEvent.setup();
    renderApp('/races/7/registrations');
    await click.click(await screen.findByRole('button', { name: t('registrations.select.enter') }));
    await click.click(screen.getByRole('button', { name: t('registrations.select.all') }));

    expect(checkbox('Doge Sled')).toBeChecked();
    expect(checkbox('Cart Wheels')).toBeChecked();
    expect(checkbox('Mush Hour')).not.toBeChecked();
    expect(screen.getByText(/1 skipped/)).toBeInTheDocument();
    expect(screen.getByText('2 teams selected')).toBeInTheDocument();
    // The other tab was not on screen, so it was not ticked.
    await click.click(screen.getByRole('tab', { name: 'Still registering (1)' }));
    expect(checkbox('Late Starters')).not.toBeChecked();
  });

  it('lists a selected team that a search or another tab now hides', async () => {
    serve(adminResponse(), ['admin']);
    const click = userEvent.setup();
    renderApp('/races/7/registrations');
    await click.click(await screen.findByRole('button', { name: t('registrations.select.enter') }));
    await click.click(checkbox('Doge Sled'));
    await click.click(screen.getByRole('tab', { name: 'Still registering (1)' }));
    await click.click(checkbox('Late Starters'));
    await click.click(screen.getByRole('tab', { name: 'Registered (3)' }));
    await click.type(screen.getByRole('searchbox', { name: t('registrations.search') }), 'cart');
    await waitFor(() => expect(screen.queryByText('Doge Sled')).toBeNull(), { timeout: 1500 });
    await click.click(checkbox('Cart Wheels'));

    expect(screen.getByText('3 teams selected')).toBeInTheDocument();
    await click.click(screen.getByRole('button', { name: 'Delete selected (3)' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete 3 teams?' });
    const names = within(dialog).getAllByRole('listitem').map((item) => item.textContent ?? '');
    expect(names.some((text) => text.includes('Doge Sled'))).toBe(true);
    expect(names.some((text) => text.includes('Late Starters'))).toBe(true);
    expect(names.some((text) => text.includes('Cart Wheels'))).toBe(true);
  });

  it('deletes the selection, then leaves select mode and refetches the list', async () => {
    let deleted = false;
    let body: unknown;
    serve(
      () =>
        deleted
          ? adminResponse({ finalized: [adminResponse().finalized[1]], registering: [] })
          : adminResponse(),
      ['admin'],
    );
    server.use(
      http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
      http.post('/api/v1/staff/team_deletions', async ({ request }) => {
        body = await request.json();
        deleted = true;
        return HttpResponse.json({
          deleted: [
            { id: 1, name: 'Doge Sled' },
            { id: 4, name: 'Cart Wheels' },
            { id: 3, name: 'Late Starters' },
          ],
        });
      }),
    );
    const click = userEvent.setup();
    renderApp('/races/7/registrations');
    await click.click(await screen.findByRole('button', { name: t('registrations.select.enter') }));
    await click.click(screen.getByRole('button', { name: t('registrations.select.all') }));
    await click.click(screen.getByRole('tab', { name: 'Still registering (1)' }));
    await click.click(checkbox('Late Starters'));
    await click.click(screen.getByRole('button', { name: 'Delete selected (3)' }));
    await click.click(screen.getByRole('button', { name: t('registrations.deleteTeams.continue') }));
    await click.type(screen.getByLabelText('Type DELETE 3 TEAMS to confirm'), 'delete 3 teams');
    await click.click(screen.getByRole('button', { name: 'Delete 3 teams' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(body).toEqual({
      race_id: 7,
      team_ids: [1, 4, 3],
      reviewed: { '1': 1, '4': 3, '3': 0 },
      confirmation: 'DELETE 3 TEAMS',
    });
    expect(await screen.findByText('Deleted 3 teams.')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.getByRole('button', { name: t('registrations.select.enter') })).toBeInTheDocument();
    await click.click(screen.getByRole('tab', { name: /^Registered/ }));
    await waitFor(() => expect(screen.queryByText('Doge Sled')).toBeNull());
    expect(screen.getByText('Mush Hour')).toBeInTheDocument();

    // Starting again begins with nothing ticked.
    await click.click(screen.getByRole('button', { name: t('registrations.select.enter') }));
    expect(screen.getByText(t('registrations.select.none'))).toBeInTheDocument();
  });

  it('shows a refusal in the dialog with the blocked team linked to its payments', async () => {
    const line = 'Team 1 "Doge Sled" (#7) has an unrefunded $75 payment for Race Registration, paid Dec 8. Refund it on the Payments page first.';
    serve(adminResponse(), ['admin']);
    server.use(
      http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
      http.post('/api/v1/staff/team_deletions', () =>
        HttpResponse.json(
          {
            error: line,
            errors: { team_ids: [line] },
            code: 'teams_have_unrefunded_payments',
            blocked_teams: [{ id: 1, payments_path: '/staff/payments?race_id=7&team_id=1&status=all' }],
          },
          { status: 422 },
        ),
      ),
    );
    const click = userEvent.setup();
    renderApp('/races/7/registrations');
    await click.click(await screen.findByRole('button', { name: t('registrations.select.enter') }));
    await click.click(checkbox('Doge Sled'));
    await click.click(screen.getByRole('button', { name: 'Delete selected (1)' }));
    await click.click(screen.getByRole('button', { name: t('registrations.deleteTeams.continue') }));
    await click.type(screen.getByLabelText('Type DELETE 1 TEAM to confirm'), 'DELETE 1 TEAM');
    await click.click(screen.getByRole('button', { name: 'Delete 1 team' }));

    const alert = await within(screen.getByRole('dialog')).findByRole('alert');
    expect(within(alert).getByText(line)).toBeInTheDocument();
    expect(within(alert).getByRole('link', { name: 'Payments for Doge Sled' })).toHaveAttribute(
      'href',
      '/register/staff/payments?race_id=7&team_id=1&status=all',
    );
  });

  it('Stop selecting clears the selection', async () => {
    serve(adminResponse(), ['admin']);
    const click = userEvent.setup();
    renderApp('/races/7/registrations');
    await click.click(await screen.findByRole('button', { name: t('registrations.select.enter') }));
    await click.click(checkbox('Doge Sled'));
    await click.click(screen.getByRole('button', { name: t('registrations.select.exit') }));
    expect(screen.queryByRole('checkbox')).toBeNull();
    await click.click(screen.getByRole('button', { name: t('registrations.select.enter') }));
    expect(checkbox('Doge Sled')).not.toBeChecked();
  });
});
