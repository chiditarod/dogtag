import { useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { Group } from '@visx/group';
import { scaleBand, scaleLinear } from '@visx/scale';
import { BarRounded, LinePath } from '@visx/shape';
import { t } from '@/locales/en';
import type { PacePeriod, RaceProgress } from '../api/types';
import { CHART_FALLBACK_HEIGHT, CHART_HEIGHT_CLASS, niceMax, paceRows, paceSummary } from '../pace';

const SM = 640;
const FALLBACK_WIDTH = 600;
const GAP = 2;
const MAX_BAR = 16;
const MARGIN = { top: 10, bottom: 22 };
/** Rough 11px label widths, to keep the close-day label off the team limit label. */
const CHAR_WIDTH = 6.5;
const LABEL_HEIGHT = 16;
const CLOSE_LABEL_Y = 9;

/**
 * Where the close-day label's baseline goes: at the top, unless the team limit label is there too;
 * then just under the limit line.
 */
function closeLabelY(labelX: number, anchorEnd: boolean, limit: { y: number; width: number } | null): number {
  if (!limit) return CLOSE_LABEL_Y;
  const width = t('staff.race.pace.registrationClosed').length * CHAR_WIDTH;
  const [left, right] = anchorEnd ? [labelX - width, labelX] : [labelX, labelX + width];
  const overlapsX = left < 4 + limit.width && right > 4;
  const overlapsY = Math.abs(limit.y - 5 - CLOSE_LABEL_Y) < LABEL_HEIGHT;
  return overlapsX && overlapsY ? limit.y + LABEL_HEIGHT : CLOSE_LABEL_Y;
}

/** The box's size, tracked with a ResizeObserver; fixed sizes where there is none (tests). */
function useSize() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return { ref, width: size.width || FALLBACK_WIDTH, height: size.height || CHART_FALLBACK_HEIGHT };
}

function labelEvery(period: PacePeriod, narrow: boolean, count: number, innerWidth: number): number {
  if (period === 'day') return narrow ? 6 : 3;
  if (period === 'hour') return narrow ? 4 : 2;
  if (period === 'week') return 1;
  return Math.max(1, Math.ceil(count / Math.max(1, Math.floor(innerWidth / 52))));
}

export default function RegistrationPaceChart({ progress, period }: { progress: RaceProgress; period: PacePeriod }) {
  const { ref, width, height } = useSize();
  const [active, setActive] = useState<number | null>(null);
  const [byKeyboard, setByKeyboard] = useState(false);
  const [tipWidth, setTipWidth] = useState(0);
  const tipRef = useRef<HTMLDivElement>(null);
  const narrow = width < SM;
  const margin = { ...MARGIN, left: 30, right: narrow ? 8 : 14 };
  const iw = Math.max(1, width - margin.left - margin.right);
  const ih = height - margin.top - margin.bottom;

  const rows = paceRows(progress, period);
  const since = period === 'since_opening';
  const top = since
    ? niceMax(Math.max(progress.max_teams ?? 0, ...rows.map((r) => r.created)))
    : niceMax(Math.max(...rows.map((r) => Math.max(r.created, r.finalized))));
  const y = scaleLinear({ domain: [0, top], range: [ih, 0] });
  const ticks = [0, top / 2, top];
  const n = rows.length;
  const band = scaleBand<number>({ domain: rows.map((_, i) => i), range: [0, iw] });
  const bandWidth = band.bandwidth();
  const x = since ? (i: number) => (n > 1 ? (i * iw) / (n - 1) : iw / 2) : (i: number) => (band(i) ?? 0) + bandWidth / 2;
  // The last day of registration, once it has closed: after it only final edits and payments change.
  // An open race closing today has that day on the line too, but nothing has closed yet.
  const closeIndex = since && progress.closed ? rows.findIndex((r) => r.key === progress.closes_on) : -1;
  const limitLabel = progress.max_teams === null ? '' : t('staff.race.pace.teamLimit', { max: progress.max_teams });
  const closeAnchorEnd = closeIndex > n / 2;
  const closeX = x(closeIndex) + (closeAnchorEnd ? -4 : 4);
  const closeY = closeLabelY(
    closeX,
    closeAnchorEnd,
    progress.max_teams === null ? null : { y: y(progress.max_teams), width: limitLabel.length * CHAR_WIDTH },
  );
  const every = labelEvery(period, narrow, n, iw);
  const step = since ? iw / Math.max(1, n - 1) : bandWidth;
  const barWidth = Math.max(2, Math.min(MAX_BAR, (bandWidth - 4 - GAP) / 2));

  const tip = (i: number) => {
    const r = rows[i];
    return t('staff.race.pace.tip', { label: r.detail, created: r.created, finalized: r.finalized });
  };
  const activeX = active === null ? 0 : margin.left + x(active);
  useLayoutEffect(() => {
    if (active !== null && tipRef.current) setTipWidth(tipRef.current.offsetWidth);
  }, [active]);

  const move = (to: number | null) => setActive(to === null ? null : Math.min(n - 1, Math.max(0, to)));
  const onKeyDown = (e: KeyboardEvent) => {
    const now = active ?? n - 1;
    const next = { ArrowLeft: now - 1, ArrowRight: now + 1, Home: 0, End: n - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    setByKeyboard(true);
    move(next);
  };
  const onMouseMove = (e: MouseEvent<SVGSVGElement>) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left - margin.left;
    setByKeyboard(false);
    if (px < 0 || px > iw) return setActive(null);
    move(since ? Math.round(px / step) : Math.floor(px / step));
  };

  // The chart is a single tab stop that reads its buckets with the arrow keys (its SVG is role=img, so
  // the buckets themselves cannot take focus); the table beneath is the plain alternative.
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <div
      ref={ref}
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
      role="group"
      aria-label={t('staff.race.pace.chartKeys')}
      onKeyDown={onKeyDown}
      onFocus={() => {
        setByKeyboard(true);
        setActive((a) => a ?? n - 1);
      }}
      onBlur={() => setActive(null)}
      className={`relative rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-link ${CHART_HEIGHT_CLASS}`}
    >
      <svg
        role="img"
        aria-label={paceSummary(progress, period)}
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className="block overflow-visible"
        onMouseMove={onMouseMove}
        onMouseLeave={() => setActive(null)}
      >
        <Group left={margin.left} top={margin.top}>
          {ticks.map((v) => (
            <g key={v}>
              <line x1={0} x2={iw} y1={y(v)} y2={y(v)} className="stroke-navy/10" />
              <text x={-6} y={y(v) + 4} textAnchor="end" className="fill-navy/70 text-[11px]">
                {v}
              </text>
            </g>
          ))}
          <line x1={0} x2={iw} y1={ih} y2={ih} className="stroke-navy/35" />

          {since ? (
            <>
              {progress.max_teams !== null && (
                <>
                  <line
                    data-limit
                    x1={0}
                    x2={iw}
                    y1={y(progress.max_teams)}
                    y2={y(progress.max_teams)}
                    strokeDasharray="4 4"
                    className="stroke-navy/55"
                  />
                  <text x={4} y={y(progress.max_teams) - 5} className="fill-navy text-[11px] font-semibold">
                    {limitLabel}
                  </text>
                </>
              )}
              {closeIndex >= 0 && (
                <>
                  <line x1={x(closeIndex)} x2={x(closeIndex)} y1={0} y2={ih} strokeDasharray="2 3" className="stroke-navy/45" />
                  {/* A halo in the card colour keeps the label readable where it crosses a line. */}
                  <text
                    data-close-label
                    x={closeX}
                    y={closeY}
                    textAnchor={closeAnchorEnd ? 'end' : 'start'}
                    paintOrder="stroke"
                    strokeWidth={3}
                    strokeLinejoin="round"
                    className="fill-navy/70 stroke-card text-[11px]"
                  >
                    {t('staff.race.pace.registrationClosed')}
                  </text>
                </>
              )}
              {(['created', 'finalized'] as const).map((m) => {
                const stroke = m === 'created' ? 'stroke-chartCreated' : 'stroke-chartFinalized';
                const fill = m === 'created' ? 'fill-chartCreated' : 'fill-chartFinalized';
                return (
                  <g key={m}>
                    <LinePath
                      data={rows.map((r, i) => ({ i, v: r[m] }))}
                      x={(d) => x(d.i)}
                      y={(d) => y(d.v)}
                      fill="none"
                      strokeWidth={2}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      className={stroke}
                    />
                    {n > 0 && <circle cx={x(n - 1)} cy={y(rows[n - 1][m])} r={4} strokeWidth={2} className={`stroke-card ${fill}`} />}
                  </g>
                );
              })}
            </>
          ) : (
            rows.map((r, i) =>
              (['created', 'finalized'] as const).map((m, side) => {
                const h = ih - y(r[m]);
                if (!h) return null;
                const bx = x(i) + (side === 0 ? -GAP / 2 - barWidth : GAP / 2);
                return (
                  <BarRounded
                    key={`${r.key}-${m}`}
                    x={bx}
                    y={y(r[m])}
                    width={barWidth}
                    height={h}
                    radius={Math.min(4, barWidth / 2, h)}
                    top
                    className={m === 'created' ? 'fill-chartCreated' : 'fill-chartFinalized'}
                  />
                );
              }),
            )
          )}

          {rows.map((r, i) => {
            const last = i === n - 1;
            const show = since ? last || (i % every === 0 && n - 1 - i >= every) : i % every === 0 || period === 'week';
            if (!show) return null;
            const anchor = since && n > 1 ? (i === 0 ? 'start' : last ? 'end' : 'middle') : 'middle';
            return (
              <text key={r.key} x={x(i)} y={ih + 16} textAnchor={anchor} className="fill-navy/70 text-[11px]">
                {r.label}
              </text>
            );
          })}

          {active !== null && (
            <rect
              data-active={active}
              x={since ? Math.max(0, x(active) - step / 2) : (band(active) ?? 0)}
              y={0}
              width={since ? Math.min(iw, x(active) + step / 2) - Math.max(0, x(active) - step / 2) : bandWidth}
              height={ih}
              className="pointer-events-none fill-navy/5"
            />
          )}
        </Group>
      </svg>
      <span className="sr-only" aria-live="polite">
        {byKeyboard && active !== null && tip(active)}
      </span>
      {active !== null && (
        <div
          ref={tipRef}
          role="tooltip"
          aria-hidden="true"
          className="pointer-events-none absolute top-0 z-10 whitespace-nowrap rounded-md bg-navy px-2 py-1 text-xs text-page"
          style={{ left: Math.min(Math.max(activeX - tipWidth / 2, 0), Math.max(0, width - tipWidth)) }}
        >
          {tip(active)}
        </div>
      )}
    </div>
  );
}
