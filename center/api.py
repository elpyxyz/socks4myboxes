"""The API of the dashboard: JSON over HTTP on a Unix socket.

Caddy serves the page and passes /api/ on to this socket, as it does for the proxy's
own web UI. The login and the answers work the same way there, so the dashboard has one
login page for both.
"""

import asyncio
import hashlib
import logging
import os
import secrets
import time
from http import HTTPStatus
from http.cookies import CookieError, SimpleCookie

from . import qr, second_factor
from .boxes import (
    CODE_SECONDS,
    check_key,
    check_name,
    fingerprint_of,
    hash_code,
    join_code,
    new_secret,
)
from .network import Network
from .passwords import check_new_password, hash_password, matches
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
VISITS_AT_ONCE = 100


class Api:
    def __init__(
        self, store: Store, hosts: dict[str, str], wireguard: Network, ssh: Ssh
    ) -> None:
        """``hosts`` says where boxes find the control center, by how they connect."""
        self._store = store
        self._hosts = hosts
        self._wireguard = wireguard
        self._ssh = ssh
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

        session = _hash_token(_read_cookie(headers))
        ends, took = self._sessions.get(session, (0, None))
        if ends < time.time() or took != self._takes():
            raise HTTPError(HTTPStatus.UNAUTHORIZED, "Log in first.")

        match method, path:
            case "GET", "/api/state":
                return self._state(), None
            case "POST", "/api/logout":
                self._sessions.pop(session, None)
                return {}, _cookie("", 0, headers)
            case "POST", "/api/password":
                await self._change_password(data, headers, session)
            case "POST", "/api/second-factor/new":
                return await self._offer_second_factor(data, headers, session), None
            case "POST", "/api/second-factor/on":
                self._turn_on_second_factor(data, session)
            case "POST", "/api/second-factor/off":
                self._check_code(text(data, "code"))
                self._store.save_second_factor("", 0)
                self._keep(session)
                log.info("second factor turned off")
            case "POST", "/api/boxes/add":
                return self._add_box(data), None
            case "POST", "/api/boxes/code":
                return self._replace_code(number(data, "id")), None
            case "POST", "/api/boxes/remove":
                box = number(data, "id")
                self._store.remove_box(box)
                self._let_in()
                log.info("removed box %d", box)
            case "POST", "/api/details":
                return self._details(number(data, "box")), None
            case "POST", "/api/details/visits":
                return self._visits(data), None
            case "POST", "/api/details/delete":
                self._delete_details(data)
            case _:
                raise HTTPError(HTTPStatus.NOT_FOUND, "No such endpoint.")
        return {}, None

    def _takes(self) -> tuple[str, str]:
        """What a login takes: the password's hash, and the second factor's secret."""
        return self._store.password(), self._store.second_factor()[0]

    def _keep(self, session: str) -> None:
        """After a change to what a login takes, which ends all the others."""
        self._sessions[session] = (self._sessions[session][0], self._takes())

    async def _log_in(self, data: dict, headers: dict[str, str]) -> str:
        """Return the cookie's value, or "" if the code is still missing."""
        await self._check_password(text(data, "password"), headers)
        if self._store.second_factor()[0]:
            if "code" not in data:
                return ""
            self._check_code(text(data, "code"))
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
        token = secrets.token_urlsafe(32)
        self._sessions[_hash_token(token)] = (now + SESSION_SECONDS, takes)
        return token

    def _check_code(self, code: str) -> None:
        """Use up a code of the second factor, or raise HTTPError."""
        secret, used = self._store.second_factor()
        if not secret:
            raise HTTPError(HTTPStatus.CONFLICT, "There is no second factor.")
        step = self._step_of(secret, code, used)
        self._store.save_second_factor(secret, step)

    def _step_of(self, secret: str, code: str, used: int) -> int:
        if self._wrong_codes.blocked(""):
            raise HTTPError(
                HTTPStatus.TOO_MANY_REQUESTS,
                "Too many wrong codes. Wait 15 minutes, then try again.",
            )
        step = second_factor.find(secret, code, time.time(), used)
        if step is None:
            log.warning("wrong code, after the right password")
            self._wrong_codes.failed("")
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
        if self._store.second_factor()[0]:
            raise HTTPError(HTTPStatus.CONFLICT, "There is a second factor already.")
        secret = self._offered[session] = second_factor.new_secret()
        return {"secret": secret, "qr": qr.squares(second_factor.link(secret))}

    def _turn_on_second_factor(self, data: dict, session: str) -> None:
        """Only with a code, which shows that the app has the secret."""
        secret = self._offered.get(session)
        if not secret or self._store.second_factor()[0]:
            raise HTTPError(HTTPStatus.CONFLICT, "Start again with Set up.")
        step = self._step_of(secret, text(data, "code"), 0)
        self._store.save_second_factor(secret, step)
        del self._offered[session]
        self._keep(session)
        log.info("second factor turned on")

    async def _check_password(self, password: str, headers: dict[str, str]) -> None:
        """Raise HTTPError unless it is the right one."""
        visitor = network(headers.get("x-real-ip", ""))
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
        self._store.save_password(hashed)
        self._keep(session)
        log.info("password changed")

    def _state(self) -> dict:
        return {
            "now": time.time(),
            "started": self._started,
            "second_factor": bool(self._store.second_factor()[0]),
            "boxes": self._store.boxes(),
        }

    def _details(self, box: int) -> dict:
        details = self._store.details(box, time.time())
        connection = self._store.connection(box)
        if not details or not connection:
            raise HTTPError(HTTPStatus.NOT_FOUND, "That box has been removed.")
        stored = bool(details["users"])
        if not self._store.second_factor()[0]:
            details = {"users": [], "days": [], "looks": []}
        connection["host"] = self._hosts[connection["way"]]
        if connection["way"] == "ssh":
            connection["key"] = fingerprint_of(connection["key"])
        return details | {"stored": stored, "connection": connection}

    def _visits(self, data: dict) -> dict:
        if not self._store.second_factor()[0]:
            raise HTTPError(
                HTTPStatus.FORBIDDEN,
                "Turn on the second factor in Settings first. Visited sites are not "
                "shown without it.",
            )
        box, before = number(data, "box"), number(data, "before")
        answer = self._store.visits(
            box, text(data, "user"), time.time(), before, VISITS_AT_ONCE
        )
        if not before:
            log.info("visited sites of one user of box %d were looked at", box)
        return answer

    def _delete_details(self, data: dict) -> None:
        """Those of one user need the box too, as each box has its own users."""
        box = number(data, "box") if "box" in data else None
        user = text(data, "user") if "user" in data else None
        if user is not None and box is None:
            raise HTTPError(HTTPStatus.BAD_REQUEST, "Say which box the user is on.")
        self._store.delete_details(time.time(), box, user)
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
        secret, now = new_secret(), time.time()
        answer = self._join_with(secret, way)
        try:
            host = self._store.add_box(
                name, way, key, now, hash_code(secret), now + CODE_SECONDS
            )
        except Taken as error:
            raise HTTPError(HTTPStatus.CONFLICT, str(error)) from None
        log.info("added box %r over %s", name, way)
        if host is not None:
            answer["tunnel"] = self._wireguard.way_in(host)
        self._let_in()
        return answer

    def _replace_code(self, box: int) -> dict:
        secret = new_secret()
        way, host = self._store.replace_code(
            box, hash_code(secret), time.time() + CODE_SECONDS
        )
        if not way:
            raise HTTPError(HTTPStatus.NOT_FOUND, "That box has been removed.")
        log.info("new join code for box %d", box)
        answer = self._join_with(secret, way)
        if host is not None:
            answer["tunnel"] = self._wireguard.way_in(host)
        return answer

    def _let_in(self) -> None:
        """Tell the parts that boxes connect to who is known now."""
        self._wireguard.save_peers(self._store.peers())
        self._ssh.save_keys(self._store.ssh_keys())

    def _join_with(self, secret: str, way: str) -> dict:
        """What to enter on the box."""
        fingerprint = self._store.fingerprint()
        if (
            not fingerprint
            or (way == "wireguard" and not self._wireguard.public_key())
            or (way == "ssh" and not self._ssh.host_key())
        ):
            raise HTTPError(
                HTTPStatus.SERVICE_UNAVAILABLE,
                "The part that boxes connect to has not started yet. See its log.",
            )
        if (
            not self._hosts[way]
            or (way == "wireguard" and not self._wireguard.server)
            or (way == "ssh" and not self._ssh.server)
        ):
            raise HTTPError(
                HTTPStatus.CONFLICT,
                "Set CENTER_HOST on the server first, as the README says.",
            )
        answer = {"code": join_code(fingerprint, secret), "host": self._hosts[way]}
        if way == "ssh":
            answer["ssh"] = self._ssh.way_in()
        return answer


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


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
