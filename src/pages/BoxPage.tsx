import { useCallback, useEffect, useState } from "react";
import {
  getDetails,
  giveOrder,
  messageOf,
  type Box,
  type BoxUser,
  type Center,
  type Details,
} from "../api";
import { BoxLogsCard } from "../boxes/BoxLogsCard";
import { ConnectionCard } from "../boxes/ConnectionCard";
import { Days } from "../boxes/Days";
import { DeleteDialog, Rules } from "../boxes/DeleteDetails";
import { OrdersCard } from "../boxes/OrdersCard";
import { COLUMNS, statusOf } from "../boxes/status";
import { Button, ButtonLink } from "../components/Button";
import { Card, Tray } from "../components/Card";
import { Detail } from "../components/Detail";
import { Icon } from "../components/Icon";
import { Page } from "../components/Page";
import { useToast } from "../components/useToast";
import { bytes, clock, counted } from "../format";
import { nameOf, placeOf } from "../places";
import type { Server } from "../useServer";
import { AddDialog, PasswordDialog, RemoveDialog, type UserActions } from "../users/UserDialogs";
import { UserRow } from "../users/UserRow";

interface Props {
  server: Server;
  center: Center;
  box: Box;
}

/** One box and its users. What they visited is on a page of its own. */
export function BoxPage({ server, center, box }: Props) {
  const [details, setDetails] = useState<Details>();
  const [error, setError] = useState("");
  /** Whose details to delete, once you agree. */
  const [deleting, setDeleting] = useState<{
    whose: { box: number; user?: string };
    name: string;
  }>();
  /** Which other dialog is open, and for whom. */
  const [open, setOpen] = useState<{ what: "add" | "password" | "remove"; name: string }>();
  const [toast, say] = useToast();
  const { id, name, report, seen } = box;
  const { now, second_factor } = center;

  const load = useCallback(async () => {
    try {
      setDetails(await getDetails(id));
      setError("");
    } catch (error) {
      setError(messageOf(error));
    }
  }, [id]);
  // Again after each report.
  useEffect(() => void load(), [load, seen, second_factor]);

  const mayChange = second_factor && !!report?.allows_orders;
  const actions: UserActions = {
    add: (user, password) => giveOrder(id, "add_user", user, { password }),
    change: (user, password) => giveOrder(id, "change_password", user, { password }),
    remove: (user) => giveOrder(id, "remove_user", user),
  };
  const dialog = {
    actions,
    onDone: async (text: string) => {
      say(text);
      await load();
    },
    onClose: () => {
      setOpen(undefined);
      void load(); // also what failed is in the list of changes
    },
  };

  return (
    <Page server={server} page="" toast={toast}>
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
        <Card
          title="Users"
          icon="users"
          action={
            mayChange && (
              <Button onClick={() => setOpen({ what: "add", name: "" })}>
                <Icon name="add" />
                Add user
              </Button>
            )
          }
        >
          <p className="text-bad empty:hidden" role="alert">
            {error}
          </p>
          <p className="text-text-muted empty:hidden">{details && note(center, box, details)}</p>
          {!second_factor && (
            <ButtonLink className="self-start" href="#settings">
              Settings
            </ButtonLink>
          )}
          <ul className="empty:hidden">
            {details?.users.map((user) => (
              <Row
                key={user.name}
                box={id}
                user={user}
                onChange={
                  mayChange && user.known ? (what) => setOpen({ what, name: user.name }) : undefined
                }
                onDelete={() =>
                  setDeleting({ whose: { box: id, user: user.name }, name: nameOf(user.name) })
                }
              />
            ))}
          </ul>
        </Card>
      </Tray>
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
        {!!(details?.days.length || (second_factor && report?.detailed)) && (
          <Days now={now} known={details?.days ?? []} />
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
              onClick={() => setDeleting({ whose: { box: id }, name })}
            >
              Delete all details of this box
            </Button>
          )}
        </Card>
      </Tray>
      {open?.what === "add" && <AddDialog {...dialog} />}
      {open?.what === "password" && <PasswordDialog name={open.name} {...dialog} />}
      {open?.what === "remove" && (
        <RemoveDialog
          name={open.name}
          last={!!report?.needs_login && report.users <= 1}
          {...dialog}
        />
      )}
      {deleting && (
        <DeleteDialog
          {...deleting}
          onDeleted={async () => {
            say(`Deleted the details of ${deleting.name}`);
            await load();
          }}
          onClose={() => setDeleting(undefined)}
        />
      )}
    </Page>
  );
}

/** Why there is less to see than there could be, or "". */
function note(center: Center, { report }: Box, { stored, users }: Details): string {
  if (!center.second_factor)
    return "User names and visited sites are not stored or shown while your second factor is off. Turn it on in Settings.";
  if (!report) return "Nothing yet. The box has not reported.";
  if (!report.detailed)
    return (
      "This box sends only totals, so it does not say who visits what." +
      (stored ? " What it sent before is still stored until you delete it or its time is up." : "")
    );
  if (users.length === 0) return "Nothing is stored yet. The box reports every minute.";
  return "";
}

interface RowProps {
  box: number;
  user: BoxUser;
  /** Left out if it cannot be changed from here. */
  onChange?: (what: "password" | "remove") => void;
  onDelete: () => void;
}

function Row({ box, user, onChange, onDelete }: RowProps) {
  const { name, open, sent, received } = user;
  const called = nameOf(name);
  const about =
    `${open ? `${counted(open, "connection")} open` : "Not connected"}, ${bytes(sent + received)} in the last 30 days` +
    (name ? "" : ". Programs without a login, and refused logins with an unknown name.");
  return (
    <UserRow name={name} called={called} about={about}>
      <ButtonLink look="small" aria-label={`Visited sites of ${called}`} href={placeOf(box, name)}>
        Visited sites
      </ButtonLink>
      {onChange && (
        <Button
          look="small"
          aria-label={`Change password of ${called}`}
          onClick={() => onChange("password")}
        >
          Change password
        </Button>
      )}
      <Button look="smallDanger" aria-label={`Delete details of ${called}`} onClick={onDelete}>
        Delete details
      </Button>
      {onChange && (
        <Button
          look="smallDanger"
          aria-label={`Remove ${called}`}
          onClick={() => onChange("remove")}
        >
          Remove
        </Button>
      )}
    </UserRow>
  );
}
