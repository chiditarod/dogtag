import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearCsrfToken } from '@/lib/api-client';
import { t } from '@/locales/en';
import { server } from '@/test/server';
import { registrationRow, staffInfo } from '../test-fixtures';
import type { RegistrationRow } from '../types';
import { DeleteTeamsDialog } from './delete-teams-dialog';

const teams: RegistrationRow[] = [
  registrationRow({ id: 11, name: 'Cart Pushers', staff: staffInfo({ assigned_team_number: 12, finalized: true, racers: 5, payment_rows: 2 }) }),
  registrationRow({ id: 12, name: 'Late Starters', staff: staffInfo({ assigned_team_number: null, finalized: false, racers: 1, payment_rows: 0 }) }),
  registrationRow({ id: 13, name: 'Solo Musher', staff: staffInfo({ assigned_team_number: null, finalized: false, racers: 0, payment_rows: 1 }) }),
];

function setup(snapshot: RegistrationRow[] = teams) {
  const onDeleted = vi.fn();
  const onClose = vi.fn();
  const view = render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <DeleteTeamsDialog raceId={7} teams={snapshot} onDeleted={onDeleted} onClose={onClose} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { onDeleted, onClose, ...view };
}

function serveDelete(handler: Parameters<typeof http.post>[1]) {
  server.use(http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })), http.post('/api/v1/staff/team_deletions', handler));
}

const phraseInput = () => screen.getByLabelText(/^Type DELETE/);
const deleteButton = (n = 3) => screen.getByRole('button', { name: n === 1 ? 'Delete 1 team' : `Delete ${n} teams` });

async function toConfirmStep(click = userEvent.setup()) {
  await click.click(screen.getByRole('button', { name: t('registrations.deleteTeams.continue') }));
  return click;
}

async function submit(click = userEvent.setup()) {
  await toConfirmStep(click);
  await click.type(phraseInput(), 'DELETE 3 TEAMS');
  await click.click(deleteButton());
  return click;
}

afterEach(() => clearCsrfToken());

describe('DeleteTeamsDialog', () => {
  it('lists every selected team with its number, state, racers and payment records', () => {
    setup();
    expect(screen.getByRole('dialog', { name: 'Delete 3 teams?' })).toBeInTheDocument();
    expect(screen.getByText(t('registrations.deleteTeams.irreversible'))).toBeInTheDocument();

    const items = within(screen.getByRole('list', { name: t('registrations.deleteTeams.list') })).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent('Cart Pushers');
    expect(items[0]).toHaveTextContent('#12');
    expect(items[0]).toHaveTextContent('Finalized');
    expect(items[0]).toHaveTextContent('5 racers');
    expect(items[0]).toHaveTextContent('2 payment records');
    expect(items[1]).toHaveTextContent('Late Starters');
    expect(items[1]).not.toHaveTextContent('#');
    expect(items[1]).toHaveTextContent('Still registering');
    expect(items[1]).toHaveTextContent('1 racer');
    expect(items[1]).toHaveTextContent('No payment records');
    expect(items[2]).toHaveTextContent('0 racers');
    expect(items[2]).toHaveTextContent('1 payment record');
  });

  it('uses the singular title for one team', () => {
    setup([teams[0]]);
    expect(screen.getByRole('dialog', { name: 'Delete 1 team?' })).toBeInTheDocument();
  });

  it('Continue asks for the phrase; Delete enables only when it matches', async () => {
    setup();
    const click = await toConfirmStep();
    expect(screen.getByRole('dialog', { name: 'Delete 3 teams permanently' })).toBeInTheDocument();
    expect(screen.getByLabelText('Type DELETE 3 TEAMS to confirm')).toBeInTheDocument();
    expect(deleteButton()).toBeDisabled();

    await click.type(phraseInput(), 'DELETE 2 TEAMS');
    expect(deleteButton()).toBeDisabled();
    await click.clear(phraseInput());
    await click.type(phraseInput(), 'DELETE 3');
    expect(deleteButton()).toBeDisabled();
    await click.clear(phraseInput());
    await click.type(phraseInput(), '  delete   3 teams ');
    expect(deleteButton()).toBeEnabled();
  });

  it('Escape goes back one step at a time, then closes', async () => {
    const { onClose } = setup();
    const click = await toConfirmStep();
    await click.keyboard('{Escape}');
    expect(screen.getByRole('dialog', { name: 'Delete 3 teams?' })).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    await click.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Back returns to the list and keeps nothing typed', async () => {
    setup();
    const click = await toConfirmStep();
    await click.type(phraseInput(), 'DELETE 3 TEAMS');
    await click.click(screen.getByRole('button', { name: t('registrations.deleteTeams.back') }));
    expect(screen.getByRole('dialog', { name: 'Delete 3 teams?' })).toBeInTheDocument();
    await toConfirmStep(click);
    expect(phraseInput()).toHaveValue('');
  });

  it('posts the reviewed payment counts and the canonical phrase, then reports what was deleted', async () => {
    let body: unknown;
    const deleted = teams.map(({ id, name }) => ({ id, name }));
    serveDelete(async ({ request }) => {
      body = await request.json();
      return HttpResponse.json({ deleted });
    });
    const { onDeleted } = setup();
    const click = await toConfirmStep();
    await click.type(phraseInput(), ' delete 3 teams');
    await click.click(deleteButton());

    await waitFor(() => expect(onDeleted).toHaveBeenCalledWith(deleted));
    expect(body).toEqual({
      race_id: 7,
      team_ids: [11, 12, 13],
      reviewed: { '11': 2, '12': 0, '13': 1 },
      confirmation: 'DELETE 3 TEAMS',
    });
  });

  it('posts once when two submits land in the same tick', async () => {
    let calls = 0;
    serveDelete(() => {
      calls += 1;
      return HttpResponse.json({ deleted: [{ id: 11, name: 'Cart Pushers' }] });
    });
    const { onDeleted } = setup();
    const click = await toConfirmStep();
    await click.type(phraseInput(), 'DELETE 3 TEAMS');

    act(() => {
      fireEvent.click(deleteButton());
      fireEvent.click(deleteButton());
      fireEvent.keyDown(phraseInput(), { key: 'Enter' });
    });

    await waitFor(() => expect(onDeleted).toHaveBeenCalledWith([{ id: 11, name: 'Cart Pushers' }]));
    expect(calls).toBe(1);
  });

  it('Enter does not post a phrase that does not match', async () => {
    let calls = 0;
    serveDelete(() => {
      calls += 1;
      return HttpResponse.json({ deleted: [] });
    });
    const { onDeleted } = setup();
    const click = await toConfirmStep();
    await click.type(phraseInput(), 'DELETE 2 TEAMS{Enter}');
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(calls).toBe(0);
    expect(onDeleted).not.toHaveBeenCalled();
  });

  it('Enter posts the canonical phrase for a match typed in lower case with extra spaces', async () => {
    let body: { confirmation?: string } | undefined;
    serveDelete(async ({ request }) => {
      body = (await request.json()) as { confirmation?: string };
      return HttpResponse.json({ deleted: [] });
    });
    const { onDeleted } = setup();
    const click = await toConfirmStep();
    await click.type(phraseInput(), '  delete   3  teams {Enter}');

    await waitFor(() => expect(onDeleted).toHaveBeenCalled());
    expect(body?.confirmation).toBe('DELETE 3 TEAMS');
  });

  it('does nothing on Escape or Back while the request runs', async () => {
    let release: () => void = () => {};
    serveDelete(
      () =>
        new Promise((resolve) => {
          release = () => resolve(HttpResponse.json({ deleted: [] }));
        }),
    );
    const { onClose } = setup();
    const click = await submit();

    await waitFor(() => expect(deleteButton()).toHaveAttribute('aria-busy', 'true'));
    expect(screen.getByRole('button', { name: t('registrations.deleteTeams.back') })).toBeDisabled();
    await click.keyboard('{Escape}');
    expect(screen.getByRole('dialog', { name: 'Delete 3 teams permanently' })).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    release();
  });

  it('shows each unrefunded-payment line and a Payments link per blocked team, and blocks a retry', async () => {
    const lines = [
      'Team 11 "Cart Pushers" (#12) has an unrefunded $75 payment for Race Registration, paid Dec 8. Refund it on the Payments page first.',
      'Team 11 "Cart Pushers" (#12) has an unrefunded $25 payment for Cart Deposit, paid Dec 9. Refund it on the Payments page first.',
      'Team 13 "Solo Musher" has a $75 payment for Race Registration that is being refunded right now. Wait for the refund to finish, then try again.',
    ];
    serveDelete(() =>
      HttpResponse.json(
        {
          error: lines.join(' '),
          errors: { team_ids: lines },
          code: 'teams_have_unrefunded_payments',
          blocked_teams: [
            { id: 11, payments_path: '/staff/payments?race_id=7&team_id=11&status=all' },
            { id: 13, payments_path: '/staff/payments?race_id=7&team_id=13&status=all' },
          ],
        },
        { status: 422 },
      ),
    );
    setup();
    await submit();

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(t('registrations.deleteTeams.nothingDeleted'))).toBeInTheDocument();
    expect(within(alert).getAllByRole('listitem').map((item) => item.textContent)).toEqual(
      expect.arrayContaining(lines),
    );
    expect(within(alert).getByRole('link', { name: 'Payments for Cart Pushers' })).toHaveAttribute(
      'href',
      '/staff/payments?race_id=7&team_id=11&status=all',
    );
    expect(within(alert).getByRole('link', { name: 'Payments for Solo Musher' })).toHaveAttribute(
      'href',
      '/staff/payments?race_id=7&team_id=13&status=all',
    );
    expect(within(alert).getByText(t('registrations.deleteTeams.reviewAgain'))).toBeInTheDocument();
    expect(deleteButton()).toBeDisabled();
  });

  it('shows a selection_changed line from a 409', async () => {
    const line = 'Team 11 "Cart Pushers" changed since you reviewed it (it had 2 payments, now 3). Review the selection again.';
    serveDelete(() =>
      HttpResponse.json({ error: line, errors: { team_ids: [line] }, code: 'selection_changed' }, { status: 409 }),
    );
    setup();
    await submit();

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(line)).toBeInTheDocument();
    expect(within(alert).queryByRole('link')).toBeNull();
    expect(deleteButton()).toBeDisabled();
  });

  it('shows the unknown_teams lines', async () => {
    const line = "Team 12 isn't in CHIditarod 2027; it may already have been deleted.";
    serveDelete(() =>
      HttpResponse.json({ error: line, errors: { team_ids: [line] }, code: 'unknown_teams' }, { status: 422 }),
    );
    setup();
    await submit();

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(line)).toBeInTheDocument();
    expect(within(alert).getByText(t('registrations.deleteTeams.reviewAgain'))).toBeInTheDocument();
    expect(deleteButton()).toBeDisabled();
  });

  it("shows the server's sentence when there are no lines (batch too large)", async () => {
    const message = 'You picked 3 teams; at most 2 can be deleted at once.';
    serveDelete(() => HttpResponse.json({ error: message, errors: {}, code: 'batch_too_large' }, { status: 422 }));
    setup();
    await submit();

    expect(within(await screen.findByRole('alert')).getByText(message)).toBeInTheDocument();
    expect(deleteButton()).toBeDisabled();
  });

  // The delete may have committed before the answer was lost; a blind retry would then be told the teams are
  // not in the race and "Nothing was deleted", the opposite of what happened.
  it('does not offer a retry after a failure with no answer, and says the teams may be gone', async () => {
    let calls = 0;
    serveDelete(() => {
      calls += 1;
      return HttpResponse.json({ error: 'boom', errors: {} }, { status: 500 });
    });
    const { onClose } = setup();
    const click = await submit();

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(t('registrations.deleteTeams.generic'))).toBeInTheDocument();
    expect(within(alert).queryByText(t('registrations.deleteTeams.nothingDeleted'))).toBeNull();
    expect(deleteButton()).toBeDisabled();
    await click.type(phraseInput(), '{Enter}');
    expect(calls).toBe(1);
    await click.click(screen.getByRole('button', { name: t('registrations.deleteTeams.back') }));
    await click.click(screen.getByRole('button', { name: t('registrations.deleteTeams.cancel') }));
    expect(onClose).toHaveBeenCalled();
  });

  it('lets the admin try again after a try_again refusal (a lock conflict, nothing deleted)', async () => {
    const message = 'Another change to these teams was being saved at the same moment. Try again.';
    let calls = 0;
    serveDelete(() => {
      calls += 1;
      return calls === 1
        ? HttpResponse.json({ error: message, errors: {}, code: 'try_again' }, { status: 409 })
        : HttpResponse.json({ deleted: [] });
    });
    const { onDeleted } = setup();
    const click = await submit();

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(t('registrations.deleteTeams.nothingDeleted'))).toBeInTheDocument();
    expect(within(alert).getByText(message)).toBeInTheDocument();
    expect(within(alert).queryByText(t('registrations.deleteTeams.reviewAgain'))).toBeNull();
    expect(deleteButton()).toBeEnabled();
    await click.click(deleteButton());
    await waitFor(() => expect(onDeleted).toHaveBeenCalled());
  });
});
