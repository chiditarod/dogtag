import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ButtonLink } from '@/components/ui/button-link';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/field';
import { QueryError, QueryLoading } from '@/components/ui/query-state';
import { ApiError } from '@/lib/api-client';
import { t } from '@/locales/en';
import {
  isJobActive,
  useCartographerJob,
  useLocations,
  useStartGeocode,
} from '../api/cartographer-api';
import { JobProgress } from './job-progress';

type GeoFilter = 'all' | 'geocoded' | 'missing';

export function LocationsPage() {
  const locationsQuery = useLocations();
  const startGeocode = useStartGeocode();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<GeoFilter>('all');
  const [activeJobId, setActiveJobId] = useState<number | null>(null);
  const [opNotice, setOpNotice] = useState<string | null>(null);
  const [opError, setOpError] = useState<string | null>(null);

  const jobQuery = useCartographerJob(activeJobId);
  const jobRunning = jobQuery.data ? isJobActive(jobQuery.data.status) : false;

  const locations = useMemo(() => locationsQuery.data?.locations ?? [], [locationsQuery.data]);
  const missingCount = useMemo(
    () => locations.filter((location) => !location.geocoded).length,
    [locations],
  );

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return locations.filter((location) => {
      if (filter === 'geocoded' && !location.geocoded) return false;
      if (filter === 'missing' && location.geocoded) return false;
      if (!query) return true;
      return (
        location.name.toLowerCase().includes(query) ||
        location.full_address.toLowerCase().includes(query)
      );
    });
  }, [locations, search, filter]);

  const handleGeocodeMissing = async () => {
    setOpError(null);
    setOpNotice(null);
    try {
      const job = await startGeocode.mutateAsync(undefined);
      setActiveJobId(job.id);
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        const conflictId = error.body.active_job_id;
        if (typeof conflictId === 'number') setActiveJobId(conflictId);
        setOpNotice(t('staff.cartographer.ops.conflict'));
      } else if (error instanceof ApiError) {
        setOpError(error.message);
      } else {
        setOpError(t('staff.cartographer.ops.error'));
      }
    }
  };

  if (locationsQuery.isLoading) return <QueryLoading />;
  if (locationsQuery.isError) return <QueryError onRetry={() => void locationsQuery.refetch()} />;

  const filterButtons: { id: GeoFilter; label: string }[] = [
    { id: 'all', label: t('staff.cartographer.locations.filter.all') },
    { id: 'geocoded', label: t('staff.cartographer.locations.filter.geocoded') },
    { id: 'missing', label: t('staff.cartographer.locations.filter.missing') },
  ];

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
              onClick={() => void handleGeocodeMissing()}
            >
              {t('staff.cartographer.locations.geocodeMissing')}
            </Button>
          )}
          <ButtonLink to="/staff/cartographer/locations/new" variant="primary">
            {t('staff.cartographer.locations.add')}
          </ButtonLink>
        </div>
      </div>

      {opNotice && <p className="text-sm text-navy/80">{opNotice}</p>}
      {opError && (
        <p role="alert" className="text-sm text-starText">
          {opError}
        </p>
      )}
      <JobProgress job={jobQuery.data} isStarting={startGeocode.isPending} />

      <Card className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1 basis-48">
            <Input
              aria-label={t('staff.cartographer.locations.searchLabel')}
              type="search"
              value={search}
              placeholder={t('staff.cartographer.locations.searchPlaceholder')}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <div className="flex flex-wrap gap-1">
            {filterButtons.map((item) => (
              <Button
                key={item.id}
                variant={filter === item.id ? 'primary' : 'secondary'}
                className="min-h-9 px-3 py-1 text-xs"
                onClick={() => setFilter(item.id)}
              >
                {item.label}
              </Button>
            ))}
          </div>
        </div>

        {locations.length === 0 ? (
          <p className="text-sm text-navy/70">{t('staff.cartographer.locations.empty')}</p>
        ) : filtered.length === 0 ? (
          <p className="text-sm text-navy/70">{t('staff.cartographer.locations.noMatches')}</p>
        ) : (
          <>
            <ul className="divide-y divide-flag/40 sm:hidden">
              {filtered.map((location) => (
                <li key={location.id} className="space-y-2 py-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="break-words font-semibold text-navy">{location.name}</p>
                      <p className="break-words text-xs text-navy/70">{location.full_address}</p>
                    </div>
                    <Badge tone={location.geocoded ? 'success' : 'warning'}>
                      {location.geocoded
                        ? t('staff.cartographer.locations.yes')
                        : t('staff.cartographer.locations.no')}
                    </Badge>
                  </div>
                  <Link
                    to={`/staff/cartographer/locations/${location.id}`}
                    className="inline-block text-sm font-semibold text-link hover:underline"
                  >
                    {t('staff.cartographer.locations.view')}
                  </Link>
                </li>
              ))}
            </ul>

            <div className="hidden overflow-x-auto sm:block">
              <table className="min-w-full divide-y divide-flag/40 text-sm">
                <thead>
                  <tr className="text-left text-xs font-semibold uppercase tracking-wide text-navy/70">
                    <th className="py-2 pr-4">{t('staff.cartographer.locations.col.name')}</th>
                    <th className="py-2 pr-4">{t('staff.cartographer.locations.col.address')}</th>
                    <th className="py-2 pr-4">{t('staff.cartographer.locations.col.geocoded')}</th>
                    <th className="py-2">{t('staff.cartographer.locations.col.actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-flag/30">
                  {filtered.map((location) => (
                    <tr key={location.id}>
                      <td className="py-3 pr-4 font-medium text-navy">{location.name}</td>
                      <td className="py-3 pr-4 text-navy/80">{location.full_address}</td>
                      <td className="py-3 pr-4">
                        <Badge tone={location.geocoded ? 'success' : 'warning'}>
                          {location.geocoded
                            ? t('staff.cartographer.locations.yes')
                            : t('staff.cartographer.locations.no')}
                        </Badge>
                      </td>
                      <td className="py-3">
                        <Link
                          to={`/staff/cartographer/locations/${location.id}`}
                          className="font-semibold text-link hover:underline"
                        >
                          {t('staff.cartographer.locations.view')}
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
