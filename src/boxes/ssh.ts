import type { SshLogin } from "../api";

const FOLDER = "/etc/socks4mybox";

/** Run on the box before it is added. Prints the public key; the private one stays there. */
export const MAKE_KEY =
  `sudo install -d -m 700 ${FOLDER} && ` +
  // Run again, it shows the same key.
  `{ sudo test -e ${FOLDER}/ssh.key || ` +
  `sudo ssh-keygen -q -t ed25519 -N "" -C "" -f ${FOLDER}/ssh.key; } && ` +
  `sudo cat ${FOLDER}/ssh.key.pub`;

/** Run on the box once it is added. Sets up a service that keeps it logged in. */
export function keepLoggedIn({ server, port, host_key }: SshLogin, gate: number): string {
  // `center` is only the name that the server's key is looked up by.
  return `sudo tee ${FOLDER}/ssh.known >/dev/null <<'END'
center ${host_key}
END
sudo tee /etc/systemd/system/socks4mybox-ssh.service >/dev/null <<'END'
[Unit]
Description=SSH login to the SOCKS4MyBOX control center
Wants=network-online.target
After=network-online.target docker.service
StartLimitIntervalSec=0

[Service]
ExecStart=/usr/bin/ssh -NT -F none -i ${FOLDER}/ssh.key -p ${port} \\
  -o IdentitiesOnly=yes -o BatchMode=yes \\
  -o StrictHostKeyChecking=yes -o HostKeyAlias=center \\
  -o UserKnownHostsFile=${FOLDER}/ssh.known \\
  -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 \\
  -L 172.17.0.1:${gate}:127.0.0.1:${gate} boxes@${server}
Restart=always
RestartSec=10
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes

[Install]
WantedBy=multi-user.target
END
sudo systemctl daemon-reload
sudo systemctl enable socks4mybox-ssh
sudo systemctl restart socks4mybox-ssh
`;
}
