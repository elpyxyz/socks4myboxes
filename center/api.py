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

from .boxes import (
    CODE_SECONDS,
    check_key,
    check_name,
    hash_code,
    join_code,
    new_secret,
)
from .network import Network
from .passwords import check_new_password, hash_password, matches
from .store import Store, Taken
from .throttle import Throttle, network
from .web import HTTPError, answer_one, json_object, number, refusing, text

log = logging.getLogger(__name__)

COOKIE = "socks4myboxes"
SESSION_SECONDS = 12 * 60 * 60
WRONG_PASSWORDS = 10
# For all visitors together, in case one can pose as many.
WRONG_PASSWORDS_IN_TOTAL = 100


class Api:
    def __init__(self, store: Store, hosts: dict[str, str], wireguard: Network) -> None:
        """``hosts`` says where boxes find the control center, by how they connect."""
        self._store = store
        self._hosts = hosts
        self._wireguard = wireguard
        self._started = time.time()
        # By the hash of the cookie: when the login ends, and the password's hash at
        # that time. Another password, also one set on the server, ends the login.
        self._sessions: dict[str, tuple[float, str]] = {}
        self._checking = asyncio.Lock()
        self._wrong = Throttle(WRONG_PASSWORDS)
        self._wrong_in_total = Throttle(WRONG_PASSWORDS_IN_TOTAL)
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
            return {}, _cookie(token, SESSION_SECONDS, headers)

        session = _hash_token(_read_cookie(headers))
        ends, password = self._sessions.get(session, (0, ""))
        if ends < time.time() or password != self._store.password():
            raise HTTPError(HTTPStatus.UNAUTHORIZED, "Log in first.")

        match method, path:
            case "GET", "/api/state":
                return self._state(), None
            case "POST", "/api/logout":
                self._sessions.pop(session, None)
                return {}, _cookie("", 0, headers)
            case "POST", "/api/password":
                await self._change_password(data, headers, session)
            case "POST", "/api/boxes/add":
                return self._add_box(data), None
            case "POST", "/api/boxes/code":
                return self._replace_code(number(data, "id")), None
            case "POST", "/api/boxes/remove":
                box = number(data, "id")
                self._store.remove_box(box)
                self._wireguard.save_peers(self._store.peers())
                log.info("removed box %d", box)
            case _:
                raise HTTPError(HTTPStatus.NOT_FOUND, "No such endpoint.")
        return {}, None

    async def _log_in(self, data: dict, headers: dict[str, str]) -> str:
        hashed = await self._check_password(text(data, "password"), headers)
        now = time.time()
        self._sessions = {
            token: (ends, password)
            for token, (ends, password) in self._sessions.items()
            if ends > now and password == hashed
        }
        token = secrets.token_urlsafe(32)
        self._sessions[_hash_token(token)] = (now + SESSION_SECONDS, hashed)
        return token

    async def _check_password(self, password: str, headers: dict[str, str]) -> str:
        """Return the hash it matches, or raise HTTPError."""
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
        return hashed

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
        # The others end by themselves, as they were for the old password.
        self._sessions[session] = (self._sessions[session][0], hashed)
        log.info("password changed")

    def _state(self) -> dict:
        return {
            "now": time.time(),
            "started": self._started,
            "boxes": self._store.boxes(),
        }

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
            self._wireguard.save_peers(self._store.peers())
            answer["tunnel"] = self._wireguard.way_in(host)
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

    def _join_with(self, secret: str, way: str) -> dict:
        """What to enter on the box."""
        fingerprint = self._store.fingerprint()
        if not fingerprint or (way == "wireguard" and not self._wireguard.public_key()):
            raise HTTPError(
                HTTPStatus.SERVICE_UNAVAILABLE,
                "The part that boxes connect to has not started yet. See its log.",
            )
        if not self._hosts[way] or (way == "wireguard" and not self._wireguard.server):
            raise HTTPError(
                HTTPStatus.CONFLICT,
                "Set CENTER_HOST on the server first, as the README says.",
            )
        return {"code": join_code(fingerprint, secret), "host": self._hosts[way]}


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
