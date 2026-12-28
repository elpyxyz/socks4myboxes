import { Button } from "../form/Button";

/** How many entries a page can have. The server takes no others. */
const SIZES = [20, 50, 100];

export interface PagerProps {
  /** How many entries are on this page, on those before it, and on all. */
  shown: number;
  skipped: number;
  total: number;
  /** How many a page can have. */
  size: number;
  /** Another page is on its way. */
  busy: boolean;
  onSize: (size: number) => void;
  /** False if there are none. */
  onNewer: false | (() => void);
  onOlder: false | (() => void);
}

/** The way to the other pages of a long list. */
export function Pager({ shown, skipped, total, size, busy, onSize, onNewer, onOlder }: PagerProps) {
  if (total === 0) return null;
  return (
    <nav aria-label="Pages of this list" className="flex flex-wrap items-center gap-x-4 gap-y-3">
      <p className="grow text-text-muted" aria-live="polite">
        {shown > 0 && `${skipped + 1} to ${skipped + shown} of `}
        {total}
      </p>
      <label className="flex items-center gap-2 text-text-muted">
        Per page
        <select
          className="min-h-9 touch:min-h-11 rounded-new-control border border-border bg-surface-2 px-2 text-text"
          value={size}
          onChange={(event) => onSize(Number(event.target.value))}
        >
          {SIZES.map((each) => (
            <option key={each}>{each}</option>
          ))}
        </select>
      </label>
      <div className="flex gap-2">
        <Button
          look="smallQuiet"
          busy={busy}
          aria-disabled={busy || !onNewer}
          onClick={() => onNewer && onNewer()}
        >
          Newer
        </Button>
        <Button
          look="smallQuiet"
          busy={busy}
          aria-disabled={busy || !onOlder}
          onClick={() => onOlder && onOlder()}
        >
          Older
        </Button>
      </div>
    </nav>
  );
}
