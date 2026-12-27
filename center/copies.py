"""The copies of the database that updates leave next to it.

update.sh keeps one from before the last update, and rollback.sh the one that it replaced.
What is too old or was deleted here has to go from them as well.
"""

import contextlib
import os
from collections.abc import Iterator

from .database import connect, transaction
from .stored_details import StoredDetails

# As in deploy/update.sh and deploy/common.sh.
_NAMES = ("before-update.db", "undone-update.db")


class Copies:
    """Everything here raises sqlite3.Error if a copy is broken or in use."""

    def __init__(self, folder: str) -> None:
        self._paths = [os.path.join(folder, name) for name in _NAMES]

    def delete_details(self, now: float, box: int | None, user: str | None) -> None:
        """As in ``StoredDetails.delete``."""
        for details in self._details():
            details.delete(now, box, user)

    def delete_old(self, now: float) -> None:
        for details in self._details():
            details.delete_old(now)

    def _details(self) -> Iterator[StoredDetails]:
        """Of each copy that is there. Its version stays as it is, or the program that it
        is for could not read it."""
        for path in filter(os.path.exists, self._paths):
            with contextlib.closing(connect(path)) as db:
                yield StoredDetails(db, lambda db=db: transaction(db))
