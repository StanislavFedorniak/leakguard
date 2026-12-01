import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router';
import { useCurrentUser } from '@/features/auth/useAuth';

const SECTIONS = ['repositories', 'findings'] as const;

/** Sections of the app, for signed-in users only. */
export function MainNavigation() {
  const { t } = useTranslation();
  const { data: user } = useCurrentUser();

  if (!user) {
    return null;
  }
  return (
    <ul className="order-last flex w-full gap-4 text-sm sm:order-none sm:w-auto sm:flex-1">
      {SECTIONS.map((section) => (
        <li key={section}>
          <NavLink
            to={`/${section}`}
            className="rounded font-medium text-slate-600 hover:underline focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none aria-[current=page]:text-emerald-700 aria-[current=page]:underline dark:text-slate-300 dark:aria-[current=page]:text-emerald-400"
          >
            {t(`${section}.title`)}
          </NavLink>
        </li>
      ))}
    </ul>
  );
}
