"""The SSH login for boxes that cannot use WireGuard.

A box logs in with its key and can do one thing: reach the gate. This runs sshd as a user
without any rights, apart from the SSH that you manage the server with. There is nothing to
connect to as long as no box needs it.
"""

import json
import logging
import os
import signal
import subprocess
import time

from .boxes import check_key
from .network import replace_file

log = logging.getLogger(__name__)

USER = "boxes"
PORT = 2222  # in the container; compose.center.yaml says which one the internet sees


class Ssh:
    """The files that the control center shares with this part, which has no database."""

    def __init__(self, server: str, port: int, folder: str) -> None:
        """``server`` and ``port`` are where the internet finds it."""
        self.server = server
        self.port = port
        self._keys = os.path.join(folder, "ssh_boxes.json")
        self._host_key = os.path.join(folder, "ssh_host.pub")

    def save_keys(self, keys: list[str]) -> None:
        """Let in these and no others."""
        replace_file(self._keys, json.dumps(keys))

    def keys(self) -> list[str]:
        try:
            with open(self._keys) as file:
                return json.load(file)
        except FileNotFoundError:
            return []

    def save_host_key(self, key: str) -> None:
        replace_file(self._host_key, key + "\n")

    def host_key(self) -> str:
        """Which the box knows the server by, or "" if this part has never started."""
        try:
            with open(self._host_key) as file:
                return file.read().strip()
        except FileNotFoundError:
            return ""

    def way_in(self) -> dict[str, str | int]:
        return {"server": self.server, "port": self.port, "host_key": self.host_key()}


def config(host_key: str, keys: str, gate: int) -> str:
    """For sshd. Whatever is not needed to reach the gate is off."""
    return f"""
Port {PORT}
HostKey {host_key}
PidFile none
AllowUsers {USER}
AuthorizedKeysFile {keys}
# It would want a home directory that only the user can write to. There is none.
StrictModes no
AuthenticationMethods publickey
PubkeyAcceptedAlgorithms ssh-ed25519
PasswordAuthentication no
KbdInteractiveAuthentication no
LoginGraceTime 10
# sshd shuts out an address for a while after failed logins. Docker gives everyone who comes
# over IPv6 the same private one, so strangers would shut out the boxes too.
PerSourcePenaltyExemptList 10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,fc00::/7
MaxAuthTries 3

AllowTcpForwarding local
PermitOpen 127.0.0.1:{gate}
PermitListen none
AllowStreamLocalForwarding no
AllowAgentForwarding no
X11Forwarding no
PermitTunnel no
PermitTTY no
PermitUserRC no
MaxSessions 0
ForceCommand /bin/false

ClientAliveInterval 30
ClientAliveCountMax 3
PrintMotd no
"""


def authorized(keys: list[str]) -> str:
    """Raises ValueError unless there is nothing but keys in it."""
    return "".join(
        f"restrict,port-forwarding {check_key('ssh', key)}\n" for key in keys
    )


def run(shared: Ssh, folder: str, work: str, gate: int) -> None:
    """Let in whoever the control center says, until stopped.

    ``folder`` keeps the key that boxes know this server by, and ``work`` is for files that
    are made again at every start.
    """
    host_key = os.path.join(folder, "host.key")
    if not os.path.exists(host_key):
        _call("ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-C", "", "-f", host_key)
    shared.save_host_key(check_key("ssh", _call("ssh-keygen", "-y", "-f", host_key)))
    keys_file = os.path.join(work, "authorized_keys")
    config_file = os.path.join(work, "sshd_config")
    replace_file(config_file, config(host_key, keys_file, gate))

    log.info("ready")
    server = None
    known: list[str] = []
    while True:
        keys = shared.keys()
        if keys != known:
            replace_file(keys_file, authorized(keys))
            if server and set(known) - set(keys):
                # sshd asks for the key only at the start. The others connect again.
                server.terminate()
                server.wait()
                _end_connections()
                server = None
            log.info("%d boxes may log in", len(keys))
            known = keys
        if keys and not server:
            # sshd wants its full path.
            server = subprocess.Popen(["/usr/sbin/sshd", "-D", "-e", "-f", config_file])
        if server and server.poll() is not None:
            raise ValueError("sshd has stopped. See above.")
        time.sleep(1)


def _end_connections() -> None:
    """Each has processes of its own. In this container nobody else runs sshd."""
    for number in filter(str.isdigit, os.listdir("/proc")):
        try:
            with open(f"/proc/{number}/comm") as file:
                if file.read().startswith("sshd"):
                    os.kill(int(number), signal.SIGTERM)
        except (FileNotFoundError, ProcessLookupError):
            pass  # it has just ended


def _call(*command: str) -> str:
    done = subprocess.run(command, capture_output=True, text=True)
    if done.returncode:
        raise ValueError(f"{' '.join(command)}: {done.stderr.strip()}")
    return done.stdout
