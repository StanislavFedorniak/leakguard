import type { ReactNode } from 'react';

type EmptyStateProps = {
  title: string;
  description: string;
  /** What the user can do about it. */
  action?: ReactNode;
};

/** Shown instead of a list that has nothing to show. */
export function EmptyState({ title, description, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-slate-300 px-4 py-10 text-center dark:border-slate-700">
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="max-w-md text-slate-600 dark:text-slate-300">{description}</p>
      {action}
    </div>
  );
}
