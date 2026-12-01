import { type InstallationSummary, REPOSITORY_SEARCH_MAX_LENGTH } from '@leakguard/shared';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { FIELD_CLASSES } from '@/components/ui/field-classes';
import { SelectField } from '@/components/ui/SelectField';
import type { RepositoryFilters } from '@/lib/repository-filters';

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
            className={FIELD_CLASSES}
          />
          <button
            type="submit"
            className="shrink-0 rounded-md border border-slate-300 px-4 py-2 font-medium focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none dark:border-slate-700"
          >
            {t('repositories.find')}
          </button>
        </form>
      </search>
      <SelectField
        hideLabel
        label={t('repositories.account')}
        value={filters.installationId}
        options={[
          { value: '', label: t('repositories.allAccounts') },
          ...installations.map((item) => ({ value: item.id, label: item.accountLogin })),
        ]}
        onChange={(installationId) => onChange({ installationId })}
      />
    </div>
  );
}
