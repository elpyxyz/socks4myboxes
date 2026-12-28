"""Has boxes change something or run a command, when the dashboard asks for it.

What is asked for is checked here, signed, and left for the box to fetch. See orders.py and
commands.py for what happens to it then.
"""

import asyncio
import logging
import time
from http import HTTPStatus

from .commands import RUN, STOP, check_command
from .login import Login, visitor
from .orders import ACTIONS, check_password, check_user, state_of
from .passwords import hash_password
from .signing import Signer
from .store import Store
from .web import HTTPError, number, refusing, text

log = logging.getLogger(__name__)


class OrderRequests:
    def __init__(self, store: Store, signer: Signer, login: Login) -> None:
        self._store = store
        self._signer = signer
        self._login = login
        self._signing = asyncio.Lock()

    async def give(self, data: dict) -> int:
        """Have a box change something. It has the last word, and says what came of it."""
        box, action = number(data, "box"), text(data, "action")
        if action not in ACTIONS:
            raise HTTPError(HTTPStatus.BAD_REQUEST, "There is no such action.")
        self._login.need_second_factor("Nothing on a box can be changed without it.")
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
                self._store.logs.note(
                    "Change requested",
                    f"“{self._store.name_of(box)}”: {ACTIONS[action]}.",
                )
        log.info("order %d for box %d: %s", order, box, action)
        return order

    def state(self, order: int) -> dict:
        self._login.need_second_factor("What came of a change is not shown without it.")
        known = self._store.orders.state(order, time.time())
        if not known:
            raise HTTPError(HTTPStatus.NOT_FOUND, "There is no such order.")
        return {"state": known[0], "error": known[1]}

    async def run_command(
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

    async def stop_command(
        self, data: dict, headers: dict[str, str], session: str
    ) -> int:
        box = number(data, "box")
        async with self._signing:
            self._may_command(box)
            self._need_code(box, data, headers, session)
            return await self._send(box, STOP, headers)

    def _may_command(self, box: int) -> None:
        """Raise HTTPError if this box would not get a command, or not run it."""
        self._login.need_second_factor("No command runs without it.")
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
            self._store.logs.note(
                "Command sent" if action == RUN else "Stop sent",
                f"“{self._store.name_of(box)}”, by {visitor(headers)}.",
            )
        log.info("order %d for box %d: %s", order, box, action)
        return order

    def _known(self, box: int) -> dict:
        """What is known about a box, or HTTPError if there is none."""
        for known in self._store.boxes():
            if known["id"] == box:
                return known
        raise HTTPError(HTTPStatus.NOT_FOUND, "That box has been removed.")

    def commands(self, box: int) -> list[dict]:
        """The last ones, newest first, without what they printed."""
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

    def output(self, command: int) -> dict:
        self._login.need_second_factor("What commands printed is not shown without it.")
        output = self._store.commands.output(command)
        if not output:
            raise HTTPError(HTTPStatus.NOT_FOUND, "That has been deleted.")
        return output
