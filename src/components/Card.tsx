import type { ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

/** The frame around one card or several side by side; on a phone they stand alone. */
export function Tray({ children }: { children: ReactNode }) {
  return (
    <div className="flex gap-2 rounded-new-tray bg-surface-2 p-2 mobile:flex-col mobile:gap-4 mobile:bg-transparent mobile:p-0">
      {children}
    </div>
  );
}

interface Props {
  title: string;
  icon: IconName;
  children: ReactNode;
}

export function Card({ title, icon, children }: Props) {
  return (
    <section
      className="flex min-w-0 flex-1 flex-col gap-4 rounded-new-panel bg-surface-1 p-6 mobile:p-5"
      aria-label={title}
    >
      <h2 className="flex items-center gap-3 text-new-heading">
        <span className="grid size-9 flex-none place-items-center rounded-xl bg-surface-2 text-accent">
          <Icon name={icon} />
        </span>
        {title}
      </h2>
      {children}
    </section>
  );
}
