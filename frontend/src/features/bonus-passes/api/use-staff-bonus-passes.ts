import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api-client';
import type { GrantBonusPasses, StaffBonusPasses } from '../types';

export const bonusPassesKey = (userId: number) => ['staff', 'bonus-passes', userId] as const;

export function useStaffBonusPasses(userId: number) {
  return useQuery({
    queryKey: bonusPassesKey(userId),
    queryFn: () => apiFetch<StaffBonusPasses>(`/staff/users/${userId}/bonus_passes`),
  });
}

/** Grant and revoke answer with the full list, so the cache is replaced from the response. */
export function useGrantBonusPasses(userId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ race_id, count, note }: GrantBonusPasses) =>
      apiFetch<StaffBonusPasses>(`/staff/users/${userId}/bonus_passes`, {
        method: 'POST',
        json: { bonus_pass: { race_id, count, note } },
      }),
    onSuccess: (data) => queryClient.setQueryData(bonusPassesKey(userId), data),
  });
}

export function useRevokeBonusPass(userId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (passId: number) =>
      apiFetch<StaffBonusPasses>(`/staff/bonus_passes/${passId}`, { method: 'DELETE' }),
    onSuccess: (data) => queryClient.setQueryData(bonusPassesKey(userId), data),
    // A refusal means the pass changed under the page, so show the current state.
    onError: () => queryClient.invalidateQueries({ queryKey: bonusPassesKey(userId) }),
  });
}
