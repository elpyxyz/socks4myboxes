import type { State } from "../api";
import { Card, Tray } from "../components/Card";
import { Page } from "../components/Page";
import { ConnectionTable } from "../connections/ConnectionTable";
import { counted } from "../format";
import type { Proxy } from "../useProxy";

/** Who is connected to what through one box. */
export function ConnectionsPage({ proxy, state }: { proxy: Proxy; state: State }) {
  const { length } = state.connections;
  return (
    <Page proxy={proxy}>
      <nav className="-mb-3 flex gap-2 mobile:mb-0" aria-label="Where you are">
        <a className="text-accent hover:underline" href="#">
          Your boxes
        </a>
        <span className="text-text-muted" aria-hidden="true">
          /
        </span>
        <span aria-current="page">This machine</span>
      </nav>
      <Tray>
        <Card title={`${length ? counted(length, "connection") : "No connections"} open`} icon="now">
          <ConnectionTable state={state} refresh={proxy.check} />
        </Card>
      </Tray>
    </Page>
  );
}
