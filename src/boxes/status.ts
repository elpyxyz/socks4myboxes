import type { Box, Report, Way } from "../api";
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
export const COLUMNS: {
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

/** How things are with a box, in words and as the color of a dot. */
export function statusOf(box: Box, now: number) {
  const connected = box.seen !== null && now - box.seen < QUIET_SECONDS;
  return {
    connected,
    color: connected ? "bg-good" : box.seen ? "bg-bad" : "bg-warn",
    text: connected ? `Connected ${OVER[box.way]}` : whyNot(box, now),
  };
}

/** Why there is nothing to show of a box. */
function whyNot({ way, joined, seen, code_expires }: Box, now: number): string {
  const minutes = Math.ceil((code_expires - now) / 60);
  const code = minutes > 0 ? ` Its code works for ${counted(minutes, "more minute")}.` : "";
  if (seen) return `No report for ${duration(now - seen)}, ${OVER[way]}.${code}`;
  if (joined) return `Has joined ${OVER[way]}. Its first report is on the way.${code}`;
  return `Waiting for it to join ${OVER[way]}.${code || " Its code has run out."}`;
}
