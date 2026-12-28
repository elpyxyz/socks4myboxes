"""The log that the dashboard shows: what you and the boxes did, and what went wrong.

It is for anybody who may log in, also without a second factor, and nothing in it can be
deleted from the dashboard. So no user names, visited sites or passwords belong in it.
What the containers write to their own logs is something else: see `docker compose logs`.
"""

import contextlib
import logging
import sqlite3
import time
from collections.abc import Callable, Iterator

from .details import clean

INFO, WARNING, ERROR = "info", "warning", "error"

LOGS_DAYS = 365
# Of each event, so that a flood of one, such as wrong passwords, pushes out no others.
MOST_LOGS = 1000
# The same again within this time is counted, and gets no entry of its own. LogsPage.tsx
# says so too.
ONE_ENTRY_SECONDS = 10 * 60
# Boxes report every minute, so this is a few reports that did not come. As in
# src/boxes/status.ts.
QUIET_SECONDS = 180

_LONGEST_ERROR = 1000

Transaction = Callable[[], contextlib.AbstractContextManager[sqlite3.Connection]]


class Logs:
    """The part of the database with the log. Its tables are in database.py."""

    def __init__(self, db: sqlite3.Connection, transaction: Transaction) -> None:
        self._db = db
        self._transaction = transaction

    def record(self, severity: str, event: str, text: str, now: float) -> None:
        """Add an entry. Do so in one transaction with what it is about, so that there is
        never one without the other."""
        with self._transaction() as db:
            db.execute(
                "INSERT INTO settings VALUES ('log_changes', '1') "
                "ON CONFLICT (name) DO UPDATE SET value = value + 1"
            )
            last = db.execute(
                "SELECT number, text, time FROM logs WHERE event = ? "
                "ORDER BY number DESC LIMIT 1",
                (event,),
            ).fetchone()
            if last and last["text"] == text and last["time"] > now - ONE_ENTRY_SECONDS:
                db.execute(
                    "UPDATE logs SET count = count + 1 WHERE number = ?",
                    (last["number"],),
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

    def page(self, before: int, most: int) -> dict:
        """Latest first. ``before`` is the number of the last one you have, or 0."""
        (total,) = self._db.execute("SELECT count(*) FROM logs").fetchone()
        entries = self._db.execute(
            "SELECT number, time, severity, event, text, count FROM logs "
            "WHERE number < ? ORDER BY number DESC LIMIT ?",
            (before or 2**62, most + 1),
        ).fetchall()
        return {
            "entries": [dict(entry) for entry in entries[:most]],
            "more": len(entries) > most,
            "total": total,
        }

    def changes(self) -> int:
        """Another number after every entry, also if that was only counted."""
        row = self._db.execute(
            "SELECT value FROM settings WHERE name = 'log_changes'"
        ).fetchone()
        return int(row["value"]) if row else 0

    def note_quiet_boxes(self, now: float, since: float) -> None:
        """Record which boxes stopped reporting. ``since`` is when they could start to."""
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
                self.record(WARNING, "Box silent", text, now)

    def note(self, event: str, text: str, severity: str = INFO) -> None:
        """Record what somebody does right now on the dashboard. See above for what must not
        be in there."""
        self.record(severity, event, text, time.time())

    def note_report(
        self, name: str, quiet: bool, before: dict | None, report: dict, now: float
    ) -> None:
        """Record what is new in a report of a box, next to the one ``before``."""
        if quiet:
            self.record(INFO, "Box is back", f"“{name}” reports again.", now)
        if before and before["started"] != report["started"]:
            text = f"The proxy on “{name}” started again"
            if before["version"] != report["version"]:
                text += (
                    f", with version {report['version']} instead of {before['version']}"
                )
            self.record(INFO, "Box restarted", f"{text}.", now)

    def delete_old(self, now: float) -> None:
        self._db.execute(
            "DELETE FROM logs WHERE time < ?", (now - LOGS_DAYS * 24 * 60 * 60,)
        )

    @contextlib.contextmanager
    def without_waiting(self) -> Iterator[None]:
        """In the block, a database that is locked fails at once."""
        (usual,) = self._db.execute("PRAGMA busy_timeout").fetchone()
        self._db.execute("PRAGMA busy_timeout = 0")
        try:
            yield
        finally:
            self._db.execute(f"PRAGMA busy_timeout = {usual}")


class LogHandler(logging.Handler):
    """Copies the errors of this container into the log of the dashboard.

    One that the database has no room or time for is only in the container's own log.
    """

    def __init__(self, logs: Logs) -> None:
        super().__init__(logging.ERROR)
        self._logs = logs

    def emit(self, record: logging.LogRecord) -> None:
        if record.name.partition(".")[0] in ("center", "root"):
            text = record.getMessage()
        else:
            # Not our words, so they could be about anything, such as the name of a user.
            text = f"unexpected error in {record.name}"
        if record.exc_info and record.exc_info[0]:
            text += f" ({record.exc_info[0].__name__})"  # only its kind, as above
        try:
            with self._logs.without_waiting():
                self._logs.record(
                    ERROR, "Error", clean(text, _LONGEST_ERROR), time.time()
                )
        except sqlite3.Error:
            self.handleError(record)
