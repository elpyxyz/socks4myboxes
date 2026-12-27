"""What you can have a box change: a fixed list, as the box has in its own orders.py.

Orders wait in the database until the box asks for them, and only a box whose settings
allow them does ask. What the box knows of a password is its hash, so that is all that is
ever stored here, and only until the box has it.
"""

import itertools
import json
import logging
import sqlite3

from . import commands
from .details import clean
from .logs import INFO, WARNING, Logs, Transaction

log = logging.getLogger(__name__)

# A box asks at once if it is there at all. By then you have given up on it.
ORDER_SECONDS = 30
# Then there is still time for the box to say what came of it.
ANSWER_SECONDS = 60
# At once. Boxes take 20.
MOST_ORDERS = 10
# As agreed with the boxes.
_MOST_DONE = 20
# In bytes. A box takes no answer over 64 KB, and a command can fill a third of that.
_MOST_AT_ONCE = 60_000

# With words for the log of the dashboard, which names no users.
ACTIONS = {
    "disconnect": "end a connection",
    "add_user": "add a user",
    "change_password": "change the password of a user",
    "remove_user": "remove a user",
}
_WORDS = ACTIONS | {
    commands.RUN: "run a command as root",
    commands.STOP: "stop the command that runs as root",
}

_LONGEST_LOGIN = 255
_LONGEST_REASON = 200


def check_user(name: str) -> None:
    """Raise ValueError, worded for the dashboard, for what a box would refuse."""
    if not name:
        raise ValueError("Enter both a username and a password.")
    if name != name.strip() or name.startswith("#") or ":" in name:
        raise ValueError(
            "A username cannot contain “:”, start with “#”, or start or end with a space."
        )
    _check_text(name)


def check_password(password: str) -> None:
    if not password:
        raise ValueError("Enter both a username and a password.")
    _check_text(password)


def _check_text(value: str) -> None:
    if not value.isprintable():
        raise ValueError("Usernames and passwords cannot contain control characters.")
    if len(value.encode()) > _LONGEST_LOGIN:
        raise ValueError("Usernames and passwords can be at most 255 bytes long.")


def allows_orders(report: dict) -> bool:
    """Boxes from before there were orders do not say."""
    return report.get("orders") == "allow"


def check_done(report: dict) -> list[tuple[int, str]]:
    """What came of orders: the number of each, and what went wrong or "". What makes no
    sense is left out."""
    done = report.get("done")
    good = []
    for entry in done[:_MOST_DONE] if isinstance(done, list) else []:
        match entry:
            case {"id": int(number), "error": str(error)} if 0 <= number < 2**53:
                good.append((number, clean(error, _LONGEST_REASON)))
    return good


def state_of(status: str, given: float, now: float, action: str) -> str:
    """For the dashboard: "waiting", "running" for a command that the box has, "done",
    "failed", "missed" if the box never asked for it, or "unknown" if it did but never said
    what came of it."""
    if status == "waiting" and now > given + ORDER_SECONDS:
        return "missed"
    if status == "sent" and action == commands.RUN:
        return "running" if now <= given + commands.ANSWER_SECONDS else "unknown"
    if status == "sent":
        return "waiting" if now <= given + ANSWER_SECONDS else "unknown"
    return status


class Orders:
    """The part of the database with them. Its tables are in database.py."""

    def __init__(
        self, db: sqlite3.Connection, transaction: Transaction, logs: Logs
    ) -> None:
        self._db = db
        self._transaction = transaction
        self._logs = logs

    def give(self, box: int, now: float, action: str, user: str, values: dict) -> int:
        """Return its number. ``user`` is only for the log, ``values`` go to the box."""
        return self._db.execute(
            'INSERT INTO orders (time, box, action, user, "values") '
            "VALUES (?, ?, ?, ?, ?)",
            (now, box, action, user, json.dumps(values)),
        ).lastrowid

    def latest(self, box: int, now: float) -> list[dict]:
        """The last ten for a box, newest first, without commands."""
        return [
            {
                "id": order["id"],
                "time": order["time"],
                "action": order["action"],
                "user": order["user"],
                "state": state_of(order["status"], order["time"], now, order["action"]),
                "error": order["error"],
            }
            for order in self._db.execute(
                "SELECT * FROM orders WHERE box = ? AND action NOT IN (?, ?) "
                "ORDER BY id DESC LIMIT 10",
                (box, *commands.ACTIONS),
            )
        ]

    def state(self, number: int, now: float) -> tuple[str, str] | None:
        """Its state, and what went wrong."""
        row = self._db.execute(
            "SELECT status, time, action, error FROM orders WHERE id = ?", (number,)
        ).fetchone()
        if not row:
            return None
        state = state_of(row["status"], row["time"], now, row["action"])
        if state == "missed":
            self.forget_missed(now)
        return state, row["error"]

    def runs_command(self, box: int, now: float) -> bool:
        """Whether a command waits for the box, or runs there as far as we know."""
        row = self._db.execute(
            "SELECT status, time, action FROM orders WHERE box = ? AND action = ? "
            "ORDER BY id DESC LIMIT 1",
            (box, commands.RUN),
        ).fetchone()
        return bool(row) and state_of(*row[:2], now, row["action"]) in (
            "waiting",
            "running",
        )

    def take(self, box: int, now: float, in_tunnel: bool) -> list[dict]:
        """For the box, which gets each one only once: better never than twice.

        Commands are only for one that asks through the WireGuard network."""
        waiting = (
            "FROM orders WHERE box = ? AND status = 'waiting' AND time >= ? "
            "AND (? OR action NOT IN (?, ?))"
        )
        which = (box, now - ORDER_SECONDS, in_tunnel, *commands.ACTIONS)
        # Asked for all the time, so without a transaction as long as there are none.
        if not self._db.execute(f"SELECT 1 {waiting}", which).fetchone():
            return []
        with self._transaction() as db:
            rows = db.execute(
                f'SELECT id, action, "values" {waiting} ORDER BY id LIMIT ?',
                (*which, MOST_ORDERS),
            ).fetchall()
            sizes = itertools.accumulate(len(row["values"]) for row in rows)
            # The others are for the next time.
            rows = [
                row
                for row, size in zip(rows, sizes, strict=True)
                if size <= _MOST_AT_ONCE
            ]
            db.executemany(
                "UPDATE orders SET status = 'sent', \"values\" = '{}' WHERE id = ?",
                [(row["id"],) for row in rows],
            )
        for row in rows:
            log.info("box %d took order %d", box, row["id"])
        return [
            {"id": row["id"], "action": row["action"]} | json.loads(row["values"])
            for row in rows
        ]

    def finish(self, box: int, done: list[tuple[int, str]], now: float) -> None:
        if not done:
            return
        with self._transaction() as db:
            for number, error in done:
                row = db.execute(
                    "UPDATE orders SET status = iif(?1 = '', 'done', 'failed'), error = ?1 "
                    "WHERE id = ?2 AND box = ?3 AND status = 'sent' "
                    "RETURNING action, (SELECT name FROM boxes WHERE id = ?3) AS name",
                    (error, number, box),
                ).fetchone()
                if not row:
                    continue
                # Not the reason, which can have the name of the user.
                came = "failed" if error else "done"
                log.info("order %d for box %d: %s", number, box, came)
                what = f"“{row['name']}”: {_WORDS[row['action']]}."
                if error:
                    what += " The page of the box says why it did not."
                    self._logs.record(WARNING, "Change failed", what, now)
                else:
                    self._logs.record(INFO, "Change made", what, now)

    def forget_missed(self, now: float) -> None:
        """The values of those that the box never asked for."""
        self._db.execute(
            "UPDATE orders SET \"values\" = '{}' WHERE status = 'waiting' AND time < ?",
            (now - ORDER_SECONDS,),
        )
