// Sorting and grouping connections, the same way as the proxy's own web UI.

import type { Connection } from "../api";
import { withoutPort } from "../format";

export type Column = "from" | "to" | "time" | "down" | "up" | "speed";

export interface Order {
  by: Column;
  /** Smallest first, or A first. */
  up: boolean;
}

/** How long it has been open, in seconds. */
export const age = ({ started }: Connection, now: number) => now - started;

/** The average speed. Under a second, that says little and jumps about. */
export const speed = (amount: number, seconds: number) => amount / Math.max(1, seconds);

/** What a column sorts by. */
function valueOf(connection: Connection, by: Column, now: number): string | number {
  const { client, host, ip, received, sent } = connection;
  switch (by) {
    case "from":
      return client;
    case "to":
      return host || ip;
    case "time":
      return age(connection, now);
    case "down":
      return received;
    case "up":
      return sent;
    case "speed":
      return speed(received + sent, age(connection, now));
  }
}

/** The order after choosing a column. Words start at A and numbers at the largest; choosing
    the same column again turns it round. */
export function choose(order: Order, by: Column): Order {
  if (by === order.by) return { by, up: !order.up };
  return { by, up: by === "from" || by === "to" };
}

export interface Group {
  key: string;
  user: string | null;
  connections: Connection[];
}

/** The connections of each user, or of each address where there was no login. A group comes
    where its first connection would have come on its own. */
export function grouped(connections: Connection[], { by, up }: Order, now: number): Group[] {
  const sorted = [...connections].sort((a, b) => {
    const [x, y] = [valueOf(a, by, now), valueOf(b, by, now)];
    const compared =
      typeof x === "string"
        ? x.localeCompare(String(y), undefined, { numeric: true })
        : x - Number(y);
    return up ? compared : -compared;
  });
  const groups = new Map<string, Group>();
  for (const connection of sorted) {
    const { user, client } = connection;
    // The prefixes keep a user apart from an address that is written the same.
    const key = user === null ? `address ${withoutPort(client)}` : `user ${user}`;
    const group = groups.get(key) ?? { key, user, connections: [] };
    group.connections.push(connection);
    groups.set(key, group);
  }
  return [...groups.values()];
}
