import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { DialogSheet } from '@/components/ui/dialog-sheet';
import { Input } from '@/components/ui/field';
import { ApiError } from '@/lib/api-client';
import { t } from '@/locales/en';
import { useClearRaceBibs, useUpdateTeamBib } from '../api/cartographer-api';
import type { CartographerBoardTeam } from '../types';

interface BibAssignmentModalProps {
  raceId: number;
  planId: number;
  teams: CartographerBoardTeam[];
  onClose: () => void;
}

export function BibAssignmentModal({
  raceId,
  planId,
  teams,
  onClose,
}: BibAssignmentModalProps) {
  const titleId = useId();
  const updateBib = useUpdateTeamBib(raceId, planId);
  const clearBibs = useClearRaceBibs(raceId, planId);

  const [drafts, setDrafts] = useState<Record<number, string>>(() =>
    Object.fromEntries(teams.map((team) => [team.id, team.bib_number !== null ? String(team.bib_number) : ''])),
  );
  const [savingTeamId, setSavingTeamId] = useState<number | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const hasUnsavedDrafts = teams.some(
    (team) => (drafts[team.id] ?? '') !== (team.bib_number !== null ? String(team.bib_number) : ''),
  );

  const handleSave = async (team: CartographerBoardTeam) => {
    setNotice(null);
    setError(null);
    setSavingTeamId(team.id);
    try {
      await updateBib.mutateAsync({ teamId: team.id, bibNumber: drafts[team.id] ?? '' });
      setNotice(t('staff.cartographer.teams.bibs.saved', { name: team.name }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('staff.cartographer.teams.bibs.error'));
    } finally {
      setSavingTeamId(null);
    }
  };

  const handleClearAll = async () => {
    setNotice(null);
    setError(null);
    try {
      const result = await clearBibs.mutateAsync();
      setDrafts(Object.fromEntries(teams.map((team) => [team.id, ''])));
      setConfirmClear(false);
      setNotice(t('staff.cartographer.teams.bibs.cleared', { count: result.cleared_count }));
    } catch (err) {
      setConfirmClear(false);
      setError(err instanceof ApiError ? err.message : t('staff.cartographer.teams.bibs.error'));
    }
  };

  return (
    <DialogSheet
      labelledBy={titleId}
      onClose={onClose}
      closeOnBackdrop={!hasUnsavedDrafts}
      className="sm:max-w-2xl"
    >
      <div className="space-y-4 overflow-y-auto p-5">
        <div className="space-y-1">
          <h3 id={titleId} className="font-display text-lg font-semibold text-navy">
            {t('staff.cartographer.teams.bibs.title')}
          </h3>
          <p className="text-sm text-navy/70">{t('staff.cartographer.teams.bibs.help')}</p>
        </div>

        {notice && (
          <p role="status" className="text-sm text-navy/80">
            {notice}
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-starText">
            {error}
          </p>
        )}

        <ul className="divide-y divide-flag/40">
          {teams.map((team) => (
            <li key={team.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm font-semibold text-navy">{team.name}</p>
                {team.assigned_team_number !== null && (
                  <p className="text-xs text-navy/60">
                    {t('staff.cartographer.teams.bibs.teamNumber', {
                      num: team.assigned_team_number,
                    })}
                  </p>
                )}
              </div>
              <form
                className="flex items-center gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  void handleSave(team);
                }}
              >
                <Input
                  aria-label={t('staff.cartographer.teams.bibs.inputLabel', { name: team.name })}
                  type="text"
                  inputMode="numeric"
                  value={drafts[team.id] ?? ''}
                  onChange={(event) =>
                    setDrafts((prev) => ({ ...prev, [team.id]: event.target.value }))
                  }
                  className="min-h-9 w-24 px-2 py-1 text-sm"
                />
                <Button
                  type="submit"
                  variant="secondary"
                  loading={savingTeamId === team.id}
                  disabled={savingTeamId !== null && savingTeamId !== team.id}
                  className="min-h-9 px-3 py-1 text-xs"
                >
                  {t('staff.cartographer.teams.bibs.save')}
                </Button>
              </form>
            </li>
          ))}
        </ul>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-flag/40 pt-3">
          {confirmClear ? (
            <div className="flex flex-wrap gap-2">
              <Button
                variant="primary"
                loading={clearBibs.isPending}
                onClick={() => void handleClearAll()}
              >
                {t('staff.cartographer.teams.bibs.clearAllConfirm')}
              </Button>
              <Button variant="secondary" onClick={() => setConfirmClear(false)}>
                {t('common.cancel')}
              </Button>
            </div>
          ) : (
            <Button variant="secondary" onClick={() => setConfirmClear(true)}>
              {t('staff.cartographer.teams.bibs.clearAll')}
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            {t('staff.cartographer.teams.bibs.close')}
          </Button>
        </div>
      </div>
    </DialogSheet>
  );
}
