import { useState, type ReactNode } from "react";
import { logOut, messageOf } from "../api";
import { duration } from "../format";
import type { Server } from "../useServer";
import { useTitle } from "../useTitle";
import { Button, ButtonLink } from "./Button";
import { CardTabs, type CardPlace } from "./CardTabs";
import { Header } from "./Header";
import { Icon, type IconName } from "./Icon";

/** The pages, by the part of their address after "#". */
const PAGES: { hash: string; title: string; icon: IconName }[] = [
  { hash: "", title: "Overview", icon: "total" },
  { hash: "logs", title: "Logs", icon: "logs" },
  { hash: "settings", title: "Settings", icon: "settings" },
];
/** Used less, so on a phone it is not a tab but stays in the header. */
const SITE_MAP: (typeof PAGES)[number] = { hash: "sitemap", title: "Site map", icon: "dashboard" };

interface Props {
  server: Server;
  /** For the browser's tab and history. */
  title: string;
  /** The part of its address after "#". */
  page: string;
  /** How things are, in a few words, and more about that. */
  lead?: { title: string; about: string };
  /** On a phone, tabs for these cards take the place of those for the pages, which are in the
      header then. */
  cards?: CardPlace[];
  /** A short message at the bottom, or "". */
  toast?: string;
  children: ReactNode;
}

/** What all pages after the login share: the header with the way to the other pages, and
    what is wrong, if anything is. On a phone the way is a row of tabs at the bottom. */
export function Page({ server, title, page, lead, cards, toast = "", children }: Props) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { state, problem } = server;
  useTitle(title);

  async function leave() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await logOut();
      await server.check(); // which shows the login page
    } catch (error) {
      setError(`Still logged in. ${messageOf(error)}`);
    } finally {
      setBusy(false);
    }
  }

  // Without room for the words, a button shows only its icon.
  const square = "max-[1260px]:w-10 max-[1260px]:px-0 touch:max-[1260px]:w-11";
  const words = "max-[1260px]:sr-only";
  return (
    <div className="flex min-h-dvh flex-col">
      <Header
        running={!problem}
        tall={!!cards}
        more={state && !problem ? `for ${duration(state.now - state.started)}` : ""}
      >
        <div className={`flex flex-none gap-1 ${cards ? "phone:justify-between" : ""}`}>
          <nav className="flex gap-1" aria-label="Pages">
            {[...PAGES, SITE_MAP].map(({ hash, title, icon }) => (
              <ButtonLink
                key={hash}
                className={`${square} aria-[current]:bg-surface-2 ${cards || hash === SITE_MAP.hash ? "" : "phone:hidden"}`}
                href={`#${hash}`}
                aria-current={hash === page ? "page" : undefined}
              >
                <Icon name={icon} />
                <span className={words}>{title}</span>
              </ButtonLink>
            ))}
          </nav>
          <Button look="quiet" className={square} busy={busy} onClick={leave}>
            <Icon name="leave" />
            <span className={words}>Log out</span>
          </Button>
        </div>
      </Header>
      <main
        // Gets the keyboard when you come from another page, see useHash.ts.
        tabIndex={-1}
        className="grid grow content-start gap-8 px-(--edge) pb-16 outline-none phone:gap-10 phone:pt-2 phone:pb-10"
      >
        <p
          className="-mt-4 rounded-new-control bg-surface-2 px-[0.9rem] py-[0.6rem] text-warn empty:hidden phone:mt-0"
          role="alert"
        >
          {problem ? `${problem} Below is what it said last.` : error}
        </p>
        {lead && (
          <div className="grid gap-1.5">
            <h2 className="text-[clamp(1.375rem,3vw,2.25rem)] leading-tight font-bold wrap-anywhere">
              {lead.title}
            </h2>
            <p className="max-w-[60rem] text-new-large text-text-muted">{lead.about}</p>
          </div>
        )}
        {children}
      </main>
      <p
        className="fixed bottom-5 left-1/2 z-1 w-max max-w-[calc(100%-2rem)] -translate-x-1/2 rounded-new-control bg-text px-[0.9rem] py-[0.6rem] wrap-anywhere text-bg empty:hidden phone:bottom-[calc(5.25rem+env(safe-area-inset-bottom))]"
        role="status"
      >
        {toast}
      </p>
      {cards ? <CardTabs cards={cards} /> : <PageTabs page={page} />}
    </div>
  );
}

/** On a phone, the way to the other pages. */
function PageTabs({ page }: { page: string }) {
  return (
    <nav
      className="sticky bottom-0 hidden auto-cols-fr grid-flow-col border-t border-border bg-surface-1 pb-[env(safe-area-inset-bottom)] phone:grid"
      aria-label="Tabs"
    >
      {PAGES.map(({ hash, title, icon }) => (
        <a
          key={hash}
          className="group grid min-h-16 place-content-center justify-items-center gap-0.5 border-t-3 border-transparent text-[0.8125rem] text-text-muted -outline-offset-4 aria-[current]:border-accent aria-[current]:font-semibold aria-[current]:text-text"
          href={`#${hash}`}
          aria-current={hash === page ? "page" : undefined}
        >
          <Icon name={icon} className="size-6 group-aria-[current]:text-accent" />
          {title}
        </a>
      ))}
    </nav>
  );
}
