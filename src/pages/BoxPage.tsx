import { useCallback, useEffect, useRef, useState } from "react";
import { getDetails, messageOf, type Box, type Center, type Details } from "../api";
import { BoxLogsCard } from "../boxes/BoxLogsCard";
import { CARDS } from "../boxes/cards";
import { Checks } from "../boxes/Checks";
import { CommandsCard } from "../boxes/CommandsCard";
import { ConnectionCard } from "../boxes/ConnectionCard";
import { Days } from "../boxes/Days";
import { DeleteDialog, Stored } from "../boxes/DeleteDetails";
import { OrdersCard } from "../boxes/OrdersCard";
import { mayRunCommands, PermissionsCard } from "../boxes/PermissionsCard";
import { FIGURES, statusOf } from "../boxes/status";
import { Button } from "../components/Button";
import { Beside, Card, Column, Sheet, Tray } from "../components/Card";
import { Monogram } from "../components/Monogram";
import { Page } from "../components/Page";
import { useToast } from "../components/useToast";
import { clock, counted } from "../format";
import { nameOf } from "../places";
import type { Server } from "../useServer";
import { UsersCard } from "../users/UsersCard";

interface Props {
  server: Server;
  center: Center;
  box: Box;
}

/** One box and its users. What they visited is on a page of its own. */
export function BoxPage({ server, center, box }: Props) {
  const [details, setDetails] = useState<Details>();
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [toast, say] = useToast();
  const { id, name, report, seen } = box;
  const { now, second_factor } = center;
  const { state, is, about } = statusOf(box, now);

  const latest = useRef(0);
  const load = useCallback(async () => {
    // A later question, such as after deleting, makes the answer to this one outdated.
    const mine = ++latest.current;
    try {
      const answer = await getDetails(id);
      if (mine !== latest.current) return;
      setDetails(answer);
      setError("");
    } catch (error) {
      if (mine === latest.current) setError(messageOf(error));
    }
  }, [id]);
  // Again after each report.
  useEffect(() => void load(), [load, seen, second_factor]);

  const showsCommands =
    details && (mayRunCommands(box, second_factor) || details.commands.length > 0);
  const showsOrders = details && details.orders.length > 0;
  const showsLogs = details && details.logs.length > 0;
  // Not for a box that does not send them, or it would look as if there was no traffic.
  const showsDays = details && (details.days.length > 0 || (second_factor && report?.detailed));
  // In the order that they have below.
  const cards = [
    report && CARDS.permissions,
    showsCommands && CARDS.commands,
    CARDS.users,
    showsOrders && CARDS.orders,
    showsLogs && CARDS.logs,
    showsDays && CARDS.days,
    CARDS.stored,
    details && CARDS.connection,
  ].filter((card) => !!card);

  return (
    <Page
      server={server}
      title={name}
      page=""
      head={{
        title: `${name} ${is}`,
        about:
          state === "working"
            ? `${about} It does so every minute. If it stays silent for 3 minutes, this page tells you.`
            : about,
        mark: <Monogram name={name} className="size-16 rounded-new-panel text-new-heading" />,
      }}
      cards={cards}
      toast={toast}
    >
      <Tray>
        {state === "silent" && (
          <Sheet>
            <Checks name={name} />
          </Sheet>
        )}
        {report && (
          <Sheet>
            <dl className="grid grid-cols-4 gap-x-6 gap-y-4 mobile:grid-cols-2">
              {FIGURES.map(({ title, value, noun, about }) => {
                const figure = value(report, now);
                return (
                  <div key={title}>
                    <dt className="text-new-heading">
                      {typeof figure === "number" && noun ? counted(figure, noun) : figure}
                    </dt>
                    <dd className="text-new-small text-text-muted">{about}</dd>
                  </div>
                );
              })}
            </dl>
          </Sheet>
        )}
        <Beside aside>
          <Column>
            {report && (
              <PermissionsCard
                box={box}
                report={report}
                secondFactor={second_factor}
                authority={details?.authority}
              />
            )}
            {showsCommands && <CommandsCard box={box} details={details} now={now} reload={load} />}
            <UsersCard
              center={center}
              box={box}
              details={details}
              problem={error}
              say={say}
              reload={load}
            />
            {showsOrders && <OrdersCard orders={details.orders} now={now} />}
            {showsLogs && <BoxLogsCard box={name} logs={details.logs} />}
            {showsDays && <Days name={name} now={now} known={details.days} />}
          </Column>
          <Column>
            <Card title={`What is stored about ${name}`} {...CARDS.stored}>
              <Stored />
              {!!details?.looks.length && (
                <div>
                  <p>When you last looked at visited sites</p>
                  <ul className="text-text-muted">
                    {details.looks.map(({ time, user }) => (
                      <li key={time} className="wrap-anywhere">
                        {clock(time, now)}, those of{" "}
                        {user === null ? "a user whose history you deleted since" : nameOf(user)}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {details?.stored && (
                <Button
                  look="danger"
                  className="self-start phone:self-stretch"
                  onClick={() => setDeleting(true)}
                >
                  Delete all history of this box
                </Button>
              )}
            </Card>
            {details && <ConnectionCard box={box} connection={details.connection} now={now} />}
          </Column>
        </Beside>
      </Tray>
      {deleting && (
        <DeleteDialog
          whose={{ box: id }}
          name={name}
          onDeleted={async () => {
            say(`Deleted the history of ${name}`);
            await load();
          }}
          onClose={() => setDeleting(false)}
        />
      )}
    </Page>
  );
}
