import { getLogs } from "../api";
import type { Center } from "../types";
import { Sheet, Tray } from "../components/page/Card";
import { LogTable } from "../components/table/LogTable";
import { Page } from "../components/page/Page";
import { Pager } from "../components/table/Pager";
import { Problem } from "../components/text/Problem";
import { usePages } from "../usePages";
import type { Server } from "../useServer";

/** What the control center noticed, see center/logs.py. */
export function LogsPage({ server, center }: { server: Server; center: Center }) {
  const { answer, problem, retry, pager } = usePages(
    getLogs,
    ({ entries }) => entries,
    center.log_changes,
  );
  const { entries = [] } = answer ?? {};
  return (
    <Page
      server={server}
      title="Logs"
      page="logs"
      head={{
        title: "Logs",
        about:
          "What you and your boxes did, and what went wrong, for up to a year, latest first. A warning is worth a look, and an error means that something failed in this server itself. User names and visited sites are never in here.",
      }}
    >
      <Tray>
        <Sheet name="Logs">
          <Problem text={problem} loading={!answer} onRetry={retry} />
          {answer && !entries.length && (
            <p>Nothing has happened yet. Logins, changes and problems show up here.</p>
          )}
          {entries.length > 0 && (
            <LogTable
              lines={entries.map(({ number, count, text, ...line }) => ({
                ...line,
                key: number,
                text: count > 1 ? `${text} ${count} times within 10 minutes.` : text,
              }))}
            />
          )}
          <Pager {...pager} />
        </Sheet>
      </Tray>
    </Page>
  );
}
