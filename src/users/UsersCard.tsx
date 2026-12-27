import { useState } from "react";
import { giveOrder, type Box, type BoxUser, type Center, type Details } from "../api";
import { DeleteDialog } from "../boxes/DeleteDetails";
import { Button, ButtonLink } from "../components/Button";
import { Card } from "../components/Card";
import { Icon } from "../components/Icon";
import { Problem } from "../components/Problem";
import { bytes, counted } from "../format";
import { nameOf, placeOf } from "../places";
import { AddDialog, PasswordDialog, RemoveDialog, type UserActions } from "./UserDialogs";
import { UserRow } from "./UserRow";

interface Props {
  center: Center;
  box: Box;
  /** Undefined until they are here. */
  details: Details | undefined;
  /** Why the details are not here, or "". */
  problem: string;
  /** Shows a short message. */
  say: (text: string) => void;
  /** Asks for the details again. */
  reload: () => Promise<void>;
}

/** The users of a box, and what can be done about each. */
export function UsersCard({ center, box, details, problem, say, reload }: Props) {
  /** Which dialog is open, and for whom. */
  const [open, setOpen] = useState<{
    what: "add" | "password" | "remove" | "delete details";
    name: string;
  }>();
  const { id, report } = box;
  const { second_factor } = center;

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
      await reload();
    },
    onClose: () => {
      setOpen(undefined);
      void reload(); // also what failed is in the list of changes
    },
  };

  return (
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
      <Problem text={problem} onRetry={() => void reload()} />
      {!details && !problem && <p>Loading</p>}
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
            onDelete={() => setOpen({ what: "delete details", name: user.name })}
          />
        ))}
      </ul>
      {open?.what === "add" && <AddDialog {...dialog} />}
      {open?.what === "password" && <PasswordDialog name={open.name} {...dialog} />}
      {open?.what === "remove" && (
        <RemoveDialog
          name={open.name}
          last={!!report?.needs_login && report.users <= 1}
          {...dialog}
        />
      )}
      {open?.what === "delete details" && (
        <DeleteDialog
          whose={{ box: id, user: open.name }}
          name={nameOf(open.name)}
          onDeleted={() => dialog.onDone(`Deleted the details of ${nameOf(open.name)}`)}
          onClose={() => setOpen(undefined)}
        />
      )}
    </Card>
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
