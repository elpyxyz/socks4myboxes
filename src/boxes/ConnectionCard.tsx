import type { Box, BoxConnection } from "../api";
import { Card } from "../components/Card";
import { clock } from "../format";
import { CARDS } from "./cards";
import { PORT, WAYS } from "./ways";

interface Props {
  box: Box;
  connection: BoxConnection;
  now: number;
}

/** How a box reaches the control center, and what to compare on the two machines. */
export function ConnectionCard({ box: { name, way, seen }, connection, now }: Props) {
  const { address, host, key, certificate_ends, added } = connection;
  const rows: [value: string, meaning: string][] = [
    [`${host}:${PORT}`, "Where the box finds this control center."],
  ];
  // Over SSH it always comes from the server itself, which says nothing about the box.
  if (seen && (way === "https" || way === "wireguard"))
    rows.push(
      address
        ? [address, `Where its last report came from: its ${ADDRESS[way]}.`]
        : ["Address not known", "Docker hides where its reports come from."],
    );
  if (certificate_ends) rows.push(certificate(certificate_ends, now));
  if (way === "wireguard")
    rows.push([
      `WireGuard key ${key}`,
      "The public key, so it is safe to show. To check that this is really your box, compare it with the public key that sudo wg show prints there. If the box moved to WireGuard by itself, run docker compose exec tunnel wg show in the folder of the proxy instead.",
    ]);
  if (way === "ssh")
    rows.push([
      `SSH key ${key}`,
      "The fingerprint of its public key, so it is safe to show. To check that this is really your box, compare it with what sudo ssh-keygen -lf /etc/socks4mybox/ssh.key.pub prints there.",
    ]);
  rows.push([clock(added, now), "When you added the box here."]);
  return (
    <Card
      title={`How ${name} connects`}
      {...CARDS.connection}
      about={`Through ${WAYS[way].through}. The box always opens the connection, and both sides prove who they are with a certificate.`}
    >
      <dl>
        {rows.map(([value, meaning]) => (
          <div
            key={meaning}
            className="flex gap-x-8 gap-y-1 border-t border-border py-3 last:pb-0 mobile:flex-col"
          >
            <dt className="w-72 max-w-full flex-none text-new-body-bold wrap-anywhere">{value}</dt>
            <dd className="text-text-muted">{meaning}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

const ADDRESS = {
  https: "address as this server sees it",
  wireguard: "own address in the WireGuard network",
};

/** Boxes get a new one after two thirds of the time. */
function certificate(ends: number, now: number): [string, string] {
  if (ends <= now)
    return [
      "Certificate has run out",
      "The box can no longer prove who it is. Choose New join code on the overview, and join it again.",
    ];
  const day = new Date(ends * 1000).toLocaleDateString([], { dateStyle: "medium" });
  return [
    `Certificate until ${day}`,
    "Works like an ID card for the box. It renews by itself, so there is nothing for you to do.",
  ];
}
