import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

const VARIANTS = {
  primary: 'bg-emerald-700 text-white hover:bg-emerald-800',
  secondary: 'border border-slate-300 dark:border-slate-700',
};

type ButtonProps = {
  children: ReactNode;
  type?: 'button' | 'submit';
  variant?: keyof typeof VARIANTS;
  disabled?: boolean;
  onClick?: () => void;
};

export function Button({
  children,
  type = 'button',
  variant = 'primary',
  disabled,
  onClick,
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-md px-4 py-2 font-medium focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 focus-visible:outline-none disabled:opacity-50',
        VARIANTS[variant],
      )}
    >
      {children}
    </button>
  );
}
