import type { Box, Report, System } from "../types";
import { ago, bytes, counted, duration } from "../format";
import { WAYS } from "./ways";

/** Boxes report every minute, so this is a few reports that did not come. */
const QUIET_SECONDS = 180;

export type State = "working" | "joined" | "silent" | "waiting";

/** The numbers that a box reports. */
export const FIGURES: {
  title: string;
  value: (report: Report, now: number) => string | number;
  /** With this after the value and `about` below it, the two read as a sentence. */
  noun?: string;
  about: string;
}[] = [
  {
    title: "Proxy running for",
    value: ({ started }, now) => duration(now - started),
    about: "since its proxy started",
  },
  {
    title: "Open connections",
    value: ({ open }) => open,
    noun: "connection",
    about: "open when it last reported",
  },
  {
    title: "Users who can log in",
    value: ({ users }) => users,
    noun: "user",
    about: "can log in to the proxy",
  },
  {
    title: "Traffic since it started",
    value: ({ sent, received }) => bytes(sent + received),
    about: "went through it since it started",
  },
];

/** What a box says about the machine that it runs on. Null if it does not know. */
export const SYSTEM_FACTS: {
  title: string;
  value: (system: System, now: number) => string | null;
  about: string;
  /** Whether the logo of the system goes with it. Its name is long, too. */
  logo?: boolean;
}[] = [
  { title: "System", value: ({ os }) => os, about: "is the system of its machine", logo: true },
  { title: "Architecture", value: ({ arch }) => arch, about: "is its architecture" },
  {
    title: "Machine running for",
    value: ({ booted }, now) => (booted === null ? null : duration(now - booted)),
    about: "since the machine itself started",
  },
];

export function stateOf({ seen, joined }: Box, now: number): State {
  if (seen !== null) return now - seen < QUIET_SECONDS ? "working" : "silent";
  return joined ? "joined" : "waiting";
}

/** Whether you can change its users and end its connections from here. */
export const mayChangeUsers = ({ report }: Box, secondFactor: boolean) =>
  secondFactor && !!report?.allows_orders;

/** Whether the box runs commands from here. They go through WireGuard only. */
export const mayRunCommands = ({ way, report }: Box, secondFactor: boolean) =>
  secondFactor && !!report?.allows_commands && way === "wireguard";

/** How many connections are open on all boxes. What a silent one said last is too old. */
export const openOf = (boxes: Box[], now: number) =>
  sum(boxes.map((box) => (stateOf(box, now) === "working" ? box.report!.open : 0)));

/** How many users all boxes have. Somebody with a login on two boxes counts twice. */
export const usersOf = (boxes: Box[]) => sum(boxes.map(({ report }) => report?.users ?? 0));

const sum = (numbers: number[]) => numbers.reduce((total, number) => total + number, 0);

/** The color of its dot and of its words, and the words that come after its name. */
const LOOKS: Record<State, { dot: string; color: string; is: string }> = {
  working: { dot: "bg-good", color: "text-good", is: "is working" },
  joined: { dot: "bg-warn", color: "text-warn", is: "has just joined" },
  silent: { dot: "bg-bad", color: "text-bad", is: "has stopped reporting" },
  waiting: { dot: "bg-warn", color: "text-warn", is: "is waiting for you to join it" },
};

/** How things are with a box. */
export function statusOf(box: Box, now: number) {
  const state = stateOf(box, now);
  return { state, ...LOOKS[state], about: explain(state, box, now) };
}

/** What its state means, and what to do about it. */
function explain(state: State, { way, seen, code_expires }: Box, now: number): string {
  const over = WAYS[way].over;
  const minutes = Math.ceil((code_expires - now) / 60);
  const left = `It works for ${counted(minutes, "more minute")}.`;
  // A box that has joined before can have a new code too.
  const code = minutes > 0 ? ` You got a new join code for it. ${left}` : "";
  switch (state) {
    case "working":
      return `It reported ${ago(now - seen!)}, ${over}.`;
    case "silent":
      return `Its last report came ${ago(now - seen!)}, ${over}. Its proxy may still work, but you cannot see or change it from here.${code}`;
    case "joined":
      return `It joined ${over}. Its first report comes within a minute or so.${code}`;
    case "waiting":
      return minutes > 0
        ? `Run the command that you got when you added it, on the machine itself. ${left} Lost it? It is shown only once, so get a new join code.`
        : "The command that you got for it no longer works, as its join code has run out. Get a new join code, and run the new command on the machine itself.";
  }
}

/** All boxes in a few words, and more about that. */
export function summaryOf(boxes: Box[], now: number): { title: string; about: string } {
  const [first] = boxes;
  if (!first)
    return {
      title: "You have no boxes yet",
      about:
        "A box is a machine that runs the SOCKS4MyBOX proxy, so that your devices can go online through it. Add the first one, and this page shows how it is doing.",
    };

  const inState = (state: State) => boxes.filter((box) => stateOf(box, now) === state);
  const one = boxes.length === 1;
  if (inState("working").length === boxes.length)
    return {
      title: one ? `${first.name} is working` : `All ${boxes.length} boxes are working`,
      about: `${one ? "It" : "Each"} has reported within the last 3 minutes, so there is nothing for you to do.`,
    };

  const about = [
    say(inState("working"), "is working", "are working"),
    say(inState("joined"), "has just joined", "have just joined"),
    say(inState("silent"), "has stopped reporting", "have stopped reporting"),
    say(inState("waiting"), "has not joined yet", "have not joined yet"),
  ];
  const needy = inState("silent").length + inState("waiting").length;
  return {
    title: !needy
      ? "Nothing needs you right now"
      : one
        ? "Your box needs you"
        : `${needy} of your ${boxes.length} boxes ${needy === 1 ? "needs" : "need"} you`,
    about: about.filter(Boolean).join(" "),
  };
}

/** Such as "home and office are working.", or "" for no boxes. */
function say(boxes: Box[], is: string, are: string): string {
  if (boxes.length === 0) return "";
  if (boxes.length > 3) return `${boxes.length} ${are}.`;
  const names = boxes.map(({ name }) => name);
  const last = names.pop();
  return names.length ? `${names.join(", ")} and ${last} ${are}.` : `${last} ${is}.`;
}
