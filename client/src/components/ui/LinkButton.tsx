import type { ReactNode } from 'react';

type LinkButtonProps = {
  href: string;
  children: ReactNode;
};

/** Primary call to action that leaves the single-page app (a full page navigation). */
export function LinkButton({ href, children }: LinkButtonProps) {
  return (
    <a
      href={href}
      className="inline-flex items-center justify-center rounded-md bg-emerald-700 px-4 py-2 font-medium text-white hover:bg-emerald-800 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 focus-visible:outline-none"
    >
      {children}
    </a>
  );
}
