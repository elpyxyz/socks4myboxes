import type { DockerSettings, Settings } from "../api";
import { webUiAddress } from "../webUi";

const isLoopback = (host: string) => /^(127\.|\[?::1\]?$)/.test(host);

/** Where the web UI will be, or "" if it stays where it is. */
export function newWebUi(values: DockerSettings, now: DockerSettings, here: string): string {
  const to = webUiAddress(values, here);
  return to === webUiAddress(now, here) ? "" : to;
}

/** What to know before a restart with these settings, one sentence or more for each. */
export function consequences(
  values: DockerSettings,
  { docker: now, settings }: Settings,
  hasUsers: boolean,
  here: string,
): string[] {
  const found: string[] = [];
  if (isLoopback(now.SOCKS_BIND) && !isLoopback(values.SOCKS_BIND)) {
    const nobody = hasUsers ? "" : " There is no user yet, so nobody can use it until you add one.";
    found.push(
      settings.anonymous === "anyone"
        ? "Other machines can reach the proxy. It needs no login, so anyone who finds it can use it."
        : `Other machines can reach the proxy. Every program needs a login, also on this machine.${nobody}`,
    );
  } else if (!isLoopback(now.SOCKS_BIND) && isLoopback(values.SOCKS_BIND)) {
    found.push("Programs on other machines can no longer use the proxy.");
  }
  if (values.SOCKS_PORT !== now.SOCKS_PORT)
    found.push(`Programs that use the proxy have to be set to port ${values.SOCKS_PORT}.`);
  if (isLoopback(now.UI_BIND) && !isLoopback(values.UI_BIND))
    found.push(
      "Other machines can open the web UI over plain HTTP, where others on the network can read its password. With a domain it uses HTTPS.",
    );
  if (values.UI_DOMAIN && values.UI_DOMAIN !== now.UI_DOMAIN)
    found.push("Everyone can open the web UI’s login page, so it needs a long password.");
  const moved = newWebUi(values, now, here);
  if (moved) found.push(`The web UI moves to ${moved}. This dashboard stays where it is.`);
  return found;
}
