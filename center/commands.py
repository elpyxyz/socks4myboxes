"""Commands that a box runs as root, if somebody has allowed that on the box itself.

They are orders like the others, see orders.py: signed, and fetched by the box. More is asked
of them, as they can do anything. A box gets them only through WireGuard, and giving one takes
a fresh code of the second factor. They and their output can hold secrets, so both are gone
after some days, and neither is ever in a log here.
"""

import re
import sqlite3

from .logs import Transaction

RUN = "run_command"
STOP = "stop_command"
# All that only a box in the WireGuard network gets.
ACTIONS = (RUN, STOP)

LONGEST_COMMAND = 4000  # in bytes, as agreed with the boxes
# A box ends a command that takes longer.
RUN_SECONDS = 30 * 60
# Then there is still time for a box to start again and say what came of it.
ANSWER_SECONDS = RUN_SECONDS + 5 * 60
COMMANDS_DAYS = 30

_LONGEST_OUTPUT = 64 * 1024
# Such as those for colors, or to set the title of a terminal.
_ESCAPES = re.compile(
    r"\x1b(\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(\x07|\x1b\\)|[@-Z\\-_])"
)


def check_command(command: str) -> None:
    """Raise ValueError, worded for the dashboard, for what a box would refuse."""
    if not command.strip():
        raise ValueError("Enter a command.")
    if len(command.encode()) > LONGEST_COMMAND:
        raise ValueError(f"A command can be at most {LONGEST_COMMAND} bytes long.")
    # Nothing that is invisible here, but not for the shell.
    if not all(char.isprintable() or char in "\n\t" for char in command):
        raise ValueError("A command cannot contain control characters.")


def allows_commands(report: dict) -> bool:
    """Boxes from before there were commands do not say."""
    return report.get("machine") == "allow"


def check_results(report: dict) -> list[tuple[int, int | None, str, bool]]:
    """How commands ended: the number of the order, the exit status if there is one, the
    output, and whether some of that is missing. What makes no sense is left out."""
    done = report.get("done")
    good = []
    # A box runs one at a time.
    for entry in done[:20] if isinstance(done, list) else []:
        match entry:
            case {"id": int(number), "output": str(output)} if 0 <= number < 2**53:
                status = entry.get("exit")
                if type(status) is not int or not 0 <= status <= 255:
                    status = None
                shown = clean_output(output)
                cut = entry.get("cut") is True or len(shown) > _LONGEST_OUTPUT
                good.append((number, status, shown[-_LONGEST_OUTPUT:], cut))
    return good


def clean_output(output: str) -> str:
    """On several lines, but without what a terminal would act on and what hides or reorders
    text."""
    # JSON can hold half a character, which no database can.
    text = _ESCAPES.sub("", output.encode(errors="replace").decode())
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    return "".join(
        char if char.isprintable() or char in "\n\t" else "\ufffd" for char in text
    )


class Commands:
    """The part of the database with them. Each belongs to an order, which says how far it
    is. The tables are in database.py."""

    def __init__(self, db: sqlite3.Connection, transaction: Transaction) -> None:
        self._db = db
        self._transaction = transaction

    def add(self, order: int, box: int, now: float, command: str) -> None:
        self._db.execute(
            "INSERT INTO commands (id, box, time, command) VALUES (?, ?, ?, ?)",
            (order, box, now, command),
        )

    def finish(
        self, box: int, results: list[tuple[int, int | None, str, bool]]
    ) -> None:
        """Do so before the orders are finished: each has one result, and that stays."""
        with self._transaction() as db:
            db.executemany(
                "UPDATE commands SET exit = ?, output = ?, cut = ? WHERE id = ? AND box = ? "
                "AND id IN (SELECT id FROM orders WHERE status = 'sent')",
                [
                    (status, output, cut, number, box)
                    for number, status, output, cut in results
                ],
            )

    def latest(self, box: int) -> list[sqlite3.Row]:
        """The last twenty for a box, newest first, without what they printed."""
        return self._db.execute(
            "SELECT commands.id, commands.time, command, exit, "
            "output != '' AS has_output, status, error "
            "FROM commands JOIN orders USING (id) WHERE commands.box = ? "
            "ORDER BY commands.id DESC LIMIT 20",
            (box,),
        ).fetchall()

    def output(self, number: int) -> dict | None:
        """What one printed, or None if it is gone."""
        row = self._db.execute(
            "SELECT output, cut FROM commands WHERE id = ?", (number,)
        ).fetchone()
        return {"output": row["output"], "cut": bool(row["cut"])} if row else None
