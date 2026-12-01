import type { ReactNode } from 'react';

type StatCardProps = {
  label: ReactNode;
  value: string;
  hint?: ReactNode;
};

/** One number with its meaning. Belongs inside a `<dl>`. */
export function StatCard({ label, value, hint }: StatCardProps) {
  return (
    <div className="flex flex-col gap-1 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
      <dt className="text-sm text-slate-600 dark:text-slate-300">{label}</dt>
      <dd className="text-2xl font-semibold break-words">{value}</dd>
      {hint && <dd className="text-xs text-slate-600 dark:text-slate-400">{hint}</dd>}
    </div>
  );
}
