"""What the control center remembers, in one SQLite file.

The boxes, devices and settings are here. The logs, the orders, the commands and the
details of what boxes report are parts of their own.
"""

import contextlib
import json
import os
import sqlite3

from .commands import Commands
from .copies import Copies
from .database import connect, set_up, transaction
from .logs import Logs
from .network import BOXES, DEVICES
from .orders import Orders
from .stored_details import StoredDetails


class Taken(Exception):
    """There is one with that name or key already, or no room for another."""


class Store:
    def __init__(self, path: str) -> None:
        # Created here so that nobody else can read it, not even briefly.
        os.close(os.open(path, os.O_RDWR | os.O_CREAT, 0o600))
        self._db = connect(path)
        self.logs = Logs(self._db, self.transaction)
        self.orders = Orders(self._db, self.transaction, self.logs)
        self.commands = Commands(self._db, self.transaction)
        self.details = StoredDetails(self._db, self.transaction)
        self.copies = Copies(os.path.dirname(path))
        try:
            self._set_up()
        except BaseException:
            self._db.close()
            raise

    def _set_up(self) -> None:
        with self.transaction() as db:
            set_up(db)

    def transaction(self) -> contextlib.AbstractContextManager[sqlite3.Connection]:
        """See ``transaction`` in database.py."""
        return transaction(self._db)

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

    def has_second_factor(self) -> bool:
        return bool(self.second_factor()[0])

    def save_second_factor(self, secret: str, step: int) -> None:
        with self.transaction():
            self._save_setting("second_factor", secret)
            self._save_setting("last_step", str(step))

    def fingerprint(self) -> str:
        """Of the certificate authority, or "" if there is none yet."""
        return self._setting("fingerprint")

    def save_fingerprint(self, fingerprint: str) -> None:
        self._save_setting("fingerprint", fingerprint)

    def boxes(self) -> list[dict]:
        rows = self._db.execute(
            "SELECT id, name, iif(only_tunnel, 'wireguard', way) AS way, "
            "certificates > 0 AS joined, seen, report, "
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
        with self.transaction() as db:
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

    def move_to_tunnel(self, box: int, key: str, asked: float) -> int | None:
        """Give a box that joined another way a place in the WireGuard network, for this
        key and no other. Returns the last part of its address, or None if the box was
        added with WireGuard and so has one already.

        ``asked`` is when the box asked for it. Raises ValueError unless that is later than
        the last time, and Taken if there is no room or the key is somebody else's.
        """
        with self.transaction() as db:
            row = db.execute(
                "SELECT way, host, moved_time FROM boxes WHERE id = ?", (box,)
            ).fetchone()
            if not row:  # just now
                raise ValueError("This box has been removed.")
            way, host, last = row
            if way == "wireguard":
                return None
            if asked <= last:
                raise ValueError("This came twice, or after a newer one.")
            _refuse_known(db, key, but=box)
            if host is None:
                host = _free_host(db, "boxes", BOXES)
            db.execute(
                "UPDATE boxes SET moved_key = ?, moved_time = ?, host = ? WHERE id = ?",
                (key, asked, host, box),
            )
        return host

    def way_of(self, box: int) -> tuple[int | None, bool]:
        """The last part of its address in the WireGuard network, if it has one, and
        whether it may come from there only. So one that has just been removed may not
        come at all."""
        row = self._db.execute(
            "SELECT host, only_tunnel FROM boxes WHERE id = ?", (box,)
        ).fetchone()
        return (row["host"], bool(row["only_tunnel"])) if row else (None, True)

    def allow_only_tunnel(self, box: int) -> None:
        self._db.execute("UPDATE boxes SET only_tunnel = 1 WHERE id = ?", (box,))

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
        with self.transaction() as db:
            db.execute("DELETE FROM boxes WHERE id = ?", (box,))
            for table in ("visits", "totals", "looks", "orders", "commands"):
                db.execute(f"DELETE FROM {table} WHERE box = ?", (box,))

    def devices(self) -> list[dict]:
        rows = self._db.execute("SELECT name, key, host FROM devices ORDER BY folded")
        return [dict(row) for row in rows]

    def add_device(self, name: str, key: str) -> int:
        """Return the last part of its address, or raise Taken."""
        folded = name.casefold()
        with self.transaction() as db:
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
                "SELECT iif(way = 'wireguard', key, moved_key), host FROM boxes "
                "WHERE host IS NOT NULL "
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
        with self.transaction() as db:
            joined = self.box_to_join(code_hash, request_hash, now)
            if joined:
                box, number = joined
                # The first time, whoever was this box before is out. It may come any way
                # again, which is how to get a box back whose tunnel broke.
                db.execute(
                    "UPDATE boxes SET certificates = ?, used_with = ?, "
                    "oldest = iif(used_with = '', ?, oldest), "
                    "only_tunnel = iif(used_with = '', 0, only_tunnel), "
                    "moved_time = iif(used_with = '', 0, moved_time) WHERE id = ?",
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
        """How a box was added and reaches the control center. None if there is no box."""
        row = self._db.execute(
            "SELECT way, key, only_tunnel, moved_key, address, certificate_ends, added "
            "FROM boxes WHERE id = ?",
            (box,),
        ).fetchone()
        return dict(row) if row else None

    def save_report(
        self, box: int, now: float, report: dict, details: dict | None = None
    ) -> None:
        """Without a second factor for the login, the details are thrown away."""
        with self.transaction() as db:
            before = db.execute(
                "SELECT name, quiet, report FROM boxes WHERE id = ?", (box,)
            ).fetchone()
            if before:
                name, quiet, last = before
                self.logs.note_report(name, bool(quiet), json.loads(last), report, now)
            known = db.execute(
                "UPDATE boxes SET seen = ?, report = ?, connections = '[]', "
                "latest_logs = '[]', quiet = 0 WHERE id = ?",
                (now, json.dumps(report), box),
            ).rowcount
            if known and details and self.has_second_factor():
                self.details.save(box, details)

    def delete_old(self, now: float) -> None:
        """What has been kept for as long as it may."""
        self.orders.forget_missed(now)
        with self.transaction():
            self.details.delete_old(now)
            self.logs.delete_old(now)


def _refuse_known(db: sqlite3.Connection, key: str, but: int = 0) -> None:
    """Two with one key would take the connection away from each other. ``but`` is the box
    that may have it."""
    other = db.execute(
        "SELECT name FROM boxes WHERE :key IN (key, moved_key) AND :key != '' "
        "AND id != :but UNION ALL SELECT name FROM devices WHERE key = :key",
        {"key": key, "but": but},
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
