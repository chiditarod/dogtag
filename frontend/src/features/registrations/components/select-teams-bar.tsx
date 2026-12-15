import { Button } from '@/components/ui/button';
import { t } from '@/locales/en';

interface SelectTeamsBarProps {
  count: number;
  /** The most teams one delete takes (`viewer.delete_limit`); over it, Delete selected is disabled. */
  limit: number;
  /** How many rows the last Select all on this view left out (blocked); null when it does not apply. */
  skipped: number | null;
  onSelectAll: () => void;
  onClear: () => void;
  onReview: () => void;
}

/** Above the list in select mode: the running count, Select all for the rows on screen, and the way to delete. */
export function SelectTeamsBar({ count, limit, skipped, onSelectAll, onClear, onReview }: SelectTeamsBarProps) {
  const over = count - limit;
  return (
    <div
      role="group"
      aria-label={t('registrations.select.toolbar')}
      className="space-y-2 rounded-lg border-2 border-star bg-card p-3"
    >
      <div role="status" className="text-sm">
        <p className="font-semibold text-navy">
          {count === 0
            ? t('registrations.select.none')
            : t(count === 1 ? 'registrations.select.count_one' : 'registrations.select.count_other', { n: count })}
        </p>
        {over > 0 && <p className="text-starText">{t('registrations.select.overLimit', { limit, n: over })}</p>}
        {skipped !== null && skipped > 0 && (
          <p className="text-starText">
            {t(skipped === 1 ? 'registrations.select.skipped_one' : 'registrations.select.skipped_other', { n: skipped })}
          </p>
        )}
      </div>
      <p className="text-sm text-navy/70">{t('registrations.select.hint')}</p>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <Button variant="secondary" onClick={onSelectAll}>
          {t('registrations.select.all')}
        </Button>
        <Button variant="ghost" disabled={count === 0} onClick={onClear}>
          {t('registrations.select.clear')}
        </Button>
        <Button disabled={count === 0 || over > 0} onClick={onReview} className="sm:ml-auto">
          {t('registrations.select.review', { n: count })}
        </Button>
      </div>
    </div>
  );
}
