import type { Box, Center } from "../api";
import { NoBoxes, NoNames } from "../boxes/Missing";
import { openOf, stateOf } from "../boxes/status";
import { ButtonLink } from "../components/Button";
import { Card, Sheet, Tray } from "../components/Card";
import { Page } from "../components/Page";
import { Problem } from "../components/Problem";
import { ago, bytes, counted } from "../format";
import { placeOf } from "../places";
import { useDetails } from "../useDetails";
import type { Server } from "../useServer";
import { UserRow } from "../users/UserRow";

/** Who is connected through which box. To where is private to them, so that is on the page of
    each user, where the server writes down that you looked. */
export function ConnectionsPage({ server, center }: { server: Server; center: Center }) {
  const { boxes, now, second_factor } = center;
  const open = openOf(boxes, now);
  const reported = boxes.filter(({ report }) => report);
  return (
    <Page
      server={server}
      title="Connections"
      page="connections"
      head={{
        title: open ? `${counted(open, "connection")} open` : "No connection is open",
        about:
          "A connection is one line from a device, through a box, to one site. Opening a single web page often makes several. The boxes report them every minute.",
      }}
    >
      <Tray>
        {boxes.length === 0 ? (
          <NoBoxes />
        ) : !second_factor ? (
          <NoNames />
        ) : reported.length === 0 ? (
          <Sheet>
            <p>None of your boxes has reported yet. Their connections show up here once they do.</p>
          </Sheet>
        ) : (
          reported.map((box) => <ConnectionsOfBox key={box.id} center={center} box={box} />)
        )}
      </Tray>
      {/* On a phone the menu has no room for the logs. */}
      <ButtonLink className="mt-10 sm:hidden" href="#logs">
        See the logs
      </ButtonLink>
    </Page>
  );
}

function ConnectionsOfBox({ center: { now, second_factor }, box }: { center: Center; box: Box }) {
  const { details, problem, reload } = useDetails(box, second_factor);
  const { id, name, seen, report } = box;
  const silent = stateOf(box, now) === "silent";
  const connected = details?.users.filter(({ open }) => open > 0) ?? [];
  return (
    <Card
      title={`Through ${name}`}
      icon="now"
      about={
        silent
          ? `${name} has stopped reporting. This is what it said last, ${ago(now - seen!)}.`
          : `${counted(report!.open, "connection")} open when it last reported, ${ago(now - seen!)}.`
      }
    >
      <Problem text={problem} onRetry={() => void reload()} />
      {!details && !problem && <p>Loading</p>}
      {details && connected.length === 0 && (
        <p className="text-text-muted">
          {report!.detailed
            ? "Nobody is connected. Users show up here while they are."
            : "This box sends only totals, so it does not say who is connected. That is a setting on the box itself."}
        </p>
      )}
      <ul className="empty:hidden">
        {connected.map((user) => (
          <UserRow
            key={user.name}
            name={user.name}
            called={user.name || "Without a user"}
            about={`${counted(user.open, "connection")} open. Used ${bytes(user.sent + user.received)} in the last 30 days.`}
          >
            <ButtonLink
              look="small"
              aria-label={`Visited sites of ${user.name || "programs without a user"} on ${name}`}
              href={placeOf(id, user.name)}
            >
              Visited sites
            </ButtonLink>
          </UserRow>
        ))}
      </ul>
    </Card>
  );
}
