import { lazy, Suspense, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Card } from '@/components/ui/card';
import { QueryError } from '@/components/ui/query-state';
import { t } from '@/locales/en';
import type { PacePeriod, RaceProgress } from '../api/types';
import { useRaceProgress } from '../api/use-race-progress';
import type { PeriodOption } from '../pace';
import { CHART_HEIGHT_CLASS, chartKindNote, defaultPeriod, paceRows, paceSummary, periodsFor } from '../pace';
import { Sparkline } from './sparkline';

// visx stays out of the entry chunk: the router imports this file eagerly, the chart only on demand.
const RegistrationPaceChart = lazy(() => import('./registration-pace-chart'));

const MEASURES = [
  { key: 'created', label: () => t('staff.race.pace.created'), swatch: 'bg-chartCreated', text: 'text-chartCreated' },
  {
    key: 'finalized',
    label: () => t('staff.race.pace.finalized'),
    swatch: 'bg-chartFinalized',
    text: 'text-chartFinalized',
  },
] as const;
type Measure = (typeof MEASURES)[number]['key'];

const SELECTED = 'bg-navy/5';

function Total({ measure, progress }: { measure: Measure; progress: RaceProgress }) {
  const value = progress.totals[measure];
  return (
    <>
      {value}
      {measure === 'finalized' && progress.max_teams !== null && (
        <small className="ml-1 text-xs font-normal text-navy/70 max-sm:ml-0 max-sm:block">
          {t('staff.race.pace.of', { max: progress.max_teams })}
        </small>
      )}
    </>
  );
}

function PeriodToggle({
  period,
  periods,
  onChange,
}: {
  period: PacePeriod;
  periods: PeriodOption[];
  onChange: (p: PacePeriod) => void;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKeyDown = (e: KeyboardEvent, index: number) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (index + step + periods.length) % periods.length;
    refs.current[next]?.focus();
    onChange(periods[next].id);
  };
  return (
    <div
      role="radiogroup"
      aria-label={t('staff.race.pace.period')}
      className="grid w-full grid-cols-2 overflow-hidden rounded-md border border-flag sm:inline-grid sm:w-auto sm:grid-cols-4"
    >
      {periods.map((p, i) => {
        const checked = p.id === period;
        return (
          <button
            key={p.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            onClick={() => onChange(p.id)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={`border-flag px-2.5 py-1 text-xs font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-link ${
              i === 0 ? '' : i === 2 ? 'max-sm:border-l-0 sm:border-l' : 'border-l'
            } ${i >= 2 ? 'max-sm:border-t' : ''} ${checked ? 'bg-navy text-page' : 'text-navy hover:bg-navy/5'}`}
          >
            {p.label}
          </button>
        );
      })}
    </div>
  );
}

function Counts({ progress, period, periods }: { progress: RaceProgress; period: PacePeriod; periods: PeriodOption[] }) {
  const spark = (m: Measure) => progress.series.since_opening.map((p) => p[m]);
  const cell = (id: PacePeriod) => (period === id ? SELECTED : '');
  const columns = periods.map((p) => ({ ...p, header: p.id === 'since_opening' ? t('staff.race.pace.total') : p.label }));
  return (
    <>
      <table className="hidden w-full border-collapse text-sm tabular-nums sm:table">
        <thead>
          <tr>
            <th scope="col" className="px-2 py-0.5 text-left">
              <span className="sr-only">{t('staff.race.pace.measure')}</span>
            </th>
            <th scope="col" className="w-[84px]">
              <span className="sr-only">{t('staff.race.pace.trend')}</span>
            </th>
            {columns.map((c) => (
              <th
                key={c.id}
                scope="col"
                className={`px-2 py-0.5 text-right text-xs font-semibold ${period === c.id ? `text-navy ${SELECTED}` : 'text-navy/70'}`}
              >
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {MEASURES.map((m) => (
            <tr key={m.key} className="border-t border-navy/10 first:border-t-0">
              <th scope="row" className="whitespace-nowrap px-2 py-0.5 text-left font-semibold">
                <span className={`mr-2 inline-block h-2.5 w-2.5 rounded-[3px] ${m.swatch}`} aria-hidden="true" />
                {m.label()}
              </th>
              <td className="py-0.5 pl-0">
                <Sparkline values={spark(m.key)} className={m.text} />
              </td>
              {periods.map((p) => (
                <td key={p.id} className={`px-2 py-0.5 text-right text-[15px] font-bold ${cell(p.id)}`}>
                  {p.id === 'since_opening' ? <Total measure={m.key} progress={progress} /> : progress.recent[p.id][m.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="grid gap-1.5 sm:hidden">
        {MEASURES.map((m) => (
          <div key={m.key} className="border-t border-navy/10 pt-1.5 first:border-t-0 first:pt-0">
            <div className="flex items-center justify-between text-sm font-semibold">
              <span>
                <span className={`mr-2 inline-block h-2.5 w-2.5 rounded-[3px] ${m.swatch}`} aria-hidden="true" />
                {m.label()}
              </span>
              <Sparkline values={spark(m.key)} className={m.text} />
            </div>
            <dl className="mt-1 grid grid-cols-4 gap-1 tabular-nums">
              {periods.map((p) => (
                <div key={p.id} className={`min-w-0 rounded px-1 ${cell(p.id)}`}>
                  <dt className="text-xs text-navy/70">{p.short}</dt>
                  <dd className="text-[15px] font-bold">
                    {p.id === 'since_opening' ? <Total measure={m.key} progress={progress} /> : progress.recent[p.id][m.key]}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
    </>
  );
}

function PaceTable({ progress, period, periods }: { progress: RaceProgress; period: PacePeriod; periods: PeriodOption[] }) {
  const label = periods.find((p) => p.id === period)?.label ?? '';
  return (
    <div className="mt-2 max-h-72 overflow-auto">
      <table aria-label={label} className="w-full border-collapse text-xs tabular-nums">
        <thead>
          <tr className="text-navy/70">
            <th scope="col" className="py-0.5 pr-2 text-left font-semibold">
              {t('staff.race.pace.when')}
            </th>
            <th scope="col" className="px-2 py-0.5 text-right font-semibold">
              {t('staff.race.pace.created')}
            </th>
            <th scope="col" className="py-0.5 pl-2 text-right font-semibold">
              {t('staff.race.pace.finalized')}
            </th>
          </tr>
        </thead>
        <tbody>
          {paceRows(progress, period).map((r) => (
            <tr key={r.key} className="border-t border-navy/10">
              <th scope="row" className="py-0.5 pr-2 text-left font-normal">
                {r.detail}
              </th>
              <td className="px-2 py-0.5 text-right">{r.created}</td>
              <td className="py-0.5 pl-2 text-right">{r.finalized}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Body({ progress, headingId }: { progress: RaceProgress; headingId: string }) {
  // Until someone picks a period the card follows the default, so a refetch that finds registration
  // has closed moves it to the full run; a period someone picked stays.
  const [picked, setPicked] = useState<PacePeriod | null>(null);
  const period = picked ?? defaultPeriod(progress);
  const periods = periodsFor(progress.closed);
  const [showTable, setShowTable] = useState(false);
  const tableId = useId();
  const summary = paceSummary(progress, period);
  const empty = progress.totals.created === 0;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <PaceHeading id={headingId} />
        <PeriodToggle period={period} periods={periods} onChange={setPicked} />
      </div>
      <Counts progress={progress} period={period} periods={periods} />
      {empty ? (
        <p className="py-4 text-center text-sm text-navy/70">{t('staff.race.pace.empty')}</p>
      ) : (
        <div>
          <Suspense fallback={<div className={`${CHART_HEIGHT_CLASS} w-full`} />}>
            <RegistrationPaceChart progress={progress} period={period} />
          </Suspense>
          <p className="text-xs text-navy/70">
            <span className="block">{chartKindNote(period)}</span>
            {summary}{' '}
            <button
              type="button"
              aria-expanded={showTable}
              aria-controls={tableId}
              onClick={() => setShowTable((v) => !v)}
              className="font-semibold text-link hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-link"
            >
              {showTable ? t('staff.race.pace.hideTable') : t('staff.race.pace.showTable')}
            </button>
          </p>
          <div id={tableId}>{showTable && <PaceTable progress={progress} period={period} periods={periods} />}</div>
        </div>
      )}
    </>
  );
}

function PaceHeading({ id }: { id: string }) {
  return (
    <h2 id={id} className="font-display text-lg font-semibold">
      {t('staff.race.pace.title')}
    </h2>
  );
}

/** The pace card of the staff race overview; it loads on its own so the rest of the page never waits on it. */
export function RegistrationPace({ raceId }: { raceId: string }) {
  const id = useId();
  const { data, isError, refetch } = useRaceProgress(raceId);
  return (
    <Card role="region" aria-labelledby={id} className="min-w-0 space-y-1.5 px-3 py-3 sm:px-4 md:col-span-2">
      {data ? (
        <Body progress={data} headingId={id} />
      ) : (
        <>
          <PaceHeading id={id} />
          {isError ? <QueryError onRetry={() => void refetch()} /> : <div aria-hidden="true" className="h-[250px]" />}
        </>
      )}
    </Card>
  );
}
