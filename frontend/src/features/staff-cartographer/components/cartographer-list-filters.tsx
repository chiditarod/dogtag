import { useId, useState, type ReactNode } from 'react';
import { ResultCount } from '@/components/list/result-count';
import { SearchBox } from '@/components/list/search-box';
import { Button } from '@/components/ui/button';
import { DialogSheet } from '@/components/ui/dialog-sheet';
import { t } from '@/locales/en';

const control =
  'min-h-11 w-full rounded-md border border-flag bg-card px-3 text-sm text-navy focus:outline-none focus-visible:ring-2 focus-visible:ring-link';

interface FilterSelectProps {
  id: string;
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}

/** One labelled filter select, sized for the inline bar from `sm` and full width in the sheet. */
export function FilterSelect({ id, label, value, options, onChange }: FilterSelectProps) {
  return (
    <div className="min-w-0 sm:w-48">
      <label htmlFor={id} className="mb-1 block text-sm font-semibold text-navy">
        {label}
      </label>
      <select id={id} className={control} value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

interface CartographerListFiltersProps {
  q: string;
  onSearch: (q: string) => void;
  searchLabel: string;
  searchPlaceholder: string;
  /** Title of the Filters sheet below `sm`. */
  sheetTitle: string;
  /** Number of select filters set (search not counted), shown on the Filters button. */
  activeCount: number;
  /** The sentence the live region announces; undefined (so empty) while the list loads. */
  countMessage: string | undefined;
  onClearAll: () => void;
  /** The select filters. Rendered inline from `sm` and inside the sheet below it, so ids take the prefix. */
  children: (idPrefix: string) => ReactNode;
}

/** Search always; the select filters inline from `sm` and behind a `Filters (n)` sheet below it. */
export function CartographerListFilters({
  q,
  onSearch,
  searchLabel,
  searchPlaceholder,
  sheetTitle,
  activeCount,
  countMessage,
  onClearAll,
  children,
}: CartographerListFiltersProps) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const titleId = useId();

  return (
    <div className="space-y-3">
      {/* The open sheet is modal, so the live count moves into it. */}
      {!sheetOpen && <ResultCount message={countMessage} />}
      <div className="flex gap-3 sm:flex-wrap sm:items-end">
        <SearchBox
          value={q}
          onSearch={onSearch}
          label={searchLabel}
          placeholder={searchPlaceholder}
          className="min-w-0 flex-1 sm:min-w-48"
        />
        <div className="hidden min-w-0 gap-3 sm:flex sm:flex-wrap sm:items-end">{children('inline')}</div>
        <Button variant="secondary" className="shrink-0 sm:hidden" onClick={() => setSheetOpen(true)}>
          {activeCount > 0
            ? t('staff.cartographer.list.filtersCount', { n: activeCount })
            : t('staff.cartographer.list.filters')}
        </Button>
      </div>
      {sheetOpen && (
        <DialogSheet labelledBy={titleId} onClose={() => setSheetOpen(false)}>
          <div className="flex items-center justify-between border-b border-flag px-4 py-3">
            <h2 id={titleId} className="font-display text-lg font-semibold">
              {sheetTitle}
            </h2>
          </div>
          <div className="space-y-4 overflow-y-auto px-4 py-4">{children('sheet')}</div>
          <div className="flex flex-col gap-2 border-t border-flag px-4 py-3">
            <ResultCount message={countMessage} />
            <Button onClick={() => setSheetOpen(false)}>{t('staff.cartographer.list.done')}</Button>
            {activeCount > 0 && (
              <Button variant="ghost" onClick={onClearAll}>
                {t('staff.cartographer.list.clearAll')}
              </Button>
            )}
          </div>
        </DialogSheet>
      )}
    </div>
  );
}
