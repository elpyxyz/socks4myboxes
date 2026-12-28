import type { ReactNode } from "react";

interface Props {
  name: string;
  /** Its width in the grid. */
  className?: string;
  children: ReactNode;
}

/** A value with its name above it. Goes into a <dl>. */
export function Detail({ name, className, children }: Props) {
  return (
    <div className={className}>
      <dt className="text-new-small text-text-muted">{name}</dt>
      <dd className="wrap-anywhere">{children}</dd>
    </div>
  );
}
