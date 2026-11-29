import { type InstallationSummary, REPOSITORY_SEARCH_MAX_LENGTH } from '@leakguard/shared';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { RepositoryFilters } from '@/lib/repository-filters';

const FIELD =
  'w-full rounded-md border border-slate-300 bg-white px-3 py-2 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none dark:border-slate-700 dark:bg-slate-800';

type RepositoryFilterBarProps = {
  filters: RepositoryFilters;
  installations: readonly InstallationSummary[];
  onChange: (change: Partial<RepositoryFilters>) => void;
};

export function RepositoryFilterBar({
  filters,
  installations,
  onChange,
}: RepositoryFilterBarProps) {
  const { t } = useTranslation();
  const id = useId();

  return (
    <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
      <search>
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const search = new FormData(event.currentTarget).get('search');
            onChange({ search: typeof search === 'string' ? search.trim() : '' });
          }}
        >
          <label htmlFor={`${id}-search`} className="sr-only">
            {t('repositories.search')}
          </label>
          <input
            // Follows the URL, e.g. after the "back" button.
            key={filters.search}
            id={`${id}-search`}
            name="search"
            type="search"
            maxLength={REPOSITORY_SEARCH_MAX_LENGTH}
            defaultValue={filters.search}
            placeholder={t('repositories.search')}
            className={FIELD}
          />
          <button
            type="submit"
            className="shrink-0 rounded-md border border-slate-300 px-4 py-2 font-medium focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none dark:border-slate-700"
          >
            {t('repositories.find')}
          </button>
        </form>
      </search>
      <div>
        <label htmlFor={`${id}-account`} className="sr-only">
          {t('repositories.account')}
        </label>
        <select
          id={`${id}-account`}
          value={filters.installationId}
          onChange={(event) => onChange({ installationId: event.target.value })}
          className={FIELD}
        >
          <option value="">{t('repositories.allAccounts')}</option>
          {installations.map((item) => (
            <option key={item.id} value={item.id}>
              {item.accountLogin}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
