import type { State } from "../api";
import { Tray } from "../components/Card";
import { Page } from "../components/Page";
import { Activity } from "../overview/Activity";
import { Boxes } from "../overview/Boxes";
import { Days } from "../overview/Days";
import { TrafficNow } from "../overview/TrafficNow";
import type { Proxy } from "../useProxy";

/** What your boxes are doing. There is one so far: the proxy on this machine. */
export function OverviewPage({ proxy, state }: { proxy: Proxy; state: State }) {
  const running = !proxy.problem;
  return (
    <Page proxy={proxy} page="">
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
    </Page>
  );
}
