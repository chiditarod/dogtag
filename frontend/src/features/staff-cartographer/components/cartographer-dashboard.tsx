import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { QueryError, QueryLoading } from '@/components/ui/query-state';
import { GuidedTour } from '@/features/tour/components/guided-tour';
import { t } from '@/locales/en';
import {
  useCachedMe,
  useCartographerRaces,
  useCartographerStats,
  useStartGeocode,
} from '../api/cartographer-api';
import { useJobRunner } from '../hooks/use-job-runner';
import type { CartographerRace } from '../types';
import { cartographerTourStops, cartographerTourStorage } from '../utils/cartographer-tour';
import {
  activePlanNumbers,
  locationsPath,
  newPlanPath,
  nextStep,
  planPath,
  planRoutesPath,
  plansPath,
  primaryRace,
  racePlansPath,
  teamBoardPath,
  type NextStepKind,
} from '../utils/cartographer-workflow';
import { CartographerWorkflowBar } from './cartographer-workflow-bar';
import { JobProgress } from './job-progress';

const ctaClasses =
  'inline-flex min-h-11 items-center justify-center rounded-md bg-star px-5 py-2 text-sm font-semibold text-white hover:bg-starHover focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8eb6ff] disabled:cursor-not-allowed disabled:opacity-60';

const statCardClasses =
  'block min-w-0 rounded-lg border border-flag bg-card p-4 shadow-sm hover:border-link focus:outline-none focus-visible:ring-2 focus-visible:ring-link';

const linkClasses = 'font-semibold text-link hover:underline';

interface CartographerDashboardProps {
  /** Set by the Cartographer header's Take the tour button. */
  replayRequested?: boolean;
  /** Called when the tour ends, so the header can clear its request. */
  onTourClose?: () => void;
  /** Gets focus back when the tour ends. */
  replayButtonRef?: RefObject<HTMLButtonElement | null>;
}

export function CartographerDashboard({
  replayRequested = false,
  onTourClose,
  replayButtonRef,
}: CartographerDashboardProps = {}) {
  const statsQuery = useCartographerStats();
  const racesQuery = useCartographerRaces();
  const { data: me } = useCachedMe();
  const startGeocode = useStartGeocode();
  const { job, jobRunning, notice: opNotice, error: opError, runJob } = useJobRunner({
    routePlanId: null,
    jobTypes: ['geocode_locations'],
  });

  const stops = useMemo(() => cartographerTourStops(), []);
  const loaded = statsQuery.data !== undefined && racesQuery.data !== undefined;
  // Checked once per mount, once the data (and so every tour target) is on the page.
  const [autoTour, setAutoTour] = useState({ checked: false, open: false });
  if (loaded && me && !autoTour.checked) {
    setAutoTour({ checked: true, open: cartographerTourStorage.shouldAutoStart(me.id) });
  }
  const tourOpen = loaded && (autoTour.open || replayRequested);

  // The tour restores focus to what had it before it opened as it unmounts;
  // this runs after that and hands focus to the header's Take the tour button.
  const focusReplayOnClose = useRef(false);
  useEffect(() => {
    if (!tourOpen && focusReplayOnClose.current) {
      focusReplayOnClose.current = false;
      replayButtonRef?.current?.focus({ preventScroll: true });
    }
  }, [tourOpen, replayButtonRef]);

  function endTour() {
    if (me) cartographerTourStorage.markSeen(me.id);
    focusReplayOnClose.current = true;
    setAutoTour((prev) => ({ ...prev, open: false }));
    onTourClose?.();
  }

  if (statsQuery.isLoading || racesQuery.isLoading) return <QueryLoading />;
  if (statsQuery.isError || racesQuery.isError) {
    return (
      <QueryError
        onRetry={() => {
          void statsQuery.refetch();
          void racesQuery.refetch();
        }}
      />
    );
  }

  const stats = statsQuery.data;
  const races = racesQuery.data?.races ?? [];
  const race = primaryRace(races);
  const step = nextStep(stats, race);
  const numbers = activePlanNumbers(stats, race);
  const planId = race?.active_route_plan_id ?? null;
  const ungeocoded = stats?.ungeocoded_locations ?? 0;
  const geocodeBusy = jobRunning || startGeocode.isPending;
  const startGeocodeJob = () => void runJob(() => startGeocode.mutateAsync(undefined));
  const showGeocodeBanner =
    ungeocoded > 0 || jobRunning || Boolean(job) || startGeocode.isPending || !!opError || !!opNotice;

  return (
    <div className="space-y-6">
      <CartographerWorkflowBar stats={stats} race={race} userId={me?.id} />

      <NextStepCard
        kind={step.kind}
        to={step.to}
        vars={step.vars}
        geocodeBusy={geocodeBusy}
        onGeocode={startGeocodeJob}
      />

      {showGeocodeBanner && (
        <div className="space-y-3 rounded-md border border-amber-400/70 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-600/70 dark:bg-amber-950/40 dark:text-amber-200">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="min-w-0 font-semibold [overflow-wrap:anywhere]">
              {ungeocoded > 0
                ? t('staff.cartographer.geocodeBanner', { count: ungeocoded })
                : geocodeBusy
                  ? t('staff.cartographer.geocodeBanner.running')
                  : t('staff.cartographer.geocodeBanner.done')}
            </p>
            {ungeocoded > 0 && (
              <button
                type="button"
                onClick={startGeocodeJob}
                disabled={geocodeBusy}
                className="inline-flex min-h-11 items-center justify-center rounded-md border border-amber-500 px-4 py-2 font-semibold hover:bg-amber-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-link disabled:cursor-not-allowed disabled:opacity-60 dark:hover:bg-amber-900/40"
              >
                {t('staff.cartographer.geocodeBanner.action')}
              </button>
            )}
          </div>
          {opNotice && <p>{opNotice}</p>}
          {opError && (
            <p role="alert" className="text-starText">
              {opError}
            </p>
          )}
          <JobProgress job={job} isStarting={startGeocode.isPending} />
        </div>
      )}

      <nav
        aria-label={t('staff.cartographer.strip.label')}
        data-tour="cartographer-stats"
        className="grid grid-cols-1 gap-3 sm:grid-cols-3"
      >
        <Link to={locationsPath} className={statCardClasses}>
          <span className="block text-xs font-semibold uppercase tracking-wide text-navy/70">
            {t('staff.cartographer.strip.venues')}
          </span>
          <span className="mt-1 block font-display text-2xl font-bold text-navy">{stats?.locations ?? 0}</span>
          <span className="block text-xs text-navy/70">{t('staff.cartographer.strip.venuesHint')}</span>
        </Link>
        <Link to={planId ? planRoutesPath(planId) : plansPath} className={statCardClasses}>
          <span className="block text-xs font-semibold uppercase tracking-wide text-navy/70">
            {t('staff.cartographer.strip.routes')}
          </span>
          <span className="mt-1 block font-display text-2xl font-bold text-navy">{numbers.selected}</span>
          <span className="block text-xs text-navy/70">
            {t('staff.cartographer.strip.routesHint', {
              selected: numbers.selected,
              complete: numbers.complete,
            })}
          </span>
        </Link>
        <Link to={planId ? teamBoardPath(planId) : plansPath} className={statCardClasses}>
          <span className="block text-xs font-semibold uppercase tracking-wide text-navy/70">
            {t('staff.cartographer.strip.teams')}
          </span>
          <span className="mt-1 block font-display text-2xl font-bold text-navy">{numbers.assigned}</span>
          <span className="block text-xs text-navy/70">
            {t('staff.cartographer.strip.teamsHint', {
              assigned: numbers.assigned,
              finalized: numbers.finalized,
            })}
          </span>
        </Link>
      </nav>

      <Card className="space-y-3" data-tour="cartographer-races">
        <h2 className="font-display text-lg font-semibold text-navy">{t('staff.cartographer.races.heading')}</h2>
        {races.length === 0 ? (
          <p className="text-sm text-navy/70">{t('staff.cartographer.races.empty')}</p>
        ) : (
          <ul className="divide-y divide-flag/40">
            {races.map((item) => (
              <RaceRow key={item.id} race={item} />
            ))}
          </ul>
        )}
      </Card>

      {tourOpen && <GuidedTour stops={stops} onEnd={endTour} />}
    </div>
  );
}

function NextStepCard({
  kind,
  to,
  vars,
  geocodeBusy,
  onGeocode,
}: {
  kind: NextStepKind;
  to?: string;
  vars: Record<string, string | number>;
  geocodeBusy: boolean;
  onGeocode: () => void;
}) {
  const cta = t(`staff.cartographer.next.${kind}.cta`);
  return (
    <section
      data-tour="cartographer-next-step"
      data-step={kind}
      aria-labelledby="cartographer-next-step-heading"
      className="space-y-3 rounded-2xl bg-[#12202f] px-5 py-6 text-[#e7eef5] dark:ring-1 dark:ring-flag sm:px-8"
    >
      <p className="text-xs font-semibold uppercase tracking-wide text-[#c9d6e3]">
        {t('staff.cartographer.next.label')}
      </p>
      <h2
        id="cartographer-next-step-heading"
        className="font-display text-2xl font-bold leading-tight text-white [overflow-wrap:anywhere] sm:text-3xl"
      >
        {t(`staff.cartographer.next.${kind}.title`, vars)}
      </h2>
      <p className="text-sm text-[#c9d6e3] [overflow-wrap:anywhere]">
        {t(`staff.cartographer.next.${kind}.body`, vars)}
      </p>
      {kind === 'geocode' || !to ? (
        <button type="button" className={ctaClasses} onClick={onGeocode} disabled={geocodeBusy}>
          {cta}
        </button>
      ) : (
        <Link to={to} className={ctaClasses}>
          {cta}
        </Link>
      )}
    </section>
  );
}

function RaceRow({ race }: { race: CartographerRace }) {
  const planId = race.active_route_plan_id;
  return (
    <li className="flex flex-wrap items-start justify-between gap-2 py-3">
      <div className="min-w-0 space-y-1">
        <p className="font-semibold text-navy [overflow-wrap:anywhere]">{race.name}</p>
        <p className="text-xs text-navy/70">
          {race.race_datetime ? race.race_datetime.slice(0, 10) : t('staff.cartographer.races.noDate')}
          {' · '}
          {race.max_teams ?? t('staff.cartographer.races.noLimit')}
        </p>
        {planId ? (
          <Badge tone="success" className="max-w-full [overflow-wrap:anywhere]">
            {t('staff.cartographer.races.activeBadge', { name: race.active_plan_name ?? race.name })}
          </Badge>
        ) : (
          <Badge>{t('staff.cartographer.races.noActivePlan')}</Badge>
        )}
      </div>
      <div className="min-w-0 text-right text-sm text-navy/80">
        <p>
          {t('staff.cartographer.races.teams', {
            finalized: race.finalized_team_count,
            total: race.team_count,
          })}
        </p>
        <p className="text-xs text-navy/70">
          {t('staff.cartographer.races.plans', { count: race.route_plan_count })}
        </p>
        <div className="mt-1 flex flex-wrap justify-end gap-x-3 gap-y-1 text-xs">
          {planId && (
            <>
              <Link to={planPath(planId)} className={linkClasses}>
                {t('staff.cartographer.races.activePlan')}
              </Link>
              <Link to={teamBoardPath(planId)} className={linkClasses}>
                {t('staff.cartographer.races.teamBoard')}
              </Link>
            </>
          )}
          {race.route_plan_count > 0 ? (
            <Link to={racePlansPath(race.id)} className={linkClasses}>
              {t('staff.cartographer.races.allPlans')}
            </Link>
          ) : (
            <Link to={newPlanPath(race.id)} className={linkClasses}>
              {t('staff.cartographer.races.newPlan')}
            </Link>
          )}
        </div>
      </div>
    </li>
  );
}
