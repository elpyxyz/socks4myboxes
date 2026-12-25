import type { ProxyEvent, State } from "../api";
import { Card } from "../components/Card";
import { Line } from "../components/Line";
import { describe } from "../events";
import { bytes, clock, NO_LOGIN, withoutPort } from "../format";

const SHOWN = 4;

/** The latest things that ended or went wrong. */
export function Activity({ state }: { state: State }) {
  const events = state.events.slice(0, SHOWN);
  return (
    <Card title="Recent activity" icon="activity">
      {events.length === 0 && <p className="text-text-muted">Nothing has happened yet.</p>}
      <ul className="-my-2.5 divide-y divide-border empty:hidden">
        {events.map((event) => {
          const [color, what] = describe(event);
          return (
            <Line
              key={`${event.time} ${event.client}`}
              color={color}
              what={what}
              more={details(event)}
              when={clock(event.time, state.now)}
            />
          );
        })}
      </ul>
    </Card>
  );
}

/** Whose it was, and how much was sent and received or, for a refused login, from where. */
function details({ kind, client, user, sent, received }: ProxyEvent): string {
  const who = user ?? NO_LOGIN;
  if (kind === "login") return `${who}, from ${withoutPort(client)}`;
  return kind === "closed" ? `${who}, ${bytes(sent + received)}` : who;
}
