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

from .box_requests import BoxRequests
from .boxes import fingerprint_of
from .login import SESSION_SECONDS, Login, cookie
from .network import Network
from .order_requests import OrderRequests
from .signing import Signer
from .ssh import Ssh
from .store import Store
from .web import HTTPError, answer_one, json_object, number, text

log = logging.getLogger(__name__)

ENTRIES_AT_ONCE = (20, 50, 100)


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
        self._started = time.time()
        self._login = Login(store)
        self._boxes = BoxRequests(store, hosts, wireguard, ssh)
        self._orders = OrderRequests(store, signer, self._login)
        self._server: asyncio.Server | None = None

    async def start(self, path: str) -> None:
        self._server = await asyncio.start_unix_server(self._serve, path)
        # Caddy runs as another user. Only its container sees the socket.
        os.chmod(path, 0o666)

    def close(self) -> None:
        self._server.close()

    def let_in(self) -> None:
        self._boxes.let_in()

    def let_in_moved(self) -> None:
        self._boxes.let_in_moved()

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
                return self._boxes.add(data), None
            case "POST", "/api/boxes/code":
                return self._boxes.replace_code(number(data, "id")), None
            case "POST", "/api/boxes/remove":
                box = number(data, "id")
                self._boxes.remove(box)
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
                return {"id": await self._orders.give(data)}, None
            case "POST", "/api/commands/run":
                order = await self._orders.run_command(data, headers, session)
                return {"id": order}, None
            case "POST", "/api/commands/stop":
                order = await self._orders.stop_command(data, headers, session)
                return {"id": order}, None
            case "POST", "/api/commands/output":
                return self._orders.output(number(data, "id")), None
            case "POST", "/api/orders/state":
                return self._orders.state(number(data, "id")), None
            case _:
                raise HTTPError(HTTPStatus.NOT_FOUND, "No such endpoint.")
        return {}, None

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
        commands = self._orders.commands(box)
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

    def _visits(self, data: dict) -> dict:
        self._login.need_second_factor("Visited sites are not shown without it.")
        box = number(data, "box")
        with self._store.transaction():
            answer = self._store.details.visits(
                box, text(data, "user"), time.time(), *_page(data)
            )
            self._store.logs.note(
                "Visited sites opened", f"Of one user of “{self._store.name_of(box)}”."
            )
        log.info("visited sites of one user of box %d were looked at", box)
        return answer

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
            self._store.logs.note("Details deleted", f"Those of {whom} on {where}.")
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


def _page(data: dict) -> tuple[int, int]:
    """The number of the last entry that the browser has, or 0, and how many it wants."""
    before, most = number(data, "before"), number(data, "most")
    if most not in ENTRIES_AT_ONCE:
        raise HTTPError(HTTPStatus.BAD_REQUEST, "Choose 20, 50 or 100 entries.")
    return before, most
