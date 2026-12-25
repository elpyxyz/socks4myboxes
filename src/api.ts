// Calls to the proxy's API, which is socks4mybox/control.py in the socks4mybox repository.

import type { Traffic } from "./cloth";

const TIMEOUT = 10_000;

export class ApiError extends Error {
  /** `status` is the HTTP status, or 0 if no answer came from the proxy. */
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const NOT_ANSWERING = "The proxy is not answering. Check that its container is running.";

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
  return "The proxy gave an answer that makes no sense here.";
}

/** What the proxy is doing now, or null if this browser is not logged in. */
export async function getState(): Promise<State | null> {
  try {
    return (await call("state")) as State;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}

export const getSettings = async () => (await call("settings")) as Settings;

/** Change the password of this dashboard, which is also the one of the web UI. */
export async function changeOwnPassword(current: string, chosen: string): Promise<void> {
  await call("password", { current, new: chosen });
}

export async function logIn(password: string): Promise<void> {
  await call("login", { password });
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
