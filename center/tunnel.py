"""The server's end of the WireGuard network.

This runs as root, but only with the right to change the network that the dashboard and
the gate share, and that is not the machine's own.
"""

import glob
import logging
import os
import time

from .boxes import check_key
from .network import BOXES, DEVICES, PORT, Network, run_command

log = logging.getLogger(__name__)

INTERFACE = "wg0"


def rules(network: Network, dashboard: int, gate: int) -> str:
    """Your devices reach the dashboard and boxes the gate. Nothing else gets through.

    WireGuard has checked by then that the sender's address belongs to its key.
    """

    def addresses(hosts: range) -> str:
        return f"{network.address_of(hosts[0])}-{network.address_of(hosts[-1])}"

    return f"""
table inet center
delete table inet center
table inet center {{
    chain input {{
        type filter hook input priority filter; policy accept;
        iifname != "{INTERFACE}" accept
        icmp type echo-request accept
        ip saddr {addresses(DEVICES)} tcp dport {dashboard} accept
        ip saddr {addresses(BOXES)} tcp dport {gate} accept
        drop
    }}
    chain forward {{
        type filter hook forward priority filter; policy drop;
    }}
    chain output {{
        type filter hook output priority filter; policy accept;
        oifname "{INTERFACE}" tcp flags & (syn | ack) == syn drop
        oifname "{INTERFACE}" meta l4proto udp drop
    }}
}}
"""


def settings(private_key: str, peers: dict[str, int], network: Network) -> str:
    """For ``wg syncconf``. Raises ValueError unless there is nothing but peers in it."""
    lines = ["[Interface]", f"PrivateKey = {private_key}", f"ListenPort = {PORT}"]
    for key, host in peers.items():
        if type(host) is not int or not (host in DEVICES or host in BOXES):
            raise ValueError("That is not an address in the network.")
        lines += [
            "[Peer]",
            f"PublicKey = {check_key('wireguard', key)}",
            f"AllowedIPs = {network.address_of(host)}/32",
        ]
    return "\n".join(lines) + "\n"


def run(network: Network, folder: str, dashboard: int, gate: int) -> None:
    """Set the network up, then let in whoever the control center says, until stopped."""
    if on_the_machines_network():
        raise ValueError(
            "This container is in the machine's own network, where its rules would cut "
            "off other containers. Remove network_mode: host, or what else puts it there."
        )
    private_key = _private_key(os.path.join(folder, "private.key"))
    # Before there is a tunnel, so that it is never open for more.
    run_command("nft", "-f", "-", given=rules(network, dashboard, gate))
    # It is still there if only this program has stopped.
    if not os.path.exists(f"/sys/class/net/{INTERFACE}"):
        run_command("ip", "link", "add", INTERFACE, "type", "wireguard")
    run_command("ip", "address", "replace", f"{network.address}/24", "dev", INTERFACE)
    run_command("ip", "link", "set", INTERFACE, "up")
    network.save_public_key(run_command("wg", "pubkey", given=private_key).strip())
    log.info("ready on UDP port %d", network.port)
    known = None
    while True:
        peers = network.peers()
        if peers != known:
            given = settings(private_key, peers, network)
            run_command("wg", "syncconf", INTERFACE, "/dev/stdin", given=given)
            log.info("%d devices and boxes may connect", len(peers))
            known = peers
        time.sleep(1)


def on_the_machines_network(folder: str = "/sys/class/net") -> bool:
    """Whether this is not a container's own network: only there are Docker's bridges."""
    return bool(glob.glob(f"{folder}/*/bridge"))


def _private_key(path: str) -> str:
    if not os.path.exists(path):
        key = run_command("wg", "genkey")
        with open(os.open(path + ".new", os.O_WRONLY | os.O_CREAT, 0o600), "w") as file:
            file.write(key)
        os.replace(path + ".new", path)
    with open(path) as file:
        return file.read().strip()
