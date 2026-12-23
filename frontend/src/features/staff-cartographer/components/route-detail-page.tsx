import { useId, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DialogSheet } from '@/components/ui/dialog-sheet';
import { QueryError, QueryLoading } from '@/components/ui/query-state';
import { ApiError } from '@/lib/api-client';
import { t } from '@/locales/en';
import {
  isJobActive,
  useCartographerJob,
  useCreateExport,
  useDeleteRoute,
  useRoute,
  useRoutePlan,
  useUpdateRoute,
} from '../api/cartographer-api';
import { InlineTextEditor } from './inline-text-editor';
import { JobProgress } from './job-progress';
import { LegDistanceStrip } from './leg-distance-strip';
import { LocationVisuals } from './location-visuals';
import { RouteMap } from './route-map';

export function RouteDetailPage() {
  const { planId, routeId } = useParams();
  const parsedPlanId = Number(planId);
  const parsedRouteId = Number(routeId);
  const navigate = useNavigate();
  const dialogTitleId = useId();

  const planQuery = useRoutePlan(parsedPlanId);
  const routeQuery = useRoute(parsedPlanId, parsedRouteId);
  const updateRoute = useUpdateRoute(parsedPlanId);
  const deleteRoute = useDeleteRoute(parsedPlanId);
  const createExport = useCreateExport(parsedPlanId);

  const [pdfJobId, setPdfJobId] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [selectedStopIndex, setSelectedStopIndex] = useState<number | null>(null);
  const pdfJobQuery = useCartographerJob(pdfJobId);
  const pdfJob = pdfJobQuery.data;
  const pdfExportId =
    pdfJob?.status === 'completed' && typeof pdfJob.metadata?.export_id === 'number'
      ? pdfJob.metadata.export_id
      : null;

  if (planQuery.isLoading || routeQuery.isLoading) return <QueryLoading />;
  if (planQuery.isError || !planQuery.data || routeQuery.isError || !routeQuery.data) {
    return (
      <QueryError
        onRetry={() => {
          void planQuery.refetch();
          void routeQuery.refetch();
        }}
      />
    );
  }

  const plan = planQuery.data;
  const route = routeQuery.data;
  const displayName =
    route.name || t('staff.cartographer.routes.fallbackName', { id: route.id });

  const stops =
    route.legs.length > 0 ? [route.legs[0].start, ...route.legs.map((leg) => leg.finish)] : [];
  const activeStopIndex =
    selectedStopIndex !== null && selectedStopIndex < stops.length ? selectedStopIndex : null;
  const selectedStop = activeStopIndex !== null ? stops[activeStopIndex] : null;
  const stopTag = (index: number) =>
    index === 0
      ? t('staff.cartographer.routes.stopPreview.startTag')
      : index === stops.length - 1
        ? t('staff.cartographer.routes.stopPreview.finishTag')
        : t('staff.cartographer.routes.stopPreview.checkpointTag', { num: index });

  const handlePatch = async (patch: { name?: string | null; notes?: string | null }) => {
    setActionError(null);
    try {
      await updateRoute.mutateAsync({ routeId: route.id, patch });
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : t('staff.cartographer.routes.actionError'),
      );
      throw err;
    }
  };

  const handleDownloadPdf = async () => {
    setActionError(null);
    try {
      const created = await createExport.mutateAsync({
        export_type: 'route_pdf',
        route_ids: [route.id],
      });
      setPdfJobId(created.id);
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : t('staff.cartographer.exports.error'),
      );
    }
  };
  const handleDelete = async () => {
    setActionError(null);
    try {
      await deleteRoute.mutateAsync(route.id);
      setConfirmDelete(false);
      navigate(`/staff/cartographer/plans/${plan.id}`);
    } catch (err) {
      setConfirmDelete(false);
      setActionError(
        err instanceof ApiError ? err.message : t('staff.cartographer.routes.actionError'),
      );
    }
  };

  return (
    <div className="space-y-4">
      <Link
        to={`/staff/cartographer/plans/${plan.id}`}
        className="inline-block text-sm font-semibold text-link hover:underline"
      >
        {t('staff.cartographer.plans.backToPlan', { name: plan.name })}
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="break-words font-display text-xl font-semibold text-navy">
              {displayName}
            </h2>
            {route.custom && (
              <Badge tone="neutral">{t('staff.cartographer.routes.custom')}</Badge>
            )}
          </div>
          <div className="text-sm">
            <InlineTextEditor
              value={route.name}
              placeholder={t('staff.cartographer.routes.editName')}
              editLabel={t('staff.cartographer.routes.editName')}
              displayFallback={t('staff.cartographer.routes.editName')}
              onSave={(next) => handlePatch({ name: next })}
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            loading={createExport.isPending}
            disabled={pdfJob ? isJobActive(pdfJob.status) : false}
            onClick={() => void handleDownloadPdf()}
          >
            {t('staff.cartographer.exports.downloadPdf')}
          </Button>
          <a
            href={`/api/v1/staff/cartographer/route_plans/${plan.id}/routes/export_csv?ids=${route.id}`}
            className="inline-flex min-h-11 items-center justify-center rounded-md border border-flag bg-card px-4 py-2 font-sans text-sm font-semibold text-navy transition-colors hover:bg-page focus:outline-none focus-visible:ring-2 focus-visible:ring-link"
          >
            {t('staff.cartographer.routes.downloadCsv')}
          </a>
          <Button variant="secondary" onClick={() => setConfirmDelete(true)}>
            {t('staff.cartographer.routes.delete')}
          </Button>
        </div>
      </div>

      <JobProgress job={pdfJob} isStarting={createExport.isPending} />
      {pdfExportId && (
        <a
          href={`/api/v1/staff/cartographer/exports/${pdfExportId}/download`}
          className="inline-block text-sm font-semibold text-link hover:underline"
        >
          {t('staff.cartographer.exports.downloadReady', { filename: `route-${route.id}.pdf` })}
        </a>
      )}

      {actionError && (
        <p role="alert" className="text-sm text-starText">
          {actionError}
        </p>
      )}

      <Card className="space-y-4">
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-navy/60">
              {t('staff.cartographer.routes.totalDistance')}
            </dt>
            <dd className="font-semibold text-navy">
              {route.distance} {route.distance_unit}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-navy/60">
              {t('staff.cartographer.routes.col.rarity')}
            </dt>
            <dd className="font-semibold text-navy">
              {route.rarity_score !== null ? route.rarity_score : '—'}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-navy/60">
              {t('staff.cartographer.routes.legCount')}
            </dt>
            <dd className="font-semibold text-navy">{route.leg_count}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-navy/60">
              {t('staff.cartographer.routes.col.notes')}
            </dt>
            <dd className="text-sm">
              <InlineTextEditor
                value={route.notes}
                placeholder={t('staff.cartographer.routes.editNotes')}
                editLabel={t('staff.cartographer.routes.editNotes')}
                onSave={(next) => handlePatch({ notes: next })}
              />
            </dd>
          </div>
        </dl>

        <LegDistanceStrip route={route} />

        {route.legs.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-navy/80">
              {t('staff.cartographer.routes.legsHeading')}
            </h3>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-flag/40 text-sm">
                <thead>
                  <tr className="text-left text-xs font-semibold uppercase tracking-wide text-navy/70">
                    <th className="py-2 pr-4">#</th>
                    <th className="py-2 pr-4">{t('staff.cartographer.routes.col.from')}</th>
                    <th className="py-2 pr-4">{t('staff.cartographer.routes.col.to')}</th>
                    <th className="py-2">{t('staff.cartographer.routes.col.distance')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-flag/30">
                  {route.legs.map((leg, index) => (
                    <tr key={leg.id}>
                      <td className="py-2 pr-4 text-navy/70">{index + 1}</td>
                      <td className="py-2 pr-4 font-medium">
                        <Link
                          to={`/staff/cartographer/locations/${leg.start.id}`}
                          className="text-link hover:underline"
                        >
                          {leg.start.name}
                        </Link>
                      </td>
                      <td className="py-2 pr-4 font-medium">
                        <Link
                          to={`/staff/cartographer/locations/${leg.finish.id}`}
                          className="text-link hover:underline"
                        >
                          {leg.finish.name}
                        </Link>
                      </td>
                      <td className="py-2 text-navy/80">{leg.distance_display}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Card>

      <RouteMap mapImageUrl={route.map_image_url} routeName={displayName} />

      {stops.length > 0 && (
        <div className="space-y-4">
          <Card className="space-y-4">
            <h3 className="font-display text-lg font-semibold text-navy">
              {t('staff.cartographer.routes.stopPreview.heading')}
            </h3>
            <ol className="flex min-w-0 flex-wrap items-center gap-2">
              {stops.map((stop, index) => {
                const isSelected = activeStopIndex === index;
                return (
                  <li key={`${stop.id}-${index}`} className="flex min-w-0 items-center gap-2">
                    {index > 0 && (
                      <span aria-hidden="true" className="text-navy/40">
                        →
                      </span>
                    )}
                    <button
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() =>
                        setSelectedStopIndex((prev) => (prev === index ? null : index))
                      }
                      className={`flex min-h-11 min-w-0 items-center gap-2 rounded-md border px-3 py-2 text-left text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-link ${
                        isSelected
                          ? 'border-navy bg-navy text-page'
                          : 'border-flag bg-card text-navy hover:bg-page'
                      }`}
                    >
                      <span className="shrink-0 text-xs font-bold">{stopTag(index)}</span>
                      <span className="min-w-0 break-words font-medium">{stop.name}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
            {!selectedStop && (
              <p className="text-sm text-navy/70">
                {t('staff.cartographer.routes.stopPreview.prompt')}
              </p>
            )}
          </Card>
          {selectedStop && activeStopIndex !== null && (
            <LocationVisuals
              key={`${selectedStop.id}-${activeStopIndex}`}
              locationName={selectedStop.name}
              geocoded={Boolean(
                selectedStop.geocoded ?? (selectedStop.lat !== null && selectedStop.lng !== null),
              )}
              mapImageUrl={selectedStop.map_image_url}
              streetViewImageUrl={selectedStop.street_view_image_url}
              heading={`${stopTag(activeStopIndex)}: ${selectedStop.name}`}
              headerAction={
                <Link
                  to={`/staff/cartographer/locations/${selectedStop.id}`}
                  className="text-sm font-semibold text-link hover:underline"
                >
                  {t('staff.cartographer.routes.stopPreview.viewVenue')}
                </Link>
              }
            />
          )}
        </div>
      )}

      {confirmDelete && (
        <DialogSheet
          labelledBy={dialogTitleId}
          onClose={() => setConfirmDelete(false)}
          closeOnBackdrop
        >
          <div className="space-y-4 p-5">
            <h3 id={dialogTitleId} className="font-display text-lg font-semibold text-navy">
              {t('staff.cartographer.routes.deleteOneTitle')}
            </h3>
            <p className="text-sm text-navy/80">
              {t('staff.cartographer.routes.deleteOneBody', { name: displayName })}
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="secondary" onClick={() => setConfirmDelete(false)}>
                {t('staff.cartographer.routes.deleteCancel')}
              </Button>
              <Button
                variant="primary"
                loading={deleteRoute.isPending}
                onClick={() => void handleDelete()}
              >
                {t('staff.cartographer.routes.deleteConfirm')}
              </Button>
            </div>
          </div>
        </DialogSheet>
      )}
    </div>
  );
}
