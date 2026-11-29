import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { cn } from '@/lib/cn';
import { useCurrentUser, useLogout } from './useAuth';

const FOCUS =
  'rounded focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none';

/** Header block: the user with a sign-out button, or a sign-in link for a guest. */
export function UserMenu() {
  const { t } = useTranslation();
  const { data: user } = useCurrentUser();
  const logout = useLogout();

  if (user === undefined) {
    return null;
  }
  if (user === null) {
    return (
      <Link
        to="/login"
        className={cn('text-sm font-medium text-emerald-700 dark:text-emerald-400', FOCUS)}
      >
        {t('auth.signIn')}
      </Link>
    );
  }
  return (
    <div className="flex min-w-0 items-center gap-2 text-sm sm:gap-3">
      {user.avatarUrl && (
        <img
          src={user.avatarUrl}
          alt=""
          width={28}
          height={28}
          referrerPolicy="no-referrer"
          className="shrink-0 rounded-full"
        />
      )}
      <span className="max-w-20 truncate sm:max-w-40" title={user.login}>
        {user.login}
      </span>
      <button
        type="button"
        disabled={logout.isPending}
        onClick={() => logout.mutate()}
        className={cn(
          'shrink-0 text-slate-600 underline disabled:opacity-50 dark:text-slate-300',
          FOCUS,
        )}
      >
        {t('auth.signOut')}
      </button>
      {logout.isError && (
        <span role="alert" className="text-red-700 dark:text-red-400">
          {t('auth.signOutFailed')}
        </span>
      )}
    </div>
  );
}
