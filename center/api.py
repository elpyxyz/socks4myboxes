"""The API of the dashboard: JSON over HTTP on a Unix socket.

Caddy serves the page and passes /api/ on to this socket, as it does for the proxy's
own web UI. The login and the answers work the same way there, so the dashboard has one
login page for both.
"""

import asyncio
import contextlib
import hashlib
import json
import logging
import os
import secrets
import sqlite3
import time
from http import HTTPStatus
from http.cookies import CookieError, SimpleCookie

from .boxes import CODE_SECONDS, check_key, check_name, hash_code, new_code
from .passwords import check_new_password, hash_password, matches
from .store import Store, Taken
from .throttle import Throttle, network

log = logging.getLogger(__name__)

COOKIE = "socks4myboxes"
SESSION_SECONDS = 12 * 60 * 60
MAX_BODY = 16 * 1024
READ_TIMEOUT = 10
WRONG_PASSWORDS = 10
# For all visitors together, in case one can pose as many.
WRONG_PASSWORDS_IN_TOTAL = 100


class HTTPError(Exception):
    def __init__(self, status: HTTPStatus, message: str) -> None:
        super().__init__(message)
        self.status = status


class Api:
    def __init__(self, store: Store) -> None:
        self._store = store
        self._started = time.time()
        # By the hash of the cookie: when the login ends, and the password's hash at
        # that time. Another password, also one set on the server, ends the login.
        self._sessions: dict[str, tuple[float, str]] = {}
        self._checking = asyncio.Lock()
        self._wrong = Throttle(WRONG_PASSWORDS)
        self._wrong_in_total = Throttle(WRONG_PASSWORDS_IN_TOTAL)
        self._server: asyncio.Server | None = None

    async def start(self, path: str, mode: int = 0o600) -> None:
        """Listen on ``path``. ``mode`` decides which other accounts can connect."""
        self._server = await asyncio.start_unix_server(self._serve, path)
        os.chmod(path, mode)

    def close(self) -> None:
        self._server.close()

    async def _serve(
        self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter
    ) -> None:
        """Answer one request, which is how Caddy talks to us."""
        cookie = None
        try:
            async with asyncio.timeout(READ_TIMEOUT):
                method, path, headers, body = await _read_request(reader)
            answer, cookie = await self._route(method, path, headers, body)
            status = HTTPStatus.OK
        except HTTPError as error:
            status, answer = error.status, {"error": str(error)}
        except (TimeoutError, asyncio.IncompleteReadError, OSError):
            writer.close()
            return
        except sqlite3.Error as error:
            log.error("database: %s", error)
            status = HTTPStatus.INTERNAL_SERVER_ERROR
            answer = {"error": f"Nothing changed: the database failed ({error})."}
        except Exception:
            log.exception("request failed")
            status = HTTPStatus.INTERNAL_SERVER_ERROR
            answer = {"error": "The control center hit an unexpected error. See its log."}

        content = json.dumps(answer).encode()
        lines = [
            f"HTTP/1.1 {status.value} {status.phrase}",
            "Content-Type: application/json",
            f"Content-Length: {len(content)}",
            "Cache-Control: no-store",
            "Connection: close",
        ]
        if cookie is not None:
            lines.append(f"Set-Cookie: {cookie}")
        with contextlib.suppress(OSError):
            writer.write("\r\n".join(lines).encode() + b"\r\n\r\n" + content)
            await writer.drain()
        writer.close()

    async def _route(
        self, method: str, path: str, headers: dict[str, str], body: bytes
    ) -> tuple[dict, str | None]:
        """Return the answer, and the cookie to set, if any."""
        if (method, path) == ("GET", "/api/health"):
            return {"ok": True}, None
        data = _json(headers, body) if method == "POST" else {}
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
                return self._replace_code(_number(data, "id")), None
            case "POST", "/api/boxes/remove":
                box = _number(data, "id")
                self._store.remove_box(box)
                log.info("removed box %d", box)
            case _:
                raise HTTPError(HTTPStatus.NOT_FOUND, "No such endpoint.")
        return {}, None

    async def _log_in(self, data: dict, headers: dict[str, str]) -> str:
        hashed = await self._check_password(_text(data, "password"), headers)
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
        new = _text(data, "new")
        with _refusing():
            check_new_password(new)
        await self._check_password(_text(data, "current"), headers)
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
        way = _text(data, "way")
        with _refusing():
            name = check_name(_text(data, "name"))
            key = check_key(way, _text(data, "key"))
        code, now = new_code(), time.time()
        try:
            self._store.add_box(name, way, key, now, hash_code(code), now + CODE_SECONDS)
        except Taken as error:
            raise HTTPError(HTTPStatus.CONFLICT, str(error)) from None
        log.info("added box %r over %s", name, way)
        return {"name": name, "code": code}

    def _replace_code(self, box: int) -> dict:
        code = new_code()
        if not self._store.replace_code(box, hash_code(code), time.time() + CODE_SECONDS):
            raise HTTPError(HTTPStatus.NOT_FOUND, "That box has been removed.")
        log.info("new join code for box %d", box)
        return {"code": code}


@contextlib.contextmanager
def _refusing():
    """Turn a ValueError, worded for the dashboard, into an answer."""
    try:
        yield
    except ValueError as error:
        raise HTTPError(HTTPStatus.BAD_REQUEST, str(error)) from None


async def _read_request(
    reader: asyncio.StreamReader,
) -> tuple[str, str, dict[str, str], bytes]:
    try:
        head = await reader.readuntil(b"\r\n\r\n")
        request, *lines = head.decode("latin-1").split("\r\n")
        method, path, _version = request.split(" ")
        headers = {}
        for line in filter(None, lines):
            name, _, value = line.partition(":")
            headers[name.lower()] = value.strip()
        length = int(headers.get("content-length", 0))
        if length < 0:
            raise ValueError
    except (ValueError, asyncio.LimitOverrunError):
        raise HTTPError(HTTPStatus.BAD_REQUEST, "Malformed request.") from None
    if length > MAX_BODY:
        raise HTTPError(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, "Request too large.")
    return method, path, headers, await reader.readexactly(length)


def _json(headers: dict[str, str], body: bytes) -> dict:
    # Another site cannot send this type without the browser asking us first, so it
    # cannot act through a logged-in browser.
    if headers.get("content-type") != "application/json":
        raise HTTPError(HTTPStatus.UNSUPPORTED_MEDIA_TYPE, "Send JSON.")
    try:
        data = json.loads(body)
    except (ValueError, RecursionError):
        data = None
    if not isinstance(data, dict):
        raise HTTPError(HTTPStatus.BAD_REQUEST, "Send a JSON object.")
    return data


def _text(data: dict, name: str) -> str:
    value = data.get(name)
    if not isinstance(value, str):
        raise HTTPError(HTTPStatus.BAD_REQUEST, f"“{name}” must be text.")
    # JSON can hold half a character, which no file can.
    return value.encode(errors="replace").decode()


def _number(data: dict, name: str) -> int:
    value = data.get(name)
    if type(value) is not int or not 0 <= value < 2**63:
        raise HTTPError(HTTPStatus.BAD_REQUEST, f"“{name}” must be a number.")
    return value


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _read_cookie(headers: dict[str, str]) -> str:
    try:
        cookie = SimpleCookie(headers.get("cookie", "")).get(COOKIE)
    except CookieError:
        return ""
    return cookie.value if cookie else ""


def _cookie(token: str, seconds: int, headers: dict[str, str]) -> str:
    cookie = f"{COOKIE}={token}; Path=/api; Max-Age={seconds}; HttpOnly; SameSite=Strict"
    # Set by Caddy when the browser came over HTTPS.
    if headers.get("x-forwarded-proto") == "https":
        cookie += "; Secure"
    return cookie
