import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { getLogs, messageOf, type Center, type LogEntry, type Logs } from "../api";
import { Button } from "../components/Button";
import { Card, Tray } from "../components/Card";
import { Icon } from "../components/Icon";
import { Page } from "../components/Page";
import { Pager } from "../components/Pager";
import { Cell, Row, Table } from "../components/Table";
import { moment } from "../format";
import type { Server } from "../useServer";

/** Each has a shape of its own too, for those who cannot tell the colors apart. */
const SEVERITIES = {
  info: { name: "Information", color: "text-text-muted" },
  warning: { name: "Warning", color: "text-warn" },
  error: { name: "Error", color: "text-bad" },
};

interface Place {
  /** How many entries a page has. */
  size: number;
  /** For each page up to this one, the number of the entry it comes after. 0 is the first. */
  starts: number[];
}

/** What the control center noticed, see center/logs.py. */
export function LogsPage({ server, center }: { server: Server; center: Center }) {
  const [shown, setShown] = useState<Logs & Place>();
  /** What was asked for last. It is shown once it is here. */
  const [place, setPlace] = useState<Place>({ size: 20, starts: [0] });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // The first page follows what happens. The others stay as they are.
  const newest = place.starts.length === 1 ? center.last_log : 0;

  useEffect(() => {
    let left = false;
    getLogs(place.size, place.starts.at(-1))
      .then(
        (logs) => {
          if (left) return;
          setShown({ ...logs, ...place });
          setError("");
        },
        (error) => left || setError(messageOf(error)),
      )
      .finally(() => left || setBusy(false));
    return () => {
      left = true;
    };
  }, [place, newest]);

  function show(size: number, starts: number[]) {
    if (busy) return;
    setBusy(true);
    setPlace({ size, starts });
  }

  const { entries = [], more = false, total = 0, size = 20, starts = [0] } = shown ?? {};
  return (
    <Page server={server} page="logs">
      <Tray>
        <Card title="Logs" icon="logs">
          <p className="-mt-2 text-text-muted">
            What you and your boxes did, and what went wrong, for up to a year. Without user names
            and visited sites.
          </p>
          <p className="text-bad empty:hidden" role="alert">
            {error}
          </p>
          {shown && !entries.length && <p>Nothing has happened yet.</p>}
          {entries.length > 0 && (
            <Table columns={["Severity", "Event", "Date and time", "What happened"]}>
              {entries.map((entry) => (
                <Entry key={entry.number} {...entry} />
              ))}
            </Table>
          )}
          <Pager
            shown={entries.length}
            skipped={(starts.length - 1) * size}
            total={total}
            size={size}
            busy={busy}
            onSize={(size) => show(size, [0])}
            onNewer={starts.length > 1 && (() => show(size, starts.slice(0, -1)))}
            onOlder={more && (() => show(size, [...starts, entries.at(-1)!.number]))}
          />
        </Card>
      </Tray>
    </Page>
  );
}

function Entry({ time, severity, event, text, count }: LogEntry) {
  const [expanded, setExpanded] = useState(false);
  const { name, color } = SEVERITIES[severity];
  const what = count > 1 ? `${text} ${count} times within 10 minutes.` : text;
  const [line, isCut] = useIsCut(what, expanded);
  return (
    <Row>
      <Cell kind="icon">
        <span className={`inline-flex align-middle ${color}`} title={name}>
          <Icon name={severity} />
          <span className="sr-only">{name}</span>
        </span>
      </Cell>
      <Cell kind="main">{event}</Cell>
      <Cell kind="time">{moment(time)}</Cell>
      <Cell kind="line">
        <p
          ref={line}
          className={expanded ? "py-1.5 leading-6 wrap-anywhere text-pretty" : "truncate"}
        >
          {what}
        </p>
      </Cell>
      <Cell kind="tools">
        {(isCut || expanded) && (
          <Button
            look="smallQuiet"
            className="min-w-24"
            aria-label={`${expanded ? "Collapse" : "Expand"} ${event}`}
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? "Collapse" : "Expand"}
          </Button>
        )}
      </Cell>
    </Row>
  );
}

/** Whether a text has more than fits on its one line, also after the page changes its width.
    Once it is expanded there is nothing to measure, and the last answer stays. */
function useIsCut(text: string, expanded: boolean) {
  const line = useRef<HTMLParagraphElement>(null);
  const [isCut, setIsCut] = useState(false);
  useLayoutEffect(() => {
    if (expanded) return;
    const element = line.current!;
    const measure = () => setIsCut(element.scrollWidth > element.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    // The letters can get another width once the font is here.
    document.fonts?.addEventListener("loadingdone", measure);
    return () => {
      observer.disconnect();
      document.fonts?.removeEventListener("loadingdone", measure);
    };
  }, [text, expanded]);
  return [line, isCut] as const;
}
