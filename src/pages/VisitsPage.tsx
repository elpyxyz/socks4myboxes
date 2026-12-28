import { useCallback } from "react";
import { getVisits } from "../api";
import { giveOrder } from "../orders";
import type { Box, Center, Connection } from "../types";
import { mayChangeUsers } from "../boxes/status";
import { Button, ButtonLink } from "../components/form/Button";
import { Sheet, Tray } from "../components/page/Card";
import { ErrorLine } from "../components/text/ErrorLine";
import { Line } from "../components/text/Line";
import { Monogram } from "../components/icons/Monogram";
import { Page } from "../components/page/Page";
import { Pager } from "../components/table/Pager";
import { Problem } from "../components/text/Problem";
import { useToast } from "../components/page/useToast";
import { describe } from "../events";
import { bytes, clock, duration, withoutPort } from "../format";
import { nameOf, placeOf } from "../places";
import { useBusy } from "../useBusy";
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
  const { id, name } = box;
  const load = useCallback(
    (most: number, before: number) => getVisits(id, user, most, before),
    [id, user],
  );
  const { answer, isFirst, problem, retry, reload, pager } = usePages(load, ({ visits }) => visits);
  const { busy, error, run } = useBusy();
  const [toast, say] = useToast();

  const disconnect = ({ id: connection, host }: Pick<Connection, "id" | "host">) =>
    run(async () => {
      await giveOrder(id, "disconnect", user, { connection });
      say(`Disconnected ${host || "UDP"}`);
      await reload();
    });

  const { visits = [] } = answer ?? {};
  // What is open now is newer than the rest, so it comes first, on the first page only.
  const connections = isFirst ? (answer?.connections ?? []) : [];
  const title = `Sites visited by ${nameOf(user)}`;
  return (
    <Page
      server={server}
      title={title}
      page=""
      head={{
        title,
        about: `What they connected to through ${name} in the last 30 days, latest first. This is private to them, so the page of ${name} shows when you last looked.`,
        mark: <Monogram name={user} className="size-16 rounded-new-panel text-new-heading" />,
        actions: <ButtonLink href={placeOf(id)}>Back to {name}</ButtonLink>,
      }}
      toast={toast}
    >
      <Tray>
        <Sheet name="Visited sites">
          <ErrorLine text={error} />
          <Problem text={problem} loading={!answer} onRetry={retry} />
          {answer && !connections.length && !visits.length && (
            <p>Nothing is stored about {nameOf(user)}.</p>
          )}
          <ul className="divide-y divide-border border-t border-border empty:hidden">
            {connections.map(({ id: connection, client, host, port, started, sent, received }) => (
              <Line
                key={connection}
                what={`${host ? `${host}:${port}` : "UDP"}, open for ${duration(now - started)}`}
                more={`From ${withoutPort(client)}, ${bytes(sent + received)} so far`}
                when="Open now"
              >
                {mayChangeUsers(box, second_factor) && (
                  <Button
                    look="smallDanger"
                    aria-label={`Disconnect ${host || "UDP"}`}
                    busy={busy}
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
        </Sheet>
      </Tray>
    </Page>
  );
}
