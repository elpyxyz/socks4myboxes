import { useState, type ReactNode } from "react";
import { logOut, messageOf } from "../api";
import { openOf, usersOf } from "../boxes/status";
import { duration } from "../format";
import type { Server } from "../useServer";
import { useTitle } from "../useTitle";
import { Brand } from "./Brand";
import { CardTabs, type CardPlace } from "./CardTabs";
import { Menu } from "./Menu";
import { PageHead, type Head } from "./PageHead";

interface Props {
  server: Server;
  /** For the browser's tab and history. */
  title: string;
  /** The part of its address after "#", or of the page that led to it. */
  page: string;
  head: Head;
  /** On a phone, tabs for these cards take the place of those for the pages, which are above
      the page then. */
  cards?: CardPlace[];
  /** A short message at the bottom, or "". */
  toast?: string;
  children: ReactNode;
}

/** What all pages after the login share: the menu, the top of the page, and what is wrong, if
    anything is. */
export function Page({ server, title, page, head, cards, toast = "", children }: Props) {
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

  return (
    <div className="mx-auto flex max-w-[104rem] phone:flex-col">
      <Menu
        page={page}
        counts={
          state ? { connections: openOf(state.boxes, state.now), users: usersOf(state.boxes) } : {}
        }
        onPhone={cards ? "top" : "bottom"}
        leaving={busy}
        onLeave={() => void leave()}
      >
        <Brand
          running={!problem}
          more={state && !problem ? `for ${duration(state.now - state.started)}` : ""}
          shrinks
        />
      </Menu>
      <main
        // Gets the keyboard when you come from another page, see useHash.ts.
        tabIndex={-1}
        className="flex min-h-dvh min-w-0 grow flex-col px-(--edge) py-10 outline-none sm:pl-4 phone:min-h-0 phone:pt-4 phone:pb-[calc(2.5rem+var(--tabs)+env(safe-area-inset-bottom))]"
      >
        <p
          className="mb-6 rounded-new-control bg-surface-2 px-[0.9rem] py-[0.6rem] text-warn empty:hidden"
          role="alert"
        >
          {problem ? `${problem} Below is what it said last.` : error}
        </p>
        <PageHead {...head} />
        {children}
      </main>
      <p
        className="fixed bottom-5 left-1/2 z-1 w-max max-w-[calc(100%-2rem)] -translate-x-1/2 rounded-new-control bg-text px-[0.9rem] py-[0.6rem] wrap-anywhere text-bg empty:hidden phone:bottom-[calc(1.25rem+var(--tabs)+env(safe-area-inset-bottom))]"
        role="status"
      >
        {toast}
      </p>
      {cards && <CardTabs cards={cards} />}
    </div>
  );
}
