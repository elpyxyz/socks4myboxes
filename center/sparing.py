"""Warnings about what others do, and can do as often as they like.

Docker keeps only so much of a log. A line for each time would push out all the others.
"""

import logging
import time
from collections.abc import Hashable

SAID_SECONDS = 60 * 60
# Different ones that it remembers. Nobody can make up as many without being noticed.
MOST_SAID = 1000


class Sparing:
    """Says the same once an hour, and then how often it happened meanwhile."""

    def __init__(self, log: logging.Logger) -> None:
        self._log = log
        # By what it was about: until when to be quiet, and how often it was.
        self._said: dict[Hashable, tuple[float, int]] = {}

    def warning(self, about: Hashable, message: str, *values: object) -> bool:
        """Return whether it said so. ``about`` is what makes it the same."""
        now = time.monotonic()
        until, unsaid = self._said.get(about, (now, 0))
        if now < until:
            self._said[about] = until, unsaid + 1
            return False
        if about not in self._said and not self._has_room(now):
            return False
        self._said[about] = now + SAID_SECONDS, 0
        if unsaid:
            message += " (%d more times since this was said last)"
            values += (unsaid,)
        self._log.warning(message, *values)
        return True

    def _has_room(self, now: float) -> bool:
        if len(self._said) >= MOST_SAID:
            self._said = {
                about: (until, unsaid)
                for about, (until, unsaid) in self._said.items()
                if until > now
            }
        return len(self._said) < MOST_SAID
