import type { ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

/** The frame around one card or several, side by side or `stacked`; on a phone they stand
    alone. The last one of a stack fills up the rest. */
export function Tray({ stacked, children }: { stacked?: boolean; children: ReactNode }) {
  return (
    <div
      className={`flex gap-2 rounded-new-tray bg-surface-2 p-2 mobile:flex-col phone:gap-10 phone:rounded-none phone:bg-transparent phone:p-0 ${stacked ? "min-w-0 flex-col *:flex-none *:last:grow" : ""}`}
    >
      {children}
    </div>
  );
}

interface Props {
  title: string;
  icon: IconName;
  /** A button across from the title. */
  action?: ReactNode;
  children: ReactNode;
}

export function Card({ title, icon, action, children }: Props) {
  return (
    <section
      className="flex min-w-0 flex-1 flex-col gap-4 rounded-new-panel bg-surface-1 p-6 phone:rounded-none phone:bg-transparent phone:p-0"
      aria-label={title}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-3 text-new-heading">
          <span className="grid size-9 flex-none place-items-center rounded-xl bg-surface-2 text-accent">
            <Icon name={icon} />
          </span>
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}
