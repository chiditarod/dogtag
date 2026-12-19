import { Badge } from '@/components/ui/badge';
import { t } from '@/locales/en';
import type { CartographerJob, CartographerJobStatus } from '../types';

interface JobProgressProps {
  job: CartographerJob | null | undefined;
  isStarting?: boolean;
}

const badgeTones: Record<CartographerJobStatus, 'neutral' | 'success' | 'warning' | 'danger'> = {
  pending: 'neutral',
  running: 'warning',
  completed: 'success',
  failed: 'danger',
};

const statusKeys: Record<CartographerJobStatus, Parameters<typeof t>[0]> = {
  pending: 'staff.cartographer.job.status.pending',
  running: 'staff.cartographer.job.status.running',
  completed: 'staff.cartographer.job.status.completed',
  failed: 'staff.cartographer.job.status.failed',
};

export function JobProgress({ job, isStarting = false }: JobProgressProps) {
  if (!job && !isStarting) {
    return <div role="status" aria-live="polite" />;
  }

  if (!job) {
    return (
      <div role="status" aria-live="polite">
        <p className="text-sm text-navy/80">{t('staff.cartographer.job.starting')}</p>
      </div>
    );
  }

  const pct = Math.min(100, Math.max(0, job.percent_complete));

  return (
    <div
      role="status"
      aria-live="polite"
      className="space-y-2 rounded-md border border-flag/60 bg-page p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Badge tone={badgeTones[job.status]}>{t(statusKeys[job.status])}</Badge>
        {job.total > 0 && (
          <span className="text-xs font-medium text-navy/80">
            {t('staff.cartographer.job.progress', { progress: job.progress, total: job.total })}
          </span>
        )}
      </div>
      <div
        role="progressbar"
        aria-label={t('staff.cartographer.job.progressBarLabel')}
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        className="h-2 w-full overflow-hidden rounded-full bg-flag/30"
      >
        <div
          className={`h-full rounded-full transition-all ${job.status === 'failed' ? 'bg-star' : 'bg-link'}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      {job.message && (
        <p className={`text-sm ${job.status === 'failed' ? 'text-starText' : 'text-navy/80'}`}>
          {job.message}
        </p>
      )}
      {job.status === 'failed' && !job.message && (
        <p className="text-sm text-starText">{t('staff.cartographer.job.failedFallback')}</p>
      )}
    </div>
  );
}
