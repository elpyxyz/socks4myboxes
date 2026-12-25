import type { ButtonHTMLAttributes } from "react";

const LOOKS = {
  accent:
    "bg-accent border-accent text-accent-ink text-new-body-bold hover:bg-accent-hover hover:border-accent-hover",
  quiet: "border-border text-text text-new-body hover:bg-surface-2 hover:border-text-muted",
};

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  look?: keyof typeof LOOKS;
  /** Its work is going on, so it cannot be pressed again yet. */
  busy?: boolean;
}

export function Button({ look = "accent", busy = false, className = "", ...rest }: Props) {
  return (
    <button
      type="button"
      // Not `disabled`, which would take the keyboard focus away.
      aria-disabled={busy}
      aria-busy={busy}
      className={`min-h-11 cursor-pointer rounded-new-control border px-4 whitespace-nowrap transition-colors active:translate-y-px aria-disabled:cursor-default aria-disabled:opacity-60 ${LOOKS[look]} ${className}`}
      {...rest}
    />
  );
}
