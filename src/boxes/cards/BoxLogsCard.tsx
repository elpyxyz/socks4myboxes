import type { BoxLogLine } from "../../types";
import { Card } from "../../components/page/Card";
import { LogTable } from "../../components/table/LogTable";
import { CARDS } from "./cards";

/** Its text, and how many of the older ones are the same, as a box can log a thing twice. */
function keyOf(line: BoxLogLine, older: BoxLogLine[]): string {
  const textOf = ({ time, event, user, text }: BoxLogLine) =>
    JSON.stringify([time, event, user, text]);
  const text = textOf(line);
  return `${older.filter((each) => textOf(each) === text).length} ${text}`;
}

/** The latest of a box's own log, newest first. Strangers choose some of the text in it. */
export function BoxLogsCard({ box, logs }: { box: string; logs: BoxLogLine[] }) {
  return (
    <Card
      title={`Latest logs received from: ${box}`}
      {...CARDS.logs}
      about="What the box itself wrote down, up to 20 entries, as of its last report. Its own web UI has more."
    >
      <LogTable
        users
        lines={logs.map((line, index) => ({
          ...line,
          key: keyOf(line, logs.slice(index + 1)),
        }))}
      />
    </Card>
  );
}
