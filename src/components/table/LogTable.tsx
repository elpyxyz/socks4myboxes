import { useLayoutEffect, useRef, useState } from "react";
import type { BoxLogLine } from "../../types";
import { moment } from "../../format";
import { Button } from "../form/Button";
import { Icon } from "../icons/Icon";
import { Cell, Row, Table } from "./Table";

/** Each has a shape of its own too, for those who cannot tell the colors apart. */
const SEVERITIES = {
  info: { name: "Information", color: "text-text-muted" },
  warning: { name: "Warning", color: "text-warn" },
  error: { name: "Error", color: "text-bad" },
};

interface Props {
  /** In order, each with a key that stays the same when others come. */
  lines: (BoxLogLine & { key: string | number })[];
  /** Whether to show whom each one is about. */
  users?: boolean;
}

/** For the logs of the control center, and those of a box. */
export function LogTable({ lines, users }: Props) {
  const who = users ? ["User"] : [];
  return (
    <Table columns={["Severity", "Event", ...who, "Date and time", "What happened"]}>
      {lines.map(({ key, ...line }) => (
        <Entry key={key} users={users} {...line} />
      ))}
    </Table>
  );
}

function Entry({ time, severity, event, user, text, users }: BoxLogLine & { users?: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const { name, color } = SEVERITIES[severity];
  const [line, isCut] = useIsCut(text, expanded);
  return (
    <Row missing={!text}>
      <Cell kind="icon">
        <span className={`inline-flex align-middle ${color}`} title={name}>
          <Icon name={severity} />
          <span className="sr-only">{name}</span>
        </span>
      </Cell>
      <Cell kind="main">{event}</Cell>
      {users && (
        <Cell kind="user">
          <span className="block" title={user ?? undefined}>
            {user}
          </span>
        </Cell>
      )}
      <Cell kind="time">{moment(time)}</Cell>
      <Cell kind="line">
        <p
          ref={line}
          className={expanded ? "py-1.5 leading-6 wrap-anywhere text-pretty" : "truncate"}
        >
          {text || "No message"}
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
