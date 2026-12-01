import { useId } from 'react';
import { cn } from '@/lib/cn';
import { FIELD_CLASSES } from './field-classes';

type TextFieldProps = {
  label: string;
  hint?: string;
  error?: string;
  value: string;
  maxLength: number;
  /** For code: no correction of the text, a monospaced font. */
  isCode?: boolean;
  onChange: (value: string) => void;
};

export function TextField({
  label,
  hint,
  error,
  value,
  maxLength,
  isCode = false,
  onChange,
}: TextFieldProps) {
  const id = useId();
  const described = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ');

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <input
        id={id}
        type="text"
        value={value}
        maxLength={maxLength}
        autoComplete="off"
        {...(isCode && { spellCheck: false, autoCapitalize: 'off', autoCorrect: 'off' })}
        aria-invalid={error ? true : undefined}
        aria-describedby={described || undefined}
        onChange={(event) => onChange(event.target.value)}
        className={cn(FIELD_CLASSES, isCode && 'font-mono text-sm')}
      />
      {hint && (
        <p id={`${id}-hint`} className="text-xs text-slate-600 dark:text-slate-400">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="text-sm text-red-700 dark:text-red-300">
          {error}
        </p>
      )}
    </div>
  );
}
