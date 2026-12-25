import type { AnchorHTMLAttributes, ButtonHTMLAttributes } from "react";

const SHAPE =
  "inline-flex flex-none cursor-pointer items-center justify-center gap-2 rounded-new-control border whitespace-nowrap transition-colors active:translate-y-px aria-disabled:cursor-default aria-disabled:opacity-60";

const LOOKS = {
  accent:
    "min-h-10 px-[1.1rem] touch:min-h-11 bg-accent border-accent text-accent-ink text-new-body-bold hover:bg-accent-hover hover:border-accent-hover",
  quiet:
    "min-h-10 px-[1.1rem] touch:min-h-11 border-border text-text text-new-body hover:bg-surface-2 hover:border-text-muted",
  small:
    "min-h-9 px-[0.8rem] touch:min-h-11 bg-accent border-accent text-accent-ink text-new-button-small font-semibold hover:bg-accent-hover hover:border-accent-hover",
  /** For what cannot be undone. */
  danger:
    "min-h-10 px-[1.1rem] touch:min-h-11 bg-danger border-danger text-danger-ink text-new-body-bold hover:bg-danger-hover hover:border-danger-hover",
  smallDanger:
    "min-h-9 px-[0.8rem] touch:min-h-11 bg-danger border-danger text-danger-ink text-new-button-small font-semibold hover:bg-danger-hover hover:border-danger-hover",
  smallQuiet:
    "min-h-9 px-[0.8rem] border-border text-text text-new-button-small font-normal hover:bg-surface-2 hover:border-text-muted touch:min-h-11",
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

interface LinkProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  look?: keyof typeof LOOKS;
}

/** A link to another page that looks like a button. */
export function ButtonLink({ look = "quiet", className = "", ...rest }: LinkProps) {
  return <a className={`${SHAPE} ${LOOKS[look]} ${className}`} {...rest} />;
}
