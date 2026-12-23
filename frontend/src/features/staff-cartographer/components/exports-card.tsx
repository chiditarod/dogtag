import { useId, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { InfoTip } from '@/components/ui/info-tip';
import { t } from '@/locales/en';
import { useCreateExport, usePlanExports } from '../api/cartographer-api';
import { useJobRunner } from '../hooks/use-job-runner';
import type { CartographerExportType } from '../types';
import { JobProgress } from './job-progress';

interface ExportsCardProps {
  planId: number;
  exportTypes?: CartographerExportType[];
  includeUnfinalized?: boolean;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const LABELS: Record<CartographerExportType, Parameters<typeof t>[0]> = {
  route_pdf: 'staff.cartographer.exports.routeSheets',
  timecard_pdf: 'staff.cartographer.exports.timecards',
  checkin_card_pdf: 'staff.cartographer.exports.checkinCards',
};

const JOB_TYPES: Record<CartographerExportType, string> = {
  route_pdf: 'export_route_pdf',
  timecard_pdf: 'export_timecard_pdf',
  checkin_card_pdf: 'export_checkin_card_pdf',
};

export function ExportsCard({
  planId,
  exportTypes = ['route_pdf', 'timecard_pdf', 'checkin_card_pdf'],
  includeUnfinalized = false,
}: ExportsCardProps) {
  const nameModeId = useId();
  const [nameMode, setNameMode] = useState<'natural' | 'library'>('natural');
  const exportJobTypes = useMemo(
    () => exportTypes.map((exportType) => JOB_TYPES[exportType]),
    [exportTypes],
  );
  const showNameMode =
    exportTypes.includes('timecard_pdf') || exportTypes.includes('checkin_card_pdf');

  const exportsQuery = usePlanExports(planId);
  const createExport = useCreateExport(planId);
  const { job, jobRunning, notice, error, runJob } = useJobRunner({
    fallbackErrorKey: 'staff.cartographer.exports.error',
    routePlanId: planId,
    jobTypes: exportJobTypes,
  });
  const completedExportId =
    job?.status === 'completed' && typeof job.metadata?.export_id === 'number'
      ? job.metadata.export_id
      : null;
  const completedFilename =
    typeof job?.metadata?.filename === 'string' ? job.metadata.filename : 'export.pdf';

  const start = (exportType: CartographerExportType) =>
    runJob(() =>
      createExport.mutateAsync({
        export_type: exportType,
        include_unfinalized: includeUnfinalized,
        ...(exportType === 'route_pdf' ? {} : { name_mode: nameMode }),
      }),
    );

  const exportsList = exportsQuery.data?.exports ?? [];

  return (
    <Card className="space-y-3">
      <div className="space-y-1">
        <h3 className="font-display text-base font-semibold text-navy">
          {t('staff.cartographer.exports.heading')}
        </h3>
        <p className="text-xs text-navy/70">{t('staff.cartographer.exports.help')}</p>
      </div>

      {showNameMode && (
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={nameModeId} className="text-xs font-semibold text-navy/80">
            {t('staff.cartographer.exports.nameModeLabel')}
          </label>
          <InfoTip label={t('staff.cartographer.exports.nameModeInfoLabel')}>
            {t('staff.cartographer.exports.nameModeInfo')}
          </InfoTip>
          <select
            id={nameModeId}
            value={nameMode}
            onChange={(event) => setNameMode(event.target.value as 'natural' | 'library')}
            className="min-h-9 rounded-md border border-flag bg-card px-2 py-1 text-xs text-navy focus:outline-none focus-visible:ring-2 focus-visible:ring-link"
          >
            <option value="natural">{t('staff.cartographer.exports.nameModeNatural')}</option>
            <option value="library">{t('staff.cartographer.exports.nameModeLibrary')}</option>
          </select>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {exportTypes.map((exportType) => (
          <Button
            key={exportType}
            variant="secondary"
            loading={createExport.isPending && createExport.variables?.export_type === exportType}
            disabled={jobRunning}
            onClick={() => void start(exportType)}
          >
            {t(LABELS[exportType])}
          </Button>
        ))}
      </div>

      {notice && (
        <p role="status" className="text-sm text-navy/80">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-starText">
          {error}
        </p>
      )}

      <JobProgress job={job} isStarting={createExport.isPending} />

      {completedExportId && (
        <a
          href={`/api/v1/staff/cartographer/exports/${completedExportId}/download`}
          className="inline-block text-sm font-semibold text-link hover:underline"
        >
          {t('staff.cartographer.exports.downloadReady', { filename: completedFilename })}
        </a>
      )}

      <div className="space-y-1 border-t border-flag/40 pt-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-navy/60">
          {t('staff.cartographer.exports.recent')}
        </p>
        {exportsList.length === 0 ? (
          <p className="text-xs text-navy/70">{t('staff.cartographer.exports.empty')}</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {exportsList.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-2">
                <a
                  href={item.download_url}
                  className="break-all font-semibold text-link hover:underline"
                >
                  {item.filename}
                </a>
                <span className="text-xs text-navy/60">{formatBytes(item.byte_size)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
