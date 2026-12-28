import type { ReactNode } from "react";
import { Icon, type IconName } from "../icons/Icon";

const GAP = "gap-10 sm:gap-2";
/** On a phone it loses its card, as there is no room for the padding. */
const CARD =
  "flex min-w-0 flex-col gap-4 rounded-new-panel bg-surface-1 p-6 last:grow phone:rounded-none phone:bg-transparent phone:p-0";

/** What the cards of a page lie on. It fills the screen unless it is told not to. */
export function Tray({ grows = true, children }: { grows?: boolean; children: ReactNode }) {
  return (
    <div
      className={`flex min-w-0 flex-col ${grows ? "grow" : ""} sm:rounded-new-tray sm:bg-surface-2 sm:p-2 ${GAP}`}
    >
      {children}
    </div>
  );
}

/** Two columns beside each other, or below each other where there is no room. With `aside`,
    the second is narrower. */
export function Beside({ aside = false, children }: { aside?: boolean; children: ReactNode }) {
  return (
    <div
      className={`grid grid-cols-[minmax(0,1fr)] last:grow ${GAP} ${aside ? "xl:grid-cols-[minmax(0,1fr)_22rem]" : "xl:grid-cols-2"}`}
    >
      {children}
    </div>
  );
}

export function Column({ children }: { children: ReactNode }) {
  return <div className={`flex min-w-0 flex-col ${GAP}`}>{children}</div>;
}

/** A card without a heading, where the top of the page says what it is. */
export function Sheet({ name, children }: { name?: string; children: ReactNode }) {
  return (
    <section className={CARD} aria-label={name}>
      {children}
    </section>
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
    <section id={id} className={`scroll-mt-5 ${CARD}`} aria-label={title}>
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
