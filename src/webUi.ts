import type { DockerSettings } from "./api";

/** The address of the proxy's own web UI. `here` is the host name this dashboard was opened at. */
export function webUiAddress(
  { UI_DOMAIN, UI_BIND, UI_PORT }: Pick<DockerSettings, "UI_DOMAIN" | "UI_BIND" | "UI_PORT">,
  here: string,
) {
  if (UI_DOMAIN) return `https://${UI_DOMAIN}`;
  // Listening everywhere, or only on this machine, where the dashboard is too.
  const anywhere = /^(0\.0\.0\.0|\[?::1?\]?|127\..*|localhost)$/.test(UI_BIND);
  return `http://${anywhere ? here : UI_BIND}:${UI_PORT}`;
}
