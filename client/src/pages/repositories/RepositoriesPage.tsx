import { useTranslation } from 'react-i18next';

/** Placeholder until installations are synchronized. */
export function RepositoriesPage() {
  const { t } = useTranslation();

  return (
    <section className="flex flex-col gap-3">
      <h1 className="text-2xl font-bold">{t('repositories.title')}</h1>
      <p className="text-slate-600 dark:text-slate-300">{t('repositories.comingSoon')}</p>
    </section>
  );
}
