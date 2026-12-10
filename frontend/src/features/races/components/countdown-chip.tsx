import { useOpeningCountdown } from '@/features/races/hooks/use-opening-countdown';
import type { CountdownParts } from '@/features/races/hooks/use-countdown';
import { t } from '@/locales/en';
import type { Race } from '@/types/api';

/** "58d 2h 12m" over a day, "5h 12m 9s" over an hour, else "12m 9s". */
export function compactCountdown({ days, hours, minutes, seconds }: CountdownParts): string {
  if (days > 0) return `${days}d ${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`;
  return `${minutes}m ${seconds}s`;
}

/** The small countdown on a race that has not opened yet. */
export function CountdownChip({ race }: { race: Race }) {
  const parts = useOpeningCountdown(race);
  return (
    <span
      role="timer"
      className="inline-flex items-center rounded-full border-2 border-flag bg-page px-3 py-0.5 font-display text-base font-bold tabular-nums"
    >
      {t('races.countdown.chip', { time: compactCountdown(parts) })}
    </span>
  );
}
