"""The addresses in the WireGuard network, and the files its two parts share.

The part with the rights to change the network (tunnel.py) knows nothing but what is in
these files. It cannot see the database.
"""

import ipaddress
import json
import os
import subprocess
import tempfile

from .boxes import check_key

PORT = 51820  # in the container, and outside unless .env says otherwise
# The last part of an address says what it is for, and tunnel.py what it may reach.
DEVICES = range(2, 16)
BOXES = range(16, 255)


class Network:
    def __init__(
        self, address: str, server: str, folder: str, port: int = PORT
    ) -> None:
        """``address`` is the control center's own in the network, and ``server`` where
        the internet finds it, or "" if nobody said. ``port`` is the one there."""
        self.address = address
        self.server = server
        self.port = port
        own = ipaddress.IPv4Address(address)
        if not own.is_private or own.packed[-1] != 1:
            raise ValueError(
                "WIREGUARD_ADDRESS has to be private and end in .1, such as 10.77.0.1."
            )
        self._start = int(own) - 1
        self._peers = os.path.join(folder, "peers.json")
        self._public_key = os.path.join(folder, "public.key")

    def address_of(self, host: int) -> str:
        return str(ipaddress.IPv4Address(self._start + host))

    def public_key(self) -> str:
        """The control center's, or "" as long as the tunnel has never started. Raises
        ValueError for anything else, as it ends up in a command that you run on a box."""
        key = read_file(self._public_key).strip()
        return check_key("wireguard", key) if key else ""

    def save_public_key(self, key: str) -> None:
        replace_file(self._public_key, key + "\n")

    def way_in(self, host: int) -> dict[str, str]:
        """What a box or a device needs to know, besides its own key."""
        server = f"[{self.server}]" if ":" in self.server else self.server
        return {
            "address": self.address_of(host),
            "center_address": self.address,
            "center_key": self.public_key(),
            "center_endpoint": f"{server}:{self.port}",
        }

    def save_peers(self, peers: dict[str, int]) -> None:
        """Let in these and no others: the last part of the address, by public key."""
        replace_file(self._peers, json.dumps(peers))

    def peers(self) -> dict[str, int]:
        return json.loads(read_file(self._peers) or "{}")


def seen_address(address: str) -> str:
    """Where somebody comes from, or "" if this container cannot tell.

    Whatever comes through an SSH login is from this machine to it. Docker shows its own
    address in place of somebody's who uses IPv6 or a tunnel of yours.
    """
    if ipaddress.ip_address(address).is_loopback or address == _gateway():
        return ""
    return address


def _gateway() -> str:
    """Docker's address, as Linux writes it: the bytes in hex and in reverse."""
    try:
        with open("/proc/net/route") as file:
            for line in file:
                _, target, gateway, *_ = line.split()
                if target == "00000000":
                    packed = bytes.fromhex(gateway)[::-1]
                    return str(ipaddress.IPv4Address(packed))
    except (OSError, ValueError):
        pass  # such as not on Linux, as when the tests run elsewhere
    return ""


def read_file(path: str) -> str:
    """What the other part wrote, or "" as long as it has not."""
    try:
        with open(path) as file:
            return file.read()
    except FileNotFoundError:
        return ""


def replace_file(path: str, content: str) -> None:
    """In one step, so that nobody reads half of it.

    Other parts can write in the same folder. So the new file has a name that nobody can
    know before, or one that was taken over could put a link to another file there.
    """
    folder, name = os.path.split(path)
    number, new = tempfile.mkstemp(prefix=f"{name}.", dir=folder)
    try:
        with open(number, "w") as file:
            file.write(content)
        os.chmod(new, 0o644)  # the other part runs as another user
        os.replace(new, path)
    except BaseException:
        os.unlink(new)
        raise


def run_command(*command: str, given: str = "") -> str:
    """Return what it prints, or raise ValueError with what it complains about."""
    done = subprocess.run(command, input=given, capture_output=True, text=True)
    if done.returncode:
        raise ValueError(f"{' '.join(command)}: {done.stderr.strip()}")
    return done.stdout
