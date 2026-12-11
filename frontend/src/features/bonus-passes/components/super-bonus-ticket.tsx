import { t } from '@/locales/en';

// Notches cut into the short sides with a mask (transparent semicircles), so the page shows through.
const NOTCHES =
  'radial-gradient(circle 7px at 0 50%, transparent 98%, #000) left / 51% 100% no-repeat, radial-gradient(circle 7px at 100% 50%, transparent 98%, #000) right / 51% 100% no-repeat';

/**
 * The racer's Super Bonus Pass ticket: an inline element (not a button). With `inUse` it says the
 * team holds a pass; otherwise it shows how many are left. Nothing with no passes.
 */
export function SuperBonusTicket({ available, inUse }: { available: number; inUse: boolean }) {
  if (!inUse && available <= 0) return null;
  const label = inUse
    ? t('bonusPass.inUse')
    : t(available === 1 ? 'bonusPass.label_one' : 'bonusPass.label_other', { n: available });
  return (
    <span
      role="img"
      aria-label={label}
      className="relative inline-flex max-w-full items-stretch self-start rounded-lg border-2 border-star bg-white font-display text-navy"
      style={{ WebkitMask: NOTCHES, mask: NOTCHES }}
    >
      <span aria-hidden="true" className="flex items-center px-2.5 text-lg leading-none text-star">
        ★
      </span>
      <span aria-hidden="true" className="my-1 border-l-2 border-dashed border-star/60" />
      <span
        aria-hidden="true"
        className="min-w-0 px-3 py-1.5 text-sm font-semibold uppercase tracking-wide [overflow-wrap:anywhere]"
      >
        {inUse ? label : t('bonusPass.ticket', { n: available })}
      </span>
    </span>
  );
}
