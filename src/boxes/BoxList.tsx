import type { Box, Center } from "../api";
import { Button } from "../components/Button";
import { placeOf } from "../places";
import { COLUMNS, statusOf } from "./status";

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
  const { connected, color, text } = statusOf(box, now);
  return (
    <li className="flex items-center gap-6 border-t border-border py-3.5 last:pb-0 mobile:flex-wrap mobile:gap-y-3">
      <div className="min-w-0 flex-1 mobile:flex-none mobile:basis-full">
        <h3 className="flex items-center gap-2 text-new-large-bold">
          <span className={`size-2.5 flex-none rounded-full ${color}`} />
          <a className="min-w-0 wrap-anywhere hover:underline" href={placeOf(box.id)}>
            {box.name}
          </a>
        </h3>
        <p className="pl-[1.125rem] text-text-muted">{text}</p>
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
        <Button look="smallDanger" aria-label={`Remove ${box.name}`} onClick={onRemove}>
          Remove
        </Button>
      </div>
    </li>
  );
}
