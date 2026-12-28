// Calls to the control center (center/api.py). What it answers is in types.ts, and what goes on
// to a box in orders.ts.

import type { Center, Details, Invitation, Logs, Offer, Visits, Way } from "./types";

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

/** Get `path`, or post `data` to it. Throws nothing but ApiError. */
export async function call(path: string, data?: object): Promise<unknown> {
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
