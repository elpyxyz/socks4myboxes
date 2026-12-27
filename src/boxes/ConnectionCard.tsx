import type { Box, BoxConnection } from "../api";
import { Card } from "../components/Card";
import { Detail } from "../components/Detail";
import { clock, duration } from "../format";
import { PORT, WAYS } from "./ways";

interface Props {
  box: Box;
  connection: BoxConnection;
  now: number;
}

/** How a box reaches the control center, and what to compare on the two machines. */
export function ConnectionCard({ box: { way, seen, report }, connection, now }: Props) {
  const { address, host, key, certificate_ends, added } = connection;
  const rows: [string, string][] = [
    ["Connects through", WAYS[way].through],
    ["Finds the control center at", `${host}:${PORT}`],
  ];
  // Over SSH it always comes from the server itself, which says nothing about the box.
  if (seen && (way === "https" || way === "wireguard"))
    rows.push(["Comes from", address || "Not known, as Docker hides it"]);
  if (seen) rows.push(["Last report", `${duration(now - seen)} ago`]);
  if (certificate_ends) rows.push(["Its certificate", certificate(certificate_ends, now)]);
  if (way === "wireguard") rows.push(["Its WireGuard key", key]);
  if (way === "ssh") rows.push(["Its SSH key", key]);
  rows.push(["Added", clock(added, now)]);
  return (
    <Card title="Connection" icon="lock">
      <dl className="grid grid-cols-3 gap-x-12 gap-y-4 mobile:grid-cols-2 phone:grid-cols-1">
        {rows.map(([title, value]) => (
          <Detail key={title} name={title}>
            {value}
          </Detail>
        ))}
      </dl>
      <p className="text-text-muted">
        The box and the control center both show a certificate, over TLS 1.3. The box always opens
        the connection.
      </p>
      {report?.allows_orders ? (
        <p className="text-text-muted">
          From here you can change its users and end connections
          {report.allows_commands ? "" : ", but nothing else"}. To stop that, choose “Only watch” on
          the settings page of the box’s own web UI.
        </p>
      ) : (
        <p className="text-text-muted">
          You cannot change {report?.allows_commands ? "its users" : "anything on it"} from here. To
          change its users and end connections, choose “Make changes” on the settings page of the
          box’s own web UI. Older versions need an update first.
        </p>
      )}
      {report?.allows_commands && (
        <p className="text-text-muted">
          It allows commands from here as root, which can change anything on it.
        </p>
      )}
    </Card>
  );
}

/** Boxes get a new one after two thirds of the time. */
function certificate(ends: number, now: number): string {
  if (ends <= now) return "Has run out. The box needs a new join code.";
  return `Works until ${new Date(ends * 1000).toLocaleDateString([], { dateStyle: "medium" })}. The box renews it by itself.`;
}
