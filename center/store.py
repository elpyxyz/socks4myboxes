"""What the control center remembers, in one SQLite file."""

import contextlib
import json
import os
import sqlite3
from collections.abc import Iterable, Iterator

from .details import (
    MOST_TOTALS,
    MOST_VISITS,
    TOTALS_DAYS,
    VISITS_DAYS,
    day_before,
    day_of,
)
from .logs import INFO, LOGS_DAYS, MOST_LOGS, ONE_ENTRY_SECONDS, WARNING
from .network import BOXES, DEVICES
from .orders import IN_WORDS, MOST_ORDERS, ORDER_SECONDS, state_of

# How long you can go on looking at one user's visited sites before it counts as another look.
ONE_LOOK_SECONDS = 10 * 60

# Boxes report every minute, so this is a few reports that did not come. As in
# src/boxes/status.ts.
QUIET_SECONDS = 180

# Each entry brings the database from one version to the next.
_VERSIONS = (
    (
        "CREATE TABLE settings (name TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT",
        # AUTOINCREMENT, so that a new box never gets the number of a removed one.
        # Of the join code only the hash is kept, so a stolen file lets nobody join.
        """CREATE TABLE boxes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL, folded TEXT NOT NULL UNIQUE,
        way TEXT NOT NULL, key TEXT NOT NULL,
        added REAL NOT NULL,
        code_hash TEXT NOT NULL, code_expires REAL NOT NULL
    ) STRICT""",
        "CREATE UNIQUE INDEX box_keys ON boxes (key) WHERE key != ''",
    ),
    (
        # The hash of the certificate request that the join code was used with.
        "ALTER TABLE boxes ADD COLUMN used_with TEXT NOT NULL DEFAULT ''",
        # How many certificates it got, and the oldest that still lets it in.
        "ALTER TABLE boxes ADD COLUMN certificates INTEGER NOT NULL DEFAULT 0",
        "ALTER TABLE boxes ADD COLUMN oldest INTEGER NOT NULL DEFAULT 1",
        "ALTER TABLE boxes ADD COLUMN seen REAL",
        "ALTER TABLE boxes ADD COLUMN report TEXT NOT NULL DEFAULT 'null'",
    ),
    (
        # The last part of its address in the WireGuard network, if it is in there.
        "ALTER TABLE boxes ADD COLUMN host INTEGER",
        """UPDATE boxes SET host = 15 + (
            SELECT count(*) FROM boxes AS other
            WHERE other.way = 'wireguard' AND other.id <= boxes.id
        ) WHERE way = 'wireguard'""",
        # What you open the dashboard with.
        """CREATE TABLE devices (
        name TEXT NOT NULL, folded TEXT NOT NULL UNIQUE,
        key TEXT NOT NULL UNIQUE, host INTEGER NOT NULL UNIQUE
    ) STRICT""",
    ),
    (
        # Who visited what. The user is "" if there was no login, or an unknown name.
        """CREATE TABLE visits (
        number INTEGER PRIMARY KEY,
        box INTEGER NOT NULL, started INTEGER NOT NULL, id INTEGER NOT NULL,
        user TEXT NOT NULL, kind TEXT NOT NULL, target TEXT NOT NULL,
        client TEXT NOT NULL, detail TEXT NOT NULL,
        sent INTEGER NOT NULL, received INTEGER NOT NULL,
        seconds REAL NOT NULL, time REAL NOT NULL,
        UNIQUE (box, started, id)
    ) STRICT""",
        "CREATE INDEX visits_of_user ON visits (box, user, number)",
        "CREATE INDEX visits_by_time ON visits (time)",
        # Without sites.
        """CREATE TABLE totals (
        box INTEGER NOT NULL, day TEXT NOT NULL, user TEXT NOT NULL,
        opened INTEGER NOT NULL, sent INTEGER NOT NULL, received INTEGER NOT NULL,
        PRIMARY KEY (box, day, user)
    ) STRICT, WITHOUT ROWID""",
        # Where its last report came from, or "" if that cannot be told, and when the
        # certificate that it used runs out.
        "ALTER TABLE boxes ADD COLUMN address TEXT NOT NULL DEFAULT ''",
        "ALTER TABLE boxes ADD COLUMN certificate_ends REAL",
        # Who the box knew and what was open when it reported last.
        "ALTER TABLE boxes ADD COLUMN users TEXT NOT NULL DEFAULT '[]'",
        "ALTER TABLE boxes ADD COLUMN connections TEXT NOT NULL DEFAULT '[]'",
        # The day on which you last deleted details of it.
        "ALTER TABLE boxes ADD COLUMN cleared TEXT NOT NULL DEFAULT ''",
        # When you looked at the visited sites of whom. The user is NULL once deleted.
        """CREATE TABLE looks (
        time REAL NOT NULL, box INTEGER NOT NULL, user TEXT
    ) STRICT""",
    ),
    (
        # What you had boxes change. The user is "" if it was about none, and NULL once
        # deleted. The values are for the box, and gone once it has them.
        """CREATE TABLE orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        time REAL NOT NULL, box INTEGER NOT NULL,
        action TEXT NOT NULL, user TEXT, "values" TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'waiting', error TEXT NOT NULL DEFAULT ''
    ) STRICT""",
        "CREATE INDEX orders_of_box ON orders (box, id)",
    ),
    (
        # See logs.py. The time is that of the first, if the same happened several times.
        """CREATE TABLE logs (
        number INTEGER PRIMARY KEY,
        time REAL NOT NULL, severity TEXT NOT NULL, event TEXT NOT NULL,
        text TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 1
    ) STRICT""",
        "CREATE INDEX logs_of_event ON logs (event, number)",
        # Whether the log says that it stopped reporting.
        "ALTER TABLE boxes ADD COLUMN quiet INTEGER NOT NULL DEFAULT 0",
    ),
)


class Taken(Exception):
    """There is one with that name or key already, or no room for another."""


class Store:
    def __init__(self, path: str) -> None:
        # Created here so that nobody else can read it, not even briefly.
        os.close(os.open(path, os.O_RDWR | os.O_CREAT, 0o600))
        self._db = sqlite3.connect(path, isolation_level=None)
        self._db.row_factory = sqlite3.Row
        # What is deleted is overwritten, and not only marked as free.
        self._db.execute("PRAGMA secure_delete = ON")
        try:
            self._set_up()
        except BaseException:
            self._db.close()
            raise

    def _set_up(self) -> None:
        with self._transaction() as db:
            version = db.execute("PRAGMA user_version").fetchone()[0]
            if version > len(_VERSIONS):
                raise ValueError("The database was made by a newer version.")
            for statements in _VERSIONS[version:]:
                for statement in statements:
                    db.execute(statement)
            db.execute(f"PRAGMA user_version = {len(_VERSIONS)}")

    @contextlib.contextmanager
    def _transaction(self) -> Iterator[sqlite3.Connection]:
        """Everything in the block is saved, or nothing is."""
        with self._db:  # commits, or rolls back after an error
            self._db.execute("BEGIN IMMEDIATE")
            yield self._db

    def close(self) -> None:
        self._db.close()

    def _setting(self, name: str) -> str:
        row = self._db.execute(
            "SELECT value FROM settings WHERE name = ?", (name,)
        ).fetchone()
        return row["value"] if row else ""

    def _save_setting(self, name: str, value: str) -> None:
        self._db.execute("INSERT OR REPLACE INTO settings VALUES (?, ?)", (name, value))

    def record(self, severity: str, event: str, text: str, now: float) -> None:
        """Add an entry to the log of the dashboard. See logs.py for what belongs there."""
        with self._transaction() as db:
            _record(db, severity, event, text, now)

    def logs(self, before: int, most: int) -> dict:
        """Latest first. ``before`` is the number of the last one you have, or 0."""
        (total,) = self._db.execute("SELECT count(*) FROM logs").fetchone()
        entries = self._db.execute(
            "SELECT number, time, severity, event, text, count FROM logs "
            "WHERE number < ? ORDER BY number DESC LIMIT ?",
            (before or 2**62, most + 1),
        ).fetchall()
        return {
            "entries": _rows(entries[:most]),
            "more": len(entries) > most,
            "total": total,
        }

    def last_log(self) -> int:
        """The number of the latest entry, or 0."""
        return self._db.execute("SELECT max(number) FROM logs").fetchone()[0] or 0

    def note_quiet_boxes(self, now: float, since: float) -> None:
        """Log which boxes have stopped reporting. ``since`` is when they could start to."""
        late = now - QUIET_SECONDS
        if since > late:
            return
        with self._transaction() as db:
            rows = db.execute(
                "UPDATE boxes SET quiet = 1 WHERE quiet = 0 AND seen < ? RETURNING name",
                (late,),
            ).fetchall()
            for (name,) in rows:
                text = f"No report from “{name}” for {QUIET_SECONDS // 60} minutes."
                _record(db, WARNING, "Box silent", text, now)

    def password(self) -> str:
        """The hash, or "" if none is set yet."""
        return self._setting("password")

    def save_password(self, hashed: str) -> None:
        self._save_setting("password", hashed)

    def second_factor(self) -> tuple[str, int]:
        """The secret, or "" if there is none, and the step of the last code used."""
        return self._setting("second_factor"), int(self._setting("last_step") or 0)

    def has_second_factor(self) -> bool:
        return bool(self.second_factor()[0])

    def save_second_factor(self, secret: str, step: int) -> None:
        with self._transaction():
            self._save_setting("second_factor", secret)
            self._save_setting("last_step", str(step))

    def fingerprint(self) -> str:
        """Of the certificate authority, or "" if there is none yet."""
        return self._setting("fingerprint")

    def save_fingerprint(self, fingerprint: str) -> None:
        self._save_setting("fingerprint", fingerprint)

    def boxes(self) -> list[dict]:
        rows = self._db.execute(
            "SELECT id, name, way, certificates > 0 AS joined, seen, report, "
            "CASE used_with WHEN '' THEN code_expires ELSE 0 END AS code_expires "
            "FROM boxes ORDER BY folded"
        )
        return [
            dict(row)
            | {"joined": bool(row["joined"]), "report": json.loads(row["report"])}
            for row in rows
        ]

    def name_of(self, box: int) -> str:
        """Or how to call it once it is gone."""
        row = self._db.execute("SELECT name FROM boxes WHERE id = ?", (box,)).fetchone()
        return row["name"] if row else f"box {box}"

    def add_box(self, name: str, way: str, key: str, now: float) -> int:
        """Return its number. It has no join code yet: see ``replace_code``.

        Raises Taken, worded for the dashboard, if it cannot be told from another.
        """
        folded = name.casefold()
        with self._transaction() as db:
            if db.execute("SELECT 1 FROM boxes WHERE folded = ?", (folded,)).fetchone():
                raise Taken(f"There is already a box “{name}”.")
            _refuse_known(db, key)
            host = _free_host(db, "boxes", BOXES) if way == "wireguard" else None
            added = db.execute(
                "INSERT INTO boxes "
                "(name, folded, way, key, added, code_hash, code_expires, host) "
                "VALUES (?, ?, ?, ?, ?, '', 0, ?)",
                (name, folded, way, key, now, host),
            )
        return added.lastrowid

    def replace_code(
        self, box: int, code_hash: str, expires: float
    ) -> tuple[str, int | None]:
        """The old code stops working. Returns how the box connects, or "" if gone, and
        the last part of its address in the WireGuard network, if it uses that."""
        row = self._db.execute(
            "UPDATE boxes SET code_hash = ?, code_expires = ?, used_with = '' "
            "WHERE id = ? RETURNING way, host",
            (code_hash, expires, box),
        ).fetchone()
        return (row["way"], row["host"]) if row else ("", None)

    def remove_box(self, box: int) -> None:
        with self._transaction() as db:
            db.execute("DELETE FROM boxes WHERE id = ?", (box,))
            for table in ("visits", "totals", "looks", "orders"):
                db.execute(f"DELETE FROM {table} WHERE box = ?", (box,))

    def devices(self) -> list[dict]:
        rows = self._db.execute("SELECT name, key, host FROM devices ORDER BY folded")
        return [dict(row) for row in rows]

    def add_device(self, name: str, key: str) -> int:
        """Return the last part of its address, or raise Taken."""
        folded = name.casefold()
        with self._transaction() as db:
            if db.execute(
                "SELECT 1 FROM devices WHERE folded = ?", (folded,)
            ).fetchone():
                raise Taken(f"There is already a device “{name}”.")
            _refuse_known(db, key)
            host = _free_host(db, "devices", DEVICES)
            db.execute(
                "INSERT INTO devices VALUES (?, ?, ?, ?)", (name, folded, key, host)
            )
        return host

    def remove_device(self, name: str) -> bool:
        """Whether there was one with that name."""
        changed = self._db.execute(
            "DELETE FROM devices WHERE folded = ?", (name.casefold(),)
        )
        return changed.rowcount > 0

    def peers(self) -> dict[str, int]:
        """Who belongs into the WireGuard network: the last part of the address, by key."""
        return dict(
            self._db.execute(
                "SELECT key, host FROM boxes WHERE host IS NOT NULL "
                "UNION ALL SELECT key, host FROM devices"
            ).fetchall()
        )

    def ssh_keys(self) -> list[str]:
        """Of the boxes that log in over SSH."""
        rows = self._db.execute("SELECT key FROM boxes WHERE way = 'ssh' ORDER BY id")
        return [key for (key,) in rows]

    def code_hash(self, box: int) -> str:
        """Of its last join code, or "" if there is no such box."""
        row = self._db.execute(
            "SELECT code_hash FROM boxes WHERE id = ?", (box,)
        ).fetchone()
        return row["code_hash"] if row else ""

    def box_to_join(
        self, code_hash: str, request_hash: str, now: float
    ) -> tuple[int, int] | None:
        """The box that a join code is for, and the number of its next certificate.

        A code is good for one request. The same one again is fine as long as the code
        would be, as the first answer may have got lost: only the box has the key for it.
        """
        box = self._db.execute(
            "SELECT id, certificates + 1 FROM boxes "
            "WHERE code_hash = ? AND code_expires > ? AND used_with IN ('', ?)",
            (code_hash, now, request_hash),
        ).fetchone()
        return tuple(box) if box else None

    def join(
        self, code_hash: str, request_hash: str, now: float
    ) -> tuple[int, int] | None:
        """Use a join code, and return the same as ``box_to_join``."""
        with self._transaction() as db:
            joined = self.box_to_join(code_hash, request_hash, now)
            if joined:
                box, number = joined
                # The first time, whoever was this box before is out.
                db.execute(
                    "UPDATE boxes SET certificates = ?, used_with = ?, "
                    "oldest = CASE used_with WHEN '' THEN ? ELSE oldest END WHERE id = ?",
                    (number, request_hash, number, box),
                )
        return joined

    def may_come_in(self, box: int, number: int) -> bool:
        """Whether the box is still wanted. Its older certificates stop working."""
        # Asked for all the time, so without writing as long as nothing changes.
        if self._db.execute(
            "SELECT 1 FROM boxes WHERE id = ? AND oldest = ? AND certificates > 0",
            (box, number),
        ).fetchone():
            return True
        changed = self._db.execute(
            "UPDATE boxes SET oldest = ? "
            "WHERE id = ? AND oldest <= ? AND certificates > 0",
            (number, box, number),
        )
        return changed.rowcount > 0

    def count_up(self, box: int) -> int:
        """The number for another certificate of this box."""
        (number,) = self._db.execute(
            "UPDATE boxes SET certificates = certificates + 1 WHERE id = ? "
            "RETURNING certificates",
            (box,),
        ).fetchone()
        return number

    def save_connection(self, box: int, address: str, certificate_ends: float) -> None:
        self._db.execute(
            "UPDATE boxes SET address = ?, certificate_ends = ? WHERE id = ?",
            (address, certificate_ends, box),
        )

    def connection(self, box: int) -> dict | None:
        """How a box reaches the control center. None if there is no box."""
        row = self._db.execute(
            "SELECT way, key, address, certificate_ends, added FROM boxes WHERE id = ?",
            (box,),
        ).fetchone()
        return dict(row) if row else None

    def save_report(
        self, box: int, now: float, report: dict, details: dict | None = None
    ) -> None:
        """Without a second factor for the login, the details are thrown away."""
        with self._transaction() as db:
            _record_changes(db, box, now, report)
            row = db.execute(
                "UPDATE boxes SET seen = ?, report = ?, connections = '[]', quiet = 0 "
                "WHERE id = ? RETURNING cleared",
                (now, json.dumps(report), box),
            ).fetchone()
            if not row or not details or not self.has_second_factor():
                return
            db.execute(
                "UPDATE boxes SET users = ?, connections = ? WHERE id = ?",
                (
                    json.dumps(details["users"]),
                    json.dumps(details["connections"]),
                    box,
                ),
            )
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

    def details(self, box: int, now: float) -> dict | None:
        """The users of a box and their totals, but no sites. None if there is no box."""
        row = self._db.execute(
            "SELECT users, connections FROM boxes WHERE id = ?", (box,)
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
            "orders": [
                {
                    "id": order["id"],
                    "time": order["time"],
                    "action": order["action"],
                    "user": order["user"],
                    "state": state_of(order["status"], order["time"], now),
                    "error": order["error"],
                }
                for order in self._db.execute(
                    "SELECT * FROM orders WHERE box = ? ORDER BY id DESC LIMIT 10",
                    (box,),
                )
            ],
        }

    def give_order(
        self, box: int, now: float, action: str, user: str, values: dict
    ) -> int:
        """Return its number. ``user`` is only for the log, ``values`` go to the box."""
        return self._db.execute(
            'INSERT INTO orders (time, box, action, user, "values") '
            "VALUES (?, ?, ?, ?, ?)",
            (now, box, action, user, json.dumps(values)),
        ).lastrowid

    def order(self, number: int, now: float) -> tuple[str, str] | None:
        """Its state, and what went wrong."""
        row = self._db.execute(
            "SELECT status, time, error FROM orders WHERE id = ?", (number,)
        ).fetchone()
        if not row:
            return None
        state = state_of(row["status"], row["time"], now)
        if state == "missed":
            self._forget_missed_orders(now)
        return state, row["error"]

    def take_orders(self, box: int, now: float) -> list[dict]:
        """For the box, which gets each one only once: better never than twice."""
        waiting = "FROM orders WHERE box = ? AND status = 'waiting' AND time >= ?"
        which = (box, now - ORDER_SECONDS)
        # Asked for all the time, so without a transaction as long as there are none.
        if not self._db.execute(f"SELECT 1 {waiting}", which).fetchone():
            return []
        with self._transaction() as db:
            rows = db.execute(
                f'SELECT id, action, "values" {waiting} ORDER BY id LIMIT ?',
                (*which, MOST_ORDERS),
            ).fetchall()
            db.executemany(
                "UPDATE orders SET status = 'sent', \"values\" = '{}' WHERE id = ?",
                [(row["id"],) for row in rows],
            )
        return [
            {"id": row["id"], "action": row["action"]} | json.loads(row["values"])
            for row in rows
        ]

    def finish_orders(self, box: int, done: list[tuple[int, str]], now: float) -> None:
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
                what = f"“{row['name']}”: {IN_WORDS[row['action']]}."
                if error:
                    # Not the reason, which can have the name of the user.
                    what += " The page of the box says why it did not."
                    _record(db, WARNING, "Change failed", what, now)
                else:
                    _record(db, INFO, "Change made", what, now)

    def _forget_missed_orders(self, now: float) -> None:
        """The values of those that the box never asked for."""
        self._db.execute(
            "UPDATE orders SET \"values\" = '{}' WHERE status = 'waiting' AND time < ?",
            (now - ORDER_SECONDS,),
        )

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

    def delete_details(self, now: float, box: int | None, user: str | None) -> None:
        """Of one user of a box, or of all of its users, or of all boxes."""
        where, values = ("TRUE", []) if box is None else ("box = ?", [box])
        whose, names = (" AND user = ?", [user]) if user is not None else ("", [])
        with self._transaction() as db:
            for table in ("visits", "totals"):
                db.execute(f"DELETE FROM {table} WHERE {where}{whose}", values + names)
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
                    "UPDATE boxes SET cleared = ?, users = ?, connections = ? WHERE id = ?",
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
        self._forget_missed_orders(now)
        with self._transaction() as db:
            db.execute(
                "DELETE FROM visits WHERE time < ?", (now - VISITS_DAYS * 24 * 60 * 60,)
            )
            db.execute(
                "DELETE FROM totals WHERE day < ?", (day_before(now, TOTALS_DAYS),)
            )
            for table in ("looks", "orders"):
                db.execute(
                    f"DELETE FROM {table} WHERE time < ?",
                    (now - TOTALS_DAYS * 24 * 60 * 60,),
                )
            db.execute(
                "DELETE FROM logs WHERE time < ?", (now - LOGS_DAYS * 24 * 60 * 60,)
            )


def _record(
    db: sqlite3.Connection, severity: str, event: str, text: str, now: float
) -> None:
    """Within a transaction."""
    last = db.execute(
        "SELECT number, text, time FROM logs WHERE event = ? "
        "ORDER BY number DESC LIMIT 1",
        (event,),
    ).fetchone()
    if last and last["text"] == text and last["time"] > now - ONE_ENTRY_SECONDS:
        db.execute(
            "UPDATE logs SET count = count + 1 WHERE number = ?", (last["number"],)
        )
        return
    db.execute(
        "INSERT INTO logs (time, severity, event, text) VALUES (?, ?, ?, ?)",
        (now, severity, event, text),
    )
    db.execute(
        "DELETE FROM logs WHERE event = ?1 AND number <= ("
        "SELECT number FROM logs WHERE event = ?1 "
        "ORDER BY number DESC LIMIT 1 OFFSET ?2)",
        (event, MOST_LOGS),
    )


def _record_changes(db: sqlite3.Connection, box: int, now: float, report: dict) -> None:
    """Log what is new in a report, before it is stored."""
    row = db.execute(
        "SELECT name, quiet, report FROM boxes WHERE id = ?", (box,)
    ).fetchone()
    if not row:
        return
    if row["quiet"]:
        _record(db, INFO, "Box is back", f"“{row['name']}” reports again.", now)
    before = json.loads(row["report"])
    if before and before["started"] != report["started"]:
        text = f"The proxy on “{row['name']}” started again"
        if before["version"] != report["version"]:
            text += f", with version {report['version']} instead of {before['version']}"
        _record(db, INFO, "Box restarted", f"{text}.", now)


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


def _refuse_known(db: sqlite3.Connection, key: str) -> None:
    """Two with one key would take the connection away from each other."""
    other = db.execute(
        "SELECT name FROM boxes WHERE key = :key AND key != '' "
        "UNION ALL SELECT name FROM devices WHERE key = :key",
        {"key": key},
    ).fetchone()
    if other:
        raise Taken(f"“{other['name']}” has this key already.")


def _free_host(db: sqlite3.Connection, table: str, hosts: range) -> int:
    used = {host for (host,) in db.execute(f"SELECT host FROM {table}")}
    for host in hosts:
        if host not in used:
            return host
    raise Taken(
        f"The WireGuard network has no room for more than {len(hosts)} {table}."
    )
