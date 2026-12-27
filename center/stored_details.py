"""The part of the database with who visited what, and how much each user did.

What boxes send is checked in details.py before it gets here.
"""

import json
import sqlite3
from collections.abc import Iterable

from .commands import ACTIONS, COMMANDS_DAYS
from .details import (
    MOST_TOTALS,
    MOST_VISITS,
    TOTALS_DAYS,
    VISITS_DAYS,
    day_before,
    day_of,
)
from .logs import Transaction

# How long you can go on looking at one user's visited sites before it counts as another
# look.
ONE_LOOK_SECONDS = 10 * 60


class StoredDetails:
    """Its tables are in database.py."""

    def __init__(self, db: sqlite3.Connection, transaction: Transaction) -> None:
        self._db = db
        self._transaction = transaction

    def save(self, box: int, details: dict) -> None:
        """What ``check_details`` made of a report of this box, which has to be there."""
        with self._transaction() as db:
            row = db.execute(
                "UPDATE boxes SET users = ?, connections = ?, latest_logs = ? "
                "WHERE id = ? RETURNING cleared",
                (
                    json.dumps(details["users"]),
                    json.dumps(details["connections"]),
                    json.dumps(details["logs"]),
                    box,
                ),
            ).fetchone()
            if details["visits"] and _count(db, "visits", box) < MOST_VISITS:
                # The same one can come twice, if our answer got lost.
                db.executemany(
                    "INSERT OR IGNORE INTO visits (box, started, id, user, kind, target, "
                    "client, detail, sent, received, seconds, time) "
                    "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    [(box, details["started"], *visit) for visit in details["visits"]],
                )
            room = _count(db, "totals", box) < MOST_TOTALS
            for day, user, *counts in details["traffic"]:
                changed = db.execute(
                    "UPDATE totals SET opened = ?, sent = ?, received = ? "
                    "WHERE box = ? AND day = ? AND user = ?",
                    (*counts, box, day, user),
                )
                # A box sends the last 30 days again when it starts. That must not bring
                # back what you deleted.
                if not changed.rowcount and room and day > row["cleared"]:
                    db.execute(
                        "INSERT INTO totals VALUES (?, ?, ?, ?, ?, ?)",
                        (box, day, user, *counts),
                    )

    def of(self, box: int, now: float) -> dict | None:
        """The users of a box and their totals, and the latest of its log, but no list of
        visited sites. None if there is no box."""
        row = self._db.execute(
            "SELECT users, connections, latest_logs FROM boxes WHERE id = ?", (box,)
        ).fetchone()
        if not row:
            return None
        since = day_before(now, VISITS_DAYS - 1)
        known = set(json.loads(row["users"]))
        users = {name: _nothing() for name in known}
        for connection in json.loads(row["connections"]):
            users.setdefault(connection["user"], _nothing())["open"] += 1
        for name, sent, received in self._db.execute(
            "SELECT user, "
            f"{_sum('iif(day >= ?, sent, 0)')}, {_sum('iif(day >= ?, received, 0)')} "
            "FROM totals WHERE box = ? GROUP BY user",
            (since, since, box),
        ):
            users.setdefault(name, _nothing()).update(sent=sent, received=received)
        for (name,) in self._db.execute(
            "SELECT DISTINCT user FROM visits WHERE box = ?", (box,)
        ):
            users.setdefault(name, _nothing())
        return {
            # Those without a login last.
            "users": [
                {"name": name, "known": name in known} | users[name]
                for name in sorted(
                    users, key=lambda name: (not name, name.casefold(), name)
                )
            ],
            "days": _rows(
                self._db.execute(
                    f"SELECT day, {_sum('opened')} AS opened, {_sum('sent')} AS sent, "
                    f"{_sum('received')} AS received FROM totals WHERE box = ? AND day >= ? "
                    "GROUP BY day ORDER BY day",
                    (box, since),
                )
            ),
            "looks": _rows(
                self._db.execute(
                    "SELECT time, user FROM looks WHERE box = ? "
                    "ORDER BY time DESC LIMIT 5",
                    (box,),
                )
            ),
            "logs": json.loads(row["latest_logs"])[::-1],
        }

    def visits(self, box: int, user: str, now: float, before: int, most: int) -> dict:
        """What one user visited, latest first, and what they have open.

        ``before`` is the number of the last one you have, or 0 for the latest. That
        you looked is written down, once for a few minutes.
        """
        with self._transaction() as db:
            row = db.execute(
                "SELECT connections FROM boxes WHERE id = ?", (box,)
            ).fetchone()
            if row:
                db.execute(
                    "INSERT INTO looks SELECT ?1, ?2, ?3 WHERE NOT EXISTS ("
                    "SELECT 1 FROM looks WHERE box = ?2 AND user = ?3 AND time > ?4)",
                    (now, box, user, now - ONE_LOOK_SECONDS),
                )
        since = now - VISITS_DAYS * 24 * 60 * 60
        (total,) = self._db.execute(
            "SELECT count(*) FROM visits WHERE box = ? AND user = ? AND time >= ?",
            (box, user, since),
        ).fetchone()
        visits = self._db.execute(
            "SELECT number, kind, target, client, detail, sent, received, seconds, time "
            "FROM visits WHERE box = ? AND user = ? AND number < ? AND time >= ? "
            "ORDER BY number DESC LIMIT ?",
            (box, user, before or 2**62, since, most + 1),
        ).fetchall()
        return {
            "connections": [
                connection
                for connection in (json.loads(row["connections"]) if row else [])
                if connection["user"] == user
            ],
            "visits": _rows(visits[:most]),
            "more": len(visits) > most,
            "total": total,
        }

    def delete(self, now: float, box: int | None, user: str | None) -> None:
        """Of one user of a box, or of all of its users, or of all boxes. With all users go
        the commands that the box ran, as their output can name anybody."""
        where, values = ("TRUE", []) if box is None else ("box = ?", [box])
        whose, names = (" AND user = ?", [user]) if user is not None else ("", [])
        with self._transaction() as db:
            for table in ("visits", "totals"):
                db.execute(f"DELETE FROM {table} WHERE {where}{whose}", values + names)
            if user is None:
                _delete_commands(db, where, values)
            # That you looked or changed something stays, but not whom it was about.
            for table in ("looks", "orders"):
                db.execute(
                    f"UPDATE {table} SET user = NULL WHERE {where}{whose}",
                    values + names,
                )
            for row in db.execute(
                "SELECT id, users, connections FROM boxes WHERE id = ?1 OR ?1 IS NULL",
                (box,),
            ).fetchall():
                users = json.loads(row["users"])
                connections = json.loads(row["connections"])
                db.execute(
                    # All of the logs, as their text can name anybody.
                    "UPDATE boxes SET cleared = ?, users = ?, connections = ?, "
                    "latest_logs = '[]' WHERE id = ?",
                    (
                        day_of(now),
                        json.dumps([n for n in users if user not in (None, n)]),
                        json.dumps(
                            [c for c in connections if user not in (None, c["user"])]
                        ),
                        row["id"],
                    ),
                )

    def delete_old(self, now: float) -> None:
        """What has been kept for as long as it may."""
        with self._transaction() as db:
            db.execute(
                "DELETE FROM visits WHERE time < ?", (now - VISITS_DAYS * 24 * 60 * 60,)
            )
            # Of a box that no longer reports. Each report replaces them.
            db.execute(
                "UPDATE boxes SET latest_logs = (SELECT json_group_array(json(value)) "
                "FROM json_each(latest_logs) WHERE value ->> 'time' >= ?) "
                "WHERE latest_logs != '[]'",
                (now - VISITS_DAYS * 24 * 60 * 60,),
            )
            db.execute(
                "DELETE FROM totals WHERE day < ?", (day_before(now, TOTALS_DAYS),)
            )
            _delete_commands(db, "time < ?", [now - COMMANDS_DAYS * 24 * 60 * 60])
            for table in ("looks", "orders"):
                db.execute(
                    f"DELETE FROM {table} WHERE time < ?",
                    (now - TOTALS_DAYS * 24 * 60 * 60,),
                )


def _delete_commands(db: sqlite3.Connection, where: str, values: list) -> None:
    """Their orders too: a waiting one has the command in what is signed, and one that
    failed has words of the box about it."""
    db.execute(
        f"DELETE FROM orders WHERE {where} AND action IN (?, ?)", (*values, *ACTIONS)
    )
    # A copy from before an update can be from before there were any.
    if db.execute("SELECT 1 FROM sqlite_master WHERE name = 'commands'").fetchone():
        db.execute(f"DELETE FROM commands WHERE {where}", values)


def _sum(what: str) -> str:
    """In SQL. sum() fails if a box claims more than fits, and this one does not."""
    return f"CAST(total({what}) AS INTEGER)"


def _nothing() -> dict:
    return {"open": 0, "sent": 0, "received": 0}


def _rows(rows: Iterable[sqlite3.Row]) -> list[dict]:
    return [dict(row) for row in rows]


def _count(db: sqlite3.Connection, table: str, box: int) -> int:
    (count,) = db.execute(
        f"SELECT count(*) FROM {table} WHERE box = ?", (box,)
    ).fetchone()
    return count
