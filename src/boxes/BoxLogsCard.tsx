import type { LogLine } from "../api";
import { Card } from "../components/Card";
import { LogTable } from "../components/LogTable";

/** The latest of a box's own log, newest first. Strangers choose some of the text in it. */
export function BoxLogsCard({ logs }: { logs: LogLine[] }) {
  return (
    <Card title="Latest logs of the box" icon="logs">
      <p className="-mt-2 text-text-muted">
        Up to 20 entries, as of its last report. The box&rsquo;s own web UI has more.
      </p>
      <LogTable
        lines={logs.map((line) => ({
          ...line,
          key: `${line.time} ${line.event} ${line.text}`,
        }))}
      />
    </Card>
  );
}
