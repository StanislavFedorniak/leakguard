import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { Button } from '@/components/ui/Button';
import { TextLink } from '@/components/ui/TextLink';
import { FindingFilterBar } from '@/features/findings/FindingFilterBar';
import { FindingList } from '@/features/findings/FindingList';
import { useRepository } from '@/features/repositories/useRepository';
import {
  changeFindingFilters,
  type FindingFilters,
  parseFindingFilters,
  toFindingParams,
} from '@/lib/finding-filters';

export function FindingsPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const filters = parseFindingFilters(params);
  const { repositoryId } = filters;
  const { data: repository } = useRepository(repositoryId || undefined);

  const change = (next: Partial<FindingFilters>) =>
    setParams(toFindingParams(changeFindingFilters(filters, next)));

  return (
    <section className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold">{t('findings.title')}</h1>
      {repositoryId && (
        <div className="flex flex-wrap items-center gap-3">
          <TextLink to={`/repositories/${repositoryId}`}>
            {repository?.fullName ?? t('findings.oneRepository')}
          </TextLink>
          <Button variant="secondary" onClick={() => change({ repositoryId: '' })}>
            {t('findings.allRepositories')}
          </Button>
        </div>
      )}
      <FindingFilterBar filters={filters} onChange={change} />
      <FindingList filters={filters} onPageChange={(page) => change({ page })} />
    </section>
  );
}
