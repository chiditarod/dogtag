import { notifyManager } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { reminderKey, resetReminderMemory } from '@/features/teams/new-team-reminder';
import { clearCsrfToken } from '@/lib/api-client';
import { t } from '@/locales/en';
import { buildChecklist, buildRace, buildTeam, user } from '@/test/fixtures';
import { renderApp } from '@/test/render-app';
import { server } from '@/test/server';
import type { Team } from '@/types/api';

const inRace1 = (id: number, name: string, overrides: Partial<Team> = {}) =>
  buildTeam({ id, name, ...overrides });

function mockTeams(teams: Team[] | 'error' | 'pending') {
  server.use(
    http.get('/api/v1/teams', async () => {
      if (teams === 'pending') return new Promise<never>(() => {});
      if (teams === 'error') return HttpResponse.json({ error: 'boom', errors: {} }, { status: 500 });
      return HttpResponse.json({ teams });
    }),
  );
}

beforeEach(() => {
  localStorage.clear();
  resetReminderMemory();
  server.use(
    http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
    http.get('/api/v1/me', () => HttpResponse.json({ user })),
    http.get('/api/v1/races/1', () => HttpResponse.json({ race: buildRace() })),
  );
});
afterEach(() => clearCsrfToken());

const title = (n: 'one' | 'other') => t(`teams.inProgress.title_${n}`);

describe('new team page: in-progress teams dialog', () => {
  it('asks about a single unfinished team in this race', async () => {
    mockTeams([inRace1(4, 'Cart Pushers')]);
    renderApp('/races/1/teams/new');
    expect(await screen.findByRole('dialog', { name: title('one') })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Cart Pushers/ })).toHaveAttribute('href', '/register/teams/4');
  });

  it('lists every unfinished team', async () => {
    mockTeams([inRace1(4, 'Cart Pushers'), inRace1(5, 'Wheel Deal'), inRace1(6, 'Third Cart')]);
    renderApp('/races/1/teams/new');
    expect(await screen.findByRole('dialog', { name: title('other') })).toBeInTheDocument();
    expect(within(screen.getByRole('dialog')).getAllByRole('link')).toHaveLength(3);
  });

  it('ignores finalized teams', async () => {
    mockTeams([inRace1(4, 'Done Team', { checklist: buildChecklist({ finalized: true }) })]);
    renderApp('/races/1/teams/new');
    await screen.findByLabelText(t('teams.name'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('ignores unfinished teams in other races', async () => {
    mockTeams([inRace1(4, 'Other Race', { race: buildRace({ id: 2 }) })]);
    renderApp('/races/1/teams/new');
    await screen.findByLabelText(t('teams.name'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('stays quiet when the racer opted out for this race', async () => {
    localStorage.setItem(reminderKey(user.id, 1), '1');
    mockTeams([inRace1(4, 'Cart Pushers')]);
    renderApp('/races/1/teams/new');
    await screen.findByLabelText(t('teams.name'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('does not let an opt-out for another race silence this one', async () => {
    localStorage.setItem(reminderKey(user.id, 2), '1');
    mockTeams([inRace1(4, 'Cart Pushers')]);
    renderApp('/races/1/teams/new');
    expect(await screen.findByRole('dialog', { name: title('one') })).toBeInTheDocument();
  });

  it('saves the opt-out only when the box is ticked and a new team is chosen', async () => {
    mockTeams([inRace1(4, 'Cart Pushers')]);
    renderApp('/races/1/teams/new');
    await userEvent.click(await screen.findByRole('checkbox', { name: t('teams.inProgress.dontRemind') }));
    await userEvent.click(screen.getByRole('button', { name: t('teams.inProgress.startNew') }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByLabelText(t('teams.name'))).toBeInTheDocument();
    expect(localStorage.getItem(reminderKey(user.id, 1))).toBe('1');
  });

  it('closes without saving anything when the box is left unticked', async () => {
    mockTeams([inRace1(4, 'Cart Pushers')]);
    renderApp('/races/1/teams/new');
    await userEvent.click(await screen.findByRole('button', { name: t('teams.inProgress.startNew') }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByLabelText(t('teams.name'))).toHaveFocus();
    expect(localStorage.getItem(reminderKey(user.id, 1))).toBeNull();
  });

  it('shows no dialog and keeps the form when the teams request fails', async () => {
    mockTeams('error');
    renderApp('/races/1/teams/new');
    expect(await screen.findByLabelText(t('teams.name'))).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows the form without a dialog while the teams are still loading', async () => {
    mockTeams('pending');
    renderApp('/races/1/teams/new');
    expect(await screen.findByLabelText(t('teams.name'))).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('follows a team link without saving an opt-out', async () => {
    mockTeams([inRace1(4, 'Cart Pushers')]);
    server.use(
      http.get('/api/v1/teams/4', () => HttpResponse.json({ team: inRace1(4, 'Cart Pushers') })),
      http.get('/api/v1/teams/4/past_racers', () => HttpResponse.json({ past_racers: [] })),
    );
    renderApp('/races/1/teams/new');
    await userEvent.click(await screen.findByRole('checkbox', { name: t('teams.inProgress.dontRemind') }));
    await userEvent.click(screen.getByRole('link', { name: /Cart Pushers/ }));
    await waitFor(() => expect(screen.queryByLabelText(t('teams.name'))).not.toBeInTheDocument());
    expect(screen.queryByRole('dialog', { name: title('one') })).not.toBeInTheDocument();
    expect(localStorage.getItem(reminderKey(user.id, 1))).toBeNull();
  });

  it('never flashes the dialog for the team the racer just created', async () => {
    // Deliver query updates at once, ahead of the navigation the create triggers, as a slow render can in a browser.
    notifyManager.setScheduler((callback) => callback());
    try {
      const created = inRace1(7, 'Brand New');
      let teams: Team[] = [];
      server.use(
        http.get('/api/v1/teams', () => HttpResponse.json({ teams })),
        http.post('/api/v1/teams', () => {
          teams = [created];
          return HttpResponse.json({ team: created }, { status: 201 });
        }),
        http.get('/api/v1/teams/7', () => HttpResponse.json({ team: created })),
        http.get('/api/v1/teams/7/past_racers', () => HttpResponse.json({ past_racers: [] })),
      );
      let dialogSeen = false;
      // The team page can open dialogs of its own (the tour); only this one counts.
      const observer = new MutationObserver(() => {
        const dialogs = document.querySelectorAll('[role="dialog"]');
        if (Array.from(dialogs).some((d) => d.textContent?.includes(title('one')))) dialogSeen = true;
      });
      observer.observe(document.body, { childList: true, subtree: true });

      renderApp('/races/1/teams/new');
      await userEvent.type(await screen.findByLabelText(t('teams.name')), 'Brand New');
      await userEvent.type(screen.getByLabelText(t('teams.description')), 'We push carts');
      await userEvent.selectOptions(screen.getByLabelText(t('teams.experience')), 'Raced once before');
      await userEvent.click(screen.getByRole('button', { name: t('teams.create') }));
      await waitFor(() => expect(screen.queryByLabelText(t('teams.name'))).not.toBeInTheDocument());
      observer.disconnect();
      expect(dialogSeen).toBe(false);
    } finally {
      notifyManager.setScheduler((callback) => setTimeout(callback, 0));
    }
  });
});

describe('new team page: a full race', () => {
  const full = buildRace({ full: true, registration_status: 'full' });

  it('tells a racer the race is full and offers no form', async () => {
    mockTeams([]);
    server.use(http.get('/api/v1/races/1', () => HttpResponse.json({ race: full })));
    renderApp('/races/1/teams/new');
    expect(await screen.findByText(t('teams.raceFull'))).toBeInTheDocument();
    expect(screen.queryByLabelText(t('teams.name'))).not.toBeInTheDocument();
  });

  it('does not open the in-progress dialog on a full race for a racer', async () => {
    mockTeams([inRace1(4, 'Cart Pushers')]);
    server.use(http.get('/api/v1/races/1', () => HttpResponse.json({ race: full })));
    renderApp('/races/1/teams/new');
    expect(await screen.findByText(t('teams.raceFull'))).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows an operator no full message while their roles are still loading', async () => {
    mockTeams([]);
    server.use(
      http.get('/api/v1/races/1', () => HttpResponse.json({ race: full })),
      http.get('/api/v1/me', async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
        return HttpResponse.json({ user: { ...user, roles: ['operator'] } });
      }),
    );
    renderApp('/races/1/teams/new');
    await screen.findByText('CHIditarod 2027');
    expect(screen.queryByText(t('teams.raceFull'))).not.toBeInTheDocument();
    expect(await screen.findByLabelText(t('teams.name'))).toBeInTheDocument();
    expect(screen.queryByText(t('teams.raceFull'))).not.toBeInTheDocument();
  });

  it('still shows the form to an operator', async () => {
    mockTeams([]);
    server.use(
      http.get('/api/v1/races/1', () => HttpResponse.json({ race: full })),
      http.get('/api/v1/me', () => HttpResponse.json({ user: { ...user, roles: ['operator'] } })),
    );
    renderApp('/races/1/teams/new');
    expect(await screen.findByLabelText(t('teams.name'))).toBeInTheDocument();
    expect(screen.queryByText(t('teams.raceFull'))).not.toBeInTheDocument();
  });
});

describe('new team page: Super Bonus Pass', () => {
  function mockRaceAndPasses(race: ReturnType<typeof buildRace>, available: number) {
    mockTeams([]);
    server.use(
      http.get('/api/v1/races/1', () => HttpResponse.json({ race })),
      http.get('/api/v1/me', () =>
        HttpResponse.json({ user: { ...user, bonus_passes: [{ race_id: 1, available, reserved: [] }] } }),
      ),
    );
  }
  const fullRace = () => buildRace({ registration_status: 'full', open_for_registration: false, full: true });

  it('shows the ticket and the form on a full race for a holder', async () => {
    mockRaceAndPasses(fullRace(), 1);
    renderApp('/races/1/teams/new');
    expect(await screen.findByLabelText(t('teams.name'))).toBeInTheDocument();
    expect(screen.getByLabelText('1 Super Bonus Pass for this race')).toBeInTheDocument();
    expect(screen.queryByText(t('teams.raceFull'))).toBeNull();
  });

  it('still says the race is full without a pass', async () => {
    mockRaceAndPasses(fullRace(), 0);
    renderApp('/races/1/teams/new');
    expect(await screen.findByText(t('teams.raceFull'))).toBeInTheDocument();
  });

  it('says registration is closed for a closed race without a pass', async () => {
    mockRaceAndPasses(buildRace({ registration_status: 'closed', open_for_registration: false }), 0);
    renderApp('/races/1/teams/new');
    expect(await screen.findByText(t('teams.raceClosed'))).toBeInTheDocument();
    expect(screen.queryByLabelText(t('teams.name'))).toBeNull();
  });

  it('shows the form on a closed race for a holder', async () => {
    mockRaceAndPasses(buildRace({ registration_status: 'closed', open_for_registration: false }), 2);
    renderApp('/races/1/teams/new');
    expect(await screen.findByLabelText(t('teams.name'))).toBeInTheDocument();
    expect(screen.getByLabelText('2 Super Bonus Passes for this race')).toBeInTheDocument();
  });

  it('shows the ticket above the ordinary form on an open race', async () => {
    mockRaceAndPasses(buildRace(), 2);
    renderApp('/races/1/teams/new');
    expect(await screen.findByLabelText(t('teams.name'))).toBeInTheDocument();
    expect(screen.getByLabelText('2 Super Bonus Passes for this race')).toBeInTheDocument();
  });

  it('shows the full copy again when the create is refused because the pass was taken meanwhile', async () => {
    let passes = 1;
    mockRaceAndPasses(fullRace(), 1);
    server.use(
      http.get('/api/v1/me', () =>
        HttpResponse.json({ user: { ...user, bonus_passes: [{ race_id: 1, available: passes, reserved: [] }] } }),
      ),
      http.post('/api/v1/teams', () => {
        passes = 0;
        return HttpResponse.json(
          { error: 'This race is full.', errors: {}, code: 'race_full' },
          { status: 403 },
        );
      }),
    );
    renderApp('/races/1/teams/new');
    await userEvent.type(await screen.findByLabelText(t('teams.name')), 'Pass Team');
    await userEvent.type(screen.getByLabelText(t('teams.description')), 'Late');
    await userEvent.selectOptions(screen.getByLabelText(t('teams.experience')), 'Raced once before');
    await userEvent.click(screen.getByRole('button', { name: t('teams.create') }));
    expect(await screen.findByText(t('teams.raceFull'))).toBeInTheDocument();
    expect(screen.queryByLabelText(t('teams.name'))).toBeNull();
  });

  it('still opens the new team when creating it uses up the last pass', async () => {
    const created = buildTeam({ id: 7, name: 'Pass Team' });
    let passes = 1;
    mockRaceAndPasses(fullRace(), 1);
    server.use(
      http.get('/api/v1/me', () =>
        HttpResponse.json({ user: { ...user, bonus_passes: [{ race_id: 1, available: passes, reserved: [] }] } }),
      ),
      http.post('/api/v1/teams', () => {
        passes = 0;
        return HttpResponse.json({ team: created }, { status: 201 });
      }),
      // The teams list answers last, so `me` (with no pass left) lands before the navigation.
      http.get('/api/v1/teams', async () => {
        await new Promise((resolve) => setTimeout(resolve, 100));
        return HttpResponse.json({ teams: [] });
      }),
      http.get('/api/v1/teams/7', () => HttpResponse.json({ team: created })),
      http.get('/api/v1/teams/7/past_racers', () => HttpResponse.json({ past_racers: [] })),
    );
    renderApp('/races/1/teams/new');
    await userEvent.type(await screen.findByLabelText(t('teams.name')), 'Pass Team');
    await userEvent.type(screen.getByLabelText(t('teams.description')), 'Late');
    await userEvent.selectOptions(screen.getByLabelText(t('teams.experience')), 'Raced once before');
    await userEvent.click(screen.getByRole('button', { name: t('teams.create') }));
    expect((await screen.findAllByText('Pass Team')).length).toBeGreaterThan(0);
    expect(screen.queryByText(t('teams.raceFull'))).toBeNull();
  });
});
