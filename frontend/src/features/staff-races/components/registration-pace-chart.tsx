import { useEffect, useRef, useState } from 'react';
import { Group } from '@visx/group';
import { scaleBand, scaleLinear } from '@visx/scale';
import { BarRounded, LinePath } from '@visx/shape';
import { t } from '@/locales/en';
import type { PacePeriod, RaceProgress } from '../api/types';
import { niceMax, paceRows, paceSummary } from '../pace';

const SM = 640;
const FALLBACK_WIDTH = 600;
const GAP = 2;
const MAX_BAR = 16;
const MARGIN = { top: 10, bottom: 22 };

/** The card's width, tracked with a ResizeObserver; a fixed width where there is none (tests). */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setWidth(el.clientWidth);
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return { ref, width: width || FALLBACK_WIDTH };
}

function labelEvery(period: PacePeriod, narrow: boolean, count: number, innerWidth: number): number {
  if (period === 'day') return narrow ? 6 : 3;
  if (period === 'hour') return narrow ? 4 : 2;
  if (period === 'week') return 1;
  return Math.max(1, Math.ceil(count / Math.max(1, Math.floor(innerWidth / 52))));
}

export default function RegistrationPaceChart({ progress, period }: { progress: RaceProgress; period: PacePeriod }) {
  const { ref, width } = useWidth();
  const [active, setActive] = useState<number | null>(null);
  const narrow = width < SM;
  const height = narrow ? 120 : 130;
  const margin = { ...MARGIN, left: 30, right: narrow ? 8 : 14 };
  const iw = Math.max(1, width - margin.left - margin.right);
  const ih = height - margin.top - margin.bottom;

  const rows = paceRows(progress, period);
  const since = period === 'since_opening';
  const top = since
    ? niceMax(Math.max(progress.max_teams ?? 0, ...rows.map((r) => r.created)))
    : niceMax(Math.max(...rows.map((r) => Math.max(r.created, r.finalized))));
  const y = scaleLinear({ domain: [0, top], range: [ih, 0] });
  const ticks = top <= 4 ? [0, 2, 4] : [0, top / 2, top];
  const n = rows.length;
  const band = scaleBand<number>({ domain: rows.map((_, i) => i), range: [0, iw] });
  const bandWidth = band.bandwidth();
  const x = since ? (i: number) => (n > 1 ? (i * iw) / (n - 1) : iw / 2) : (i: number) => (band(i) ?? 0) + bandWidth / 2;
  const every = labelEvery(period, narrow, n, iw);
  const hitWidth = since ? iw / Math.max(1, n - 1) : bandWidth;
  const barWidth = Math.max(2, Math.min(MAX_BAR, (bandWidth - 4 - GAP) / 2));

  const tip = (i: number) => {
    const r = rows[i];
    return t('staff.race.pace.tip', { label: r.label, created: r.created, finalized: r.finalized });
  };
  const activeX = active === null ? 0 : margin.left + x(active);

  return (
    <div ref={ref} className="relative">
      <svg
        role="img"
        aria-label={paceSummary(progress, period)}
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className="block overflow-visible"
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
                    x1={0}
                    x2={iw}
                    y1={y(progress.max_teams)}
                    y2={y(progress.max_teams)}
                    strokeDasharray="4 4"
                    className="stroke-navy/55"
                  />
                  <text x={4} y={y(progress.max_teams) - 5} className="fill-navy text-[11px] font-semibold">
                    {t('staff.race.pace.teamLimit', { max: progress.max_teams })}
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

          {rows.map((r, i) => (
            <rect
              key={r.key}
              data-bucket={i}
              x={Math.max(0, since ? x(i) - hitWidth / 2 : (band(i) ?? 0))}
              y={0}
              width={hitWidth}
              height={ih}
              tabIndex={0}
              aria-label={tip(i)}
              onMouseEnter={() => setActive(i)}
              onMouseLeave={() => setActive((a) => (a === i ? null : a))}
              onFocus={() => setActive(i)}
              onBlur={() => setActive((a) => (a === i ? null : a))}
              className={`outline-none ${active === i ? 'fill-navy/5' : 'fill-transparent'} focus-visible:stroke-link focus-visible:stroke-2`}
            />
          ))}
        </Group>
      </svg>
      {active !== null && (
        <div
          role="tooltip"
          className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 whitespace-nowrap rounded-md bg-navy px-2 py-1 text-xs text-page"
          style={{ left: Math.min(Math.max(activeX, 80), Math.max(80, width - 80)) }}
        >
          {tip(active)}
        </div>
      )}
    </div>
  );
}
