import { useCallback, useEffect, useRef, useState } from "react";
import { messageOf } from "./api";
import type { PagerProps } from "./components/table/Pager";

/** A place in a long list. */
interface Place {
  /** How many entries a page has. */
  size: number;
  /** For each page up to this one, the number of the entry it comes after. 0 is the first. */
  starts: number[];
}

const START: Place = { size: 20, starts: [0] };

/** Shows a long list page by page, latest first.
 *
 * `load` asks the server for so many entries, before the one with that number. It has to stay
 * the same function between renders. `entriesOf` finds them in its answer. When `changes`
 * becomes another number, the first page is loaded again; the others stay as they are. */
export function usePages<Answer extends { more: boolean; total: number }>(
  load: (most: number, before: number) => Promise<Answer>,
  entriesOf: (answer: Answer) => { number: number }[],
  changes = 0,
) {
  const [shown, setShown] = useState<Place & { answer?: Answer }>(START);
  /** Why a page did not come, and which one. */
  const [failed, setFailed] = useState<{ problem: string; place: Place }>();
  const [busy, setBusy] = useState(false);
  /** The place that was asked for last. It is shown once its answer is here. */
  const asked = useRef(START);

  const show = useCallback(
    async (place: Place) => {
      const before = asked.current;
      // Another object each time, to tell whether something else was asked for meanwhile.
      const mine = { ...place };
      asked.current = mine;
      try {
        const answer = await load(place.size, place.starts.at(-1)!);
        if (asked.current !== mine) return;
        setShown({ ...place, answer });
        setFailed(undefined);
      } catch (error) {
        if (asked.current !== mine) return;
        asked.current = before;
        setFailed({ problem: messageOf(error), place });
      }
    },
    [load],
  );

  useEffect(() => {
    if (asked.current.starts.length === 1) void show(asked.current);
  }, [show, changes]);

  async function turnTo(place: Place) {
    if (busy) return;
    setBusy(true);
    await show(place);
    setBusy(false);
  }

  const { answer, size, starts } = shown;
  const entries = answer ? entriesOf(answer) : [];
  const pager: PagerProps = {
    shown: entries.length,
    skipped: (starts.length - 1) * size,
    total: answer?.total ?? 0,
    size,
    busy,
    onSize: (size) => turnTo({ size, starts: [0] }),
    onNewer: starts.length > 1 && (() => turnTo({ size, starts: starts.slice(0, -1) })),
    onOlder:
      !!answer?.more && (() => turnTo({ size, starts: [...starts, entries.at(-1)!.number] })),
  };
  return {
    answer,
    isFirst: starts.length === 1,
    /** Why the last page that was asked for is not here, or "". */
    problem: failed?.problem ?? "",
    /** Ask for that page again. */
    retry: () => failed && void turnTo(failed.place),
    reload: () => show(asked.current),
    pager,
  };
}
