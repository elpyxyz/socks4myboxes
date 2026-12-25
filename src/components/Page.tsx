import { useState, type ReactNode } from "react";
import { logOut, messageOf } from "../api";
import type { Proxy } from "../useProxy";
import { Button } from "./Button";
import { Header } from "./Header";
import { Icon } from "./Icon";

/** What all pages after the login share: the header with Log out, and what is wrong, if
    anything is. */
export function Page({ proxy, children }: { proxy: Proxy; children: ReactNode }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function leave() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await logOut();
      await proxy.check(); // which shows the login page
    } catch (error) {
      setError(`Still logged in. ${messageOf(error)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Header running={!proxy.problem}>
        <Button look="quiet" className="mobile:px-3" busy={busy} onClick={leave}>
          <Icon name="leave" className="size-5 mobile:hidden" />
          Log out
        </Button>
      </Header>
      <main className="grid gap-7 px-[4vw] pb-16 mobile:gap-4 mobile:px-5 mobile:pb-10">
        <p className="text-bad empty:hidden" role="alert">
          {proxy.problem ? `${proxy.problem} Below is what it said last.` : error}
        </p>
        {children}
      </main>
    </>
  );
}
