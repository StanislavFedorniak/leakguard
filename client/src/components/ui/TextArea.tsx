import { useId } from 'react';
import { cn } from '@/lib/cn';
import { FIELD_CLASSES } from './field-classes';

type TextAreaProps = {
  label: string;
  hint?: string;
  value: string;
  maxLength: number;
  readOnly?: boolean;
  isCode?: boolean;
  onChange: (value: string) => void;
};

export function TextArea({
  label,
  hint,
  value,
  maxLength,
  readOnly,
  isCode,
  onChange,
}: TextAreaProps) {
  const id = useId();

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <textarea
        id={id}
        rows={3}
        value={value}
        maxLength={maxLength}
        readOnly={readOnly}
        spellCheck={isCode ? false : undefined}
        aria-describedby={hint ? `${id}-hint` : undefined}
        onChange={(event) => onChange(event.target.value)}
        className={cn(FIELD_CLASSES, isCode && 'font-mono text-sm')}
      />
      {hint && (
        <p id={`${id}-hint`} className="text-xs text-slate-600 dark:text-slate-400">
          {hint}
        </p>
      )}
    </div>
  );
}
