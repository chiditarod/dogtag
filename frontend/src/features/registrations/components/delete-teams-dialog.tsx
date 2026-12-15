import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { DialogSheet } from '@/components/ui/dialog-sheet';
import { ApiError } from '@/lib/api-client';
import { t } from '@/locales/en';
import { blockedTeams, useDeleteTeams } from '../api/use-delete-teams';
import type { DeletedTeam, RegistrationRow } from '../types';
import { deleteConfirmationPhrase, matchesDeleteConfirmation } from '../utils';

interface DeleteTeamsDialogProps {
  raceId: number;
  /** The teams ticked when the dialog opened: what is listed, posted and counted in the phrase. */
  teams: RegistrationRow[];
  onDeleted: (deleted: DeletedTeam[]) => void;
  onClose: () => void;
}

type Step = 'review' | 'confirm';

/**
 * Refusals after which the same request may simply be sent again: nothing was deleted and the selection is
 * still good. Every other failure ends the dialog's attempt: a coded refusal means the selection needs
 * another look, and a failure with no answer (a lost connection, a 500) may have deleted the teams after
 * all, so the admin closes the dialog and checks the refreshed list instead of retrying blind.
 */
const RETRY_CODES = new Set(['try_again', 'confirmation_mismatch']);

function retryable(error: unknown): boolean {
  return error instanceof ApiError && RETRY_CODES.has(error.code ?? '');
}

function plural<K extends string>(base: K, n: number) {
  return `${base}_${n === 1 ? 'one' : 'other'}` as const;
}

function TeamSummary({ team }: { team: RegistrationRow }) {
  const staff = team.staff;
  const rows = staff?.payment_rows ?? 0;
  const facts = staff
    ? [
        t(staff.finalized ? 'registrations.deleteTeams.finalized' : 'registrations.deleteTeams.registering'),
        t(plural('registrations.deleteTeams.racers', staff.racers), { n: staff.racers }),
        rows === 0
          ? t('registrations.deleteTeams.paymentRows_none')
          : t(plural('registrations.deleteTeams.paymentRows', rows), { n: rows }),
      ]
    : [];
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 py-2 text-sm">
      <span className="font-semibold [overflow-wrap:anywhere]">{team.name}</span>
      <span className="font-semibold">
        {staff?.assigned_team_number != null &&
          t('registrations.deleteTeams.number', { n: staff.assigned_team_number })}
      </span>
      <span className="col-span-2 text-navy/70">{facts.join(' · ')}</span>
    </li>
  );
}

/** The server's own words: one line per problem when it lists them, else its sentence; links for blocked teams. */
function Refusal({ error, teams }: { error: unknown; teams: RegistrationRow[] }) {
  if (!(error instanceof ApiError) || !error.code) {
    return <p>{t('registrations.deleteTeams.generic')}</p>;
  }
  const lines = error.errors.team_ids ?? [];
  const blocked = blockedTeams(error);
  const nameOf = (id: number) => teams.find((team) => team.id === id)?.name ?? t('registrations.deleteTeams.teamId', { id });
  return (
    <>
      <p>{t('registrations.deleteTeams.nothingDeleted')}</p>
      {lines.length > 0 ? (
        <ul className="list-disc space-y-1 pl-5 font-normal [overflow-wrap:anywhere]">
          {lines.map((line, index) => (
            <li key={index}>{line}</li>
          ))}
        </ul>
      ) : (
        <p className="font-normal [overflow-wrap:anywhere]">{error.error}</p>
      )}
      {blocked.length > 0 && (
        <ul className="space-y-1">
          {blocked.map((team) => (
            <li key={team.id}>
              <Link to={team.payments_path} className="text-link underline [overflow-wrap:anywhere]">
                {t('registrations.select.paymentsFor', { name: nameOf(team.id) })}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {!retryable(error) && <p>{t('registrations.deleteTeams.reviewAgain')}</p>}
    </>
  );
}

/**
 * Two steps in one modal: review the selected teams, then type `DELETE N TEAMS` (`DELETE 1 TEAM` for one).
 * Escape goes back one step, then closes; nothing closes while the request runs, and the backdrop never closes.
 */
export function DeleteTeamsDialog({ raceId, teams, onDeleted, onClose }: DeleteTeamsDialogProps) {
  const titleId = useId();
  const inputId = useId();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [step, setStep] = useState<Step>('review');
  const [typed, setTyped] = useState('');
  const remove = useDeleteTeams(raceId);
  // isPending only changes on a later render, so two submits handled back to back would both post; the
  // second would find the teams already gone and report "Nothing was deleted" after a real delete.
  const inFlight = useRef(false);
  const submitting = remove.isPending;
  const count = teams.length;
  const phrase = deleteConfirmationPhrase(count);
  const stuck = remove.isError && !retryable(remove.error);
  const canDelete = !submitting && !stuck && matchesDeleteConfirmation(typed, count);

  useEffect(() => titleRef.current?.focus(), [step]);

  function back() {
    setTyped('');
    remove.reset();
    setStep('review');
  }

  function escape() {
    if (submitting) return;
    if (step === 'confirm') back();
    else onClose();
  }

  function confirm() {
    if (!canDelete || inFlight.current) return;
    inFlight.current = true;
    remove.mutate(
      {
        teamIds: teams.map((team) => team.id),
        reviewed: Object.fromEntries(teams.map((team) => [String(team.id), team.staff?.payment_rows ?? 0])),
        confirmation: phrase,
      },
      {
        onSuccess: ({ deleted }) => onDeleted(deleted),
        onSettled: () => {
          inFlight.current = false;
        },
      },
    );
  }

  const title =
    step === 'review'
      ? t(plural('registrations.deleteTeams.title', count), { n: count })
      : t(plural('registrations.deleteTeams.confirmTitle', count), { n: count });

  return (
    <DialogSheet labelledBy={titleId} onClose={escape} className="sm:max-w-xl">
      <div className="border-b border-flag px-4 py-3">
        <h2 id={titleId} ref={titleRef} tabIndex={-1} className="font-display text-xl font-semibold focus:outline-none">
          {title}
        </h2>
        <p className="mt-1 text-base font-bold text-starText">{t('registrations.deleteTeams.irreversible')}</p>
      </div>
      {step === 'review' ? (
        <>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
            <ul aria-label={t('registrations.deleteTeams.list')} className="divide-y divide-flag">
              {teams.map((team) => (
                <TeamSummary key={team.id} team={team} />
              ))}
            </ul>
            <p className="text-sm text-navy">{t('registrations.deleteTeams.classyNote')}</p>
          </div>
          <div className="flex flex-col-reverse gap-2 border-t border-flag px-4 py-3 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={onClose}>
              {t('registrations.deleteTeams.cancel')}
            </Button>
            <Button onClick={() => setStep('confirm')}>{t('registrations.deleteTeams.continue')}</Button>
          </div>
        </>
      ) : (
        <>
          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 py-3">
            <label htmlFor={inputId} className="block text-sm font-semibold">
              {t('registrations.deleteTeams.typeLabel', { phrase })}
            </label>
            <input
              id={inputId}
              type="text"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              value={typed}
              disabled={submitting}
              onChange={(event) => setTyped(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') confirm();
              }}
              className="min-h-11 w-full rounded-md border border-flag bg-card px-3 text-sm text-navy focus:outline-none focus-visible:ring-2 focus-visible:ring-link disabled:opacity-60"
            />
            {remove.isError && (
              <div role="alert" className="space-y-2 text-sm font-semibold text-starText">
                <Refusal error={remove.error} teams={teams} />
              </div>
            )}
          </div>
          <div className="flex flex-col-reverse gap-2 border-t border-flag px-4 py-3 sm:flex-row sm:justify-end">
            <Button variant="secondary" disabled={submitting} onClick={back}>
              {t('registrations.deleteTeams.back')}
            </Button>
            <Button disabled={!canDelete} loading={submitting} onClick={confirm}>
              {t(plural('registrations.deleteTeams.confirm', count), { n: count })}
            </Button>
          </div>
        </>
      )}
    </DialogSheet>
  );
}
