"""The API of the dashboard: JSON over HTTP on a Unix socket.

Caddy serves the page and passes /api/ on to this socket, as it does for the proxy's
own web UI.
"""

import asyncio
import logging
import os
import time
from http import HTTPStatus
from http.cookies import CookieError, SimpleCookie

from . import qr, second_factor
from .boxes import (
    CODE_SECONDS,
    check_key,
    check_name,
    fingerprint_of,
    hash_secret,
    join_code,
    new_secret,
    secret_for,
)
from .logs import INFO, WARNING
from .network import Network
from .orders import ACTIONS, check_password, check_user
from .passwords import check_new_password, hash_password, matches
from .signing import Signer
from .ssh import Ssh
from .store import Store, Taken
from .throttle import Throttle, network
from .web import HTTPError, answer_one, json_object, number, refusing, text

log = logging.getLogger(__name__)

COOKIE = "socks4myboxes"
SESSION_SECONDS = 12 * 60 * 60
WRONG_PASSWORDS = 10
# For all visitors together, in case one can pose as many.
WRONG_PASSWORDS_IN_TOTAL = 100
# Only somebody who knows the password can try codes, so few are enough for all together.
WRONG_CODES = 5
WRONG_CODES_SECONDS = 15 * 60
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
        # By the hash of the cookie: when the login ends, and what it took to log in.
        # If that changes, also on the server, the login ends.
        self._sessions: dict[str, tuple[float, tuple[str, str]]] = {}
        # The secrets shown to a browser that has not sent a code for its one yet.
        self._offered: dict[str, str] = {}
        self._checking = asyncio.Lock()
        self._wrong = Throttle(WRONG_PASSWORDS)
        self._wrong_in_total = Throttle(WRONG_PASSWORDS_IN_TOTAL)
        self._wrong_codes = Throttle(WRONG_CODES, WRONG_CODES_SECONDS)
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
            token = await self._log_in(data, headers)
            if not token:
                return {"needs_code": True}, None
            return {}, _cookie(token, SESSION_SECONDS, headers)

        session = hash_secret(_read_cookie(headers))
        ends, took = self._sessions.get(session, (0, None))
        if ends < time.time() or took != self._takes():
            raise HTTPError(HTTPStatus.UNAUTHORIZED, "Log in first.")

        match method, path:
            case "GET", "/api/state":
                return self._state(), None
            case "POST", "/api/logout":
                self._record("Logged out", f"From {_visitor(headers)}.")
                self._sessions.pop(session, None)
                return {}, _cookie("", 0, headers)
            case "POST", "/api/password":
                await self._change_password(data, headers, session)
            case "POST", "/api/second-factor/new":
                return await self._offer_second_factor(data, headers, session), None
            case "POST", "/api/second-factor/on":
                self._turn_on_second_factor(data, headers, session)
            case "POST", "/api/second-factor/off":
                self._check_code(text(data, "code"), headers)
                with self._store.transaction():
                    self._store.save_second_factor("", 0)
                    self._record(
                        "Second factor off",
                        f"By {_visitor(headers)}. The password is enough to log in now, "
                        "and names and visited sites are neither stored nor shown.",
                        WARNING,
                    )
                self._keep(session)
                log.info("second factor turned off")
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
            case "POST", "/api/logs":
                return self._store.logs.page(*_page(data)), None
            case "POST", "/api/details":
                return self._details(number(data, "box")), None
            case "POST", "/api/details/visits":
                return self._visits(data), None
            case "POST", "/api/details/delete":
                self._delete_details(data)
            case "POST", "/api/orders/give":
                return {"id": await self._give_order(data)}, None
            case "POST", "/api/orders/state":
                order = self._store.order(number(data, "id"), time.time())
                if not order:
                    raise HTTPError(HTTPStatus.NOT_FOUND, "There is no such order.")
                return {"state": order[0], "error": order[1]}, None
            case _:
                raise HTTPError(HTTPStatus.NOT_FOUND, "No such endpoint.")
        return {}, None

    def _record(self, event: str, what: str, severity: str = INFO) -> None:
        """In the log of the dashboard, in one transaction with what was done. See logs.py for what must not be in there."""
        self._store.logs.record(severity, event, what, time.time())

    def _takes(self) -> tuple[str, str]:
        """What a login takes: the password's hash, and the second factor's secret."""
        return self._store.password(), self._store.second_factor()[0]

    def _keep(self, session: str) -> None:
        """After a change to what a login takes, which ends all the others."""
        self._sessions[session] = (self._sessions[session][0], self._takes())

    async def _log_in(self, data: dict, headers: dict[str, str]) -> str:
        """Return the cookie's value, or "" if the code is still missing."""
        await self._check_password(text(data, "password"), headers)
        if self._store.has_second_factor():
            if "code" not in data:
                return ""
            self._check_code(text(data, "code"), headers)
        now, takes = time.time(), self._takes()
        self._sessions = {
            token: (ends, took)
            for token, (ends, took) in self._sessions.items()
            if ends > now and took == takes
        }
        self._offered = {
            token: secret
            for token, secret in self._offered.items()
            if token in self._sessions
        }
        self._record("Logged in", f"From {_visitor(headers)}.")
        token = new_secret()
        self._sessions[hash_secret(token)] = (now + SESSION_SECONDS, takes)
        return token

    def _check_code(self, code: str, headers: dict[str, str]) -> None:
        """Use up a code of the second factor, or raise HTTPError."""
        secret, used = self._store.second_factor()
        if not secret:
            raise HTTPError(HTTPStatus.CONFLICT, "There is no second factor.")
        step = self._step_of(secret, code, used, headers)
        self._store.save_second_factor(secret, step)

    def _step_of(
        self, secret: str, code: str, used: int, headers: dict[str, str]
    ) -> int:
        if self._wrong_codes.blocked(""):
            raise HTTPError(
                HTTPStatus.TOO_MANY_REQUESTS,
                "Too many wrong codes. Wait 15 minutes, then try again.",
            )
        step = second_factor.find(secret, code, time.time(), used)
        if step is None:
            log.warning("wrong code, after the right password")
            self._wrong_codes.failed("")
            self._record(
                "Wrong code",
                f"From {_visitor(headers)}, who knows the password. If that was not "
                "you, change the password.",
                WARNING,
            )
            raise HTTPError(
                HTTPStatus.FORBIDDEN,
                "That code is not right, or was used already. Wait for the next one.",
            )
        return step

    async def _offer_second_factor(
        self, data: dict, headers: dict[str, str], session: str
    ) -> dict:
        """Needs the password, so that an unattended browser is not enough."""
        await self._check_password(text(data, "password"), headers)
        if self._store.has_second_factor():
            raise HTTPError(HTTPStatus.CONFLICT, "There is a second factor already.")
        secret = self._offered[session] = second_factor.new_secret()
        return {"secret": secret, "qr": qr.squares(second_factor.link(secret))}

    def _turn_on_second_factor(
        self, data: dict, headers: dict[str, str], session: str
    ) -> None:
        """Only with a code, which shows that the app has the secret."""
        secret = self._offered.get(session)
        if not secret or self._store.has_second_factor():
            raise HTTPError(HTTPStatus.CONFLICT, "Start again with Set up.")
        step = self._step_of(secret, text(data, "code"), 0, headers)
        with self._store.transaction():
            self._store.save_second_factor(secret, step)
            self._record("Second factor on", f"By {_visitor(headers)}.")
        del self._offered[session]
        self._keep(session)
        log.info("second factor turned on")

    async def _check_password(self, password: str, headers: dict[str, str]) -> None:
        """Raise HTTPError unless it is the right one."""
        visitor = _visitor(headers)
        # One at a time, so that guesses sent all at once are all counted.
        async with self._checking:
            if self._wrong.blocked(visitor) or self._wrong_in_total.blocked(""):
                raise HTTPError(
                    HTTPStatus.TOO_MANY_REQUESTS,
                    "Too many attempts. Wait a minute, then try again.",
                )
            hashed = self._store.password()
            if not hashed:
                raise HTTPError(
                    HTTPStatus.FORBIDDEN,
                    "No password is set yet. Set one on the server first, as the "
                    "README says.",
                )
            if not await asyncio.to_thread(matches, password, hashed):
                log.warning("wrong password from %s", visitor)
                self._wrong.failed(visitor)
                self._wrong_in_total.failed("")
                self._record("Wrong password", f"From {visitor}.", WARNING)
                raise HTTPError(HTTPStatus.FORBIDDEN, "That password is not right.")

    async def _change_password(
        self, data: dict, headers: dict[str, str], session: str
    ) -> None:
        """Needs the current one, so that an unattended browser is not enough."""
        new = text(data, "new")
        with refusing():
            check_new_password(new)
        await self._check_password(text(data, "current"), headers)
        hashed = await asyncio.to_thread(hash_password, new)
        with self._store.transaction():
            self._store.save_password(hashed)
            self._record(
                "Password changed", f"By {_visitor(headers)}. Others are logged out."
            )
        self._keep(session)
        log.info("password changed")

    def _state(self) -> dict:
        return {
            "now": time.time(),
            "started": self._started,
            "second_factor": self._store.has_second_factor(),
            "boxes": self._store.boxes(),
            "log_changes": self._store.logs.changes(),
        }

    def _details(self, box: int) -> dict:
        details = self._store.details(box, time.time())
        connection = self._store.connection(box)
        if not details or not connection:
            raise HTTPError(HTTPStatus.NOT_FOUND, "That box has been removed.")
        stored = bool(details["users"] or details["logs"])
        if not self._store.has_second_factor():
            details = {"users": [], "days": [], "looks": [], "orders": [], "logs": []}
        connection["host"] = self._hosts[connection["way"]]
        if connection["way"] == "ssh":
            connection["key"] = fingerprint_of(connection["key"])
        return details | {"stored": stored, "connection": connection}

    def _visits(self, data: dict) -> dict:
        if not self._store.has_second_factor():
            raise HTTPError(
                HTTPStatus.FORBIDDEN,
                "Turn on the second factor in Settings first. Visited sites are not "
                "shown without it.",
            )
        box = number(data, "box")
        with self._store.transaction():
            answer = self._store.visits(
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
        if not self._store.has_second_factor():
            raise HTTPError(
                HTTPStatus.FORBIDDEN,
                "Turn on the second factor in Settings first. Nothing on a box can be "
                "changed without it.",
            )
        report = next(
            (known["report"] for known in self._store.boxes() if known["id"] == box),
            None,
        )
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
                order = self._store.give_order(box, time.time(), action, user, values)
                self._record(
                    "Change requested",
                    f"“{self._store.name_of(box)}”: {ACTIONS[action]}.",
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
            self._store.delete_details(time.time(), box, user)
            self._record("Details deleted", f"Those of {whom} on {where}.")
        whose = "all" if user is None else "one user's"
        log.info(
            "deleted %s details of %s",
            whose,
            "all boxes" if box is None else f"box {box}",
        )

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


def _visitor(headers: dict[str, str]) -> str:
    return network(headers.get("x-real-ip", ""))


def _page(data: dict) -> tuple[int, int]:
    """The number of the last entry that the browser has, or 0, and how many it wants."""
    before, most = number(data, "before"), number(data, "most")
    if most not in ENTRIES_AT_ONCE:
        raise HTTPError(HTTPStatus.BAD_REQUEST, "Choose 20, 50 or 100 entries.")
    return before, most


def _read_cookie(headers: dict[str, str]) -> str:
    try:
        cookie = SimpleCookie(headers.get("cookie", "")).get(COOKIE)
    except CookieError:
        return ""
    return cookie.value if cookie else ""


def _cookie(token: str, seconds: int, headers: dict[str, str]) -> str:
    cookie = (
        f"{COOKIE}={token}; Path=/api; Max-Age={seconds}; HttpOnly; SameSite=Strict"
    )
    # Set by Caddy when the browser came over HTTPS.
    if headers.get("x-forwarded-proto") == "https":
        cookie += "; Secure"
    return cookie
