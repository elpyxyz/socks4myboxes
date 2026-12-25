import type { ProxyEvent } from "./api";
import { duration } from "./format";

const LOGIN_PROBLEMS: Record<string, string> = {
  "wrong login": "Wrong username or password",
  "too many wrong logins": "Too many wrong passwords, blocked for a minute",
  "GSSAPI login refused": "Kerberos login refused",
};

/** The color and the words for what happened. */
export function describe({
  kind,
  target,
  detail,
  seconds,
}: Pick<ProxyEvent, "kind" | "target" | "detail" | "seconds">): [string, string] {
  if (kind === "login") return ["text-bad", LOGIN_PROBLEMS[detail] ?? "Did not offer a login"];
  if (kind === "failed")
    return ["text-warn", target ? `${target}: ${detail}` : `Bad request: ${detail}`];
  return ["", `${target}, open for ${duration(seconds)}`];
}
