import { useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { QueryError, QueryLoading } from '@/components/ui/query-state';
import { DeleteTeamDialog } from '@/features/teams/components/delete-team';
import { ApiError } from '@/lib/api-client';
import { t } from '@/locales/en';
import { registrationsQueryKey, useRegistrations } from '../api/use-registrations';
import { useRegistrationFilters } from '../use-registration-filters';
import { useTeamSelection } from '../use-team-selection';
import type { DeletedTeam, RegistrationRow, RegistrationsTab } from '../types';
import { activeAnswers, filterOptions, filterRows } from '../utils';
import { DeleteTeamsDialog } from './delete-teams-dialog';
import { RegistrationFilters } from './registration-filters';
import { RegistrationTabs } from './registration-tabs';
import { RegistrationsList } from './registrations-list';
import { SelectTeamsBar } from './select-teams-bar';
import { StaffEmailLinks } from './staff-email-links';

const NO_FIELDS: { key: string; label: string }[] = [];
const NO_ROWS: RegistrationRow[] = [];

function BackLink() {
  return (
    <Link to="/" className="text-sm font-semibold text-link hover:underline">
      ‹ {t('registrations.allRaces')}
    </Link>
  );
}

function RaceNotFound() {
  return (
    <div className="space-y-2">
      <h1 className="font-display text-2xl font-semibold">{t('registrations.raceNotFound')}</h1>
      <Link to="/" className="text-link underline">
        {t('registrations.allRaces')}
      </Link>
    </div>
  );
}

function emptyMessage(tab: RegistrationsTab) {
  return t(tab === 'registered' ? 'registrations.emptyRegistered' : 'registrations.emptyRegistering');
}

/** Who's registered for a race: finalized teams, and teams still registering. */
export function RegistrationsPage({ raceId }: { raceId: number }) {
  const queryClient = useQueryClient();
  const { data, isPending, error, refetch } = useRegistrations(raceId);
  const fields = data?.filter_fields ?? NO_FIELDS;
  const { tab, q, answers: urlAnswers, setTab, setQ, setAnswer, clearFilters } = useRegistrationFilters(fields);
  const [deleting, setDeleting] = useState<RegistrationRow | null>(null);
  // Admin select mode: the ticked teams (held by id across tabs and filters), the snapshot under review,
  // how many the last Select all skipped on which view, and how many the last delete removed.
  const [selecting, setSelecting] = useState(false);
  const [reviewing, setReviewing] = useState<RegistrationRow[] | null>(null);
  const [skipped, setSkipped] = useState<{ n: number; view: string } | null>(null);
  const [deletedCount, setDeletedCount] = useState<number | null>(null);

  const allRows = useMemo(
    () => (data ? [...data.finalized, ...data.registering] : NO_ROWS),
    [data],
  );
  const selection = useTeamSelection(allRows);

  // Options come from both tabs so the selects do not change when the tab does.
  const options = useMemo(
    () => Object.fromEntries(fields.map((field) => [field.key, filterOptions(allRows, field.key)])),
    [allRows, fields],
  );
  const answers = useMemo(() => activeAnswers(urlAnswers, options), [urlAnswers, options]);

  const registered = useMemo(() => filterRows(data?.finalized ?? [], q, answers), [data, q, answers]);
  const registering = useMemo(() => filterRows(data?.registering ?? [], q, answers), [data, q, answers]);

  if (!Number.isInteger(raceId) || raceId <= 0) return <RaceNotFound />;
  if (isPending) return <QueryLoading />;
  if (error) {
    if (error instanceof ApiError && error.status === 404) return <RaceNotFound />;
    return <QueryError onRetry={() => void refetch()} />;
  }

  const shown = tab === 'registered' ? registered : registering;
  const unfilteredCount = (tab === 'registered' ? data.finalized : data.registering).length;
  const countKey = `registrations.teamCount_${shown.length === 1 ? 'one' : 'other'}` as const;
  const emailLists = data.emails && (tab === 'registered' ? data.emails.finalized : data.emails.registering);
  const canSelect = data.viewer.can_force_destroy;
  const inSelectMode = canSelect && selecting;
  // Which rows are on screen: a skipped count is shown only while the view it was counted on is.
  const view = JSON.stringify([tab, q, answers]);

  function stopSelecting() {
    selection.clear();
    setSkipped(null);
    setSelecting(false);
  }

  function onTeamsDeleted(deleted: DeletedTeam[]) {
    setReviewing(null);
    stopSelecting();
    setDeletedCount(deleted.length);
  }

  return (
    <div className="space-y-4">
      <BackLink />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-semibold">{t('registrations.heading')}</h1>
          <p className="text-navy/70 [overflow-wrap:anywhere]">
            {t('registrations.subtitle', {
              race: data.race.name,
              taken: data.race.finalized_count,
              max: data.race.max_teams,
            })}
          </p>
        </div>
        {data.emails && emailLists && <StaffEmailLinks to={data.emails.to} lists={emailLists} />}
        {canSelect && (
          <Button
            variant="secondary"
            onClick={() => {
              if (inSelectMode) {
                stopSelecting();
                return;
              }
              setDeletedCount(null);
              setSelecting(true);
            }}
          >
            {t(inSelectMode ? 'registrations.select.exit' : 'registrations.select.enter')}
          </Button>
        )}
      </div>
      {deletedCount !== null && (
        <p role="status" className="font-semibold text-navy">
          {t(deletedCount === 1 ? 'registrations.deleteTeams.done_one' : 'registrations.deleteTeams.done_other', {
            n: deletedCount,
          })}
        </p>
      )}
      <RegistrationFilters
        q={q}
        onSearch={setQ}
        onClear={clearFilters}
        countMessage={t(countKey, { n: shown.length })}
        fields={data.filter_fields}
        options={options}
        answers={answers}
        onAnswer={setAnswer}
      />
      {inSelectMode && (
        <SelectTeamsBar
          count={selection.selected.size}
          limit={data.viewer.delete_limit}
          skipped={skipped?.view === view ? skipped.n : null}
          onSelectAll={() => setSkipped({ n: selection.selectAll(shown).skipped, view })}
          onClear={() => {
            selection.clear();
            setSkipped(null);
          }}
          onReview={() => setReviewing(selection.selectedRows)}
        />
      )}
      <RegistrationTabs
        tab={tab}
        onChange={setTab}
        counts={{ registered: registered.length, registering: registering.length }}
      >
        {shown.length === 0 ? (
          <p className="py-4 text-navy/70">
            {unfilteredCount === 0 ? emptyMessage(tab) : t('registrations.noMatches')}
          </p>
        ) : (
          <RegistrationsList
            rows={shown}
            tab={tab}
            fields={data.filter_fields}
            staff={data.viewer.staff}
            timeZone={data.race.time_zone}
            onDelete={setDeleting}
            select={
              inSelectMode
                ? { selected: selection.selected, isBlocked: selection.isBlocked, onToggle: selection.toggle }
                : undefined
            }
          />
        )}
      </RegistrationTabs>
      {deleting && (
        <DeleteTeamDialog
          teamId={deleting.id}
          teamName={deleting.name}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            setDeleting(null);
            void queryClient.invalidateQueries({ queryKey: registrationsQueryKey(raceId) });
          }}
        />
      )}
      {reviewing && (
        <DeleteTeamsDialog
          raceId={raceId}
          teams={reviewing}
          onDeleted={onTeamsDeleted}
          onClose={() => setReviewing(null)}
        />
      )}
    </div>
  );
}
