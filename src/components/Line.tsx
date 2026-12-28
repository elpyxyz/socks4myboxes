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
    <li className="flex items-start gap-4 py-2.5 phone:flex-wrap phone:items-center phone:gap-y-1.5 phone:last:pb-0">
      <div className="min-w-0 grow phone:w-full">
        <p className={`wrap-anywhere whitespace-pre-wrap ${color}`}>{what}</p>
        <p className="wrap-anywhere text-new-small text-text-muted">{more}</p>
      </div>
      <time className="flex-none text-right text-new-small text-text-muted phone:grow phone:text-left">
        {when}
      </time>
      {children}
    </li>
  );
}
