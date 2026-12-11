import { useMutation, useQueryClient } from '@tanstack/react-query';
import { teamQueryKey } from '@/features/teams/api/use-team';
import { teamsQueryKey } from '@/features/teams/api/use-teams';
import { meQueryKey } from '@/features/auth/api/use-me';
import { apiFetch } from '@/lib/api-client';
import type { Team } from '@/types/api';

export interface UpdateTeamInput {
  name: string;
  description: string;
  experience: number;
}

export function useUpdateTeam(teamId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (team: UpdateTeamInput) =>
      apiFetch<{ team: Team }>(`/teams/${teamId}`, {
        method: 'PATCH',
        json: { team },
      }),
    onSuccess: ({ team }) => {
      queryClient.setQueryData(teamQueryKey(teamId), team);
      void queryClient.invalidateQueries({ queryKey: teamsQueryKey });
    // A write on a full or closed race can reserve the holder's Super Bonus Pass.
    void queryClient.invalidateQueries({ queryKey: meQueryKey });
    },
  });
}
