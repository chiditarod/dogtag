import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { CaptainReminder } from '@/features/teams/components/captain-reminder';
import { READ_ONLY_PERMISSIONS, type TeamPermissions } from '@/features/teams/permissions';
import { t } from '@/locales/en';
import { buildPerson, buildTeam } from '@/test/fixtures';

const canPick: TeamPermissions = { ...READ_ONLY_PERMISSIONS, setCaptain: true };

describe('CaptainReminder', () => {
  it('shows the reminder when the roster has racers but no captain', () => {
    const team = buildTeam({ people: [buildPerson()], captain_id: null });
    render(<CaptainReminder team={team} permissions={canPick} />);
    expect(screen.getByRole('heading', { name: t('team.captainReminderTitle') })).toBeInTheDocument();
    expect(screen.getByText(t('team.captainReminderBody'))).toBeInTheDocument();
  });

  it('uses staff wording for staff viewers', () => {
    const team = buildTeam({ people: [buildPerson()], captain_id: null });
    render(<CaptainReminder team={team} permissions={canPick} staff />);
    expect(screen.getByRole('heading', { name: t('team.captainStaffTitle') })).toBeInTheDocument();
    expect(screen.getByText(t('team.captainStaffBody'))).toBeInTheDocument();
    expect(screen.queryByText(t('team.captainReminderBody'))).not.toBeInTheDocument();
  });

  it('stays hidden once a captain is chosen', () => {
    const person = buildPerson();
    const team = buildTeam({ people: [person], captain_id: person.id });
    render(<CaptainReminder team={team} permissions={canPick} />);
    expect(screen.queryByTestId('captain-reminder')).not.toBeInTheDocument();
  });

  it('stays hidden with an empty roster, where there is no one to pick', () => {
    const team = buildTeam({ people: [], captain_id: null });
    render(<CaptainReminder team={team} permissions={canPick} />);
    expect(screen.queryByTestId('captain-reminder')).not.toBeInTheDocument();
  });

  it('stays hidden on a finalized team, even one without a captain', () => {
    const base = buildTeam({ people: [buildPerson()], captain_id: null });
    const team = { ...base, checklist: { ...base.checklist, finalized: true } };
    render(<CaptainReminder team={team} permissions={canPick} />);
    expect(screen.queryByTestId('captain-reminder')).not.toBeInTheDocument();
  });

  it('stays hidden from viewers who cannot set a captain', () => {
    const team = buildTeam({ people: [buildPerson()], captain_id: null });
    render(<CaptainReminder team={team} permissions={READ_ONLY_PERMISSIONS} />);
    expect(screen.queryByTestId('captain-reminder')).not.toBeInTheDocument();
  });

  it('explains the captain when the info icon is hovered, and hides it on leave', async () => {
    const team = buildTeam({ people: [buildPerson()], captain_id: null });
    render(<CaptainReminder team={team} permissions={canPick} />);
    const icon = screen.getByRole('button', { name: t('team.captainTip') });
    expect(screen.queryByText(t('team.captainTipBody'))).not.toBeInTheDocument();
    await userEvent.hover(icon);
    expect(await screen.findByText(t('team.captainTipBody'))).toBeInTheDocument();
    await userEvent.unhover(icon);
    expect(screen.queryByText(t('team.captainTipBody'))).not.toBeInTheDocument();
  });

  it('keeps the explanation open when the hovered icon is clicked', async () => {
    const team = buildTeam({ people: [buildPerson()], captain_id: null });
    render(<CaptainReminder team={team} permissions={canPick} />);
    const icon = screen.getByRole('button', { name: t('team.captainTip') });
    await userEvent.hover(icon);
    await userEvent.click(icon);
    expect(await screen.findByText(t('team.captainTipBody'))).toBeInTheDocument();
  });

  it('still opens the explanation from the keyboard', async () => {
    const team = buildTeam({ people: [buildPerson()], captain_id: null });
    render(<CaptainReminder team={team} permissions={canPick} />);
    await userEvent.tab();
    expect(screen.getByRole('button', { name: t('team.captainTip') })).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByText(t('team.captainTipBody'))).toBeInTheDocument();
  });
});
