import type { InputHTMLAttributes } from "react";

interface Props extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
}

/** For what is no ordinary text, such as a name or a key: the browser leaves it alone. */
export const PLAIN = {
  autoComplete: "off",
  autoCapitalize: "none",
  spellCheck: false,
  required: true,
};

/** For the 6 digits of the second factor. Phones offer a keyboard with digits. */
export const CODE = {
  name: "code",
  inputMode: "numeric",
  autoComplete: "one-time-code",
  maxLength: 20,
  required: true,
} as const;

export function CodeField(props: Props) {
  return <TextField {...CODE} {...props} />;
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
