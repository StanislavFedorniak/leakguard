import { useTranslation } from 'react-i18next';
import { ApiError } from '@/api/http';
import { Alert } from '@/components/ui/Alert';

type SaveErrorProps = {
  error: Error | null;
  /** What a 409 means here. */
  conflict?: string;
};

const REASONS: Readonly<Record<number, string>> = {
  403: 'forbidden',
  404: 'notFound',
  // The client has made all the other checks of the server itself.
  422: 'secret',
};

/** Why a change of the rules was refused. */
export function SaveError({ error, conflict }: SaveErrorProps) {
  const { t } = useTranslation();

  if (!error) {
    return null;
  }
  const status = error instanceof ApiError ? error.status : 0;
  return (
    <Alert>
      {status === 409 && conflict
        ? conflict
        : t(`ruleSettings.error.${REASONS[status] ?? 'unknown'}`)}
    </Alert>
  );
}
