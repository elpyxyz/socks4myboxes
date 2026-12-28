import { useLayoutEffect, useState } from "react";
import type { Day } from "../../types";
import { drawCloth, type Traffic } from "../../components/chart/cloth";
import { Card } from "../../components/page/Card";
import { Chart, Key, useCanvas } from "../../components/chart/Chart";
import { DAYS, dayName, lastDays } from "../../days";
import { bytes, counted } from "../../format";
import { CARDS } from "./cards";

interface Props {
  /** Of the box. */
  name: string;
  now: number;
  /** Those that had any traffic, oldest first. */
  known: Day[];
}

/** The traffic of each of the last 30 days. */
export function Days({ name, now, known }: Props) {
  const { canvas, size } = useCanvas();
  const [perStitch, setPerStitch] = useState(0);
  const [pointed, setPointed] = useState<number | null>(null); // an index in `days`
  const days = lastDays(now, known);
  const drawing = JSON.stringify(days); // to draw again only when a number has changed

  useLayoutEffect(() => {
    if (!size) return;
    const traffic = (JSON.parse(drawing) as Day[]).map(({ sent, received }): Traffic => [
      sent,
      received,
    ]);
    // Two stitches a day where the chart is wide, so that they stay square.
    const { clientWidth, clientHeight } = canvas.current!;
    const wide = clientWidth / clientHeight > 45 / 17;
    setPerStitch(drawCloth(canvas.current!, wide ? traffic.flatMap((day) => [day, day]) : traffic));
  }, [canvas, size, drawing]);

  const times = [];
  for (let week = 0; week < DAYS / 7; week += 1) {
    const index = DAYS - 1 - week * 7;
    const text = dayName(days[index]!.day);
    times.push({ at: (index + 0.5) / DAYS, text, extra: week % 2 === 1 });
  }

  const shown = pointed === null ? days : [days[pointed]!];
  const total = (key: "opened" | "sent" | "received") =>
    shown.reduce((sum, day) => sum + day[key], 0);

  return (
    <Card
      title="The last 30 days"
      {...CARDS.days}
      about={`How much went through ${name} each day. Above the line is what its users received, below it what they sent.`}
    >
      <Chart
        canvas={canvas}
        shape="aspect-[30/17] w-full @min-[25rem]:aspect-[60/17]"
        perStitch={perStitch}
        amount={bytes}
        times={times}
        onPoint={(across) => setPointed(across === null ? null : Math.floor(across * DAYS))}
      />
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-text-muted">
        <span>
          {pointed === null ? "In all" : dayName(days[pointed]!.day, { weekday: "short" })}:
        </span>
        <Key color="bg-accent">{bytes(total("received"))} received</Key>
        <Key color="bg-accent-hover">{bytes(total("sent"))} sent</Key>
        <span>{counted(total("opened"), "connection")}</span>
      </p>
    </Card>
  );
}
