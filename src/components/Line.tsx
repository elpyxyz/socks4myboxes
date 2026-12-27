import type { ReactNode } from "react";

interface Props {
  color?: string;
  what: ReactNode;
  more: string;
  when: string;
  /** A button, if something can be done about it. */
  children?: ReactNode;
}

/** Something that happened, in a list of such. */
export function Line({ color = "", what, more, when, children }: Props) {
  return (
    <li className="flex items-start gap-4 py-2.5">
      <div className="min-w-0 grow">
        <p className={`wrap-anywhere whitespace-pre-wrap ${color}`}>{what}</p>
        <p className="wrap-anywhere text-new-small text-text-muted">{more}</p>
      </div>
      <time className="flex-none text-right phone:max-w-32 text-new-small text-text-muted">
        {when}
      </time>
      {children}
    </li>
  );
}
