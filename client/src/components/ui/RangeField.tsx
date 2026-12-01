import { useId } from 'react';

type RangeFieldProps = {
  label: string;
  hint?: string;
  value: number;
  /** The value for people. */
  text: string;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
};

export function RangeField({
  label,
  hint,
  value,
  text,
  min,
  max,
  step,
  onChange,
}: RangeFieldProps) {
  const id = useId();

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <div className="flex items-center gap-3">
        <input
          id={id}
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          aria-valuetext={text}
          aria-describedby={hint ? `${id}-hint` : undefined}
          onChange={(event) => onChange(Number(event.target.value))}
          className="min-w-0 flex-1 accent-emerald-700"
        />
        <span aria-hidden="true" className="w-10 shrink-0 text-right">
          {text}
        </span>
      </div>
      {hint && (
        <p id={`${id}-hint`} className="text-xs text-slate-600 dark:text-slate-400">
          {hint}
        </p>
      )}
    </div>
  );
}
