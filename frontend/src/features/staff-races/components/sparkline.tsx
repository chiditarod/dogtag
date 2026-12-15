const W = 72;
const H = 18;

/** A decorative trend line over its own min..max; the numbers beside it carry the meaning. */
export function Sparkline({ values, className }: { values: number[]; className: string }) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const span = Math.max(...values) - min || 1;
  const x = (i: number) => 3 + (i * (W - 6)) / (values.length - 1);
  const y = (v: number) => H - 3 - ((v - min) / span) * (H - 6);
  const path = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const last = values.length - 1;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden="true" className="block shrink-0">
      <path
        d={path}
        fill="none"
        strokeWidth={2}
        strokeLinejoin="round"
        strokeLinecap="round"
        className={`stroke-current ${className}`}
      />
      <circle
        cx={x(last)}
        cy={y(values[last])}
        r={3}
        strokeWidth={2}
        className={`fill-current stroke-card ${className}`}
      />
    </svg>
  );
}
