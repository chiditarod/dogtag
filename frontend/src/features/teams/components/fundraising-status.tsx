import { t } from '@/locales/en';
import type { Checklist } from '@/types/api';

interface FundraisingStatusProps {
  checklist: Checklist;
  /** Header and dialog variant: plain text without the hint; only the full variant is a live region. */
  compact?: boolean;
}

/** Tiny spinning husky head: decorative, and still for users who prefer reduced motion. */
function HuskyHead() {
  return (
    <svg
      data-testid="fundraising-spinner"
      aria-hidden="true"
      viewBox="0 0 32 32"
      className="h-6 w-6 shrink-0 animate-spin motion-reduce:animate-none"
    >
      <polygon points="4,15 6,2 15,8" fill="#12202f" className="dark:fill-[#8a9aab]" />
      <polygon points="28,15 26,2 17,8" fill="#12202f" className="dark:fill-[#8a9aab]" />
      <polygon points="7,12 7.8,6 11.5,9" fill="#b3ddf2" />
      <polygon points="25,12 24.2,6 20.5,9" fill="#b3ddf2" />
      <ellipse cx="16" cy="18" rx="12" ry="11" fill="#5b6b7c" />
      <path d="M16 11 C13 14 12 17 11 21 C12 27 20 27 21 21 C20 17 19 14 16 11 Z" fill="#ffffff" />
      <ellipse cx="16" cy="23" rx="7" ry="5" fill="#ffffff" />
      <circle cx="11" cy="17" r="1.6" fill="#12202f" />
      <circle cx="21" cy="17" r="1.6" fill="#12202f" />
      <ellipse cx="16" cy="22" rx="2.2" ry="1.6" fill="#12202f" />
    </svg>
  );
}

export function FundraisingStatus({ checklist, compact = false }: FundraisingStatusProps) {
  if (checklist.classy_fundraising_url) {
    return (
      <a
        href={checklist.classy_fundraising_url}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex min-h-11 items-center rounded-md bg-star px-4 py-2 text-sm font-semibold text-white hover:bg-starHover focus:outline-none focus-visible:ring-2 focus-visible:ring-link"
      >
        {t('team.fundraisingLink')}
      </a>
    );
  }
  if (!checklist.classy_expected) return null;
  return (
    <div role={compact ? undefined : 'status'} className="space-y-1 text-sm">
      <p className="flex items-center gap-2">
        <HuskyHead />
        <span>{t('team.fundraisingPending')}</span>
      </p>
      {!compact && <p className="text-navy/70">{t('team.fundraisingPendingHint')}</p>}
    </div>
  );
}
