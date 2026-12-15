import { DEFAULT_TIME_ZONE } from '@/lib/dates';
import { t } from '@/locales/en';
import type { PaceBucket, PaceCounts, PacePeriod, RaceProgress } from './api/types';

/** The chart's height by breakpoint; the loading placeholder and the chart share it so nothing jumps. */
export const CHART_HEIGHT_CLASS = 'h-[120px] sm:h-[130px]';
export const CHART_FALLBACK_HEIGHT = 130;

export const PERIODS: { id: PacePeriod; label: string; short: string }[] = [
  { id: 'hour', label: t('staff.race.pace.lastHour'), short: t('staff.race.pace.hourShort') },
  { id: 'day', label: t('staff.race.pace.lastDay'), short: t('staff.race.pace.dayShort') },
  { id: 'week', label: t('staff.race.pace.lastWeek'), short: t('staff.race.pace.weekShort') },
  { id: 'since_opening', label: t('staff.race.pace.sinceOpening'), short: t('staff.race.pace.total') },
];

const formatters = new Map<string, Intl.DateTimeFormat>();

function format(options: Intl.DateTimeFormatOptions, timeZone: string, date: Date): string {
  const key = `${timeZone}|${JSON.stringify(options)}`;
  let formatter = formatters.get(key);
  if (!formatter) {
    try {
      formatter = new Intl.DateTimeFormat('en-US', { ...options, timeZone });
    } catch {
      formatter = new Intl.DateTimeFormat('en-US', { ...options, timeZone: DEFAULT_TIME_ZONE });
    }
    formatters.set(key, formatter);
  }
  // Newer ICU puts a narrow no-break space before AM/PM.
  return formatter.format(date).replace(/[\u202f\u00a0]/g, ' ');
}

/** `isLast` marks the newest week bucket, which reads `Today`. */
export function bucketLabel(
  bucket: PaceBucket,
  period: 'hour' | 'day' | 'week',
  timeZone: string,
  isLast = false,
): string {
  const start = new Date(bucket.start);
  if (period === 'hour') return format({ hour: 'numeric', minute: '2-digit' }, timeZone, start);
  if (period === 'day') return format({ hour: 'numeric' }, timeZone, start).toLowerCase();
  return isLast ? t('staff.race.pace.today') : format({ weekday: 'short' }, timeZone, start);
}

/** `date` is a calendar day (`YYYY-MM-DD`); the last point of the series reads `Today`. */
export function pointLabel(date: string, isLast: boolean): string {
  if (isLast) return t('staff.race.pace.today');
  return format({ month: 'short', day: 'numeric' }, 'UTC', new Date(`${date}T12:00:00Z`));
}

export function paceSummary(progress: RaceProgress, period: PacePeriod): string {
  if (period === 'since_opening') {
    const { created, finalized } = progress.totals;
    return (
      t('staff.race.pace.summarySince', { created, finalized }) +
      (progress.max_teams === null ? '' : t('staff.race.pace.summaryLimit', { max: progress.max_teams }))
    );
  }
  const label = PERIODS.find((p) => p.id === period)?.label ?? '';
  const { created, finalized } = progress.recent[period];
  return t('staff.race.pace.summaryWindow', { period: label, created, finalized });
}

export interface PaceRow extends PaceCounts {
  key: string;
  label: string;
}

/** The selected series as labelled rows, shared by the chart's tooltips and the table. */
export function paceRows(progress: RaceProgress, period: PacePeriod): PaceRow[] {
  if (period === 'since_opening') {
    const points = progress.series.since_opening;
    return points.map((p, i) => ({
      key: p.date,
      label: pointLabel(p.date, i === points.length - 1),
      created: p.created,
      finalized: p.finalized,
    }));
  }
  const buckets = progress.series[period];
  return buckets.map((b, i) => ({
    key: b.start,
    label: bucketLabel(b, period, progress.time_zone, i === buckets.length - 1),
    created: b.created,
    finalized: b.finalized,
  }));
}

/** A y-axis maximum of at least 4 whose half is a whole number. */
export function niceMax(value: number): number {
  if (value <= 4) return 4;
  const power = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 2, 4, 6, 8, 10]) if (step * power >= value) return step * power;
  return 10 * power;
}
