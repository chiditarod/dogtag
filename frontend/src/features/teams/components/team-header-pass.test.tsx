import { screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';
import { clearCsrfToken } from '@/lib/api-client';
import { t } from '@/locales/en';
import { buildAccess, buildRace, buildTeam, user } from '@/test/fixtures';
import type { Team } from '@/types/api';
import { renderApp } from '@/test/render-app';
import { server } from '@/test/server';

afterEach(() => clearCsrfToken());

function serve(bonus_passes: unknown[], team: Team = buildTeam({ race: buildRace({ jsonform: null }) })) {
  server.use(
    http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
    http.get('/api/v1/me', () => HttpResponse.json({ user: { ...user, bonus_passes } })),
    http.get('/api/v1/teams/9', () => HttpResponse.json({ team })),
  );
  renderApp('/teams/9');
}

const closedRace = () =>
  buildRace({ jsonform: null, registration_status: 'closed', open_for_registration: false });
// What the server sends a holder whose available pass opens a closed race.
const passTeam = (race = closedRace(), edit_team = true) =>
  buildTeam({ race, access: buildAccess(race, { edit_team, set_captain: edit_team, pay: edit_team }) });

describe('team header Super Bonus Pass', () => {
  it('says a pass is in use when this team holds one', async () => {
    serve([{ race_id: 1, available: 0, reserved: [{ team_id: 9, team_name: 'Cart Pushers' }] }]);
    await screen.findByRole('heading', { level: 1, name: 'Cart Pushers' });
    expect(await screen.findByText(t('bonusPass.inUse'))).toBeInTheDocument();
  });

  it('does not when the pass is held by another team', async () => {
    serve([{ race_id: 1, available: 0, reserved: [{ team_id: 10, team_name: 'Other' }] }]);
    await screen.findByRole('heading', { level: 1, name: 'Cart Pushers' });
    expect(screen.queryByText(t('bonusPass.inUse'))).toBeNull();
  });

  it('shows the count when the holder has passes left for the race', async () => {
    serve([{ race_id: 1, available: 2, reserved: [] }]);
    await screen.findByRole('heading', { level: 1, name: 'Cart Pushers' });
    expect(await screen.findByLabelText('2 Super Bonus Passes for this race')).toBeInTheDocument();
  });

  describe('the note that a save uses the pass', () => {
    const note = () => t('bonusPass.saveUsesPass');

    it('shows on a closed race when the team holds no pass and the holder has one', async () => {
      serve([{ race_id: 1, available: 1, reserved: [] }], passTeam());
      await screen.findByRole('heading', { level: 1, name: 'Cart Pushers' });
      expect(await screen.findByText(note())).toBeInTheDocument();
    });

    it('does not show on a full race that is still open, where edits need no pass', async () => {
      const full = buildRace({ jsonform: null, registration_status: 'full', full: true });
      serve([{ race_id: 1, available: 1, reserved: [] }], passTeam(full));
      expect(await screen.findByLabelText('1 Super Bonus Pass for this race')).toBeInTheDocument();
      expect(screen.queryByText(note())).toBeNull();
    });

    it('does not show once the team holds the pass', async () => {
      serve([{ race_id: 1, available: 1, reserved: [{ team_id: 9, team_name: 'Cart Pushers' }] }], passTeam());
      expect(await screen.findByText(t('bonusPass.inUse'))).toBeInTheDocument();
      expect(screen.queryByText(note())).toBeNull();
    });

    it('does not show while the race is open', async () => {
      serve([{ race_id: 1, available: 1, reserved: [] }]);
      expect(await screen.findByLabelText('1 Super Bonus Pass for this race')).toBeInTheDocument();
      expect(screen.queryByText(note())).toBeNull();
    });

    it('does not show when the server does not let the viewer edit', async () => {
      serve([{ race_id: 1, available: 1, reserved: [] }], passTeam(closedRace(), false));
      expect(await screen.findByLabelText('1 Super Bonus Pass for this race')).toBeInTheDocument();
      expect(screen.queryByText(note())).toBeNull();
    });
  });

  it('offers no Delete to a holder editing an unpaid team after close, since a pass never deletes', async () => {
    const race = closedRace();
    const team = buildTeam({ race, deletable: true, access: buildAccess(race, { edit_team: true, delete_team: false }) });
    serve([{ race_id: 1, available: 0, reserved: [{ team_id: 9, team_name: 'Cart Pushers' }] }], team);
    expect(await screen.findByText(t('bonusPass.inUse'))).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: t('team.delete') })).toBeNull();
  });
});
