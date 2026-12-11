import { useMutation, useQueryClient } from '@tanstack/react-query';
import { teamsQueryKey } from '@/features/teams/api/use-teams';
import { meQueryKey } from '@/features/auth/api/use-me';
import { apiFetch } from '@/lib/api-client';
import type { Team } from '@/types/api';

export interface CreateTeamInput {
  raceId: number;
  name: string;
  description: string;
  experience: number;
}

export function useCreateTeam() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ raceId, ...team }: CreateTeamInput) =>
      apiFetch<{ team: Team }>('/teams', {
        method: 'POST',
        json: { race_id: raceId, team },
      }),
    onSuccess: () => {
      // A team created on a full or closed race reserves a pass.
      void queryClient.invalidateQueries({ queryKey: meQueryKey });
      return queryClient.invalidateQueries({ queryKey: teamsQueryKey });
    },
    // A refusal may mean the pass was revoked or taken meanwhile, so the pass count is refreshed.
    onError: () => queryClient.invalidateQueries({ queryKey: meQueryKey }),
  });
}
