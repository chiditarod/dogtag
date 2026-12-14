import { useMutation, useQueryClient } from '@tanstack/react-query';
import { meQueryKey } from '@/features/auth/api/use-me';
import { staffRacesKey } from '@/features/staff-races/api/use-staff-races';
import { staffTeamQueryKey } from '@/features/staff-teams/api/use-staff-team';
import { teamQueryKey } from '@/features/teams/api/use-team';
import { teamsQueryKey } from '@/features/teams/api/use-teams';
import { ApiError, apiFetch } from '@/lib/api-client';
import type { BlockedTeam, DeleteTeamsResponse, DeleteTeamsVariables } from '../types';
import { registrationsQueryKey } from './use-registrations';

/**
 * Permanently deletes an admin's selection of teams in one race, all or nothing. The server checks the
 * selection, the typed phrase and the reviewed payment counts again. Success drops the deleted teams'
 * cached pages and refreshes the list, the races (team counts), the staff race pages (so Delete race
 * enables), staff payments, My teams and `me`; a refusal refreshes the list too, since it usually means
 * the list is out of date.
 */
export function useDeleteTeams(raceId: number) {
  const queryClient = useQueryClient();
  return useMutation<DeleteTeamsResponse, ApiError, DeleteTeamsVariables>({
    mutationFn: ({ teamIds, reviewed, confirmation }) =>
      apiFetch<DeleteTeamsResponse>('/staff/team_deletions', {
        method: 'POST',
        json: { race_id: raceId, team_ids: teamIds, reviewed, confirmation },
      }),
    onSuccess: ({ deleted }) => {
      for (const team of deleted) {
        queryClient.removeQueries({ queryKey: teamQueryKey(team.id) });
        queryClient.removeQueries({ queryKey: staffTeamQueryKey(team.id) });
      }
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: registrationsQueryKey(raceId) }),
        queryClient.invalidateQueries({ queryKey: ['races'] }),
        // The staff race page decides Delete race on has_teams; the prefix covers staffRaceKey(raceId).
        queryClient.invalidateQueries({ queryKey: staffRacesKey }),
        queryClient.invalidateQueries({ queryKey: ['staff', 'payments'] }),
        queryClient.invalidateQueries({ queryKey: teamsQueryKey }),
        queryClient.invalidateQueries({ queryKey: meQueryKey }),
      ]);
    },
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: registrationsQueryKey(raceId) });
    },
  });
}

/** The teams a `teams_have_unrefunded_payments` refusal names, each with its Payments page path. */
export function blockedTeams(error: unknown): BlockedTeam[] {
  if (!(error instanceof ApiError) || !Array.isArray(error.body.blocked_teams)) return [];
  return error.body.blocked_teams.filter(
    (team): team is BlockedTeam =>
      team !== null &&
      typeof team === 'object' &&
      Number.isInteger(team.id) &&
      typeof team.payments_path === 'string',
  );
}
