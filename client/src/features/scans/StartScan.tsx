import { useTranslation } from 'react-i18next';
import { ApiError } from '@/api/http';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { useFormat } from '@/hooks/useFormat';
import { useStartScan } from './useScans';

type StartScanProps = {
  repositoryId: string;
  /** Members see only the reason why their last attempt was refused. */
  isOwner: boolean;
  /** A full scan is queued or running: the server accepts only one. */
  isScanning: boolean;
};

const REASONS: Readonly<Record<number, string>> = {
  403: 'forbidden',
  404: 'notFound',
  409: 'active',
  429: 'tooSoon',
};

export function StartScan({ repositoryId, isOwner, isScanning }: StartScanProps) {
  const { t } = useTranslation();
  const format = useFormat();
  const { mutate, isPending, error } = useStartScan(repositoryId);

  const reason = error instanceof ApiError ? REASONS[error.status] : undefined;
  const retryAfter = error instanceof ApiError ? error.retryAfterSeconds : null;
  return (
    <div className="flex flex-col gap-3 sm:items-end">
      {isOwner && (
        <Button disabled={isPending || isScanning} onClick={() => mutate()}>
          {t(isScanning ? 'scans.start.scanning' : 'scans.start.action')}
        </Button>
      )}
      {error && (
        <Alert>
          {reason === 'tooSoon' && retryAfter !== null
            ? t('scans.start.error.tooSoonUntil', { time: format.duration(retryAfter * 1000) })
            : t(`scans.start.error.${reason ?? 'unknown'}`)}
        </Alert>
      )}
    </div>
  );
}
