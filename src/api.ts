// Calls to the server behind this page. That is either the proxy on this machine
// (socks4mybox/control.py in the socks4mybox repository) or the control center (center/api.py
// here). Logging in and out and the password work the same way in both.

import type { Traffic } from "./cloth";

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

/** What the proxy is doing now. Times are in seconds since 1970, amounts in bytes. */
export interface State {
  now: number;
  started: number;
  /** The address others see this machine at, or "" if that is not known. */
  public_address: string;
  public_address_failed: boolean;
  /** Connections and bytes since the start. */
  opened: number;
  sent: number;
  received: number;
  /** The last seconds, oldest first. */
  history: Traffic[];
  users: string[];
  /** Whether programs have to log in to use the proxy. */
  needs_login: boolean;
  /** Whether only programs on the proxy's own machine can reach it. */
  local: boolean;
  /** What each user did in about the last year, by name. Not everyone is in it. */
  usage: Record<string, { opened: number; sent: number; received: number }>;
  /** Those open now. */
  connections: Connection[];
  /** Newest first. */
  events: ProxyEvent[];
  /** The last days that had any traffic, oldest first. */
  days: Day[];
}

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
  /** The address that led to, or "" while it is being looked up. */
  ip: string;
  started: number;
  sent: number;
  received: number;
  udp: boolean;
}

/** Something that ended: a connection, a request that failed or a refused login. */
export interface ProxyEvent {
  kind: "closed" | "failed" | "login";
  client: string;
  /** Null if no login was used. */
  user: string | null;
  target: string;
  detail: string;
  sent: number;
  received: number;
  seconds: number;
  time: number;
}

export interface Day {
  /** In UTC, such as "2026-12-24". */
  day: string;
  opened: number;
  sent: number;
  received: number;
}

/** What the control center knows. Times are in seconds since 1970. */
export interface Center {
  now: number;
  started: number;
  /** Whether logging in also takes a code from a phone. */
  second_factor: boolean;
  /** By name. */
  boxes: Box[];
}

/** Whether this is the control center's answer, and not a proxy's. */
export const isCenter = (state: State | Center | null | undefined): state is Center =>
  !!state && "boxes" in state;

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
  connections: Omit<Connection, "ip">[];
  /** Newest first. */
  visits: Visit[];
  /** Whether there are older ones. */
  more: boolean;
  /** How many are stored, on all pages. */
  total: number;
}
export type Visit = Omit<ProxyEvent, "user"> & { number: number };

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

export interface Settings {
  /** What the proxy was started with in Docker. */
  docker: { UI_BIND: string; UI_PORT: string; UI_DOMAIN: string };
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
    // Caddy answers without JSON when the proxy is down.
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

/** What the proxy or the control center says now, or null if not logged in. */
export async function getState(): Promise<State | Center | null> {
  try {
    return (await call("state")) as State | Center;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}

export const getSettings = async () => (await call("settings")) as Settings;

/** Change the password of this dashboard. A proxy's web UI has the same one. */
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

/** Close an open connection. Also fine if it has ended by itself. */
export async function disconnect(id: number): Promise<void> {
  await call("connections/close", { id });
}

/** Fails if there is a user with that name already. */
export async function addUser(name: string, password: string): Promise<void> {
  await call("users/save", { name, password });
}

/** Also ends the open connections of that user. */
export async function changePassword(name: string, password: string): Promise<void> {
  await call("users/save", { name, password, replace: true });
}

/** Also ends the open connections of that user. */
export async function removeUser(name: string): Promise<void> {
  await call("users/remove", { name });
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
  const { id } = (await call("orders/give", { box, action, user, ...more })) as { id: number };
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    const { state, error } = (await call("orders/state", { id })) as Pick<Order, "state" | "error">;
    if (state === "done") return;
    if (state === "failed") throw new ApiError(409, error);
    if (state !== "waiting") throw new ApiError(504, ORDER_PROBLEMS[state]);
  }
}

/** The latest, or those before one that you have. The server writes down that you looked. */
export const getVisits = async (box: number, user: string, most: number, before = 0) =>
  (await call("details/visits", { box, user, most, before })) as Visits;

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
