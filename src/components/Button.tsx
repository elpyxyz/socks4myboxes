import type { AnchorHTMLAttributes, ButtonHTMLAttributes } from "react";

const SHAPE =
  "inline-flex min-h-11 flex-none cursor-pointer items-center justify-center gap-2 rounded-new-control border px-4 whitespace-nowrap transition-colors active:translate-y-px aria-disabled:cursor-default aria-disabled:opacity-60";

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
      className={`${SHAPE} ${LOOKS[look]} ${className}`}
      {...rest}
    />
  );
}

/** A link to another page that looks like a quiet button. */
export function ButtonLink({ className = "", ...rest }: AnchorHTMLAttributes<HTMLAnchorElement>) {
  return <a className={`${SHAPE} ${LOOKS.quiet} ${className}`} {...rest} />;
}
