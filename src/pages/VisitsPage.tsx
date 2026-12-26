import { useEffect, useState } from "react";
import {
  getVisits,
  giveOrder,
  messageOf,
  type Box,
  type Center,
  type Connection,
  type Visits,
} from "../api";
import { Button, ButtonLink } from "../components/Button";
import { Card, Tray } from "../components/Card";
import { Line } from "../components/Line";
import { Page } from "../components/Page";
import { useToast } from "../components/useToast";
import { describe } from "../events";
import { bytes, clock, duration, withoutPort } from "../format";
import { nameOf, placeOf } from "../places";
import type { Server } from "../useServer";

interface Props {
  server: Server;
  center: Center;
  box: Box;
  user: string;
}

/** How many visits a page can have. The server takes no others. */
const SIZES = [20, 50, 100];

/** What one user of a box visited. Asked for once and not every second, as the server writes
    down every look. */
export function VisitsPage({ server, center: { now, second_factor }, box, user }: Props) {
  const [answer, setAnswer] = useState<Visits>();
  const [size, setSize] = useState(20);
  /** For each page up to this one, the number of the visit it comes after. 0 is the first page. */
  const [starts, setStarts] = useState([0]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [closing, setClosing] = useState<number>();
  const [toast, say] = useToast();
  const { id, name, report } = box;

  useEffect(() => {
    let left = false;
    getVisits(id, user, 20).then(
      (first) => left || setAnswer(first),
      (error) => left || setError(messageOf(error)),
    );
    return () => {
      left = true;
    };
  }, [id, user]);

  async function show(size: number, starts: number[]) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      setAnswer(await getVisits(id, user, size, starts.at(-1)));
      setSize(size);
      setStarts(starts);
    } catch (error) {
      setError(messageOf(error));
    } finally {
      setBusy(false);
    }
  }

  async function disconnect({ id: connection, host }: Pick<Connection, "id" | "host">) {
    if (closing !== undefined) return;
    setClosing(connection);
    setError("");
    try {
      await giveOrder(id, "disconnect", user, { connection });
      say(`Disconnected ${host || "UDP"}`);
      setAnswer(await getVisits(id, user, size, starts.at(-1)));
    } catch (error) {
      setError(messageOf(error));
    } finally {
      setClosing(undefined);
    }
  }

  const { visits = [], more = false, total = 0 } = answer ?? {};
  // What is open now is newer than the rest, so it comes first, on the first page only.
  const connections = starts.length === 1 ? (answer?.connections ?? []) : [];
  const skipped = (starts.length - 1) * size;
  return (
    <Page server={server} page="" toast={toast}>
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
            {connections.map(({ id: connection, client, host, port, started, sent, received }) => (
              <Line
                key={connection}
                what={`${host ? `${host}:${port}` : "UDP"}, open for ${duration(now - started)}`}
                more={`From ${withoutPort(client)}, ${bytes(sent + received)} so far`}
                when="Open now"
              >
                {second_factor && report?.allows_orders && (
                  <Button
                    look="smallDanger"
                    aria-label={`Disconnect ${host || "UDP"}`}
                    busy={closing !== undefined}
                    onClick={() => disconnect({ id: connection, host })}
                  >
                    Disconnect
                  </Button>
                )}
              </Line>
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
          {total > 0 && (
            <nav aria-label="Pages" className="flex flex-wrap items-center gap-x-4 gap-y-3">
              <p className="grow text-text-muted" aria-live="polite">
                {visits.length > 0 && `${skipped + 1} to ${skipped + visits.length} of `}
                {total}
              </p>
              <label className="flex items-center gap-2 text-text-muted">
                Per page
                <select
                  className="min-h-9 touch:min-h-11 rounded-new-control border border-border bg-surface-2 px-2 text-text"
                  value={size}
                  onChange={(event) => show(Number(event.target.value), [0])}
                >
                  {SIZES.map((each) => (
                    <option key={each}>{each}</option>
                  ))}
                </select>
              </label>
              <div className="flex gap-2">
                <Button
                  look="smallQuiet"
                  busy={busy || starts.length === 1}
                  onClick={() => starts.length > 1 && show(size, starts.slice(0, -1))}
                >
                  Newer
                </Button>
                <Button
                  look="smallQuiet"
                  busy={busy || !more}
                  onClick={() => more && show(size, [...starts, visits.at(-1)!.number])}
                >
                  Older
                </Button>
              </div>
            </nav>
          )}
        </Card>
      </Tray>
    </Page>
  );
}
