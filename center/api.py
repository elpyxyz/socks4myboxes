"""The API of the dashboard: JSON over HTTP on a Unix socket.

Caddy serves the page and passes /api/ on to this socket, as it does for the proxy's
own web UI.
"""

import asyncio
import logging
import os
import sqlite3
import time
from http import HTTPStatus

from .boxes import (
    CODE_SECONDS,
    check_key,
    check_name,
    fingerprint_of,
    hash_secret,
    join_code,
    secret_for,
)
from .commands import RUN, STOP, check_command
from .login import SESSION_SECONDS, Login, cookie, visitor
from .logs import INFO
from .network import Network
from .orders import ACTIONS, check_password, check_user, state_of
from .passwords import hash_password
from .signing import Signer
from .ssh import Ssh
from .store import Store, Taken
from .web import HTTPError, answer_one, json_object, number, refusing, text

log = logging.getLogger(__name__)

ENTRIES_AT_ONCE = (20, 50, 100)

_OVER = {
    "https": "over HTTPS",
    "wireguard": "over WireGuard",
    "ssh": "over SSH",
    "tunnel": "over your SSH tunnel",
}


class Api:
    def __init__(
        self,
        store: Store,
        hosts: dict[str, str],
        wireguard: Network,
        ssh: Ssh,
        signer: Signer,
    ) -> None:
        """``hosts`` says where boxes find the control center, by how they connect."""
        self._store = store
        self._hosts = hosts
        self._wireguard = wireguard
        self._ssh = ssh
        self._signer = signer
        self._signing = asyncio.Lock()
        self._started = time.time()
        self._login = Login(store)
        self._server: asyncio.Server | None = None

    async def start(self, path: str) -> None:
        self._server = await asyncio.start_unix_server(self._serve, path)
        # Caddy runs as another user. Only its container sees the socket.
        os.chmod(path, 0o666)

    def close(self) -> None:
        self._server.close()

    async def _serve(
        self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter
    ) -> None:
        await answer_one(reader, writer, self._route)

    async def _route(
        self, method: str, path: str, headers: dict[str, str], body: bytes
    ) -> tuple[dict, str | None]:
        """Return the answer, and the cookie to set, if any."""
        if (method, path) == ("GET", "/api/health"):
            return {"ok": True}, None
        data = json_object(headers, body) if method == "POST" else {}
        if (method, path) == ("POST", "/api/login"):
            token = await self._login.log_in(data, headers)
            if not token:
                return {"needs_code": True}, None
            return {}, cookie(token, SESSION_SECONDS, headers)

        session = self._login.session_of(headers)
        match method, path:
            case "GET", "/api/state":
                return self._state(), None
            case "POST", "/api/logout":
                self._login.log_out(session, headers)
                return {}, cookie("", 0, headers)
            case "POST", "/api/password":
                await self._login.change_password(data, headers, session)
            case "POST", "/api/second-factor/new":
                offer = await self._login.offer_second_factor(data, headers, session)
                return offer, None
            case "POST", "/api/second-factor/on":
                self._login.turn_on_second_factor(data, headers, session)
            case "POST", "/api/second-factor/off":
                self._login.turn_off_second_factor(data, headers, session)
            case "POST", "/api/boxes/add":
                return self._add_box(data), None
            case "POST", "/api/boxes/code":
                return self._replace_code(number(data, "id")), None
            case "POST", "/api/boxes/remove":
                box = number(data, "id")
                with self._store.transaction():
                    self._record(
                        "Box removed",
                        f"“{self._store.name_of(box)}”, with everything that was stored "
                        "about it.",
                    )
                    self._store.remove_box(box)
                self.let_in()
                log.info("removed box %d", box)
                self._delete_in_copies(box, None)
            case "POST", "/api/logs":
                return self._store.logs.page(*_page(data)), None
            case "POST", "/api/details":
                return self._details(number(data, "box"), session), None
            case "POST", "/api/details/visits":
                return self._visits(data), None
            case "POST", "/api/details/delete":
                self._delete_details(data)
            case "POST", "/api/orders/give":
                return {"id": await self._give_order(data)}, None
            case "POST", "/api/commands/run":
                return {"id": await self._run_command(data, headers, session)}, None
            case "POST", "/api/commands/stop":
                return {"id": await self._stop_command(data, headers, session)}, None
            case "POST", "/api/commands/output":
                return self._output(number(data, "id")), None
            case "POST", "/api/orders/state":
                self._need_second_factor(
                    "What came of a change is not shown without it."
                )
                order = self._store.orders.state(number(data, "id"), time.time())
                if not order:
                    raise HTTPError(HTTPStatus.NOT_FOUND, "There is no such order.")
                return {"state": order[0], "error": order[1]}, None
            case _:
                raise HTTPError(HTTPStatus.NOT_FOUND, "No such endpoint.")
        return {}, None

    def _record(self, event: str, what: str, severity: str = INFO) -> None:
        """In the log of the dashboard, in one transaction with what was done. See logs.py
        for what must not be in there."""
        self._store.logs.record(severity, event, what, time.time())

    def _state(self) -> dict:
        return {
            "now": time.time(),
            "started": self._started,
            "second_factor": self._store.has_second_factor(),
            "boxes": self._store.boxes(),
            "log_changes": self._store.logs.changes(),
        }

    def _details(self, box: int, session: str) -> dict:
        details = self._store.details.of(box, time.time())
        connection = self._store.connection(box)
        if not details or not connection:
            raise HTTPError(HTTPStatus.NOT_FOUND, "That box has been removed.")
        orders = self._store.orders.latest(box, time.time())
        commands = self._commands(box)
        stored = bool(details["users"] or details["logs"] or commands)
        if not self._store.has_second_factor():
            details = {"users": [], "days": [], "looks": [], "logs": []}
            orders, commands = [], []
        only_tunnel, moved_key = (
            connection.pop(name) for name in ("only_tunnel", "moved_key")
        )
        if only_tunnel and moved_key:
            connection |= {"way": "wireguard", "key": moved_key}
        connection["host"] = self._hosts[connection["way"]]
        if connection["way"] == "ssh":
            connection["key"] = fingerprint_of(connection["key"])
        return details | {
            "orders": orders,
            "commands": commands,
            "unlocked_until": self._login.unlocked_until(session, box),
            "authority": self._store.fingerprint(),
            "stored": stored,
            "connection": connection,
        }

    def _commands(self, box: int) -> list[dict]:
        now = time.time()
        return [
            {
                "id": row["id"],
                "time": row["time"],
                "command": row["command"],
                "state": state_of(row["status"], row["time"], now, RUN),
                "error": row["error"],
                "exit": row["exit"],
                "has_output": bool(row["has_output"]),
            }
            for row in self._store.commands.latest(box)
        ]

    def _output(self, command: int) -> dict:
        self._need_second_factor("What commands printed is not shown without it.")
        output = self._store.commands.output(command)
        if not output:
            raise HTTPError(HTTPStatus.NOT_FOUND, "That has been deleted.")
        return output

    def _visits(self, data: dict) -> dict:
        self._need_second_factor("Visited sites are not shown without it.")
        box = number(data, "box")
        with self._store.transaction():
            answer = self._store.details.visits(
                box, text(data, "user"), time.time(), *_page(data)
            )
            self._record(
                "Visited sites opened", f"Of one user of “{self._store.name_of(box)}”."
            )
        log.info("visited sites of one user of box %d were looked at", box)
        return answer

    async def _give_order(self, data: dict) -> int:
        """Have a box change something. It has the last word, and says what came of it."""
        box, action = number(data, "box"), text(data, "action")
        if action not in ACTIONS:
            raise HTTPError(HTTPStatus.BAD_REQUEST, "There is no such action.")
        self._need_second_factor("Nothing on a box can be changed without it.")
        report = self._known(box)["report"]
        if not report or not report.get("allows_orders"):
            raise HTTPError(
                HTTPStatus.CONFLICT, "This box does not allow changes from here."
            )
        user = text(data, "user")
        if action == "disconnect":
            values = {
                "connection": number(data, "connection"),
                "started": report["started"],
            }
        else:
            values = {"user": user}
            with refusing():
                check_user(user)
                if action != "remove_user":
                    password = text(data, "password")
                    check_password(password)
                    values["hash"] = await asyncio.to_thread(hash_password, password)
        async with self._signing:
            signed = await self._signer.sign(box, {"action": action} | values)
            # Boxes from before orders were signed look only at the values.
            values |= {"signed": signed}
            with self._store.transaction():
                order = self._store.orders.give(box, time.time(), action, user, values)
                self._record(
                    "Change requested",
                    f"“{self._store.name_of(box)}”: {ACTIONS[action]}.",
                )
        log.info("order %d for box %d: %s", order, box, action)
        return order

    def _need_second_factor(self, why: str) -> None:
        if not self._store.has_second_factor():
            raise HTTPError(
                HTTPStatus.FORBIDDEN,
                f"Turn on the second factor in Settings first. {why}",
            )

    def _known(self, box: int) -> dict:
        """What is known about a box, or HTTPError if there is none."""
        for known in self._store.boxes():
            if known["id"] == box:
                return known
        raise HTTPError(HTTPStatus.NOT_FOUND, "That box has been removed.")

    async def _run_command(
        self, data: dict, headers: dict[str, str], session: str
    ) -> int:
        """Have a box run something as root. Its result comes with a later report."""
        box, command = number(data, "box"), text(data, "command")
        with refusing():
            check_command(command)
        async with self._signing:
            self._may_command(box)
            if self._store.orders.runs_command(box, time.time()):
                raise HTTPError(
                    HTTPStatus.CONFLICT,
                    "The last command has not ended yet. Wait for it, or stop it.",
                )
            self._need_code(box, data, headers, session)
            return await self._send(box, RUN, headers, command)

    async def _stop_command(
        self, data: dict, headers: dict[str, str], session: str
    ) -> int:
        box = number(data, "box")
        async with self._signing:
            self._may_command(box)
            self._need_code(box, data, headers, session)
            return await self._send(box, STOP, headers)

    def _may_command(self, box: int) -> None:
        """Raise HTTPError if this box would not get a command, or not run it."""
        self._need_second_factor("No command runs without it.")
        known = self._known(box)
        if not known["report"] or not known["report"].get("allows_commands"):
            raise HTTPError(HTTPStatus.CONFLICT, "This box does not allow commands.")
        if known["way"] != "wireguard":
            raise HTTPError(
                HTTPStatus.CONFLICT,
                "Commands go through WireGuard only, and this box does not use it yet.",
            )

    def _need_code(
        self, box: int, data: dict, headers: dict[str, str], session: str
    ) -> None:
        """Last of all checks, as a code works only once."""
        if "code" in data:
            self._login.unlock(session, box, text(data, "code"), headers)
        elif not self._login.unlocked_until(session, box):
            raise HTTPError(
                HTTPStatus.FORBIDDEN, "Enter a code of your second factor again."
            )

    async def _send(
        self, box: int, action: str, headers: dict[str, str], command: str | None = None
    ) -> int:
        """Sign it and leave it for the box. Only while holding ``_signing``."""
        values = {} if command is None else {"command": command}
        signed = await self._signer.sign(box, {"action": action} | values)
        now = time.time()
        with self._store.transaction():
            # The box needs nothing but what is signed.
            order = self._store.orders.give(box, now, action, "", {"signed": signed})
            if command is not None:
                self._store.commands.add(order, box, now, command)
            self._record(
                "Command sent" if action == RUN else "Stop sent",
                f"“{self._store.name_of(box)}”, by {visitor(headers)}.",
            )
        log.info("order %d for box %d: %s", order, box, action)
        return order

    def _delete_details(self, data: dict) -> None:
        """Those of one user need the box too, as each box has its own users."""
        box = number(data, "box") if "box" in data else None
        user = text(data, "user") if "user" in data else None
        if user is not None and box is None:
            raise HTTPError(HTTPStatus.BAD_REQUEST, "Say which box the user is on.")
        whom = "all users" if user is None else "one user"
        where = "all boxes" if box is None else f"“{self._store.name_of(box)}”"
        with self._store.transaction():
            self._store.details.delete(time.time(), box, user)
            self._record("Details deleted", f"Those of {whom} on {where}.")
        whose = "all" if user is None else "one user's"
        log.info(
            "deleted %s details of %s",
            whose,
            "all boxes" if box is None else f"box {box}",
        )
        self._delete_in_copies(box, user)

    def _delete_in_copies(self, box: int | None, user: str | None) -> None:
        try:
            self._store.copies.delete_details(time.time(), box, user)
        except sqlite3.Error as error:
            log.error("cannot delete details in the copies of the database: %s", error)
            raise HTTPError(
                HTTPStatus.INTERNAL_SERVER_ERROR,
                "Deleted, but not in the copy of the database that the last update kept. "
                "See the log of the API.",
            ) from None

    def _add_box(self, data: dict) -> dict:
        way = text(data, "way")
        with refusing():
            name = check_name(text(data, "name"))
            key = check_key(way, text(data, "key"))
        self._check_ready(way)
        try:
            with self._store.transaction():
                box = self._store.add_box(name, way, key, time.time())
                self._record("Box added", f"“{name}”, which connects {_OVER[way]}.")
                invitation = self._invitation(box)
        except Taken as error:
            raise HTTPError(HTTPStatus.CONFLICT, str(error)) from None
        log.info("added box %r over %s", name, way)
        self.let_in()
        return invitation

    def _replace_code(self, box: int) -> dict:
        connection = self._store.connection(box)
        if not connection:
            raise HTTPError(HTTPStatus.NOT_FOUND, "That box has been removed.")
        self._check_ready(connection["way"])  # or the old code would stop for nothing
        with self._store.transaction():
            self._record("New join code", f"For “{self._store.name_of(box)}”.")
            invitation = self._invitation(box)
        log.info("new join code for box %d", box)
        return invitation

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


def _page(data: dict) -> tuple[int, int]:
    """The number of the last entry that the browser has, or 0, and how many it wants."""
    before, most = number(data, "before"), number(data, "most")
    if most not in ENTRIES_AT_ONCE:
        raise HTTPError(HTTPStatus.BAD_REQUEST, "Choose 20, 50 or 100 entries.")
    return before, most
