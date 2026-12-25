import type { InputHTMLAttributes } from "react";

interface Props extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
}

export function TextField({ label, ...rest }: Props) {
  return (
    <label className="grid gap-1.5 text-new-body">
      {label}
      <input
        className="min-h-10 touch:min-h-11 w-full rounded-new-control border border-border bg-surface-2 px-3 text-new-body text-text"
        {...rest}
      />
    </label>
  );
}
