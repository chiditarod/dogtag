import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { FilterChips } from '@/components/list/filter-chips';
import { ListCell, ListRow, ListTable } from '@/components/list/list-table';
import { useUrlFilters } from '@/components/list/use-url-filters';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ButtonLink } from '@/components/ui/button-link';
import { Card } from '@/components/ui/card';
import { QueryError, QueryLoading } from '@/components/ui/query-state';
import { t } from '@/locales/en';
import { useLocations, useStartGeocode } from '../api/cartographer-api';
import { useJobRunner } from '../hooks/use-job-runner';
import { CartographerListFilters, FilterSelect } from './cartographer-list-filters';
import { JobProgress } from './job-progress';

export type GeoStatus = '' | 'geocoded' | 'missing';

export function parseGeoStatus(value: string | null): GeoStatus {
  return value === 'geocoded' || value === 'missing' ? value : '';
}

const STATUS_LABELS: Record<Exclude<GeoStatus, ''>, Parameters<typeof t>[0]> = {
  geocoded: 'staff.cartographer.locations.filter.geocoded',
  missing: 'staff.cartographer.locations.filter.missing',
};

export function LocationsPage() {
  const locationsQuery = useLocations();
  const startGeocode = useStartGeocode();
  const { job, jobRunning, notice, error, runJob } = useJobRunner({
    routePlanId: null,
    jobTypes: ['geocode_locations'],
  });
  const { params, setParams, clearParams } = useUrlFilters();
  const q = params.get('q') ?? '';
  const status = parseGeoStatus(params.get('status'));

  const locations = useMemo(() => locationsQuery.data?.locations ?? [], [locationsQuery.data]);
  const missingCount = useMemo(
    () => locations.filter((location) => !location.geocoded).length,
    [locations],
  );

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    return locations.filter((location) => {
      if (status === 'geocoded' && !location.geocoded) return false;
      if (status === 'missing' && location.geocoded) return false;
      if (!query) return true;
      return (
        location.name.toLowerCase().includes(query) ||
        location.full_address.toLowerCase().includes(query)
      );
    });
  }, [locations, q, status]);

  if (locationsQuery.isLoading) return <QueryLoading />;
  if (locationsQuery.isError) return <QueryError onRetry={() => void locationsQuery.refetch()} />;

  const chips = [
    ...(q ? [{ key: 'q', label: t('staff.cartographer.list.searchChip', { q }) }] : []),
    ...(status ? [{ key: 'status', label: t(STATUS_LABELS[status]) }] : []),
  ];
  const countMessage = t(`staff.cartographer.locations.count_${filtered.length === 1 ? 'one' : 'other'}`, {
    n: filtered.length,
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-xl font-semibold text-navy">
          {t('staff.cartographer.locations.heading')}
        </h2>
        <div className="flex flex-wrap gap-2">
          {missingCount > 0 && (
            <Button
              variant="secondary"
              loading={startGeocode.isPending}
              disabled={jobRunning}
              onClick={() => void runJob(() => startGeocode.mutateAsync(undefined))}
            >
              {t('staff.cartographer.locations.geocodeMissing')}
            </Button>
          )}
          <ButtonLink to="/staff/cartographer/locations/new" variant="primary">
            {t('staff.cartographer.locations.add')}
          </ButtonLink>
        </div>
      </div>

      {notice && <p className="text-sm text-navy/80">{notice}</p>}
      {error && (
        <p role="alert" className="text-sm text-starText">
          {error}
        </p>
      )}
      <JobProgress job={job} isStarting={startGeocode.isPending} />

      <Card className="min-w-0 space-y-4">
        <CartographerListFilters
          q={q}
          onSearch={(next) => setParams({ q: next })}
          searchLabel={t('staff.cartographer.locations.searchLabel')}
          searchPlaceholder={t('staff.cartographer.locations.searchPlaceholder')}
          sheetTitle={t('staff.cartographer.locations.filtersTitle')}
          activeCount={status ? 1 : 0}
          countMessage={locations.length === 0 ? undefined : countMessage}
          onClearAll={() => clearParams()}
        >
          {(idPrefix) => (
            <FilterSelect
              id={`${idPrefix}-location-status`}
              label={t('staff.cartographer.locations.filter.status')}
              value={status}
              onChange={(value) => setParams({ status: value })}
              options={[
                { value: '', label: t('staff.cartographer.locations.filter.all') },
                { value: 'geocoded', label: t(STATUS_LABELS.geocoded) },
                { value: 'missing', label: t(STATUS_LABELS.missing) },
              ]}
            />
          )}
        </CartographerListFilters>

        <FilterChips
          chips={chips}
          onRemove={(key) => setParams({ [key]: undefined })}
          onClearAll={() => clearParams()}
          label={t('staff.cartographer.list.activeFilters')}
          removeLabel={(label) => t('staff.cartographer.list.removeFilter', { label })}
          clearAllLabel={t('staff.cartographer.list.clearAll')}
        />

        {locations.length === 0 ? (
          <p className="text-sm text-navy/70">{t('staff.cartographer.locations.empty')}</p>
        ) : filtered.length === 0 ? (
          <p className="text-sm text-navy/70">{t('staff.cartographer.locations.noMatches')}</p>
        ) : (
          <ListTable
            label={t('staff.cartographer.locations.list')}
            columns={[
              { key: 'name', label: t('staff.cartographer.locations.col.name') },
              { key: 'address', label: t('staff.cartographer.locations.col.address') },
              { key: 'geocoded', label: t('staff.cartographer.locations.col.geocoded') },
              { key: 'actions', label: t('staff.cartographer.locations.col.actions') },
            ]}
          >
            {filtered.map((location) => (
              <ListRow key={location.id} data-location-id={location.id}>
                <ListCell className="font-semibold text-navy [overflow-wrap:anywhere]">{location.name}</ListCell>
                <ListCell className="text-sm text-navy/80 [overflow-wrap:anywhere]">
                  {location.full_address || '—'}
                </ListCell>
                <ListCell label={t('staff.cartographer.locations.col.geocoded')}>
                  <Badge tone={location.geocoded ? 'success' : 'warning'}>
                    {location.geocoded
                      ? t('staff.cartographer.locations.yes')
                      : t('staff.cartographer.locations.no')}
                  </Badge>
                </ListCell>
                <ListCell>
                  <Link
                    to={`/staff/cartographer/locations/${location.id}`}
                    className="inline-block py-1 text-sm font-semibold text-link hover:underline"
                    aria-label={`${t('staff.cartographer.locations.view')} ${location.name}`}
                  >
                    {t('staff.cartographer.locations.view')}
                  </Link>
                </ListCell>
              </ListRow>
            ))}
          </ListTable>
        )}
      </Card>
    </div>
  );
}
