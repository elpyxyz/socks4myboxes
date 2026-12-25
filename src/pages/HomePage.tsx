import { useState } from "react";
import { logOut, messageOf } from "../api";
import { Button } from "../components/Button";
import { Header } from "../components/Header";
import { Panel } from "../components/Panel";
import type { Login } from "../useLogin";

/** Holds the place of the overview of all clients. See docs/plan.md. */
export function HomePage({ login }: { login: Login }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function leave() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await logOut();
      await login.check(); // which shows the login page
    } catch (error) {
      setError(`Still logged in. ${messageOf(error)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Header running={!login.problem}>
        <Button look="quiet" busy={busy} onClick={leave}>
          Log out
        </Button>
      </Header>
      <Panel title="You are logged in">
        <p className="text-text-muted">
          The overview of your clients will be here. Until then, manage the proxy in its web UI.
        </p>
        <p className="text-bad empty:hidden" role="alert">
          {login.problem || error}
        </p>
      </Panel>
    </>
  );
}
