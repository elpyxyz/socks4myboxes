"""Who visited what, as boxes report it: checked here before it is stored.

A box that was taken over can send anything, and strangers choose some of the text, such
as the site that a program asks for. So all of it is shown only as text.
"""

import datetime
import time

VISITS_DAYS = 30
TOTALS_DAYS = 365
# For each box, so that one that was taken over cannot fill the disk.
MOST_VISITS = 1_000_000
MOST_TOTALS = 200_000

# In bytes, as they are stored. A program can ask for a name of 255, with a port behind it,
# and the name of a user has at most 255.
_LONGEST_TARGET = 261
_LONGEST_USER = 255
_LONGEST_TEXT = 100
_LONGEST_EVENT = 40
_LONGEST_MESSAGE = 4000  # a box cuts its own after 2000 characters
_MOST_USERS = 1000
_MOST_CONNECTIONS = 10_000
_MOST_EVENTS = 2000  # as agreed with the boxes
_MOST_LOGS = 20  # as agreed, too
_MOST_DAYS = 50_000
_KINDS = ("closed", "failed", "login")
_SEVERITIES = ("info", "warning", "error")


def day_of(moment: float) -> str:
    """Such as "2026-12-24", in UTC as the boxes count."""
    return datetime.datetime.fromtimestamp(moment, datetime.UTC).date().isoformat()


def day_before(now: float, days: int) -> str:
    return day_of(now - days * 24 * 60 * 60)


def has_details(data: dict) -> bool:
    """Whether a report says who connects to what, and not only totals."""
    return data.get("report") != "totals" and isinstance(data.get("users"), list)


def check_details(data: dict, now: float | None = None) -> dict | None:
    """What a report says about users and sites, or None if it has only totals.

    An entry that makes no sense is left out. Refusing the whole report would not help:
    the box would send the same one again and again.
    """
    if not has_details(data):
        return None
    now = time.time() if now is None else now
    names = data["users"][:_MOST_USERS]
    users = [_user(name) for name in names if name and isinstance(name, str)]
    known = set(users)
    return {
        "started": check_count(data.get("started")),
        "users": users,
        "connections": _each(data, "connections", _MOST_CONNECTIONS, _connection),
        "visits": _each(
            data, "events", _MOST_EVENTS, lambda event: _visit(event, known, now)
        ),
        "traffic": _each(data, "traffic", _MOST_DAYS, lambda row: _traffic(row, now)),
        "logs": _each(data, "logs", _MOST_LOGS, lambda entry: _log_entry(entry, now)),
    }


def count_left_out(data: dict, details: dict) -> int:
    """How many entries of this report ``check_details`` did not take."""
    kept = {
        "connections": "connections",
        "events": "visits",
        "traffic": "traffic",
        "logs": "logs",
    }
    return sum(
        len(data[name]) - len(details[ours])
        for name, ours in kept.items()
        if isinstance(data.get(name), list)
    )


def _each(data: dict, name: str, most: int, check) -> list:
    """The entries of a list that ``check`` does not refuse."""
    entries = data.get(name)
    good = []
    for entry in entries[:most] if isinstance(entries, list) else []:
        try:
            good.append(check(entry))
        except (ValueError, TypeError, KeyError):
            continue
    return good


def _connection(entry: dict) -> dict:
    return {
        "id": check_count(entry["id"]),
        "user": _user(entry["user"]),
        "client": clean(entry["client"]),
        "host": clean(entry["host"], _LONGEST_TARGET),
        "port": check_count(entry["port"]),
        "udp": entry["udp"] is True,
        "started": _seconds(entry["started"]),
        "sent": check_count(entry["sent"]),
        "received": check_count(entry["received"]),
    }


def _visit(entry: dict, known: set[str], now: float) -> tuple:
    """In the order of the columns in the database, after the box and its start."""
    kind, user = entry["kind"], _user(entry["user"])
    if kind not in _KINDS:
        raise ValueError
    if kind == "login" and user not in known:
        user = ""  # it may be a password, typed in the wrong field
    return (
        check_count(entry["id"]),
        user,
        kind,
        clean(entry["target"], _LONGEST_TARGET),
        clean(entry["client"]),
        clean(entry["detail"]),
        check_count(entry["sent"]),
        check_count(entry["received"]),
        _seconds(entry["seconds"]),
        _recent(entry["time"], now),
    )


def _log_entry(entry: dict, now: float) -> dict:
    """From the log of the box itself, which names users and sites as well."""
    if entry["severity"] not in _SEVERITIES:
        raise ValueError
    # Older boxes do not say whom it is about. Without a message the page marks the entry.
    user, message = entry.get("user"), entry.get("message") or ""
    if not isinstance(message, str):
        raise TypeError
    return {
        "time": _recent(entry["time"], now),
        "severity": entry["severity"],
        "event": clean(entry["event"], _LONGEST_EVENT),
        "user": None if user is None else clean(user, _LONGEST_USER),
        # On one line. ``clean`` would put a sign for each line break.
        "text": clean(" ".join(message.split()), _LONGEST_MESSAGE),
    }


def _recent(value: float, now: float) -> float:
    """When something happened, if that is not too long ago to be stored."""
    when = _seconds(value)
    if when < now - VISITS_DAYS * 24 * 60 * 60:
        raise ValueError
    return min(when, now)  # one from the future would never be deleted


def _traffic(entry: dict, now: float) -> tuple:
    """In the order of the columns in the database, after the box."""
    day = datetime.date.fromisoformat(entry["day"]).isoformat()
    # The clock of the box can be a little ahead.
    if not day_before(now, TOTALS_DAYS) <= day <= day_before(now, -1):
        raise ValueError
    counts = (check_count(entry[name]) for name in ("opened", "sent", "received"))
    return (day, _user(entry["user"]), *counts)


def _user(name: str | None) -> str:
    """ "" if there was no login."""
    return "" if name is None else clean(name, _LONGEST_USER)


def clean(value: str, longest: int = _LONGEST_TEXT) -> str:
    """Without characters that could hide or reorder what is shown."""
    if not isinstance(value, str):
        raise TypeError
    shown = "".join(
        char if char.isprintable() else "\ufffd" for char in value[:longest]
    )
    return shown.encode()[:longest].decode(errors="ignore")


def check_count(value: int) -> int:
    if type(value) is not int or not 0 <= value < 2**53:
        raise ValueError
    return value


def _seconds(value: float) -> float:
    if type(value) not in (int, float) or not 0 <= value < 2**53:  # so not NaN either
        raise ValueError
    return float(value)
