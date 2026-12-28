"""How a box gets in: it is added, gets a join code, and the parts that boxes connect to learn
about it. And how it is put out again.
"""

import logging
import time
from http import HTTPStatus

from .boxes import (
    CODE_SECONDS,
    check_key,
    check_name,
    hash_secret,
    join_code,
    secret_for,
)
from .network import Network
from .ssh import Ssh
from .store import Store, Taken
from .web import HTTPError, refusing, text

log = logging.getLogger(__name__)

_OVER = {
    "https": "over HTTPS",
    "wireguard": "over WireGuard",
    "ssh": "over SSH",
    "tunnel": "over your SSH tunnel",
}


class Joining:
    def __init__(
        self, store: Store, hosts: dict[str, str], wireguard: Network, ssh: Ssh
    ) -> None:
        """``hosts`` says where boxes find the control center, by how they connect."""
        self._store = store
        self._hosts = hosts
        self._wireguard = wireguard
        self._ssh = ssh

    def add_box(self, data: dict) -> dict:
        way = text(data, "way")
        with refusing():
            name = check_name(text(data, "name"))
            key = check_key(way, text(data, "key"))
        self._check_ready(way)
        try:
            with self._store.transaction():
                box = self._store.add_box(name, way, key, time.time())
                self._store.logs.note(
                    "Box added", f"“{name}”, which connects {_OVER[way]}."
                )
                invitation = self._invitation(box)
        except Taken as error:
            raise HTTPError(HTTPStatus.CONFLICT, str(error)) from None
        log.info("added box %r over %s", name, way)
        self.let_in()
        return invitation

    def replace_code(self, box: int) -> dict:
        connection = self._store.connection(box)
        if not connection:
            raise HTTPError(HTTPStatus.NOT_FOUND, "That box has been removed.")
        self._check_ready(connection["way"])  # or the old code would stop for nothing
        with self._store.transaction():
            self._store.logs.note("New join code", f"For “{self._store.name_of(box)}”.")
            invitation = self._invitation(box)
        log.info("new join code for box %d", box)
        return invitation

    def remove_box(self, box: int) -> None:
        with self._store.transaction():
            self._store.logs.note(
                "Box removed",
                f"“{self._store.name_of(box)}”, with everything that was stored about it.",
            )
            self._store.remove_box(box)
        self.let_in()
        log.info("removed box %d", box)

    def let_in(self) -> None:
        """Tell the parts that boxes connect to who is known now."""
        self._wireguard.save_peers(self._store.peers())
        self._ssh.save_keys(self._store.ssh_keys())

    def let_in_moved(self) -> None:
        """Do so if the records gave a box a place in the WireGuard network. They cannot
        tell the tunnel themselves."""
        if self._store.peers() != self._wireguard.peers():
            self.let_in()

    def _check_ready(self, way: str) -> None:
        """Raise HTTPError if a box could not join this way."""
        if (
            not self._store.fingerprint()
            or (way == "wireguard" and not self._wireguard.public_key())
            or (way == "ssh" and not self._ssh.host_key())
        ):
            raise HTTPError(
                HTTPStatus.SERVICE_UNAVAILABLE,
                "The part that boxes connect to has not started yet. See its log.",
            )
        # All but your own tunnel come over the internet.
        if way != "tunnel" and not self._hosts["https"]:
            raise HTTPError(
                HTTPStatus.CONFLICT,
                "Set CONTROL_CENTER_HOST on the server first, as the README says.",
            )

    def _invitation(self, box: int) -> dict:
        """A new join code to enter on the box, and what to set up on it before."""
        secret = secret_for(box)
        way, host = self._store.replace_code(
            box, hash_secret(secret), time.time() + CODE_SECONDS
        )
        code = join_code(self._store.fingerprint(), secret)
        answer = {"code": code, "host": self._hosts[way]}
        if way == "wireguard":
            answer["tunnel"] = self._wireguard.way_in(host)
        if way == "ssh":
            answer["ssh"] = self._ssh.way_in()
        return answer
