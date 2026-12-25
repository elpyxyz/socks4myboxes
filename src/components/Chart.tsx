import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { linesOf } from "../cloth";

interface Props {
  canvas: RefObject<HTMLCanvasElement | null>;
  /** The size of the cloth, as Tailwind classes. */
  shape: string;
  /** What one stitch means, from drawing the cloth; 0 before that. */
  perStitch: number;
  /** How to write an amount of bytes on the axis. */
  amount: (bytes: number) => string;
  /** The marks below: how far across from 0 to 1, and the text. The newest comes first.
      Those that are `extra` are left out where there is little room. */
  times: { at: number; text: string; extra?: boolean }[];
  /** Called with how far across the pointer is, from 0 to 1, or null once it has left. */
  onPoint: (across: number | null) => void;
}

/** A cloth with its axes. The page that shows it draws on the canvas. The numbers are also
    written below each chart, so screen readers skip it. */
export function Chart({ canvas, shape, perStitch, amount, times, onPoint }: Props) {
  function point({ clientX, currentTarget }: PointerEvent) {
    const { left, width } = currentTarget.getBoundingClientRect();
    onPoint(Math.max(0, Math.min(0.9999, (clientX - left) / width)));
  }
  return (
    <div className="@container text-new-small text-text-muted" aria-hidden="true">
      <div className="grid grid-cols-[4rem_minmax(0,1fr)] gap-x-2.5 gap-y-1.5">
        <div className="relative">
          {perStitch > 0 &&
            linesOf(perStitch).map(({ at, bytes }) => (
              <Mark key={at} style={{ top: `${at * 100}%`, right: 0, translate: "0 -50%" }}>
                {bytes ? amount(bytes) : "0"}
              </Mark>
            ))}
        </div>
        <div
          className={`relative touch-pan-y overflow-hidden rounded-new-control ${shape}`}
          onPointerDown={point}
          onPointerMove={point}
          onPointerLeave={() => onPoint(null)}
        >
          <canvas ref={canvas} className="absolute h-full w-full max-w-none" />
        </div>
        <div className="relative col-start-2 h-5">
          {times.map(({ at, text, extra }, index) => (
            // The newest is at the edge, and stays inside it.
            <Mark
              key={text}
              className={extra ? "@max-[25rem]:hidden" : ""}
              style={index ? { left: `${at * 100}%`, translate: "-50% 0" } : { right: 0 }}
            >
              {text}
            </Mark>
          ))}
        </div>
      </div>
    </div>
  );
}

interface MarkProps {
  className?: string;
  style: CSSProperties;
  children: ReactNode;
}

function Mark({ className = "", style, children }: MarkProps) {
  return (
    <span className={`absolute whitespace-nowrap ${className}`} style={style}>
      {children}
    </span>
  );
}

/** What a color in the cloth stands for. */
export function Key({
  color,
  children,
}: {
  color: "bg-accent" | "bg-accent-hover";
  children: ReactNode;
}) {
  return (
    <span className="flex items-center gap-2 text-text-muted">
      <span className={`size-2.5 flex-none rounded-[2px] ${color}`} />
      {children}
    </span>
  );
}

/** A canvas, and the size of its frame, which changes with the window; "" while unknown. */
export function useCanvas() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState("");
  useEffect(() => {
    const frame = canvas.current!.parentElement!;
    const watcher = new ResizeObserver(() => {
      const { clientWidth, clientHeight } = frame;
      setSize(clientWidth ? `${clientWidth} ${clientHeight} ${devicePixelRatio}` : "");
    });
    watcher.observe(frame);
    return () => watcher.disconnect();
  }, []);
  return { canvas, size };
}
