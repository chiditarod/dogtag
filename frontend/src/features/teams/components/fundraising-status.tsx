import { t } from '@/locales/en';
import type { Checklist } from '@/types/api';

interface FundraisingStatusProps {
  checklist: Checklist;
  /** Header and dialog variant: plain text without the hint; only the full variant is a live region. */
  compact?: boolean;
}

export function FundraisingStatus({ checklist, compact = false }: FundraisingStatusProps) {
  if (checklist.classy_fundraising_url) {
    return (
      <a
        href={checklist.classy_fundraising_url}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex min-h-11 items-center rounded-md bg-star px-4 py-2 text-sm font-semibold text-white hover:bg-starText focus:outline-none focus-visible:ring-2 focus-visible:ring-link"
      >
        {t('team.fundraisingLink')}
      </a>
    );
  }
  if (!checklist.classy_expected) return null;
  return (
    <div role={compact ? undefined : 'status'} className="space-y-1 text-sm">
      <p className="flex items-center gap-2">
        <span
          data-testid="fundraising-spinner"
          aria-hidden="true"
          className="inline-block h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-flag border-t-star motion-reduce:animate-none"
        />
        <span>{t('team.fundraisingPending')}</span>
      </p>
      {!compact && <p className="text-navy/70">{t('team.fundraisingPendingHint')}</p>}
    </div>
  );
}
