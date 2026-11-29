import type { ReactNode } from 'react';

type AlertProps = {
  children: ReactNode;
};

/** Error message announced by screen readers. */
export function Alert({ children }: AlertProps) {
  return (
    <p
      role="alert"
      className="rounded-md border border-red-300 bg-red-50 px-4 py-3 text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200"
    >
      {children}
    </p>
  );
}
