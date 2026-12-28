import type { ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

/** The pages, by the part of their address after "#". */
const PAGES: { hash: string; title: string; icon: IconName }[] = [
  { hash: "", title: "Overview", icon: "total" },
  { hash: "logs", title: "Logs", icon: "logs" },
  { hash: "settings", title: "Settings", icon: "settings" },
];

const ITEM =
  "flex min-h-12 items-center gap-x-3 rounded-new-control px-4 transition-colors sm:max-lg:flex-col sm:max-lg:justify-center sm:max-lg:gap-y-1 sm:max-lg:px-1 sm:max-lg:py-2 sm:max-lg:text-[0.8125rem] sm:max-lg:leading-tight";
const QUIET = `${ITEM} hover:bg-surface-1 hover:text-text aria-[current]:font-semibold aria-[current]:text-text sm:aria-[current]:bg-surface-2 phone:min-w-11 phone:justify-center phone:px-0`;

/** On a phone, where the pages are: at the bottom, in reach of the thumb, or in a row above
    the page if the bottom is taken. */
const BAR = {
  bottom: {
    nav: "phone:fixed phone:inset-x-0 phone:bottom-0 phone:z-1 phone:grid phone:grid-cols-3 phone:gap-0 phone:border-t phone:border-border phone:bg-surface-1 phone:pb-[env(safe-area-inset-bottom)]",
    item: "phone:min-h-(--tabs) phone:flex-col phone:justify-center phone:gap-y-[0.15rem] phone:rounded-none phone:border-t-3 phone:border-transparent phone:px-0 phone:text-[0.75rem] phone:-outline-offset-4 phone:aria-[current]:border-accent",
  },
  top: {
    nav: "phone:order-last phone:col-span-2 phone:grid phone:grid-cols-3 phone:gap-0",
    item: "phone:min-h-11 phone:justify-center phone:gap-x-1 phone:px-0 phone:text-[0.8125rem] phone:aria-[current]:bg-surface-2",
  },
};

interface Props {
  /** The part of the address after "#" of the page, or of the one that led to it. */
  page: string;
  /** How many boxes there are. */
  boxes: number;
  /** Where the pages are on a phone. */
  onPhone: keyof typeof BAR;
  /** Whether logging out is going on. */
  leaving: boolean;
  onLeave: () => void;
  /** The logo and what belongs to it. */
  children: ReactNode;
}

/** What leads to every page, as in the web UI of a box: a column at the side, with only small
    names where the screen is not wide. */
export function Menu({ page, boxes, onPhone, leaving, onLeave, children }: Props) {
  const bar = BAR[onPhone];
  return (
    <div className="top-0 flex flex-none flex-col gap-8 px-5 py-8 sm:sticky sm:h-dvh sm:w-29 sm:overflow-y-auto sm:max-lg:items-center sm:max-lg:px-2 lg:w-70 phone:grid phone:grid-cols-[minmax(0,1fr)_auto] phone:items-center phone:gap-x-2 phone:gap-y-3 phone:px-(--edge) phone:pt-4 phone:pb-2">
      {children}
      <nav className={`flex flex-col gap-1 self-stretch ${bar.nav}`} aria-label="Pages">
        {PAGES.map(({ hash, title, icon }) => (
          <a
            key={hash}
            className={`group ${ITEM} aria-[current]:font-semibold sm:hover:bg-surface-1 sm:aria-[current]:bg-surface-2 phone:text-text-muted phone:aria-[current]:text-text ${bar.item}`}
            href={`#${hash}`}
            aria-current={hash === page ? "page" : undefined}
          >
            <Icon
              name={icon}
              className="size-6 flex-none text-text-muted group-aria-[current]:text-accent"
            />
            {title}
            {hash === "" && boxes > 0 && (
              <span
                className="ml-auto font-normal text-text-muted max-lg:hidden"
                aria-hidden="true"
                title="Boxes"
              >
                {boxes}
              </span>
            )}
          </a>
        ))}
      </nav>
      <div className="flex flex-col gap-1 self-stretch text-text-muted phone:flex-row phone:gap-0">
        <a className={QUIET} href="#sitemap" aria-current={page === "sitemap" ? "page" : undefined}>
          <Icon name="dashboard" className="size-6 flex-none" />
          <span className="phone:sr-only">Site map</span>
        </a>
        <button
          type="button"
          className={`${QUIET} cursor-pointer aria-disabled:cursor-default aria-disabled:opacity-60`}
          aria-disabled={leaving}
          aria-busy={leaving}
          onClick={onLeave}
        >
          <Icon name="leave" className="size-6 flex-none" />
          <span className="phone:sr-only">Log out</span>
        </button>
      </div>
    </div>
  );
}
