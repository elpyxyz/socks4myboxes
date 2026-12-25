import type { State } from "../api";
import { Card, Tray } from "../components/Card";
import { Page } from "../components/Page";
import { useToast } from "../components/useToast";
import { ConnectionTable } from "../connections/ConnectionTable";
import { counted } from "../format";
import type { Proxy } from "../useProxy";

/** Who is connected to what through one box. */
export function ConnectionsPage({ proxy, state }: { proxy: Proxy; state: State }) {
  const [toast, say] = useToast();
  const { length } = state.connections;
  return (
    <Page proxy={proxy} page="connections" toast={toast}>
      <Tray>
        <Card
          title={`${length ? counted(length, "connection") : "No connections"} open`}
          icon="now"
        >
          <ConnectionTable state={state} refresh={proxy.check} say={say} />
        </Card>
      </Tray>
    </Page>
  );
}
