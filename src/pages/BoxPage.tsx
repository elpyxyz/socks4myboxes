import { useCallback, useEffect, useRef, useState } from "react";
import { getDetails, messageOf, type Box, type Center, type Details } from "../api";
import { BoxLogsCard } from "../boxes/BoxLogsCard";
import { CommandsCard } from "../boxes/CommandsCard";
import { ConnectionCard } from "../boxes/ConnectionCard";
import { Days } from "../boxes/Days";
import { DeleteDialog, Rules } from "../boxes/DeleteDetails";
import { OrdersCard } from "../boxes/OrdersCard";
import { COLUMNS, statusOf } from "../boxes/status";
import { Button } from "../components/Button";
import { Card, Tray } from "../components/Card";
import { Detail } from "../components/Detail";
import { Page } from "../components/Page";
import { useToast } from "../components/useToast";
import { clock } from "../format";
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

  return (
    <Page server={server} title={name} page="" toast={toast}>
      <Tray>
        <Card title={name} icon="connect">
          <p className="-mt-2 text-text-muted">{statusOf(box, now).text}</p>
          {report && (
            <dl className="flex flex-wrap gap-x-12 gap-y-3 rounded-new-control bg-surface-2 p-3 mobile:gap-x-6">
              {COLUMNS.map(({ title, value }) => (
                <Detail key={title} name={title}>
                  {value(report, now)}
                </Detail>
              ))}
            </dl>
          )}
        </Card>
      </Tray>
      {details && (
        <Tray>
          <ConnectionCard box={box} connection={details.connection} now={now} />
        </Tray>
      )}
      <Tray>
        <UsersCard
          center={center}
          box={box}
          details={details}
          problem={error}
          say={say}
          reload={load}
        />
      </Tray>
      {details && second_factor && report && (
        <Tray>
          <CommandsCard box={box} details={details} now={now} reload={load} />
        </Tray>
      )}
      {!!details?.orders.length && (
        <Tray>
          <OrdersCard orders={details.orders} now={now} />
        </Tray>
      )}
      {!!details?.logs.length && (
        <Tray>
          <BoxLogsCard box={name} logs={details.logs} />
        </Tray>
      )}
      <Tray>
        {/* Not for a box that does not send them, or it would look as if there was no traffic. */}
        {details && (details.days.length > 0 || (second_factor && report?.detailed)) && (
          <Days now={now} known={details.days} />
        )}
        <Card title="Stored details" icon="activity">
          <Rules />
          {!!details?.looks.length && (
            <div>
              <p>When visited sites were looked at last</p>
              <ul className="text-text-muted">
                {details.looks.map(({ time, user }) => (
                  <li key={time} className="wrap-anywhere">
                    {clock(time, now)}, {user === null ? "deleted since" : nameOf(user)}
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
              Delete all details of this box
            </Button>
          )}
        </Card>
      </Tray>
      {deleting && (
        <DeleteDialog
          whose={{ box: id }}
          name={name}
          onDeleted={async () => {
            say(`Deleted the details of ${name}`);
            await load();
          }}
          onClose={() => setDeleting(false)}
        />
      )}
    </Page>
  );
}
