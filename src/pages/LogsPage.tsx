import { getLogs, type Center } from "../api";
import { Card, Tray } from "../components/Card";
import { LogTable } from "../components/LogTable";
import { Page } from "../components/Page";
import { Pager } from "../components/Pager";
import { usePages } from "../usePages";
import type { Server } from "../useServer";

/** What the control center noticed, see center/logs.py. */
export function LogsPage({ server, center }: { server: Server; center: Center }) {
  const { answer, problem, pager } = usePages(
    getLogs,
    ({ entries }) => entries,
    center.log_changes,
  );
  const { entries = [] } = answer ?? {};
  return (
    <Page server={server} page="logs">
      <Tray>
        <Card title="Logs" icon="logs">
          <p className="-mt-2 text-text-muted">
            What you and your boxes did, and what went wrong, for up to a year. Without user names
            and visited sites.
          </p>
          <p className="text-bad empty:hidden" role="alert">
            {problem}
          </p>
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
