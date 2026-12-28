// Calls to the control center (center/api.py), and what it answers. Times are in seconds since
// 1970, amounts in bytes.

const TIMEOUT = 10_000;

export class ApiError extends Error {
  /** `status` is the HTTP status, or 0 if no answer came. */
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const NOT_ANSWERING = "The server is not answering. Check that its container is running.";

/** A connection that is open, or a UDP relay with the place it last sent to. */
export interface Connection {
  id: number;
  /** The address and port of the program that uses the proxy. */
  client: string;
  /** Null if no login was used. */
  user: string | null;
  /** What the program asked for; "" for a UDP relay that has sent nothing yet. */
  host: string;
  port: number;
  started: number;
  sent: number;
  received: number;
  udp: boolean;
}

export interface Day {
  /** In UTC, such as "2026-12-24". */
  day: string;
  opened: number;
  sent: number;
  received: number;
}

/** What the control center knows. */
export interface Center {
  now: number;
  started: number;
  /** Whether logging in also takes a code from a phone. */
  second_factor: boolean;
  /** Another number whenever something was added to the logs. */
  log_changes: number;
  /** By name. */
  boxes: Box[];
}

/** How a box reaches the control center. "tunnel" is an SSH tunnel of yours. */
export type Way = "https" | "wireguard" | "ssh" | "tunnel";

export interface Box {
  id: number;
  name: string;
  way: Way;
  /** Until when its join code can be used, or 0 once it was. */
  code_expires: number;
  /** Whether it has used one. */
  joined: boolean;
  /** When it reported last, and what. */
  seen: number | null;
  report: Report | null;
}

/** What a box says about itself. The counts are since it started. */
export interface Report {
  version: string;
  started: number;
  /** Connections that are open now. */
  open: number;
  opened: number;
  sent: number;
  received: number;
  /** How many there are. */
  users: number;
  needs_login: boolean;
  /** Only the box itself can reach the proxy. */
  local: boolean;
  /** Whether it also says who connects to what. Missing in what older versions stored. */
  detailed?: boolean;
  /** Whether its settings let you change things on it from here. Missing in the same way. */
  allows_orders?: boolean;
  /** Whether it runs commands from here as root. Missing in the same way. */
  allows_commands?: boolean;
  /** Null or missing if the box is too old to say. */
  system?: System | null;
}
/** The machine that a box runs on. What the box could not find out is null. */
export interface System {
  /** Such as "Debian GNU/Linux 13 (trixie)". */
  os: string | null;
  /** The short name of the system, such as "debian". */
  os_id: string | null;
  /** The short names of those it is based on, with spaces between them. */
  os_like: string | null;
  /** Of its processor, such as "x86_64". */
  arch: string | null;
  /** When the machine itself started. */
  booted: number | null;
}

/** The users of a box, without the sites they visit. */
export interface Details {
  /** Whether anything is stored. The rest is empty without a second factor. */
  stored: boolean;
  /** The name is "" for programs without a login and for refused logins with an unknown name. */
  users: BoxUser[];
  /** The last days that had any traffic, oldest first. */
  days: Day[];
  /** When you looked last at whose visited sites. The user is null once deleted. */
  looks: { time: number; user: string | null }[];
  /** What you had it change last, newest first. */
  orders: Order[];
  /** What you had it run last, newest first. */
  commands: Command[];
  /** Until when you can have it run something without another code, or 0. */
  unlocked_until: number;
  /** The fingerprint of the certificate that boxes know this control center by. */
  authority: string;
  /** The latest of its own log when it reported last, newest first. Empty if it sends none. */
  logs: BoxLogLine[];
  connection: BoxConnection;
}
/** How a box reaches the control center. */
export interface BoxConnection {
  way: Way;
  /** Where it finds the control center. */
  host: string;
  /** Where its last report came from, or "" if that cannot be told. */
  address: string;
  /** The public key for WireGuard, or the fingerprint of the one for SSH. */
  key: string;
  /** Of the certificate it used last. */
  certificate_ends: number | null;
  added: number;
}
/** Something you had a box change. */
export interface Order {
  id: number;
  time: number;
  action: Action;
  /** Null once deleted. */
  user: string | null;
  /** "missed" if the box never asked for it, "unknown" if it did but then said nothing. */
  state: "waiting" | "done" | "failed" | "missed" | "unknown";
  /** Why it failed. */
  error: string;
}
/** Something that you had a box run as root. */
export interface Command {
  id: number;
  time: number;
  command: string;
  /** "done" if it ended by itself, whatever its exit status. */
  state: Order["state"] | "running";
  /** Why it did not run, or was ended. */
  error: string;
  /** Its exit status, if it has one. */
  exit: number | null;
  has_output: boolean;
}

export type Action = "disconnect" | "add_user" | "change_password" | "remove_user";

export interface BoxUser {
  name: string;
  /** Whether it is one of the box's users now, and not only somebody in the records. */
  known: boolean;
  /** Connections that are open now. */
  open: number;
  /** In the last 30 days. */
  sent: number;
  received: number;
}

/** What one user of a box visited. */
export interface Visits {
  /** Those open when the box reported last. */
  connections: Connection[];
  /** Newest first. */
  visits: Visit[];
  /** Whether there are older ones. */
  more: boolean;
  /** How many are stored, on all pages. */
  total: number;
}
/** Something that ended: a connection, a request that failed or a refused login. */
export interface Visit {
  number: number;
  kind: "closed" | "failed" | "login";
  client: string;
  target: string;
  detail: string;
  sent: number;
  received: number;
  seconds: number;
  time: number;
}

/** What the control center noticed, newest first. */
export interface Logs {
  entries: LogEntry[];
  /** Whether there are older ones. */
  more: boolean;
  /** How many are stored, on all pages. */
  total: number;
}
/** Something that happened, on the control center or on a box. */
export interface LogLine {
  time: number;
  severity: "info" | "warning" | "error";
  /** A few words, such as "Wrong password". */
  event: string;
  /** "" if a box sent none. */
  text: string;
}
/** The user is the one of the proxy that it is about, or null. Missing if an older version
    stored it. */
export interface BoxLogLine extends LogLine {
  user?: string | null;
}
/** The time is that of the first, if the same happened several times within 10 minutes. */
export interface LogEntry extends LogLine {
  number: number;
  /** How often. */
  count: number;
}

/** What to enter on a box so that it joins. The code cannot be asked for again. */
export interface Invitation {
  code: string;
  /** Where the box finds the control center. */
  host: string;
  /** How it gets into the WireGuard network, if it uses that. */
  tunnel?: Tunnel;
  /** Where it logs in, if it uses SSH. */
  ssh?: SshLogin;
}
export interface SshLogin {
  server: string;
  port: number;
  /** The server's public key, so that the box knows it is the right one. */
  host_key: string;
}
export interface Tunnel {
  /** The box's own, in the network. */
  address: string;
  center_address: string;
  center_key: string;
  center_endpoint: string;
}

/** Get `path`, or post `data` to it. Throws nothing but ApiError. */
async function call(path: string, data?: object): Promise<unknown> {
  let response: Response;
  let answer: unknown;
  try {
    response = await fetch(`/api/${path}`, {
      signal: AbortSignal.timeout(TIMEOUT),
      ...(data && {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }),
    });
    // Caddy answers without JSON when the control center is down.
    answer = await response.json();
  } catch {
    throw new ApiError(0, NOT_ANSWERING);
  }
  if (!response.ok) throw new ApiError(response.status, errorIn(answer));
  return answer;
}

function errorIn(answer: unknown): string {
  if (answer && typeof answer === "object" && "error" in answer) return String(answer.error);
  return "The server gave an answer that makes no sense here.";
}

/** What the control center says now, or null if not logged in. */
export async function getState(): Promise<Center | null> {
  try {
    return (await call("state")) as Center;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}

/** Change the password of the control center. */
export async function changeOwnPassword(current: string, chosen: string): Promise<void> {
  await call("password", { current, new: chosen });
}

/** Return whether you are logged in. If not, the password is right, but it also takes a code. */
export async function logIn(password: string, code?: string): Promise<boolean> {
  const answer = (await call("login", { password, code })) as { needs_code?: boolean };
  return !answer.needs_code;
}

/** What an app on your phone needs to make codes. */
export interface Offer {
  secret: string;
  /** The rows of a QR code, with 1 for a dark square. */
  qr: string[];
}

/** Nothing changes until `turnOnSecondFactor`. */
export const offerSecondFactor = async (password: string) =>
  (await call("second-factor/new", { password })) as Offer;

/** Also logs out all other browsers, as turning it off does. */
export async function turnOnSecondFactor(code: string): Promise<void> {
  await call("second-factor/on", { code });
}

export async function turnOffSecondFactor(code: string): Promise<void> {
  await call("second-factor/off", { code });
}

export async function addBox(name: string, way: Way, key: string): Promise<Invitation> {
  return (await call("boxes/add", { name, way, key })) as Invitation;
}

/** The code before stops working. */
export async function newCode(id: number): Promise<Invitation> {
  return (await call("boxes/code", { id })) as Invitation;
}

export async function removeBox(id: number): Promise<void> {
  await call("boxes/remove", { id });
}

export const getDetails = async (box: number) => (await call("details", { box })) as Details;

const ORDER_PROBLEMS = {
  missed: "The box did not answer, so nothing was changed. Look at when it reported last.",
  unknown: "The box took this on, but has not said what came of it. Look again in a minute.",
};

/** Have a box change something, and wait for what comes of it. Fails if the box refuses. */
export async function giveOrder(
  box: number,
  action: Action,
  user: string,
  more: { password?: string; connection?: number } = {},
): Promise<void> {
  needDone(await answerTo("orders/give", { box, action, user, ...more }));
}

/** Have a box run something as root. `code` is one of the second factor, or undefined if it
    still remembers the last. Returns once the box has it. What comes of it is in the details
    after a later report. */
export async function runCommand(box: number, command: string, code?: string): Promise<void> {
  await answerTo("commands/run", { box, command, code });
}

/** End the one that runs now. Fails if the box cannot, which no list of commands says. */
export async function stopCommand(box: number, code?: string): Promise<void> {
  needDone(await answerTo("commands/stop", { box, code }));
}

type OrderAnswer = Pick<Command, "state" | "error">;

/** Post something that is for a box, and wait until the box has answered or is given up on. */
async function answerTo(path: string, data: object): Promise<OrderAnswer> {
  const { id } = (await call(path, data)) as { id: number };
  let answer;
  do {
    await new Promise((resolve) => setTimeout(resolve, 500));
    answer = (await call("orders/state", { id })) as OrderAnswer;
  } while (answer.state === "waiting");
  return answer;
}

function needDone({ state, error }: OrderAnswer) {
  if (state === "failed") throw new ApiError(409, error);
  if (state === "missed") throw new ApiError(504, ORDER_PROBLEMS.missed);
  if (state !== "done") throw new ApiError(504, ORDER_PROBLEMS.unknown);
}

export const getOutput = async (id: number) =>
  (await call("commands/output", { id })) as { output: string; cut: boolean };

/** The latest, or those before one that you have. The server writes down that you looked. */
export const getVisits = async (box: number, user: string, most: number, before = 0) =>
  (await call("details/visits", { box, user, most, before })) as Visits;

/** The latest, or those before one that you have. */
export const getLogs = async (most: number, before = 0) =>
  (await call("logs", { most, before })) as Logs;

/** Of one user of a box, of all users of a box, or of all boxes. */
export async function deleteDetails(whose: { box?: number; user?: string }): Promise<void> {
  await call("details/delete", whose);
}

/** Also fine if the login had ended by itself. */
export async function logOut(): Promise<void> {
  try {
    await call("logout", {});
  } catch (error) {
    if (!(error instanceof ApiError && error.status === 401)) throw error;
  }
}

export const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);
