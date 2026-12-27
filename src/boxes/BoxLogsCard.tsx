import type { BoxLogLine } from "../api";
import { Card } from "../components/Card";
import { LogTable } from "../components/LogTable";

/** The latest of a box's own log, newest first. Strangers choose some of the text in it. */
export function BoxLogsCard({ box, logs }: { box: string; logs: BoxLogLine[] }) {
  return (
    <Card title={`Latest logs received from: ${box}`} icon="logs">
      <p className="-mt-2 text-text-muted">
        Up to 20 entries, as of its last report. The box&rsquo;s own web UI has more.
      </p>
      <LogTable
        users
        lines={logs.map((line) => ({
          ...line,
          key: `${line.time} ${line.event} ${line.text}`,
        }))}
      />
    </Card>
  );
}
