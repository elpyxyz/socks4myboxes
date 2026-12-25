"""What the control center remembers, in one SQLite file."""

import contextlib
import os
import sqlite3
import threading
from collections.abc import Iterator

VERSION = 1

_SCHEMA = (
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
)


class Taken(Exception):
    """There is a box with that name or key already."""


class Store:
    """Safe to use from several threads."""

    def __init__(self, path: str) -> None:
        self._lock = threading.Lock()
        # Created here so that nobody else can read it, not even briefly.
        os.close(os.open(path, os.O_RDWR | os.O_CREAT, 0o600))
        self._db = sqlite3.connect(path, isolation_level=None, check_same_thread=False)
        self._db.row_factory = sqlite3.Row
        try:
            self._set_up()
        except BaseException:
            self._db.close()
            raise

    def _set_up(self) -> None:
        with self._transaction() as db:
            version = db.execute("PRAGMA user_version").fetchone()[0]
            if version > VERSION:
                raise ValueError("The database was made by a newer version.")
            if version < 1:
                for statement in _SCHEMA:
                    db.execute(statement)
                db.execute(f"PRAGMA user_version = {VERSION}")

    @contextlib.contextmanager
    def _transaction(self) -> Iterator[sqlite3.Connection]:
        """Everything in the block is saved, or nothing is."""
        with self._lock, self._db:  # commits, or rolls back after an error
            self._db.execute("BEGIN IMMEDIATE")
            yield self._db

    def close(self) -> None:
        with self._lock:
            self._db.close()

    def password(self) -> str:
        """The hash, or "" if none is set yet."""
        with self._lock:
            row = self._db.execute(
                "SELECT value FROM settings WHERE name = 'password'"
            ).fetchone()
        return row["value"] if row else ""

    def save_password(self, hashed: str) -> None:
        with self._transaction() as db:
            db.execute(
                "INSERT OR REPLACE INTO settings VALUES ('password', ?)", (hashed,)
            )

    def boxes(self) -> list[dict]:
        with self._lock:
            rows = self._db.execute(
                "SELECT id, name, way, added, code_expires FROM boxes ORDER BY folded"
            ).fetchall()
        return [dict(row) for row in rows]

    def add_box(
        self, name: str, way: str, key: str, now: float, code_hash: str, expires: float
    ) -> None:
        """Raise Taken, worded for the dashboard, if it cannot be told from another."""
        folded = name.casefold()
        with self._transaction() as db:
            if db.execute("SELECT 1 FROM boxes WHERE folded = ?", (folded,)).fetchone():
                raise Taken(f"There is already a box “{name}”.")
            other = db.execute(
                "SELECT name FROM boxes WHERE key = ? AND key != ''", (key,)
            ).fetchone()
            if other:
                raise Taken(f"The box “{other['name']}” has this key already.")
            db.execute(
                "INSERT INTO boxes "
                "(name, folded, way, key, added, code_hash, code_expires) "
                "VALUES (?, ?, ?, ?, ?, ?, ?)",
                (name, folded, way, key, now, code_hash, expires),
            )

    def replace_code(self, box: int, code_hash: str, expires: float) -> bool:
        """The old code stops working. False if there is no such box."""
        with self._transaction() as db:
            changed = db.execute(
                "UPDATE boxes SET code_hash = ?, code_expires = ? WHERE id = ?",
                (code_hash, expires, box),
            )
        return changed.rowcount > 0

    def remove_box(self, box: int) -> None:
        with self._transaction() as db:
            db.execute("DELETE FROM boxes WHERE id = ?", (box,))
