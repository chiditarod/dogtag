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
  useAutoAssignTeams,
  useBulkAssignTeams,
  useClearTeamAssignments,
  useRoutePlan,
  useTeamAssignments,
  useUnassignTeam,
  useUpdateRoute,
} from '../api/cartographer-api';
import type { CartographerBoardRoute, CartographerBoardTeam } from '../types';
import { abbreviateLocation, buildLocationColorMap } from '../utils/location-badges';
import { BibAssignmentModal } from './bib-assignment-modal';
import { ExportsCard } from './exports-card';
import { InlineTextEditor } from './inline-text-editor';

const selectClass =
  'block min-h-9 w-full rounded-md border border-flag bg-card px-2 py-1 text-xs text-navy focus:outline-none focus-visible:ring-2 focus-visible:ring-link';

function routeLabel(route: CartographerBoardRoute): string {
  return route.name || t('staff.cartographer.routes.fallbackName', { id: route.id });
}

function routeOptionLabel(route: CartographerBoardRoute): string {
  const name = routeLabel(route);
  return route.custom ? `${name} (${t('staff.cartographer.routes.custom')})` : name;
}

function findUnassignedCluster(startId: number, teams: CartographerBoardTeam[]): number[] {
  const byId = new Map(teams.map((team) => [team.id, team]));
  const adjacency = new Map<number, Set<number>>();
  for (const team of teams) {
    const links = adjacency.get(team.id) ?? new Set<number>();
    for (const ref of [...(team.buddies ?? []), ...(team.named_by ?? [])]) {
      links.add(ref.team_id);
      const other = adjacency.get(ref.team_id) ?? new Set<number>();
      other.add(team.id);
      adjacency.set(ref.team_id, other);
    }
    adjacency.set(team.id, links);
  }

  const visited = new Set<number>([startId]);
  const queue = [startId];
  const result: number[] = [];
  while (queue.length > 0) {
    const current = queue.shift()!;
    const team = byId.get(current);
    if (team && team.route_id === null) result.push(current);
    for (const neighbor of adjacency.get(current) ?? []) {
      if (!visited.has(neighbor) && byId.has(neighbor)) {
        visited.add(neighbor);
        queue.push(neighbor);
      }
    }
  }
  return result;
}

export function TeamAssignmentsPage() {
  const { planId } = useParams();
  const id = Number(planId);
  const dialogTitleId = useId();

  const [includeUnfinalized, setIncludeUnfinalized] = useState(false);
  const [search, setSearch] = useState('');
  const [rookiesOnly, setRookiesOnly] = useState(false);
  const [splitOnly, setSplitOnly] = useState(false);
  const [showDistance, setShowDistance] = useState(false);
  const [showPath, setShowPath] = useState(false);
  const [activeFilters, setActiveFilters] = useState<Record<string, string>>({});
  const [dragTeamId, setDragTeamId] = useState<number | null>(null);
  const [selectedTeamIds, setSelectedTeamIds] = useState<Set<number>>(new Set());
  const [bulkRouteId, setBulkRouteId] = useState('');
  const [bibModalOpen, setBibModalOpen] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [autoAssignWarnings, setAutoAssignWarnings] = useState<string[]>([]);
  const [actionError, setActionError] = useState<string | null>(null);

  const planQuery = useRoutePlan(id);
  const boardQuery = useTeamAssignments(id, includeUnfinalized);
  const assignTeam = useAssignTeam(id);
  const unassignTeam = useUnassignTeam(id);
  const bulkAssign = useBulkAssignTeams(id);
  const autoAssign = useAutoAssignTeams(id);
  const clearAssignments = useClearTeamAssignments(id);
  const updateRoute = useUpdateRoute(id);

  const teams = useMemo(() => boardQuery.data?.teams ?? [], [boardQuery.data]);
  const allRoutes = useMemo(() => boardQuery.data?.routes ?? [], [boardQuery.data]);
  const filterFields = useMemo(() => boardQuery.data?.filter_fields ?? [], [boardQuery.data]);

  const filterOptions = useMemo(() => {
    const options: Record<string, string[]> = {};
    for (const field of filterFields) {
      const values = new Set<string>();
      for (const team of teams) {
        const val = team.filter_values?.[field];
        if (val) values.add(val);
      }
      options[field] = [...values].sort((a, b) => a.localeCompare(b));
    }
    return options;
  }, [filterFields, teams]);

  const visibleRoutes = useMemo(
    () => allRoutes.filter((route) => route.selected || route.assigned_count > 0),
    [allRoutes],
  );

  const locationColorMap = useMemo(() => {
    const ids: number[] = [...(planQuery.data?.location_ids ?? [])];
    for (const route of allRoutes) {
      for (const loc of route.location_sequence) {
        ids.push(loc.id);
      }
    }
    return buildLocationColorMap(ids);
  }, [planQuery.data, allRoutes]);

  const filteredTeams = useMemo(() => {
    const query = search.trim().toLowerCase();
    return teams.filter((team) => {
      if (rookiesOnly && team.new_team !== true) return false;
      if (splitOnly && (team.split_buddy_ids?.length ?? 0) === 0) return false;
      for (const [field, expected] of Object.entries(activeFilters)) {
        if (expected && team.filter_values?.[field] !== expected) return false;
      }
      if (!query) return true;
      return (
        team.name.toLowerCase().includes(query) ||
        String(team.display_number ?? '').includes(query) ||
        String(team.assigned_team_number ?? '').includes(query)
      );
    });
  }, [teams, search, rookiesOnly, splitOnly, activeFilters]);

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
  const showAlerts =
    summary.unassigned_finalized_teams > 0 ||
    summary.assigned_unfinalized_teams > 0 ||
    summary.split_buddy_teams > 0;
  const csvHref = `/api/v1/staff/cartographer/route_plans/${plan.id}/team_assignments/export_csv?include_unfinalized=${includeUnfinalized}`;

  const handleAssign = async (teamId: number, routeId: number | null) => {
    setNotice(null);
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
    setNotice(null);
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

  const handleAutoAssign = async () => {
    setNotice(null);
    setAutoAssignWarnings([]);
    setActionError(null);
    try {
      const result = await autoAssign.mutateAsync(includeUnfinalized);
      setNotice(
        t('staff.cartographer.teams.autoAssigned', {
          assigned: result.assigned_count,
          clusters: result.clusters_placed,
        }),
      );
      setAutoAssignWarnings(result.warnings ?? []);
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : t('staff.cartographer.teams.actionError'),
      );
    }
  };

  const handlePatchRoute = async (
    routeId: number,
    patch: { name?: string | null; notes?: string | null },
  ) => {
    setActionError(null);
    try {
      await updateRoute.mutateAsync({ routeId, patch });
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : t('staff.cartographer.routes.actionError'),
      );
      throw err;
    }
  };

  const handleClearAll = async () => {
    setNotice(null);
    setAutoAssignWarnings([]);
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

  const selectCluster = (teamId: number) => {
    const clusterIds = findUnassignedCluster(teamId, teams);
    setSelectedTeamIds((prev) => new Set([...prev, ...clusterIds]));
  };

  const renderTeamCard = (team: CartographerBoardTeam, showCheckbox: boolean) => {
    const buddies = team.buddies ?? [];
    const namedBy = team.named_by ?? [];
    const hasBuddies = buddies.length > 0 || namedBy.length > 0;
    const isSplit = (team.split_buddy_ids?.length ?? 0) > 0;
    const filterEntries = Object.entries(team.filter_values ?? {});

    return (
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
            <div className="flex items-start justify-between gap-1.5">
              <div className="flex flex-1 flex-wrap items-center gap-1.5">
                <span className="font-mono text-xs font-semibold text-navy/70">
                  #{team.display_number ?? '—'}
                </span>
                {team.bib_number !== null && (
                  <Badge tone="neutral">
                    {t('staff.cartographer.teams.bibBadge', { bib: team.bib_number })}
                  </Badge>
                )}
                {team.new_team === true && (
                  <Badge tone="success">{t('staff.cartographer.teams.rookieBadge')}</Badge>
                )}
                {!team.finalized && (
                  <Badge tone="warning">{t('staff.cartographer.teams.unfinalizedBadge')}</Badge>
                )}
                {isSplit && (
                  <Badge tone="danger">{t('staff.cartographer.teams.splitBadge')}</Badge>
                )}
              </div>
              {team.route_id !== null && (
                <button
                  type="button"
                  aria-label={t('staff.cartographer.teams.unassignTeam', { name: team.name })}
                  onClick={() => void handleAssign(team.id, null)}
                  className="shrink-0 rounded px-1.5 py-0.5 text-sm font-bold leading-none text-navy/60 hover:bg-flag/20 hover:text-navy focus:outline-none focus-visible:ring-2 focus-visible:ring-link"
                >
                  ×
                </button>
              )}
            </div>
            <p className="break-words text-sm font-semibold text-navy">{team.name}</p>

            {(hasBuddies || team.other_buddies) && (
              <div className="flex flex-wrap gap-1 pt-0.5">
                {buddies.map((ref) => (
                  <Badge
                    key={`out-${ref.team_id}`}
                    tone="neutral"
                    className="max-w-full whitespace-normal [overflow-wrap:anywhere] text-[11px]"
                  >
                    {ref.mutual ? `↔ ${ref.name}` : `→ ${ref.name}`}
                  </Badge>
                ))}
                {namedBy.map((ref) => (
                  <Badge
                    key={`in-${ref.team_id}`}
                    tone="neutral"
                    className="max-w-full whitespace-normal [overflow-wrap:anywhere] text-[11px]"
                  >
                    ← {ref.name}
                  </Badge>
                ))}
                {team.other_buddies && (
                  <Badge
                    tone="warning"
                    className="max-w-full whitespace-normal [overflow-wrap:anywhere] text-[11px]"
                  >
                    {t('staff.cartographer.teams.otherBuddies', { text: team.other_buddies })}
                  </Badge>
                )}
              </div>
            )}

            {filterEntries.length > 0 && (
              <div className="flex flex-wrap gap-1 pt-0.5">
                {filterEntries.map(([field, val]) => (
                  <Badge key={field} tone="neutral" className="text-[11px]">
                    {field}: {val}
                  </Badge>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label={t('staff.cartographer.teams.assignRouteLabel', { name: team.name })}
            value={team.route_id !== null ? String(team.route_id) : ''}
            onChange={(event) => {
              const val = event.target.value;
              void handleAssign(team.id, val === '' ? null : Number(val));
            }}
            className={`${selectClass} flex-1`}
          >
            <option value="">{t('staff.cartographer.teams.unassignedOption')}</option>
            {visibleRoutes.map((route) => (
              <option key={route.id} value={route.id}>
                {routeOptionLabel(route)}
              </option>
            ))}
          </select>
          {showCheckbox && hasBuddies && (
            <Button
              variant="secondary"
              className="min-h-9 px-2 py-1 text-xs"
              onClick={() => selectCluster(team.id)}
            >
              {t('staff.cartographer.teams.selectCluster')}
            </Button>
          )}
        </div>
      </li>
    );
  };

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

      {showAlerts && (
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
          {summary.split_buddy_teams > 0 && (
            <p>
              {t('staff.cartographer.teams.splitSummary', {
                count: summary.split_buddy_teams,
              })}
            </p>
          )}
        </div>
      )}

      {notice && (
        <p role="status" className="text-sm text-navy/80">
          {notice}
        </p>
      )}
      {autoAssignWarnings.length > 0 && (
        <div
          role="status"
          className="space-y-1 rounded-md border border-amber-400/70 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-600/70 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <p className="font-semibold">
            {t('staff.cartographer.teams.autoAssignWarningsHeading')}
          </p>
          <ul className="list-disc space-y-0.5 pl-5">
            {autoAssignWarnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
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
          <Button
            variant={rookiesOnly ? 'primary' : 'secondary'}
            className="min-h-9 px-3 py-1 text-xs"
            onClick={() => setRookiesOnly((prev) => !prev)}
          >
            {t('staff.cartographer.teams.rookiesOnly')}
          </Button>
          <Button
            variant={splitOnly ? 'primary' : 'secondary'}
            aria-pressed={splitOnly}
            className="min-h-9 px-3 py-1 text-xs"
            onClick={() => setSplitOnly((prev) => !prev)}
          >
            {t('staff.cartographer.teams.splitOnly')}
          </Button>
          <Button
            variant={showDistance ? 'primary' : 'secondary'}
            aria-pressed={showDistance}
            className="min-h-9 px-3 py-1 text-xs"
            onClick={() => setShowDistance((prev) => !prev)}
          >
            {t('staff.cartographer.teams.showDistance')}
          </Button>
          <Button
            variant={showPath ? 'primary' : 'secondary'}
            aria-pressed={showPath}
            className="min-h-9 px-3 py-1 text-xs"
            onClick={() => setShowPath((prev) => !prev)}
          >
            {t('staff.cartographer.teams.showPath')}
          </Button>
        </div>

        {filterFields.length > 0 && (
          <div className="flex flex-wrap gap-3">
            {filterFields.map((field) => (
              <div key={field} className="min-w-36 space-y-1">
                <label
                  htmlFor={`board-filter-${field}`}
                  className="block text-xs font-semibold uppercase tracking-wide text-navy/70"
                >
                  {field}
                </label>
                <select
                  id={`board-filter-${field}`}
                  value={activeFilters[field] ?? ''}
                  onChange={(event) =>
                    setActiveFilters((prev) => ({ ...prev, [field]: event.target.value }))
                  }
                  className={selectClass}
                >
                  <option value="">{t('staff.cartographer.teams.allFilterValues')}</option>
                  {(filterOptions[field] ?? []).map((val) => (
                    <option key={val} value={val}>
                      {val}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <Button
            variant="primary"
            loading={autoAssign.isPending}
            onClick={() => void handleAutoAssign()}
          >
            {t('staff.cartographer.teams.autoAssign')}
          </Button>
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
                      {routeOptionLabel(route)}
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
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <h3 className="break-words font-display text-base font-semibold text-navy">
                        {name}
                      </h3>
                      {route.custom && (
                        <Badge tone="neutral">{t('staff.cartographer.routes.custom')}</Badge>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {showDistance && (
                        <Badge tone="neutral">
                          {route.distance} {route.distance_unit}
                        </Badge>
                      )}
                      <Badge tone="neutral">
                        {t('staff.cartographer.teams.routeCountWithRookies', {
                          count: routeTeams.length,
                          rookies: route.rookie_count,
                        })}
                      </Badge>
                    </div>
                  </div>
                  <div className="space-y-1 text-xs">
                    <InlineTextEditor
                      value={route.name}
                      placeholder={t('staff.cartographer.routes.editName')}
                      editLabel={t('staff.cartographer.routes.editName')}
                      displayFallback={t('staff.cartographer.routes.editName')}
                      onSave={(next) => handlePatchRoute(route.id, { name: next })}
                    />
                    <InlineTextEditor
                      value={route.notes}
                      placeholder={t('staff.cartographer.routes.editNotes')}
                      editLabel={t('staff.cartographer.routes.editNotes')}
                      onSave={(next) => handlePatchRoute(route.id, { notes: next })}
                    />
                  </div>
                  {showPath && route.location_sequence.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1">
                      {route.location_sequence.map((loc, index) => (
                        <span
                          key={`${route.id}-${loc.id}-${index}`}
                          className="flex items-center gap-1"
                        >
                          {index > 0 && <span className="text-xs text-navy/50">→</span>}
                          <Badge
                            className={locationColorMap.get(loc.id) ?? ''}
                            title={loc.name}
                          >
                            {abbreviateLocation(loc.name)}
                          </Badge>
                        </span>
                      ))}
                    </div>
                  )}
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

      <ExportsCard
        planId={plan.id}
        exportTypes={['timecard_pdf', 'checkin_card_pdf']}
        includeUnfinalized={includeUnfinalized}
      />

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
