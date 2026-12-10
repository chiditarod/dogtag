import holdupLogo from '@/assets/hancock-holdup.png';
import { CountdownStar } from '@/features/races/components/countdown-star';
import { useOpeningCountdown } from '@/features/races/hooks/use-opening-countdown';
import { formatDateTime } from '@/lib/dates';
import { t } from '@/locales/en';
import type { Race } from '@/types/api';

const pad = (n: number) => String(n).padStart(2, '0');

/** The big countdown for the pinned race while it has not opened. */
export function HeadlinerHero({ race }: { race: Race }) {
  const { days, hours, minutes, seconds, done } = useOpeningCountdown(race);
  const units = [
    { key: 'days', value: days < 100 ? pad(days) : String(days) },
    { key: 'hours', value: pad(hours) },
    { key: 'minutes', value: pad(minutes) },
    { key: 'seconds', value: pad(seconds), pulse: true },
  ] as const;

  return (
    <section aria-labelledby="headliner-name" className="headliner">
      <div className="headliner-card relative rounded-2xl bg-flag px-4 pb-6 pt-8 text-center">
        <img src={holdupLogo} alt="" className="headliner-logo" />
        <h2
          id="headliner-name"
          className="headliner-head font-display text-4xl font-bold leading-tight sm:text-5xl"
        >
          {race.name}
        </h2>
        <p className="headliner-head mb-6 mt-1 font-semibold">
          {t('races.headliner.opensAt', { when: formatDateTime(race.registration_open, race.time_zone) })}
        </p>
        <div
          role="timer"
          aria-label={t('races.headliner.timerLabel')}
          className="mx-auto grid max-w-xl grid-cols-4 gap-2 sm:gap-4"
        >
          {units.map((unit) => (
            <div key={unit.key}>
              <CountdownStar value={unit.value} pulse={'pulse' in unit} />
              <div className="mt-1 text-[13px] font-semibold sm:text-base">{t(`races.countdown.${unit.key}`)}</div>
            </div>
          ))}
        </div>
        {done && (
          <p role="status" className="mt-4 font-semibold">
            {t('races.headliner.checking')}
          </p>
        )}
      </div>
    </section>
  );
}
