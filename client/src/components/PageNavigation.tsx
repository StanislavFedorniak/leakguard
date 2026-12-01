import { useTranslation } from 'react-i18next';
import { Pagination } from './ui/Pagination';

type PageNavigationProps = {
  page: number;
  total: number;
  limit: number;
  onChange: (page: number) => void;
};

/** Pagination of a list of the API. */
export function PageNavigation({ page, total, limit, onChange }: PageNavigationProps) {
  const { t } = useTranslation();
  const pageCount = Math.ceil(total / limit);

  return (
    <Pagination
      // A page beyond the end (an old link) still leads back to the last one.
      page={Math.min(page, pageCount + 1)}
      pageCount={pageCount}
      labels={{
        navigation: t('pagination.navigation'),
        previous: t('pagination.previous'),
        next: t('pagination.next'),
        position: t('pagination.position', { page, total: pageCount }),
      }}
      onChange={onChange}
    />
  );
}
