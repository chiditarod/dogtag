import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Answers, Jsonform } from '@/features/questions/types';
import { setTeamChecklist } from '@/features/teams/api/use-team';
import { teamsQueryKey } from '@/features/teams/api/use-teams';
import { meQueryKey } from '@/features/auth/api/use-me';
import { apiFetch } from '@/lib/api-client';
import type { Checklist } from '@/types/api';

export interface QuestionsResponse {
  jsonform: Jsonform | null;
  answers: Answers;
  /** null until the team answers the same-route question. */
  collaborating: boolean | null;
  buddy_team_ids: number[];
  other_buddies: string | null;
}

export interface SaveAnswersInput {
  /** Absent leaves the saved answers as they are (the same-route autosave omits it). */
  answers?: Answers;
  collaborating: boolean;
  buddy_team_ids: number[];
  other_buddies: string;
}

export const questionsQueryKey = (teamId: string | number) =>
  ['team-questions', String(teamId)] as const;

export function useQuestions(teamId: string | number) {
  return useQuery({
    queryKey: questionsQueryKey(teamId),
    queryFn: () => apiFetch<QuestionsResponse>(`/teams/${teamId}/questions`),
  });
}

export function useSaveAnswers(teamId: string | number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: SaveAnswersInput) =>
      apiFetch<{
        answers: Answers;
        collaborating: boolean | null;
        buddy_team_ids: number[];
        other_buddies: string | null;
        checklist: Checklist;
      }>(`/teams/${teamId}/questions`, { method: 'PUT', json: input }),
    onSuccess: ({ answers, collaborating, buddy_team_ids, other_buddies, checklist }) => {
      queryClient.setQueryData<QuestionsResponse>(
        questionsQueryKey(teamId),
        (existing) =>
          existing
            ? { ...existing, answers, collaborating, buddy_team_ids, other_buddies }
            : existing,
      );
      setTeamChecklist(queryClient, teamId, checklist);
      void queryClient.invalidateQueries({ queryKey: teamsQueryKey });
    // A write on a full or closed race can reserve the holder's Super Bonus Pass.
    void queryClient.invalidateQueries({ queryKey: meQueryKey });
    },
  });
}
