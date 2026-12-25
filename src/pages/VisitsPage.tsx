import { useEffect, useState, type ReactNode } from "react";
import { getVisits, messageOf, type Box, type Center, type Visits } from "../api";
import { Button, ButtonLink } from "../components/Button";
import { Card, Tray } from "../components/Card";
import { Page } from "../components/Page";
import { describe } from "../events";
import { bytes, clock, duration, withoutPort } from "../format";
import { nameOf, placeOf } from "../places";
import type { Proxy } from "../useProxy";

interface Props {
  proxy: Proxy;
  center: Center;
  box: Box;
  user: string;
}

/** What one user of a box visited. Asked for once and not every second, as the server writes
    down every look. */
export function VisitsPage({ proxy, center: { now }, box, user }: Props) {
  const [answer, setAnswer] = useState<Visits>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { id, name } = box;

  useEffect(() => {
    let left = false;
    getVisits(id, user).then(
      (first) => left || setAnswer(first),
      (error) => left || setError(messageOf(error)),
    );
    return () => {
      left = true;
    };
  }, [id, user]);

  async function showOlder() {
    if (busy || !answer) return;
    setBusy(true);
    setError("");
    try {
      const older = await getVisits(id, user, answer.visits.at(-1)!.number);
      setAnswer({ ...answer, visits: [...answer.visits, ...older.visits], more: older.more });
    } catch (error) {
      setError(messageOf(error));
    } finally {
      setBusy(false);
    }
  }

  const { connections = [], visits = [], more = false } = answer ?? {};
  return (
    <Page proxy={proxy} page="">
      <Tray>
        <Card
          title={user ? `Visited sites of ${user}` : "Visited sites without a user"}
          icon="activity"
          action={<ButtonLink href={placeOf(id)}>Back to {name}</ButtonLink>}
        >
          <p className="-mt-2 text-text-muted">
            On {name}, in the last 30 days. Every look at this page is recorded.
          </p>
          <p className="text-bad empty:hidden" role="alert">
            {error}
          </p>
          {answer && !connections.length && !visits.length && (
            <p>Nothing is stored of {user ? nameOf(user) : "programs without a login"}.</p>
          )}
          <ul className="divide-y divide-border border-t border-border empty:hidden">
            {connections.map(({ client, host, port, started, sent, received }) => (
              <Line
                key={`${client} ${started}`}
                what={`${host ? `${host}:${port}` : "UDP"}, open for ${duration(now - started)}`}
                more={`From ${withoutPort(client)}, ${bytes(sent + received)} so far`}
                when="Open now"
              />
            ))}
            {visits.map((visit) => {
              const [color, what] = describe(visit);
              const moved = visit.kind === "closed" && `, ${bytes(visit.sent + visit.received)}`;
              return (
                <Line
                  key={visit.number}
                  color={color}
                  what={what}
                  more={`From ${withoutPort(visit.client)}${moved || ""}`}
                  when={clock(visit.time, now)}
                />
              );
            })}
          </ul>
          {more && (
            <Button look="quiet" className="self-start" busy={busy} onClick={showOlder}>
              Show older
            </Button>
          )}
        </Card>
      </Tray>
    </Page>
  );
}

interface LineProps {
  color?: string;
  what: string;
  more: string;
  when: ReactNode;
}

function Line({ color = "", what, more, when }: LineProps) {
  return (
    <li className="flex gap-4 py-2.5">
      <div className="min-w-0 grow">
        <p className={`wrap-anywhere ${color}`}>{what}</p>
        <p className="wrap-anywhere text-new-small text-text-muted">{more}</p>
      </div>
      <time className="max-w-32 flex-none text-right text-new-small text-text-muted">{when}</time>
    </li>
  );
}
