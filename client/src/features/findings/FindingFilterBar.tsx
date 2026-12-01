import { FINDING_KINDS, FINDING_SORTS, SEVERITIES } from '@leakguard/shared';
import { useTranslation } from 'react-i18next';
import { SelectField } from '@/components/ui/SelectField';
import { SeverityBadge } from '@/components/ui/SeverityBadge';
import {
  FINDING_PLACES,
  type FindingFilters,
  STATUS_FILTERS,
  toggleSeverity,
} from '@/lib/finding-filters';

type FindingFilterBarProps = {
  filters: FindingFilters;
  onChange: (change: Partial<FindingFilters>) => void;
};

export function FindingFilterBar({ filters, onChange }: FindingFilterBarProps) {
  const { t } = useTranslation();

  return (
    <search className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <SelectField
          label={t('findings.status')}
          value={filters.status}
          options={STATUS_FILTERS.map((value) => ({
            value,
            label: t(`findings.statuses.${value}`),
          }))}
          onChange={(status) => onChange({ status })}
        />
        <SelectField
          label={t('findings.kind')}
          value={filters.kind}
          options={(['', ...FINDING_KINDS] as const).map((value) => ({
            value,
            label: t(`findings.kinds.${value || 'all'}`),
          }))}
          onChange={(kind) => onChange({ kind })}
        />
        <SelectField
          label={t('findings.place')}
          value={filters.place}
          options={(['', ...FINDING_PLACES] as const).map((value) => ({
            value,
            label: t(`findings.places.${value || 'all'}`),
          }))}
          onChange={(place) => onChange({ place })}
        />
        <SelectField
          label={t('findings.sort')}
          value={filters.sort}
          options={FINDING_SORTS.map((value) => ({ value, label: t(`findings.sorts.${value}`) }))}
          onChange={(sort) => onChange({ sort })}
        />
      </div>
      <fieldset>
        <legend className="mb-1 text-sm font-medium">{t('findings.severity')}</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {SEVERITIES.toReversed().map((severity) => (
            <label key={severity} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={filters.severities.includes(severity)}
                onChange={() =>
                  onChange({ severities: toggleSeverity(filters.severities, severity) })
                }
                className="size-4 accent-emerald-700"
              />
              <SeverityBadge severity={severity} label={t(`severity.${severity}`)} />
            </label>
          ))}
        </div>
      </fieldset>
    </search>
  );
}
