"""The log that the dashboard shows: what you and the boxes did, and what went wrong.

It is for anybody who may log in, also without a second factor, and nothing in it can be
deleted from the dashboard. So no user names, visited sites or passwords belong in it.
What the containers write to their own logs is something else: see `docker compose logs`.
"""

import logging
import sqlite3
import time

from .details import clean

INFO, WARNING, ERROR = "info", "warning", "error"

LOGS_DAYS = 365
# Of each event, so that a flood of one, such as wrong passwords, pushes out no others.
MOST_LOGS = 1000
# The same again within this time is counted, and gets no entry of its own.
ONE_ENTRY_SECONDS = 10 * 60

_LONGEST_ERROR = 1000


class LogHandler(logging.Handler):
    """Copies the errors of this container into the log of the dashboard."""

    def __init__(self, store) -> None:
        super().__init__(logging.ERROR)
        self._store = store

    def emit(self, record: logging.LogRecord) -> None:
        text = record.getMessage()
        if record.exc_info and record.exc_info[0]:
            # Only its kind, as its words could be about anything.
            text += f" ({record.exc_info[0].__name__})"
        try:
            self._store.record(ERROR, "Error", clean(text, _LONGEST_ERROR), time.time())
        except sqlite3.Error:
            self.handleError(record)
