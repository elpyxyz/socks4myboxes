import type { ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

/** The frame around one card or several side by side; on a phone they stand alone. */
export function Tray({ children }: { children: ReactNode }) {
  return (
    <div className="flex gap-2 rounded-new-tray bg-surface-2 p-2 mobile:flex-col phone:gap-10 phone:rounded-none phone:bg-transparent phone:p-0">
      {children}
    </div>
  );
}

interface Props {
  /** For a tab that leads here. */
  id?: string;
  title: string;
  icon?: IconName;
  /** A sentence under the title that says what this is. */
  about?: ReactNode;
  /** A button across from the title. */
  action?: ReactNode;
  children: ReactNode;
}

export function Card({ id, title, icon, about, action, children }: Props) {
  return (
    <section
      id={id}
      className="flex scroll-mt-5 min-w-0 flex-1 flex-col gap-4 rounded-new-panel bg-surface-1 p-6 phone:rounded-none phone:bg-transparent phone:p-0"
      aria-label={title}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-3 text-new-heading">
          {icon && (
            <span className="grid size-9 flex-none place-items-center rounded-xl bg-surface-2 text-accent">
              <Icon name={icon} />
            </span>
          )}
          <span className="min-w-0 wrap-anywhere">{title}</span>
        </h2>
        {action}
      </div>
      {about && <p className="-mt-2 text-text-muted">{about}</p>}
      {children}
    </section>
  );
}
