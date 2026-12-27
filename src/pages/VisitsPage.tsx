import { useCallback, useState } from "react";
import { getVisits, giveOrder, messageOf, type Box, type Center, type Connection } from "../api";
import { Button, ButtonLink } from "../components/Button";
import { Card, Tray } from "../components/Card";
import { Line } from "../components/Line";
import { Page } from "../components/Page";
import { Pager } from "../components/Pager";
import { Problem } from "../components/Problem";
import { useToast } from "../components/useToast";
import { describe } from "../events";
import { bytes, clock, duration, withoutPort } from "../format";
import { nameOf, placeOf } from "../places";
import { usePages } from "../usePages";
import type { Server } from "../useServer";

interface Props {
  server: Server;
  center: Center;
  box: Box;
  user: string;
}

/** What one user of a box visited. Asked for once and not every second, as the server writes
    down every look. */
export function VisitsPage({ server, center: { now, second_factor }, box, user }: Props) {
  const { id, name, report } = box;
  const load = useCallback(
    (most: number, before: number) => getVisits(id, user, most, before),
    [id, user],
  );
  const { answer, isFirst, problem, retry, reload, pager } = usePages(load, ({ visits }) => visits);
  const [refusal, setRefusal] = useState("");
  const [closing, setClosing] = useState<number>();
  const [toast, say] = useToast();

  async function disconnect({ id: connection, host }: Pick<Connection, "id" | "host">) {
    if (closing !== undefined) return;
    setClosing(connection);
    setRefusal("");
    try {
      await giveOrder(id, "disconnect", user, { connection });
      say(`Disconnected ${host || "UDP"}`);
      await reload();
    } catch (error) {
      setRefusal(messageOf(error));
    } finally {
      setClosing(undefined);
    }
  }

  const { visits = [] } = answer ?? {};
  // What is open now is newer than the rest, so it comes first, on the first page only.
  const connections = isFirst ? (answer?.connections ?? []) : [];
  const title = user ? `Visited sites of ${user}` : "Visited sites without a user";
  return (
    <Page server={server} title={title} page="" toast={toast}>
      <Tray>
        <Card
          title={title}
          icon="activity"
          action={<ButtonLink href={placeOf(id)}>Back to {name}</ButtonLink>}
        >
          <p className="-mt-2 text-text-muted">
            On {name}, in the last 30 days. Every look at this page is recorded.
          </p>
          <p className="text-bad empty:hidden" role="alert">
            {refusal}
          </p>
          <Problem text={problem} onRetry={retry} />
          {!answer && !problem && <p>Loading</p>}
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
          <Pager {...pager} />
        </Card>
      </Tray>
    </Page>
  );
}
