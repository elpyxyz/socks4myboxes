"""What the control center remembers, in one SQLite file."""

import contextlib
import json
import os
import sqlite3
from collections.abc import Iterator

from .network import BOXES, DEVICES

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
)


class Taken(Exception):
    """There is one with that name or key already, or no room for another."""


class Store:
    def __init__(self, path: str) -> None:
        # Created here so that nobody else can read it, not even briefly.
        os.close(os.open(path, os.O_RDWR | os.O_CREAT, 0o600))
        self._db = sqlite3.connect(path, isolation_level=None)
        self._db.row_factory = sqlite3.Row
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

    def password(self) -> str:
        """The hash, or "" if none is set yet."""
        return self._setting("password")

    def save_password(self, hashed: str) -> None:
        self._save_setting("password", hashed)

    def second_factor(self) -> tuple[str, int]:
        """The secret, or "" if there is none, and the step of the last code used."""
        return self._setting("second_factor"), int(self._setting("last_step") or 0)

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
            "SELECT id, name, way, code_expires, certificates > 0 AS joined, seen, report "
            "FROM boxes ORDER BY folded"
        )
        return [
            dict(row)
            | {"joined": bool(row["joined"]), "report": json.loads(row["report"])}
            for row in rows
        ]

    def add_box(
        self, name: str, way: str, key: str, now: float, code_hash: str, expires: float
    ) -> int | None:
        """Raise Taken, worded for the dashboard, if it cannot be told from another.

        Returns the last part of its address in the WireGuard network, if it uses that.
        """
        folded = name.casefold()
        with self._transaction() as db:
            if db.execute("SELECT 1 FROM boxes WHERE folded = ?", (folded,)).fetchone():
                raise Taken(f"There is already a box “{name}”.")
            _refuse_known(db, key)
            host = _free_host(db, "boxes", BOXES) if way == "wireguard" else None
            db.execute(
                "INSERT INTO boxes "
                "(name, folded, way, key, added, code_hash, code_expires, host) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (name, folded, way, key, now, code_hash, expires, host),
            )
        return host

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
        self._db.execute("DELETE FROM boxes WHERE id = ?", (box,))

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

    def join(
        self, code_hash: str, request_hash: str, now: float
    ) -> tuple[int, int] | None:
        """Use a join code. Return the box and the number of its new certificate.

        A code is good for one request. The same one again is fine, as the first answer
        may have got lost: only the box has the key that belongs to it.
        """
        with self._transaction() as db:
            box = db.execute(
                "SELECT id, used_with, code_expires, certificates FROM boxes "
                "WHERE code_hash = ?",
                (code_hash,),
            ).fetchone()
            if not box:
                return None
            number = box["certificates"] + 1
            if not box["used_with"] and box["code_expires"] > now:
                # Whoever was this box before is out.
                db.execute(
                    "UPDATE boxes SET used_with = ?, code_expires = 0, oldest = ? "
                    "WHERE id = ?",
                    (request_hash, number, box["id"]),
                )
            elif box["used_with"] != request_hash:
                return None
            db.execute(
                "UPDATE boxes SET certificates = ? WHERE id = ?", (number, box["id"])
            )
        return box["id"], number

    def may_come_in(self, box: int, number: int) -> bool:
        """Whether the box is still wanted. Its older certificates stop working."""
        changed = self._db.execute(
            "UPDATE boxes SET oldest = ? WHERE id = ? AND oldest <= ?",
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

    def save_report(self, box: int, now: float, report: str) -> None:
        self._db.execute(
            "UPDATE boxes SET seen = ?, report = ? WHERE id = ?", (now, report, box)
        )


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
