import { screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';
import { clearCsrfToken } from '@/lib/api-client';
import { t } from '@/locales/en';
import { buildRace, buildTeam, user } from '@/test/fixtures';
import { renderApp } from '@/test/render-app';
import { server } from '@/test/server';

afterEach(() => clearCsrfToken());

function serve(bonus_passes: unknown[]) {
  server.use(
    http.get('/api/v1/csrf', () => HttpResponse.json({ token: 't' })),
    http.get('/api/v1/me', () => HttpResponse.json({ user: { ...user, bonus_passes } })),
    http.get('/api/v1/teams/9', () => HttpResponse.json({ team: buildTeam({ race: buildRace({ jsonform: null }) }) })),
  );
  renderApp('/teams/9');
}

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
});
