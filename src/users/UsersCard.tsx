import { useState } from "react";
import { giveOrder, type Box, type BoxUser, type Center, type Details } from "../api";
import { CARDS } from "../boxes/cards";
import { DeleteDialog } from "../boxes/DeleteDetails";
import { Button, ButtonLink } from "../components/Button";
import { Card } from "../components/Card";
import { Icon } from "../components/Icon";
import { Meanings } from "../components/Meanings";
import { Problem } from "../components/Problem";
import { bytes, counted } from "../format";
import { nameOf, placeOf } from "../places";
import { AddDialog, PasswordDialog, RemoveDialog, type UserActions } from "./UserDialogs";
import { UserRow } from "./UserRow";

interface Props {
  /** For a tab that leads here. */
  id?: string;
  title: string;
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
export function UsersCard({ id: place, title, center, box, details, problem, say, reload }: Props) {
  /** Which dialog is open, and for whom. */
  const [open, setOpen] = useState<{
    what: "add" | "password" | "remove" | "delete history";
    name: string;
  }>();
  const { id, name, report } = box;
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
      id={place}
      title={title}
      icon={CARDS.users.icon}
      about={`Everybody who can log in to the proxy on ${name}, and how much they used it.`}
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
          Open Settings
        </ButtonLink>
      )}
      <ul className="empty:hidden">
        {details?.users.map((user) => (
          <Row
            key={user.name}
            box={box}
            user={user}
            onChange={
              mayChange && user.known ? (what) => setOpen({ what, name: user.name }) : undefined
            }
            onDelete={() => setOpen({ what: "delete history", name: user.name })}
          />
        ))}
      </ul>
      {!!details?.users.length && (
        <div className="rounded-new-control bg-surface-2 p-4">
          <Meanings
            className="grid-cols-3 mobile:grid-cols-1"
            of={mayChange ? [CHANGE_PASSWORD, DELETE_HISTORY, REMOVE_USER] : [DELETE_HISTORY]}
          />
        </div>
      )}
      {open?.what === "add" && <AddDialog {...dialog} />}
      {open?.what === "password" && <PasswordDialog name={open.name} {...dialog} />}
      {open?.what === "remove" && (
        <RemoveDialog
          name={open.name}
          last={!!report?.needs_login && report.users <= 1}
          {...dialog}
        />
      )}
      {open?.what === "delete history" && (
        <DeleteDialog
          whose={{ box: id, user: open.name }}
          name={nameOf(open.name)}
          onDeleted={() => dialog.onDone(`Deleted the history of ${nameOf(open.name)}`)}
          onClose={() => setOpen(undefined)}
        />
      )}
    </Card>
  );
}

/** What the buttons next to each user do. */
const CHANGE_PASSWORD: [string, string] = [
  "Change password",
  "The old one stops working, and their open connections end.",
];
const DELETE_HISTORY: [string, string] = [
  "Delete history",
  "Deletes what is stored about them here, and the latest logs of the box. They can still log in.",
];
const REMOVE_USER: [string, string] = [
  "Remove user",
  "They can no longer log in, and their open connections end.",
];

/** Why there is less to see than there could be, or "". */
function note(center: Center, { report }: Box, { stored, users }: Details): string {
  if (!center.second_factor)
    return "User names and visited sites are private, so they are not stored or shown while your second factor is off. Turn it on in Settings, and they show up here with the next report.";
  if (!report)
    return "There is nothing to show yet, as the box has not reported. Its users show up here with its first report.";
  if (!report.detailed)
    return (
      "This box sends only totals, so it does not say who its users are and what they visit. That is a setting on the box itself." +
      (stored ? " What it sent before is still stored until you delete it or its time is up." : "")
    );
  if (users.length === 0)
    return "Nothing is stored yet. The box reports every minute, so look again soon.";
  return "";
}

interface RowProps {
  box: Box;
  user: BoxUser;
  /** Left out if it cannot be changed from here. */
  onChange?: (what: "password" | "remove") => void;
  onDelete: () => void;
}

function Row({ box, user, onChange, onDelete }: RowProps) {
  const { name, known, open, sent, received } = user;
  const called = nameOf(name);
  const now = open ? `Online now with ${counted(open, "connection")}.` : "Not connected now.";
  const who = !name
    ? `Programs that did not log in, and logins that were refused because ${box.name} has no user with that name. `
    : known
      ? ""
      : `No longer a user of ${box.name}. `;
  return (
    <UserRow
      name={name}
      called={name || `Not a user of ${box.name}`}
      about={`${who}${now} Used ${bytes(sent + received)} in the last 30 days.`}
    >
      <ButtonLink
        look="small"
        aria-label={`Visited sites of ${called}`}
        href={placeOf(box.id, name)}
      >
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
      <Button look="smallDanger" aria-label={`Delete history of ${called}`} onClick={onDelete}>
        Delete history
      </Button>
      {onChange && (
        <Button
          look="smallDanger"
          aria-label={`Remove user ${called}`}
          onClick={() => onChange("remove")}
        >
          Remove user
        </Button>
      )}
    </UserRow>
  );
}
