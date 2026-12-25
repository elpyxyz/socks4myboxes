import { useLayoutEffect, useRef, useState } from "react";
import type { State } from "../api";
import { drawMovingCloth } from "../cloth";
import { Card } from "../components/Card";
import { Chart, Key, useCanvas } from "../components/Chart";
import { bytes, counted, rate } from "../format";

/** The last seconds as a moving chart, and the speed now. */
export function TrafficNow({ state, running }: { state: State; running: boolean }) {
  const { canvas, size } = useCanvas();
  const [{ perStitch, seconds }, setDrawn] = useState({ perStitch: 0, seconds: 1 });
  const [pointed, setPointed] = useState<number | null>(null); // the second, counted back from now
  const drawnAt = useRef(0); // the proxy's time when the cloth last moved

  useLayoutEffect(() => {
    if (!size) return;
    const moved = state.now - drawnAt.current > 0.5;
    if (moved) drawnAt.current = state.now;
    setDrawn(drawMovingCloth(canvas.current!, state.history, moved));
  }, [canvas, size, state]);

  const step = seconds > 60 ? 30 : 10;
  const times = [];
  for (let back = 0; back < seconds; back += step)
    times.push({ at: 1 - (back + 0.5) / seconds, text: back ? `${back} s ago` : "Now" });

  const [sent, received] = state.history.at(-1 - (pointed ?? 0)) ?? [0, 0];
  const when = pointed === null ? "" : ` ${pointed} s ago`;
  const amount = (count: number) => (running || pointed !== null ? rate(count) : "–");

  return (
    <Card title="Traffic" icon="total">
      <div
        className={`rounded-new-control bg-surface-2 p-3 ${running ? "" : "opacity-50 grayscale"}`}
      >
        <Chart
          canvas={canvas}
          shape="aspect-[120/17] min-h-[170px] w-full"
          perStitch={perStitch}
          amount={rate}
          times={times}
          onPoint={(across) =>
            setPointed(across === null ? null : Math.floor((1 - across) * seconds))
          }
        />
      </div>
      <div className="flex flex-wrap items-end gap-x-12 gap-y-3 rounded-new-control bg-surface-2 p-3 mobile:gap-x-6">
        <div className="min-w-44 mobile:min-w-32">
          <Key color="bg-accent">Received{when}</Key>
          <strong className="text-new-number mobile:text-new-number-phone">
            {amount(received)}
          </strong>
        </div>
        <div className="min-w-44 mobile:min-w-32">
          <Key color="bg-accent-hover">Sent{when}</Key>
          <strong className="text-new-number mobile:text-new-number-phone">{amount(sent)}</strong>
        </div>
        <p className="grow text-right text-text-muted mobile:w-full mobile:text-left">
          {bytes(state.sent + state.received)} in {counted(state.opened, "connection")} since the
          start.
        </p>
      </div>
    </Card>
  );
}
