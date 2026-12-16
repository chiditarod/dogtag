import { DEFAULT_TIME_ZONE } from '@/lib/dates';
import { t } from '@/locales/en';
import type { PaceBucket, PaceCounts, PacePeriod, RaceProgress } from './api/types';

/** The chart's height by breakpoint; the loading placeholder and the chart share it so nothing jumps. */
export const CHART_HEIGHT_CLASS = 'h-[120px] sm:h-[130px]';
export const CHART_FALLBACK_HEIGHT = 130;

export interface PeriodOption {
  id: PacePeriod;
  label: string;
  short: string;
}

export const PERIODS: PeriodOption[] = [
  { id: 'hour', label: t('staff.race.pace.lastHour'), short: t('staff.race.pace.hourShort') },
  { id: 'day', label: t('staff.race.pace.lastDay'), short: t('staff.race.pace.dayShort') },
  { id: 'week', label: t('staff.race.pace.lastWeek'), short: t('staff.race.pace.weekShort') },
  { id: 'since_opening', label: t('staff.race.pace.sinceOpening'), short: t('staff.race.pace.total') },
];

/** The toggle's options: a closed race's last one spans opening to final edits, so it reads `Full run`. */
export function periodsFor(closed: boolean): PeriodOption[] {
  return closed
    ? PERIODS.map((p) => (p.id === 'since_opening' ? { ...p, label: t('staff.race.pace.fullRun') } : p))
    : PERIODS;
}

/** The card opens on the whole span once registration has closed (the recent windows are empty by then). */
export function defaultPeriod(progress: RaceProgress): PacePeriod {
  return progress.closed ? 'since_opening' : 'day';
}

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

/**
 * The axis label of a bucket. A week bucket is named for the day it ends on (the newest is `Today`),
 * since it spans the afternoon of one day to the same time the next.
 */
export function bucketLabel(
  bucket: PaceBucket,
  period: 'hour' | 'day' | 'week',
  timeZone: string,
  isLast = false,
): string {
  if (period === 'hour') return format({ hour: 'numeric', minute: '2-digit' }, timeZone, new Date(bucket.start));
  if (period === 'day') return format({ hour: 'numeric' }, timeZone, new Date(bucket.start)).toLowerCase();
  return isLast ? t('staff.race.pace.today') : format({ weekday: 'short' }, timeZone, new Date(bucket.end));
}

/** What a tooltip or table row says about a bucket: the exact time or range it covers. */
export function bucketDetail(bucket: PaceBucket, period: 'hour' | 'day' | 'week', timeZone: string): string {
  const start = new Date(bucket.start);
  const end = new Date(bucket.end);
  if (period === 'hour') return format({ hour: 'numeric', minute: '2-digit' }, timeZone, start);
  const clock = { hour: 'numeric', minute: '2-digit' } as const;
  if (period === 'day') return `${format(clock, timeZone, start)}\u2013${format(clock, timeZone, end)}`;
  const part = { weekday: 'short', hour: 'numeric' } as const;
  return `${format(part, timeZone, start).replace(',', '')}\u2013${format(part, timeZone, end).replace(',', '')}`;
}

/** `date` is a calendar day (`YYYY-MM-DD`); `isToday` is the race-zone day of `progress.now`. */
export function pointLabel(date: string, isToday: boolean): string {
  if (isToday) return t('staff.race.pace.today');
  return format({ month: 'short', day: 'numeric' }, 'UTC', new Date(`${date}T12:00:00Z`));
}

/** The calendar day (`YYYY-MM-DD`) of an instant in a zone. */
export function zoneDate(iso: string, timeZone: string): string {
  return format({ year: 'numeric', month: '2-digit', day: '2-digit' }, timeZone, new Date(iso)).replace(
    /(\d+)\/(\d+)\/(\d+)/,
    '$3-$1-$2',
  );
}

export function paceSummary(progress: RaceProgress, period: PacePeriod): string {
  if (period === 'since_opening') {
    const { created, finalized } = progress.totals;
    const days = progress.series.since_opening;
    const summary =
      progress.closed && days.length > 0
        ? t('staff.race.pace.summaryFullRun', {
            from: pointLabel(days[0].date, false),
            to: pointLabel(days[days.length - 1].date, false),
            created,
            finalized,
          })
        : t('staff.race.pace.summarySince', { created, finalized });
    return (
      summary +
      (progress.max_teams === null ? '' : t('staff.race.pace.summaryLimit', { max: progress.max_teams }))
    );
  }
  const label = PERIODS.find((p) => p.id === period)?.label ?? '';
  const { created, finalized } = progress.recent[period];
  return t('staff.race.pace.summaryWindow', { period: label, created, finalized });
}

/** What the chart draws for a period: bars count new teams per slot, a line is the running total. */
const BAR_SLOT = {
  hour: 'staff.race.pace.slotFiveMinutes',
  day: 'staff.race.pace.slotHour',
  week: 'staff.race.pace.slotDay',
} as const;

export function chartKindNote(period: PacePeriod): string {
  if (period === 'since_opening') return t('staff.race.pace.kindLine');
  return t('staff.race.pace.kindBars', { slot: t(BAR_SLOT[period]) });
}

export interface PaceRow extends PaceCounts {
  key: string;
  /** The short axis label. */
  label: string;
  /** The exact time, range or day, for the tooltip and the table. */
  detail: string;
}

/** The selected series as labelled rows, shared by the chart's tooltips and the table. */
export function paceRows(progress: RaceProgress, period: PacePeriod): PaceRow[] {
  if (period === 'since_opening') {
    const today = zoneDate(progress.now, progress.time_zone);
    return progress.series.since_opening.map((p) => ({
      key: p.date,
      label: pointLabel(p.date, p.date === today),
      detail: pointLabel(p.date, p.date === today),
      created: p.created,
      finalized: p.finalized,
    }));
  }
  const buckets = progress.series[period];
  return buckets.map((b, i) => ({
    key: b.start,
    label: bucketLabel(b, period, progress.time_zone, i === buckets.length - 1),
    detail: bucketDetail(b, period, progress.time_zone),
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
