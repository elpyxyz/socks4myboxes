"""What you can have a box change: a fixed list, as the box has in its own orders.py.

Orders wait in the database until the box asks for them, and only a box whose settings
allow them does ask. What the box knows of a password is its hash, so that is all that is
ever stored here, and only until the box has it.
"""

from .details import clean

# A box asks at once if it is there at all. By then you have given up on it.
ORDER_SECONDS = 30
# Then there is still time for the box to say what came of it.
ANSWER_SECONDS = 60
# At once. Boxes take 20, but no answer over 64 KB, and a signed order can have 4.
MOST_ORDERS = 10
# As agreed with the boxes.
_MOST_DONE = 20

ACTIONS = ("disconnect", "add_user", "change_password", "remove_user")

# For the log of the dashboard, which names no users.
IN_WORDS = {
    "disconnect": "end a connection",
    "add_user": "add a user",
    "change_password": "change the password of a user",
    "remove_user": "remove a user",
}

_LONGEST_LOGIN = 255
_LONGEST_REASON = 200


def check_user(name: str) -> None:
    """Raise ValueError, worded for the dashboard, for what a box would refuse."""
    if not name:
        raise ValueError("Enter both a username and a password.")
    if name != name.strip() or name.startswith("#") or ":" in name:
        raise ValueError(
            "A username cannot contain “:”, start with “#”, or start or end with a space."
        )
    _check_text(name)


def check_password(password: str) -> None:
    if not password:
        raise ValueError("Enter both a username and a password.")
    _check_text(password)


def _check_text(value: str) -> None:
    if not value.isprintable():
        raise ValueError("Usernames and passwords cannot contain control characters.")
    if len(value.encode()) > _LONGEST_LOGIN:
        raise ValueError("Usernames and passwords can be at most 255 bytes long.")


def allows_orders(report: dict) -> bool:
    """Boxes from before there were orders do not say."""
    return report.get("orders") == "allow"


def check_done(report: dict) -> list[tuple[int, str]]:
    """What came of orders: the number of each, and what went wrong or "". What makes no
    sense is left out."""
    done = report.get("done")
    good = []
    for entry in done[:_MOST_DONE] if isinstance(done, list) else []:
        match entry:
            case {"id": int(number), "error": str(error)} if 0 <= number < 2**53:
                good.append((number, clean(error, _LONGEST_REASON)))
    return good


def state_of(status: str, given: float, now: float) -> str:
    """For the dashboard: "waiting", "done", "failed", "missed" if the box never asked for
    it, or "unknown" if it did but never said what came of it."""
    if status == "waiting" and now > given + ORDER_SECONDS:
        return "missed"
    if status == "sent":
        return "waiting" if now <= given + ANSWER_SECONDS else "unknown"
    return status
