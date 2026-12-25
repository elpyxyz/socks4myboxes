import type { Box, Center, Report, Way } from "../api";
import { Button } from "../components/Button";
import { bytes, counted, duration } from "../format";

const OVER: Record<Way, string> = {
  https: "over HTTPS",
  wireguard: "over WireGuard",
  ssh: "over SSH",
  tunnel: "over your SSH tunnel",
};
/** Boxes report every minute, so this is a few reports that did not come. */
const QUIET_SECONDS = 180;

/** The columns of numbers. On a phone each has its title above it instead. */
const COLUMNS: {
  title: string;
  width: string;
  value: (report: Report, now: number) => string | number;
}[] = [
  { title: "Running for", width: "w-28", value: ({ started }, now) => duration(now - started) },
  { title: "Connections", width: "w-24 text-right", value: ({ open }) => open },
  { title: "Users", width: "w-14 text-right", value: ({ users }) => users },
  {
    title: "Traffic",
    width: "w-20 text-right",
    value: ({ sent, received }) => bytes(sent + received),
  },
];

interface Props {
  center: Center;
  onNewCode: (box: Box) => void;
  onRemove: (box: Box) => void;
}

export function BoxList({ center: { boxes, now }, onNewCode, onRemove }: Props) {
  if (boxes.length === 0)
    return <p className="text-text-muted">There are no boxes yet. Add the first one.</p>;
  return (
    <div>
      <div
        aria-hidden="true"
        className="flex gap-6 pb-2.5 text-new-small text-text-muted mobile:hidden"
      >
        <span className="flex-1">Box</span>
        {COLUMNS.map(({ title, width }) => (
          <span key={title} className={width}>
            {title}
          </span>
        ))}
        <span className="w-24" />
      </div>
      <ul>
        {boxes.map((box) => (
          <Row
            key={box.id}
            box={box}
            now={now}
            onNewCode={() => onNewCode(box)}
            onRemove={() => onRemove(box)}
          />
        ))}
      </ul>
    </div>
  );
}

interface RowProps {
  box: Box;
  now: number;
  onNewCode: () => void;
  onRemove: () => void;
}

function Row({ box, now, onNewCode, onRemove }: RowProps) {
  const connected = box.seen !== null && now - box.seen < QUIET_SECONDS;
  const color = connected ? "bg-good" : box.seen ? "bg-bad" : "bg-warn";
  return (
    <li className="flex items-center gap-6 border-t border-border py-3.5 last:pb-0 mobile:flex-wrap mobile:gap-y-3">
      <div className="min-w-0 flex-1 mobile:flex-none mobile:basis-full">
        <h3 className="flex items-center gap-2 text-new-large-bold">
          <span className={`size-2.5 flex-none rounded-full ${color}`} />
          <span className="min-w-0 wrap-anywhere">{box.name}</span>
        </h3>
        <p className="pl-[1.125rem] text-text-muted">
          {connected ? `Connected ${OVER[box.way]}` : whyNot(box, now)}
        </p>
      </div>
      {connected &&
        box.report &&
        COLUMNS.map(({ title, width, value }) => (
          <p key={title} className={`${width} flex-none mobile:w-auto mobile:text-left`}>
            <span className="sr-only text-new-small text-text-muted mobile:not-sr-only mobile:block">
              {title}{" "}
            </span>
            {value(box.report!, now)}
          </p>
        ))}
      <div className="flex min-w-24 flex-none justify-end gap-2 mobile:basis-full mobile:justify-start">
        {!connected && (
          <Button look="small" aria-label={`New join code for ${box.name}`} onClick={onNewCode}>
            New code
          </Button>
        )}
        <Button look="small" aria-label={`Remove ${box.name}`} onClick={onRemove}>
          Remove
        </Button>
      </div>
    </li>
  );
}

/** Why there is nothing to show of a box. */
function whyNot({ way, joined, seen, code_expires }: Box, now: number): string {
  const minutes = Math.ceil((code_expires - now) / 60);
  const code = minutes > 0 ? ` Its code works for ${counted(minutes, "more minute")}.` : "";
  if (seen) return `No report for ${duration(now - seen)}, ${OVER[way]}.${code}`;
  if (joined) return `Has joined ${OVER[way]}. Its first report is on the way.${code}`;
  return `Waiting for it to join ${OVER[way]}.${code || " Its code has run out."}`;
}
