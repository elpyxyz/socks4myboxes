// Calls to the proxy's API, which is socks4mybox/control.py in the socks4mybox repository.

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

/** Get `path`, or post `data` to it. Throws nothing but ApiError. */
async function call(path: string, data?: object): Promise<void> {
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
}

function errorIn(answer: unknown): string {
  if (answer && typeof answer === "object" && "error" in answer) return String(answer.error);
  return "The proxy gave an answer that makes no sense here.";
}

/** Whether this browser is logged in. The cookie that says so is hidden from scripts. */
export async function isLoggedIn(): Promise<boolean> {
  try {
    await call("settings");
    return true;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return false;
    throw error;
  }
}

export const logIn = (password: string) => call("login", { password });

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
