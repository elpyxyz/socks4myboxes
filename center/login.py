"""Who may use the dashboard: the password, the second factor and the logins."""

import asyncio
import logging
import time
from http import HTTPStatus
from http.cookies import CookieError, SimpleCookie

from . import qr, second_factor
from .boxes import hash_secret, new_secret
from .logs import WARNING
from .passwords import check_new_password, hash_password, matches
from .sparing import Sparing
from .store import Store
from .throttle import Throttle, network
from .web import HTTPError, refusing, text

log = logging.getLogger(__name__)

COOKIE = "socks4myboxes"
SESSION_SECONDS = 12 * 60 * 60
WRONG_PASSWORDS = 10
# For all visitors together, in case one can pose as many.
WRONG_PASSWORDS_IN_TOTAL = 100
# Only somebody who knows the password can try codes, so few are enough for all together.
WRONG_CODES = 5
WRONG_CODES_SECONDS = 15 * 60
# How long one code is enough to run commands on one box.
UNLOCKED_SECONDS = 15 * 60


class Login:
    def __init__(self, store: Store) -> None:
        self._store = store
        # By the hash of the cookie: when the login ends, and what it took to log in.
        # If that changes, also on the server, the login ends.
        self._sessions: dict[str, tuple[float, tuple[str, str]]] = {}
        # The secrets shown to a browser that has not sent a code for its one yet.
        self._offered: dict[str, str] = {}
        # Until when a login may run commands on a box, by both.
        self._unlocked: dict[tuple[str, int], float] = {}
        self._checking = asyncio.Lock()
        self._sparing = Sparing(log)
        self._wrong = Throttle(WRONG_PASSWORDS)
        self._wrong_in_total = Throttle(WRONG_PASSWORDS_IN_TOTAL)
        self._wrong_codes = Throttle(WRONG_CODES, WRONG_CODES_SECONDS)

    def session_of(self, headers: dict[str, str]) -> str:
        """What its login is kept under, or HTTPError for a browser without one."""
        session = hash_secret(_read_cookie(headers))
        ends, took = self._sessions.get(session, (0, None))
        if ends < time.time() or took != self._takes():
            raise HTTPError(HTTPStatus.UNAUTHORIZED, "Log in first.")
        return session

    def log_out(self, session: str, headers: dict[str, str]) -> None:
        self._store.logs.note("Logged out", f"From {visitor(headers)}.")
        self._sessions.pop(session, None)

    def need_second_factor(self, why: str) -> None:
        """Raise HTTPError if it is off. ``why`` says what is not possible then."""
        if not self._store.has_second_factor():
            raise HTTPError(
                HTTPStatus.FORBIDDEN,
                f"Turn on the second factor in Settings first. {why}",
            )

    def _takes(self) -> tuple[str, str]:
        """What a login takes: the password's hash, and the second factor's secret."""
        return self._store.password(), self._store.second_factor()[0]

    def _keep(self, session: str) -> None:
        """After a change to what a login takes. It ends all the others, also if somebody
        changes it back."""
        self._sessions = {session: (self._sessions[session][0], self._takes())}

    async def log_in(self, data: dict, headers: dict[str, str]) -> str:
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
        self._store.logs.note("Logged in", f"From {visitor(headers)}.")
        log.info("login from %s", visitor(headers))
        token = new_secret()
        self._sessions[hash_secret(token)] = (now + SESSION_SECONDS, takes)
        return token

    def unlocked_until(self, session: str, box: int) -> float:
        """Until when this login may run commands on the box, or 0."""
        until = self._unlocked.get((session, box), 0)
        return until if until > time.time() else 0

    def unlock(
        self, session: str, box: int, code: str, headers: dict[str, str]
    ) -> None:
        """For some minutes, or raise HTTPError if the code is wrong. That you logged in with
        one is not enough: it can be hours ago, or somebody has stolen the cookie."""
        self._check_code(code, headers)
        now = time.time()
        self._unlocked = {
            whom: until for whom, until in self._unlocked.items() if until > now
        } | {(session, box): now + UNLOCKED_SECONDS}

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
            self._sparing.warning(
                "codes", "too many wrong codes, so taking none for a while"
            )
            raise HTTPError(
                HTTPStatus.TOO_MANY_REQUESTS,
                "Too many wrong codes. Wait 15 minutes, then try again.",
            )
        step = second_factor.find(secret, code, time.time(), used)
        if step is None:
            log.warning("wrong code, after the right password")
            self._wrong_codes.failed("")
            self._store.logs.note(
                "Wrong code",
                f"From {visitor(headers)}, who knows the password. If that was not "
                "you, change the password.",
                WARNING,
            )
            raise HTTPError(
                HTTPStatus.FORBIDDEN,
                "That code is not right, or was used already. Wait for the next one.",
            )
        return step

    async def offer_second_factor(
        self, data: dict, headers: dict[str, str], session: str
    ) -> dict:
        """Needs the password, so that an unattended browser is not enough."""
        await self._check_password(text(data, "password"), headers)
        if self._store.has_second_factor():
            raise HTTPError(HTTPStatus.CONFLICT, "There is a second factor already.")
        secret = self._offered[session] = second_factor.new_secret()
        return {"secret": secret, "qr": qr.squares(second_factor.link(secret))}

    def turn_on_second_factor(
        self, data: dict, headers: dict[str, str], session: str
    ) -> None:
        """Only with a code, which shows that the app has the secret."""
        secret = self._offered.get(session)
        if not secret or self._store.has_second_factor():
            raise HTTPError(HTTPStatus.CONFLICT, "Start again with Set up.")
        step = self._step_of(secret, text(data, "code"), 0, headers)
        with self._store.transaction():
            self._store.save_second_factor(secret, step)
            self._store.logs.note("Second factor on", f"By {visitor(headers)}.")
        del self._offered[session]
        self._keep(session)
        log.info("second factor turned on")

    def turn_off_second_factor(
        self, data: dict, headers: dict[str, str], session: str
    ) -> None:
        self._check_code(text(data, "code"), headers)
        with self._store.transaction():
            self._store.save_second_factor("", 0)
            self._store.logs.note(
                "Second factor off",
                f"By {visitor(headers)}. The password is enough to log in now, "
                "and names and visited sites are neither stored nor shown.",
                WARNING,
            )
        self._keep(session)
        log.info("second factor turned off")

    async def _check_password(self, password: str, headers: dict[str, str]) -> None:
        """Raise HTTPError unless it is the right one."""
        whom = visitor(headers)
        # One at a time, so that guesses sent all at once are all counted.
        async with self._checking:
            if self._wrong.blocked(whom) or self._wrong_in_total.blocked(""):
                self._sparing.warning(
                    ("passwords", whom),
                    "too many wrong passwords, so taking none from %s for a minute",
                    whom,
                )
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
            right = await asyncio.to_thread(matches, password, hashed)
            # Somebody can have changed it meanwhile. Then the old one lets nobody in.
            if not right or hashed != self._store.password():
                log.warning("wrong password from %s", whom)
                self._wrong.failed(whom)
                self._wrong_in_total.failed("")
                self._store.logs.note("Wrong password", f"From {whom}.", WARNING)
                raise HTTPError(HTTPStatus.FORBIDDEN, "That password is not right.")

    async def change_password(
        self, data: dict, headers: dict[str, str], session: str
    ) -> None:
        """Needs the current one, so that an unattended browser is not enough."""
        new = text(data, "new")
        with refusing():
            check_new_password(new)
        hashed = await asyncio.to_thread(hash_password, new)
        # Last, so that nothing can change between this and saving the new one.
        await self._check_password(text(data, "current"), headers)
        with self._store.transaction():
            self._store.save_password(hashed)
            self._store.logs.note(
                "Password changed", f"By {visitor(headers)}. Others are logged out."
            )
        self._keep(session)
        log.info("password changed")


def visitor(headers: dict[str, str]) -> str:
    return network(headers.get("x-real-ip", ""))


def _read_cookie(headers: dict[str, str]) -> str:
    try:
        cookie = SimpleCookie(headers.get("cookie", "")).get(COOKIE)
    except CookieError:
        return ""
    return cookie.value if cookie else ""


def cookie(token: str, seconds: int, headers: dict[str, str]) -> str:
    cookie = (
        f"{COOKIE}={token}; Path=/api; Max-Age={seconds}; HttpOnly; SameSite=Strict"
    )
    # Set by Caddy when the browser came over HTTPS.
    if headers.get("x-forwarded-proto") == "https":
        cookie += "; Secure"
    return cookie
