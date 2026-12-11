import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { InProgressTeamsDialog } from '@/features/teams/components/in-progress-teams-dialog';
import { t } from '@/locales/en';
import { buildChecklist, buildTeam } from '@/test/fixtures';

const one = [buildTeam({ id: 4, name: 'Cart Pushers' })];
const two = [
  ...one,
  buildTeam({ id: 5, name: 'Wheel Deal', checklist: buildChecklist({ remaining: 1 }) }),
];

function setup(teams = two) {
  const onStartNew = vi.fn();
  render(
    <MemoryRouter>
      <InProgressTeamsDialog teams={teams} onStartNew={onStartNew} />
    </MemoryRouter>,
  );
  return onStartNew;
}

describe('InProgressTeamsDialog', () => {
  it('lists every team with a link to it and its status', () => {
    setup();
    const dialog = screen.getByRole('dialog', { name: t('teams.inProgress.title_other') });
    expect(dialog).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Cart Pushers/ })).toHaveAttribute('href', '/teams/4');
    expect(screen.getByRole('link', { name: /Wheel Deal/ })).toHaveAttribute('href', '/teams/5');
    expect(screen.getByRole('link', { name: /Wheel Deal/ })).toHaveTextContent(`1 ${t('teams.thingsLeft_one')}`);
  });

  it('moves focus into the dialog so typing behind it stops', () => {
    setup();
    expect(screen.getByRole('heading', { name: t('teams.inProgress.title_other') })).toHaveFocus();
  });

  it('uses the singular wording for one team', () => {
    setup(one);
    expect(
      screen.getByRole('dialog', { name: t('teams.inProgress.title_one') }),
    ).toBeInTheDocument();
    expect(screen.getByText(t('teams.inProgress.body_one'))).toBeInTheDocument();
  });

  it('starts a new team without opting out by default', async () => {
    const onStartNew = setup();
    await userEvent.click(screen.getByRole('button', { name: t('teams.inProgress.startNew') }));
    expect(onStartNew).toHaveBeenCalledWith(false);
  });

  it('passes the opt-out when the box is ticked', async () => {
    const onStartNew = setup();
    await userEvent.click(screen.getByRole('checkbox', { name: t('teams.inProgress.dontRemind') }));
    await userEvent.click(screen.getByRole('button', { name: t('teams.inProgress.startNew') }));
    expect(onStartNew).toHaveBeenCalledWith(true);
  });

  it('is not dismissed by Escape or the backdrop', async () => {
    const onStartNew = setup();
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('dialog').parentElement as HTMLElement);
    expect(onStartNew).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});
