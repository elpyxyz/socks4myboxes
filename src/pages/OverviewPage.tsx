import { useState } from "react";
import { logOut, messageOf, type State } from "../api";
import { Button } from "../components/Button";
import { Tray } from "../components/Card";
import { Header } from "../components/Header";
import { Icon } from "../components/Icon";
import { Activity } from "../overview/Activity";
import { Boxes } from "../overview/Boxes";
import { Days } from "../overview/Days";
import { TrafficNow } from "../overview/TrafficNow";
import type { Proxy } from "../useProxy";

/** What your boxes are doing. There is one so far: the proxy on this machine. */
export function OverviewPage({ proxy, state }: { proxy: Proxy; state: State }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const running = !proxy.problem;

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
      <Header running={running}>
        <Button look="quiet" className="mobile:px-3" busy={busy} onClick={leave}>
          <Icon name="leave" className="size-5 mobile:hidden" />
          Log out
        </Button>
      </Header>
      <main className="grid gap-7 px-[4vw] pb-16 mobile:gap-4 mobile:px-5 mobile:pb-10">
        <p className="text-bad empty:hidden" role="alert">
          {proxy.problem ? `${proxy.problem} Below is what it said last.` : error}
        </p>
        <Tray>
          <Boxes state={state} running={running} />
        </Tray>
        <Tray>
          <TrafficNow state={state} running={running} />
        </Tray>
        <Tray>
          <Days state={state} />
          <Activity state={state} />
        </Tray>
      </main>
    </>
  );
}
