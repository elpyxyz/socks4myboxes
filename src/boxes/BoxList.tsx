import type { Box, Center, Way } from "../api";
import { Button } from "../components/Button";
import { counted } from "../format";

const OVER: Record<Way, string> = {
  wireguard: "Over WireGuard",
  ssh: "Over SSH",
  tunnel: "Over your SSH tunnel",
};

interface Props {
  center: Center;
  onNewCode: (box: Box) => void;
  onRemove: (box: Box) => void;
}

export function BoxList({ center, onNewCode, onRemove }: Props) {
  if (center.boxes.length === 0)
    return <p className="text-text-muted">There are no boxes yet. Add the first one.</p>;
  return (
    <ul>
      {center.boxes.map((box) => (
        <li
          key={box.id}
          className="flex items-center gap-4 border-t border-border py-3.5 last:pb-0 mobile:flex-wrap mobile:gap-y-2.5"
        >
          <div className="min-w-0 flex-1 mobile:flex-none mobile:basis-full">
            <h3 className="flex items-center gap-2 text-new-large-bold">
              <span className="size-2.5 flex-none rounded-full bg-warn" />
              <span className="min-w-0 wrap-anywhere">{box.name}</span>
            </h3>
            <p className="pl-[1.125rem] text-text-muted">
              {OVER[box.way]}. {waitingFor(box, center.now)}
            </p>
          </div>
          <div className="flex flex-none gap-2">
            <Button
              look="small"
              aria-label={`New join code for ${box.name}`}
              onClick={() => onNewCode(box)}
            >
              New code
            </Button>
            <Button look="small" aria-label={`Remove ${box.name}`} onClick={() => onRemove(box)}>
              Remove
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
}

function waitingFor({ code_expires }: Box, now: number): string {
  if (code_expires <= now) return "Has not joined, and its code has run out.";
  const minutes = Math.ceil((code_expires - now) / 60);
  return `Has not joined yet. Its code works for ${counted(minutes, "more minute")}.`;
}
