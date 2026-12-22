import { useId, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DialogSheet } from '@/components/ui/dialog-sheet';
import { Input } from '@/components/ui/field';
import { QueryError, QueryLoading } from '@/components/ui/query-state';
import { ApiError } from '@/lib/api-client';
import { t } from '@/locales/en';
import {
  useAssignTeam,
  useBulkAssignTeams,
  useClearTeamAssignments,
  useRoutePlan,
  useTeamAssignments,
  useUnassignTeam,
} from '../api/cartographer-api';
import type { CartographerBoardRoute, CartographerBoardTeam } from '../types';
import { BibAssignmentModal } from './bib-assignment-modal';

const selectClass =
  'block min-h-9 w-full rounded-md border border-flag bg-card px-2 py-1 text-xs text-navy focus:outline-none focus-visible:ring-2 focus-visible:ring-link';

function routeLabel(route: CartographerBoardRoute): string {
  return route.name || t('staff.cartographer.routes.fallbackName', { id: route.id });
}

export function TeamAssignmentsPage() {
  const { planId } = useParams();
  const id = Number(planId);
  const dialogTitleId = useId();

  const [includeUnfinalized, setIncludeUnfinalized] = useState(false);
  const [search, setSearch] = useState('');
  const [dragTeamId, setDragTeamId] = useState<number | null>(null);
  const [selectedTeamIds, setSelectedTeamIds] = useState<Set<number>>(new Set());
  const [bulkRouteId, setBulkRouteId] = useState('');
  const [bibModalOpen, setBibModalOpen] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const planQuery = useRoutePlan(id);
  const boardQuery = useTeamAssignments(id, includeUnfinalized);
  const assignTeam = useAssignTeam(id);
  const unassignTeam = useUnassignTeam(id);
  const bulkAssign = useBulkAssignTeams(id);
  const clearAssignments = useClearTeamAssignments(id);

  const teams = useMemo(() => boardQuery.data?.teams ?? [], [boardQuery.data]);
  const allRoutes = useMemo(() => boardQuery.data?.routes ?? [], [boardQuery.data]);

  const visibleRoutes = useMemo(
    () => allRoutes.filter((route) => route.selected || route.assigned_count > 0),
    [allRoutes],
  );

  const filteredTeams = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return teams;
    return teams.filter(
      (team) =>
        team.name.toLowerCase().includes(query) ||
        String(team.display_number ?? '').includes(query) ||
        String(team.assigned_team_number ?? '').includes(query),
    );
  }, [teams, search]);

  const unassignedTeams = useMemo(
    () => filteredTeams.filter((team) => team.route_id === null),
    [filteredTeams],
  );

  const teamsByRouteId = useMemo(() => {
    const map = new Map<number, CartographerBoardTeam[]>();
    for (const team of filteredTeams) {
      if (team.route_id !== null) {
        const list = map.get(team.route_id) ?? [];
        list.push(team);
        map.set(team.route_id, list);
      }
    }
    return map;
  }, [filteredTeams]);

  if (planQuery.isLoading || boardQuery.isLoading) return <QueryLoading />;
  if (planQuery.isError || !planQuery.data || boardQuery.isError || !boardQuery.data) {
    return (
      <QueryError
        onRetry={() => {
          void planQuery.refetch();
          void boardQuery.refetch();
        }}
      />
    );
  }

  const plan = planQuery.data;
  const { summary } = boardQuery.data;
  const showDrift =
    summary.unassigned_finalized_teams > 0 || summary.assigned_unfinalized_teams > 0;
  const csvHref = `/api/v1/staff/cartographer/route_plans/${plan.id}/team_assignments/export_csv?include_unfinalized=${includeUnfinalized}`;

  const handleAssign = async (teamId: number, routeId: number | null) => {
    setActionError(null);
    try {
      if (routeId === null) {
        await unassignTeam.mutateAsync(teamId);
      } else {
        await assignTeam.mutateAsync({ teamId, routeId });
      }
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : t('staff.cartographer.teams.actionError'),
      );
    }
  };

  const handleBulkAssign = async () => {
    if (!bulkRouteId || selectedTeamIds.size === 0) return;
    setActionError(null);
    try {
      const targetRouteId = Number(bulkRouteId);
      await bulkAssign.mutateAsync({
        assignments: [...selectedTeamIds].map((teamId) => ({
          team_id: teamId,
          route_id: targetRouteId,
        })),
      });
      setSelectedTeamIds(new Set());
      setBulkRouteId('');
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : t('staff.cartographer.teams.actionError'),
      );
    }
  };

  const handleClearAll = async () => {
    setActionError(null);
    try {
      await clearAssignments.mutateAsync();
      setConfirmClearOpen(false);
    } catch (err) {
      setConfirmClearOpen(false);
      setActionError(
        err instanceof ApiError ? err.message : t('staff.cartographer.teams.actionError'),
      );
    }
  };

  const toggleSelected = (teamId: number) => {
    setSelectedTeamIds((prev) => {
      const next = new Set(prev);
      if (next.has(teamId)) next.delete(teamId);
      else next.add(teamId);
      return next;
    });
  };

  const renderTeamCard = (team: CartographerBoardTeam, showCheckbox: boolean) => (
    <li
      key={team.id}
      draggable
      onDragStart={() => setDragTeamId(team.id)}
      onDragEnd={() => setDragTeamId(null)}
      className="space-y-2 rounded-md border border-flag/60 bg-page p-2.5"
    >
      <div className="flex items-start gap-2">
        {showCheckbox && (
          <input
            type="checkbox"
            checked={selectedTeamIds.has(team.id)}
            aria-label={t('staff.cartographer.teams.selectTeam', { name: team.name })}
            onChange={() => toggleSelected(team.id)}
            className="mt-1 h-4 w-4 shrink-0 rounded border-flag"
          />
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-xs font-semibold text-navy/70">
              #{team.display_number ?? '—'}
            </span>
            {team.bib_number !== null && (
              <Badge tone="neutral">
                {t('staff.cartographer.teams.bibBadge', { bib: team.bib_number })}
              </Badge>
            )}
            {!team.finalized && (
              <Badge tone="warning">{t('staff.cartographer.teams.unfinalizedBadge')}</Badge>
            )}
          </div>
          <p className="break-words text-sm font-semibold text-navy">{team.name}</p>
        </div>
      </div>

      <select
        aria-label={t('staff.cartographer.teams.assignRouteLabel', { name: team.name })}
        value={team.route_id !== null ? String(team.route_id) : ''}
        onChange={(event) => {
          const val = event.target.value;
          void handleAssign(team.id, val === '' ? null : Number(val));
        }}
        className={selectClass}
      >
        <option value="">{t('staff.cartographer.teams.unassignedOption')}</option>
        {visibleRoutes.map((route) => (
          <option key={route.id} value={route.id}>
            {routeLabel(route)}
          </option>
        ))}
      </select>
    </li>
  );

  return (
    <div className="space-y-4">
      <Link
        to={`/staff/cartographer/plans/${plan.id}`}
        className="inline-block text-sm font-semibold text-link hover:underline"
      >
        {t('staff.cartographer.plans.backToPlan', { name: plan.name })}
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-xl font-semibold text-navy">
              {t('staff.cartographer.teams.heading')}
            </h2>
            <Badge tone={plan.active ? 'success' : 'neutral'}>
              {plan.active
                ? t('staff.cartographer.plans.active')
                : t('staff.cartographer.plans.inactive')}
            </Badge>
          </div>
          <p className="text-sm text-navy/70">
            {plan.race_name} · {plan.name}
          </p>
        </div>
      </div>

      {showDrift && (
        <div
          role="status"
          className="space-y-1 rounded-md border border-amber-400/70 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-600/70 dark:bg-amber-950/40 dark:text-amber-200"
        >
          {summary.unassigned_finalized_teams > 0 && (
            <p>
              {t('staff.cartographer.teams.driftUnassigned', {
                count: summary.unassigned_finalized_teams,
              })}
            </p>
          )}
          {summary.assigned_unfinalized_teams > 0 && (
            <p>
              {t('staff.cartographer.teams.driftUnfinalized', {
                count: summary.assigned_unfinalized_teams,
              })}
            </p>
          )}
        </div>
      )}

      {actionError && (
        <p role="alert" className="text-sm text-starText">
          {actionError}
        </p>
      )}

      <Card className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1 basis-48">
            <Input
              aria-label={t('staff.cartographer.teams.searchLabel')}
              type="search"
              value={search}
              placeholder={t('staff.cartographer.teams.searchPlaceholder')}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-sm text-navy">
            <input
              type="checkbox"
              checked={includeUnfinalized}
              onChange={(event) => setIncludeUnfinalized(event.target.checked)}
              className="h-4 w-4 rounded border-flag"
            />
            {t('staff.cartographer.teams.includeUnfinalized')}
          </label>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setBibModalOpen(true)}>
            {t('staff.cartographer.teams.assignBibs')}
          </Button>
          <a
            href={csvHref}
            className="inline-flex min-h-11 items-center justify-center rounded-md border border-flag bg-card px-4 py-2 text-sm font-semibold text-navy hover:bg-page"
          >
            {t('staff.cartographer.teams.exportCsv')}
          </a>
          <Button
            variant="secondary"
            disabled={summary.assigned_teams === 0}
            onClick={() => setConfirmClearOpen(true)}
          >
            {t('staff.cartographer.teams.unassignAll')}
          </Button>
        </div>
      </Card>

      {visibleRoutes.length === 0 && (
        <p className="rounded-md border border-flag/60 bg-card p-3 text-sm text-navy/80">
          {t('staff.cartographer.teams.noSelectedRoutes')}
        </p>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card
          className="min-w-0 space-y-3"
          data-testid="unassigned-tray"
          onDragOver={(event) => event.preventDefault()}
          onDrop={() => {
            if (dragTeamId !== null) {
              void handleAssign(dragTeamId, null);
              setDragTeamId(null);
            }
          }}
        >
          <h3 className="font-display text-base font-semibold text-navy">
            {t('staff.cartographer.teams.unassignedHeading', { count: unassignedTeams.length })}
          </h3>

          {selectedTeamIds.size > 0 && visibleRoutes.length > 0 && (
            <div className="space-y-2 rounded-md border border-flag/60 bg-page p-2.5">
              <label
                htmlFor="bulk-assign-route"
                className="block text-xs font-semibold text-navy/80"
              >
                {t('staff.cartographer.teams.assignSelectedLabel', {
                  count: selectedTeamIds.size,
                })}
              </label>
              <div className="flex flex-wrap gap-2">
                <select
                  id="bulk-assign-route"
                  value={bulkRouteId}
                  onChange={(event) => setBulkRouteId(event.target.value)}
                  className={`${selectClass} flex-1`}
                >
                  <option value="">{t('staff.cartographer.teams.chooseRoute')}</option>
                  {visibleRoutes.map((route) => (
                    <option key={route.id} value={route.id}>
                      {routeLabel(route)}
                    </option>
                  ))}
                </select>
                <Button
                  variant="primary"
                  disabled={!bulkRouteId}
                  loading={bulkAssign.isPending}
                  className="min-h-9 px-3 py-1 text-xs"
                  onClick={() => void handleBulkAssign()}
                >
                  {t('staff.cartographer.teams.assignSelectedButton')}
                </Button>
              </div>
            </div>
          )}

          {unassignedTeams.length === 0 ? (
            <p className="text-sm text-navy/70">{t('staff.cartographer.teams.unassignedEmpty')}</p>
          ) : (
            <ul className="space-y-2">
              {unassignedTeams.map((team) => renderTeamCard(team, true))}
            </ul>
          )}
        </Card>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-2">
          {visibleRoutes.map((route) => {
            const routeTeams = teamsByRouteId.get(route.id) ?? [];
            const name = routeLabel(route);
            return (
              <Card
                key={route.id}
                data-testid={`route-column-${route.id}`}
                className="min-w-0 space-y-3"
                onDragOver={(event) => event.preventDefault()}
                onDrop={() => {
                  if (dragTeamId !== null) {
                    void handleAssign(dragTeamId, route.id);
                    setDragTeamId(null);
                  }
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="break-words font-display text-base font-semibold text-navy">
                    {name}
                  </h3>
                  <Badge tone="neutral">
                    {t('staff.cartographer.teams.routeCount', { count: routeTeams.length })}
                  </Badge>
                </div>

                {routeTeams.length === 0 ? (
                  <p className="text-sm text-navy/70">
                    {t('staff.cartographer.teams.routeEmpty')}
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {routeTeams.map((team) => renderTeamCard(team, false))}
                  </ul>
                )}
              </Card>
            );
          })}
        </div>
      </div>

      {bibModalOpen && (
        <BibAssignmentModal
          raceId={plan.race_id}
          planId={plan.id}
          teams={teams}
          onClose={() => setBibModalOpen(false)}
        />
      )}

      {confirmClearOpen && (
        <DialogSheet
          labelledBy={dialogTitleId}
          onClose={() => setConfirmClearOpen(false)}
          closeOnBackdrop
        >
          <div className="space-y-4 p-5">
            <h3 id={dialogTitleId} className="font-display text-lg font-semibold text-navy">
              {t('staff.cartographer.teams.unassignAllTitle')}
            </h3>
            <p className="text-sm text-navy/80">
              {t('staff.cartographer.teams.unassignAllBody', { name: plan.name })}
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="secondary" onClick={() => setConfirmClearOpen(false)}>
                {t('common.cancel')}
              </Button>
              <Button
                variant="primary"
                loading={clearAssignments.isPending}
                onClick={() => void handleClearAll()}
              >
                {t('staff.cartographer.teams.unassignAllConfirm')}
              </Button>
            </div>
          </div>
        </DialogSheet>
      )}
    </div>
  );
}
