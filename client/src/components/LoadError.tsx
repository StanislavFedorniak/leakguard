import { useTranslation } from 'react-i18next';
import { isNotFound } from '@/api/http';
import { Alert } from './ui/Alert';
import { EmptyState } from './ui/EmptyState';
import { TextLink } from './ui/TextLink';

type LoadErrorProps = {
  error: Error;
  /** For failures other than a missing resource. */
  message: string;
};

/** Why a page has nothing to show. A hidden resource looks like a missing one, as in the API. */
export function LoadError({ error, message }: LoadErrorProps) {
  const { t } = useTranslation();

  if (!isNotFound(error)) {
    return <Alert>{message}</Alert>;
  }
  return (
    <EmptyState
      title={t('notFound.resource.title')}
      description={t('notFound.resource.description')}
      action={<TextLink to="/repositories">{t('repositories.open')}</TextLink>}
    />
  );
}
