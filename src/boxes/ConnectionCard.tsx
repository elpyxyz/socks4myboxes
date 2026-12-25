import type { Box, BoxConnection, Way } from "../api";
import { Card } from "../components/Card";
import { clock, duration } from "../format";

/** How it gets here. What is inside is the same for all of them. */
const THROUGH: Record<Way, string> = {
  https: "HTTPS",
  wireguard: "WireGuard, with HTTPS inside",
  ssh: "An SSH login, with HTTPS inside",
  tunnel: "Your own SSH tunnel, with HTTPS inside",
};
/** What boxes connect to. See compose.center.yaml. */
const PORT = 7443;

interface Props {
  box: Box;
  connection: BoxConnection;
  now: number;
}

/** How a box reaches the control center, and what to compare on the two machines. */
export function ConnectionCard({ box: { way, seen }, connection, now }: Props) {
  const { address, host, key, certificate_ends, added } = connection;
  const rows: [string, string][] = [
    ["Connects through", THROUGH[way]],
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
          <div key={title}>
            <dt className="text-new-small text-text-muted">{title}</dt>
            <dd className="wrap-anywhere">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-text-muted">
        The box and the control center both show a certificate, over TLS 1.3. The box always opens
        the connection. The control center cannot change anything on it.
      </p>
    </Card>
  );
}

/** Boxes get a new one after two thirds of the time. */
function certificate(ends: number, now: number): string {
  if (ends <= now) return "Has run out. The box needs a new join code.";
  return `Works until ${new Date(ends * 1000).toLocaleDateString([], { dateStyle: "medium" })}. The box renews it by itself.`;
}
