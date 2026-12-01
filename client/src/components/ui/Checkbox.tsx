import type { ReactNode } from 'react';

type CheckboxProps = {
  label: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
};

export function Checkbox({ label, checked, disabled, onChange }: CheckboxProps) {
  return (
    <label className="flex min-w-0 items-start gap-2">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-1 size-4 shrink-0 accent-emerald-700 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none"
      />
      <span className="min-w-0 break-words">{label}</span>
    </label>
  );
}
