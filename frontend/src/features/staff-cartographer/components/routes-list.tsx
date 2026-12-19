import { Fragment, useId, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DialogSheet } from '@/components/ui/dialog-sheet';
import { ApiError } from '@/lib/api-client';
import { t } from '@/locales/en';
import {
  exportRoutesCsv,
  useBulkDestroyRoutes,
  useBulkSelectRoutes,
  useUpdateRoute,
} from '../api/cartographer-api';
import type { CartographerRouteSummary } from '../types';
import { abbreviateLocation } from '../utils/location-badges';
import { InlineTextEditor } from './inline-text-editor';
import { LegDistanceStrip } from './leg-distance-strip';

type SortKey = 'selected' | 'name' | 'distance' | 'rarity_score';
type SortDir = 'asc' | 'desc';

interface RoutesListProps {
  planId: number;
  routes: CartographerRouteSummary[];
  locationColorMap: Map<number, string>;
  selectedIds: Set<number>;
  canCreateCustom?: boolean;
  onCreateCustom: () => void;
}

function sortRoutes(
  routes: CartographerRouteSummary[],
  key: SortKey | null,
  dir: SortDir,
  selectedIds: Set<number>,
): CartographerRouteSummary[] {
  if (!key) return routes;
  return [...routes].sort((a, b) => {
    let cmp = 0;
    if (key === 'selected') {
      cmp = Number(selectedIds.has(a.id)) - Number(selectedIds.has(b.id));
    } else if (key === 'name') {
      const aName = (a.name || `Route #${a.id}`).toLowerCase();
      const bName = (b.name || `Route #${b.id}`).toLowerCase();
      cmp = aName.localeCompare(bName);
    } else if (key === 'distance') {
      cmp = a.distance - b.distance;
    } else {
      cmp = (a.rarity_score ?? -1) - (b.rarity_score ?? -1);
    }
    return dir === 'asc' ? cmp : -cmp;
  });
}

export function RoutesList({
  planId,
  routes,
  locationColorMap,
  selectedIds,
  canCreateCustom = true,
  onCreateCustom,
}: RoutesListProps) {
  const [sortKey, setSortKey] = useState<SortKey | null>(null);
  const [sortDir, setSortDir] = useState<SortDir>('asc');
  const [proportional, setProportional] = useState(false);
  const [confirmMode, setConfirmMode] = useState<'selected' | 'all' | null>(null);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const dialogTitleId = useId();

  const updateRoute = useUpdateRoute(planId);
  const bulkSelect = useBulkSelectRoutes(planId);
  const bulkDestroy = useBulkDestroyRoutes(planId);

  const sortedRoutes = useMemo(
    () => sortRoutes(routes, sortKey, sortDir, selectedIds),
    [routes, sortKey, sortDir, selectedIds],
  );

  const allSelected = routes.length > 0 && routes.every((route) => selectedIds.has(route.id));
  const exportPartial = selectedIds.size > 0 && !allSelected;
  const allCsvHref = `/api/v1/staff/cartographer/route_plans/${planId}/routes/export_csv`;

  const handleExportSelectedCsv = async () => {
    setActionError(null);
    setExportingCsv(true);
    try {
      const blob = await exportRoutesCsv(planId, [...selectedIds]);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `route-plan-${planId}-routes.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : t('staff.cartographer.routes.actionError'),
      );
    } finally {
      setExportingCsv(false);
    }
  };

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  const syncSelection = async (nextIds: number[]) => {
    setActionError(null);
    try {
      await bulkSelect.mutateAsync(nextIds);
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : t('staff.cartographer.routes.actionError'),
      );
    }
  };

  const toggleRoute = (routeId: number) => {
    setActionError(null);
    void updateRoute
      .mutateAsync({ routeId, patch: { selected: !selectedIds.has(routeId) } })
      .catch((err) => {
        setActionError(
          err instanceof ApiError ? err.message : t('staff.cartographer.routes.actionError'),
        );
      });
  };

  const toggleAll = () => {
    void syncSelection(allSelected ? [] : routes.map((route) => route.id));
  };

  const handlePatch = async (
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

  const handleConfirmDelete = async () => {
    if (!confirmMode) return;
    setActionError(null);
    try {
      const payload =
        confirmMode === 'all' ? ({ all: true } as const) : { ids: [...selectedIds] };
      await bulkDestroy.mutateAsync(payload);
      setConfirmMode(null);
    } catch (err) {
      setConfirmMode(null);
      setActionError(
        err instanceof ApiError ? err.message : t('staff.cartographer.routes.actionError'),
      );
    }
  };

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-display text-lg font-semibold text-navy">
          {t('staff.cartographer.routes.heading')} ({routes.length})
        </h3>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-col gap-1">
            <Button
              variant="primary"
              disabled={!canCreateCustom}
              aria-describedby={!canCreateCustom ? `create-custom-hint-${planId}` : undefined}
              onClick={onCreateCustom}
            >
              {t('staff.cartographer.routes.createCustom')}
            </Button>
            {!canCreateCustom && (
              <p id={`create-custom-hint-${planId}`} className="text-xs text-navy/70">
                {t('staff.cartographer.routes.createCustomDisabledHint')}
              </p>
            )}
          </div>
          {routes.length > 0 && (
            <>
              <Button
                variant={proportional ? 'primary' : 'secondary'}
                onClick={() => setProportional((prev) => !prev)}
              >
                {t('staff.cartographer.routes.proportional')}
              </Button>
              {exportPartial ? (
                <Button
                  variant="secondary"
                  loading={exportingCsv}
                  onClick={() => void handleExportSelectedCsv()}
                >
                  {t('staff.cartographer.routes.exportCsv')}
                </Button>
              ) : (
                <a
                  href={allCsvHref}
                  className="inline-flex min-h-11 items-center justify-center rounded-md border border-flag bg-card px-4 py-2 text-sm font-semibold text-navy hover:bg-page"
                >
                  {t('staff.cartographer.routes.exportCsv')}
                </a>
              )}
              {selectedIds.size > 0 && (
                <Button variant="secondary" onClick={() => setConfirmMode('selected')}>
                  {t('staff.cartographer.routes.deleteSelected', { count: selectedIds.size })}
                </Button>
              )}
              <Button variant="secondary" onClick={() => setConfirmMode('all')}>
                {t('staff.cartographer.routes.deleteAll')}
              </Button>
            </>
          )}
        </div>
      </div>

      {actionError && (
        <p role="alert" className="text-sm text-starText">
          {actionError}
        </p>
      )}

      {routes.length === 0 ? (
        <p className="text-sm text-navy/70">{t('staff.cartographer.routes.empty')}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-flag/40 text-sm">
            <thead>
              <tr className="text-left text-xs font-semibold uppercase tracking-wide text-navy/70">
                <th className="py-2 pr-3">
                  <div className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      aria-label={t('staff.cartographer.routes.selectAll')}
                      onChange={toggleAll}
                      className="h-4 w-4 rounded border-flag"
                    />
                    <button
                      type="button"
                      aria-label={t('staff.cartographer.routes.sortSelected')}
                      onClick={() => handleSort('selected')}
                      className="px-1 text-navy/70 hover:text-navy"
                    >
                      ↕
                    </button>
                  </div>
                </th>
                <th className="py-2 pr-4">
                  <button type="button" onClick={() => handleSort('name')} className="hover:text-navy">
                    {t('staff.cartographer.routes.col.name')}
                  </button>
                </th>
                <th className="py-2 pr-4">
                  <button
                    type="button"
                    onClick={() => handleSort('distance')}
                    className="hover:text-navy"
                  >
                    {t('staff.cartographer.routes.col.distance')}
                  </button>
                </th>
                <th className="py-2 pr-4">
                  <button
                    type="button"
                    onClick={() => handleSort('rarity_score')}
                    className="hover:text-navy"
                  >
                    {t('staff.cartographer.routes.col.rarity')}
                  </button>
                </th>
                <th className="py-2">{t('staff.cartographer.routes.col.notes')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-flag/30">
              {sortedRoutes.map((route) => {
                const displayName =
                  route.name || t('staff.cartographer.routes.fallbackName', { id: route.id });
                return (
                  <Fragment key={route.id}>
                    <tr>
                      <td className="py-3 pr-3 align-top">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(route.id)}
                          aria-label={t('staff.cartographer.routes.selectOne', {
                            name: displayName,
                          })}
                          onChange={() => toggleRoute(route.id)}
                          className="h-4 w-4 rounded border-flag"
                        />
                      </td>
                      <td className="py-3 pr-4 align-top">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            to={`/staff/cartographer/plans/${planId}/routes/${route.id}`}
                            className="font-semibold text-link hover:underline"
                          >
                            {displayName}
                          </Link>
                          {route.custom && (
                            <Badge tone="neutral">
                              {t('staff.cartographer.routes.custom')}
                            </Badge>
                          )}
                        </div>
                        <div className="mt-1 text-xs">
                          <InlineTextEditor
                            value={route.name}
                            placeholder={t('staff.cartographer.routes.editName')}
                            editLabel={t('staff.cartographer.routes.editName')}
                            displayFallback={t('staff.cartographer.routes.editName')}
                            onSave={(next) => handlePatch(route.id, { name: next })}
                          />
                        </div>
                      </td>
                      <td className="py-3 pr-4 align-top whitespace-nowrap text-navy/80">
                        {route.distance} {route.distance_unit}
                      </td>
                      <td className="py-3 pr-4 align-top whitespace-nowrap text-navy/80">
                        {route.rarity_score !== null ? route.rarity_score : '—'}
                      </td>
                      <td className="py-3 align-top text-xs">
                        <InlineTextEditor
                          value={route.notes}
                          placeholder={t('staff.cartographer.routes.editNotes')}
                          editLabel={t('staff.cartographer.routes.editNotes')}
                          onSave={(next) => handlePatch(route.id, { notes: next })}
                        />
                      </td>
                    </tr>
                    {route.location_sequence.length > 0 && (
                      <tr>
                        <td colSpan={5} className="pb-3 pt-0">
                          {proportional ? (
                            <LegDistanceStrip
                              route={route}
                              locationColorMap={locationColorMap}
                              showHeader={false}
                            />
                          ) : (
                            <div className="flex flex-wrap items-center gap-1">
                              {route.location_sequence.map((loc, index) => (
                                <span key={`${route.id}-${loc.id}-${index}`} className="flex items-center gap-1">
                                  {index > 0 && (
                                    <span className="text-xs text-navy/50">→</span>
                                  )}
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
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {confirmMode && (
        <DialogSheet
          labelledBy={dialogTitleId}
          onClose={() => setConfirmMode(null)}
          closeOnBackdrop
        >
          <div className="space-y-4 p-5">
            <h3 id={dialogTitleId} className="font-display text-lg font-semibold text-navy">
              {t('staff.cartographer.routes.deleteConfirmTitle')}
            </h3>
            <p className="text-sm text-navy/80">
              {confirmMode === 'all'
                ? t('staff.cartographer.routes.deleteAllBody', { count: routes.length })
                : t('staff.cartographer.routes.deleteSelectedBody', {
                    count: selectedIds.size,
                  })}
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="secondary" onClick={() => setConfirmMode(null)}>
                {t('staff.cartographer.routes.deleteCancel')}
              </Button>
              <Button
                variant="primary"
                loading={bulkDestroy.isPending}
                onClick={() => void handleConfirmDelete()}
              >
                {t('staff.cartographer.routes.deleteConfirm')}
              </Button>
            </div>
          </div>
        </DialogSheet>
      )}
    </Card>
  );
}
