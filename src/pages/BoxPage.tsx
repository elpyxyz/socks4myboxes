import { useCallback, useEffect, useState } from "react";
import { getDetails, messageOf, type Box, type BoxUser, type Center, type Details } from "../api";
import { ConnectionCard } from "../boxes/ConnectionCard";
import { DeleteDialog, Rules } from "../boxes/DeleteDetails";
import { COLUMNS, statusOf } from "../boxes/status";
import { Button, ButtonLink } from "../components/Button";
import { Card, Tray } from "../components/Card";
import { Page } from "../components/Page";
import { useToast } from "../components/useToast";
import { bytes, clock, counted } from "../format";
import { Days } from "../overview/Days";
import { nameOf, placeOf } from "../places";
import type { Proxy } from "../useProxy";
import { monogram } from "../users/UserList";

interface Props {
  proxy: Proxy;
  center: Center;
  box: Box;
}

/** One box and its users. What they visited is on a page of its own. */
export function BoxPage({ proxy, center, box }: Props) {
  const [details, setDetails] = useState<Details>();
  const [error, setError] = useState("");
  /** Whose details to delete, once you agree: one user's, or "all". */
  const [deleting, setDeleting] = useState<BoxUser | "all">();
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

  const whom = deleting === "all" ? name : deleting && nameOf(deleting.name);
  return (
    <Page proxy={proxy} page="" toast={toast}>
      <Tray>
        <Card title={name} icon="connect">
          <p className="-mt-2 text-text-muted">{statusOf(box, now).text}</p>
          {report && (
            <dl className="flex flex-wrap gap-x-12 gap-y-3 rounded-new-control bg-surface-2 p-3 mobile:gap-x-6">
              {COLUMNS.map(({ title, value }) => (
                <div key={title}>
                  <dt className="text-new-small text-text-muted">{title}</dt>
                  <dd>{value(report, now)}</dd>
                </div>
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
        <Card title="Users" icon="users">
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
              <Row key={user.name} box={id} user={user} onDelete={() => setDeleting(user)} />
            ))}
          </ul>
        </Card>
      </Tray>
      <Tray>
        {/* Not for a box that does not send them, or it would look as if there was no traffic. */}
        {!!(details?.days.length || (second_factor && report?.detailed)) && (
          <Days state={{ now, days: details?.days ?? [] }} />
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
              onClick={() => setDeleting("all")}
            >
              Delete all details of this box
            </Button>
          )}
        </Card>
      </Tray>
      {deleting && whom !== undefined && (
        <DeleteDialog
          whose={deleting === "all" ? { box: id } : { box: id, user: deleting.name }}
          name={whom}
          onDeleted={async () => {
            say(`Deleted the details of ${whom}`);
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

function Row({ box, user, onDelete }: { box: number; user: BoxUser; onDelete: () => void }) {
  const { name, open, sent, received } = user;
  const called = nameOf(name);
  const used = `${open ? `${counted(open, "connection")} open` : "Not connected"}, ${bytes(sent + received)} in the last 30 days`;
  return (
    <li className="flex items-center gap-4 border-t border-border py-[0.9rem] last:pb-0 mobile:flex-wrap mobile:gap-y-2.5">
      <span
        className="grid size-11 flex-none place-items-center rounded-new-control bg-surface-2 font-bold text-accent"
        aria-hidden="true"
      >
        {monogram(name)}
      </span>
      <div className="min-w-0 flex-1">
        <h3 className="text-new-large-bold wrap-anywhere">{called}</h3>
        <p className="text-text-muted">
          {used}
          {!name && ". Programs without a login, and refused logins with an unknown name."}
        </p>
      </div>
      <div className="flex flex-none gap-2 mobile:w-full">
        <ButtonLink
          look="small"
          aria-label={`Visited sites of ${called}`}
          href={placeOf(box, name)}
        >
          Visited sites
        </ButtonLink>
        <Button look="smallDanger" aria-label={`Delete details of ${called}`} onClick={onDelete}>
          Delete details
        </Button>
      </div>
    </li>
  );
}
