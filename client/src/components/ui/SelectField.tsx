import { useId } from 'react';
import { cn } from '@/lib/cn';
import { FIELD_CLASSES } from './field-classes';

type SelectFieldProps<Value extends string> = {
  label: string;
  /** The options tell what the field is about; the label is left to screen readers. */
  hideLabel?: boolean;
  value: Value;
  options: readonly { value: Value; label: string }[];
  onChange: (value: Value) => void;
};

export function SelectField<Value extends string>({
  label,
  hideLabel = false,
  value,
  options,
  onChange,
}: SelectFieldProps<Value>) {
  const id = useId();

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className={cn('text-sm font-medium', hideLabel && 'sr-only')}>
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(event) => {
          const chosen = options.find((option) => option.value === event.target.value);
          if (chosen) {
            onChange(chosen.value);
          }
        }}
        className={FIELD_CLASSES}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}
