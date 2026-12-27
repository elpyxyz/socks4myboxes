import { getLogs, type Center } from "../api";
import { Card, Tray } from "../components/Card";
import { LogTable } from "../components/LogTable";
import { Page } from "../components/Page";
import { Pager } from "../components/Pager";
import { Problem } from "../components/Problem";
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
    <Page server={server} title="Logs" page="logs">
      <Tray>
        <Card title="Logs" icon="logs">
          <p className="-mt-2 text-text-muted">
            What you and your boxes did, and what went wrong, for up to a year. Without user names
            and visited sites.
          </p>
          <Problem text={problem} onRetry={retry} />
          {!answer && !problem && <p>Loading</p>}
          {answer && !entries.length && <p>Nothing has happened yet.</p>}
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
        </Card>
      </Tray>
    </Page>
  );
}
