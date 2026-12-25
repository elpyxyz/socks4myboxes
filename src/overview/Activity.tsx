import type { ProxyEvent, State } from "../api";
import { Card } from "../components/Card";
import { bytes, clock, duration, NO_LOGIN, withoutPort } from "../format";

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
            <li key={`${event.time} ${event.client}`} className="flex gap-4 py-2.5">
              <div className="min-w-0 grow">
                <p className={`wrap-anywhere ${color}`}>{what}</p>
                <p className="wrap-anywhere text-new-small text-text-muted">{details(event)}</p>
              </div>
              <time className="max-w-24 flex-none text-right text-new-small text-text-muted">
                {clock(event.time, state.now)}
              </time>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

const LOGIN_PROBLEMS: Record<string, string> = {
  "wrong login": "Wrong username or password",
  "too many wrong logins": "Too many wrong passwords, blocked for a minute",
  "GSSAPI login refused": "Kerberos login refused",
};

/** The color and the words for what happened. */
function describe({ kind, target, detail, seconds }: ProxyEvent): [string, string] {
  if (kind === "login") return ["text-bad", LOGIN_PROBLEMS[detail] ?? "Did not offer a login"];
  if (kind === "failed")
    return ["text-warn", target ? `${target}: ${detail}` : `Bad request: ${detail}`];
  return ["", `${target}, open for ${duration(seconds)}`];
}

/** Whose it was, and how much was sent and received or, for a refused login, from where. */
function details({ kind, client, user, sent, received }: ProxyEvent): string {
  const who = user ?? NO_LOGIN;
  if (kind === "login") return `${who}, from ${withoutPort(client)}`;
  return kind === "closed" ? `${who}, ${bytes(sent + received)}` : who;
}
