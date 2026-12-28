import type { Invitation } from "../../types";
import { keepLoggedIn } from "./ssh";
import { PORT } from "../ways";

/** All that has to be run on the box: its way in, if it needs one, and then the join code.
    install.sh puts the settings into .env, and gets the newest version of the proxy first. */
export function joinCommand({ code, host, tunnel, ssh }: Invitation): string {
  const join = `CONTROL_CENTER_HOST=${host} CONTROL_CENTER_PORT=${PORT} \\
CONTROL_CENTER_JOIN_CODE=${code} \\
./deploy/install.sh
`;
  if (tunnel)
    return `sudo ./deploy/wireguard.sh --address ${tunnel.address} \\
  --center-address ${tunnel.center_address} --center-key ${tunnel.center_key} \\
  --center-endpoint ${tunnel.center_endpoint} && \\
${join}`;
  return ssh ? keepLoggedIn(ssh) + join : join;
}
