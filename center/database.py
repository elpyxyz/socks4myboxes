"""The file of the database: its tables, how it is changed, and how it gets from one version
to the next."""

import contextlib
import sqlite3
from collections.abc import Iterator

# Each entry brings the database from one version to the next.
VERSIONS = (
    (
        "CREATE TABLE settings (name TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT",
        # AUTOINCREMENT, so that a new box never gets the number of a removed one.
        # Of the join code only the hash is kept. That is still enough to join with until
        # the code is used or runs out, so the file has to stay private.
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
    (
        # Who visited what. The user is "" if there was no login, or an unknown name.
        """CREATE TABLE visits (
        number INTEGER PRIMARY KEY,
        box INTEGER NOT NULL, started INTEGER NOT NULL, id INTEGER NOT NULL,
        user TEXT NOT NULL, kind TEXT NOT NULL, target TEXT NOT NULL,
        client TEXT NOT NULL, detail TEXT NOT NULL,
        sent INTEGER NOT NULL, received INTEGER NOT NULL,
        seconds REAL NOT NULL, time REAL NOT NULL,
        UNIQUE (box, started, id)
    ) STRICT""",
        "CREATE INDEX visits_of_user ON visits (box, user, number)",
        "CREATE INDEX visits_by_time ON visits (time)",
        # Without sites.
        """CREATE TABLE totals (
        box INTEGER NOT NULL, day TEXT NOT NULL, user TEXT NOT NULL,
        opened INTEGER NOT NULL, sent INTEGER NOT NULL, received INTEGER NOT NULL,
        PRIMARY KEY (box, day, user)
    ) STRICT, WITHOUT ROWID""",
        # Where its last report came from, or "" if that cannot be told, and when the
        # certificate that it used runs out.
        "ALTER TABLE boxes ADD COLUMN address TEXT NOT NULL DEFAULT ''",
        "ALTER TABLE boxes ADD COLUMN certificate_ends REAL",
        # Who the box knew and what was open when it reported last.
        "ALTER TABLE boxes ADD COLUMN users TEXT NOT NULL DEFAULT '[]'",
        "ALTER TABLE boxes ADD COLUMN connections TEXT NOT NULL DEFAULT '[]'",
        # The day on which you last deleted details of it.
        "ALTER TABLE boxes ADD COLUMN cleared TEXT NOT NULL DEFAULT ''",
        # When you looked at the visited sites of whom. The user is NULL once deleted.
        """CREATE TABLE looks (
        time REAL NOT NULL, box INTEGER NOT NULL, user TEXT
    ) STRICT""",
    ),
    (
        # What you had boxes change. The user is "" if it was about none, and NULL once
        # deleted. The values are for the box, and gone once it has them.
        """CREATE TABLE orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        time REAL NOT NULL, box INTEGER NOT NULL,
        action TEXT NOT NULL, user TEXT, "values" TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'waiting', error TEXT NOT NULL DEFAULT ''
    ) STRICT""",
        "CREATE INDEX orders_of_box ON orders (box, id)",
    ),
    (
        # See logs.py. The time is that of the first, if the same happened several times.
        """CREATE TABLE logs (
        number INTEGER PRIMARY KEY,
        time REAL NOT NULL, severity TEXT NOT NULL, event TEXT NOT NULL,
        text TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 1
    ) STRICT""",
        "CREATE INDEX logs_of_event ON logs (event, number)",
        # Whether the log says that it stopped reporting.
        "ALTER TABLE boxes ADD COLUMN quiet INTEGER NOT NULL DEFAULT 0",
    ),
    (
        # The latest of the box's own log when it reported last, oldest first.
        "ALTER TABLE boxes ADD COLUMN latest_logs TEXT NOT NULL DEFAULT '[]'",
    ),
    (
        # The key that it made for WireGuard after joining another way, which goes with
        # ``host``, and the time in its last request for that.
        "ALTER TABLE boxes ADD COLUMN moved_key TEXT NOT NULL DEFAULT ''",
        "ALTER TABLE boxes ADD COLUMN moved_time REAL NOT NULL DEFAULT 0",
        "CREATE UNIQUE INDEX box_moved_keys ON boxes (moved_key) WHERE moved_key != ''",
        # Whether it has reported through the tunnel. From then on that is its only way.
        "ALTER TABLE boxes ADD COLUMN only_tunnel INTEGER NOT NULL DEFAULT 0",
    ),
    (
        # What boxes ran as root, and what it printed. The number is that of the order.
        """CREATE TABLE commands (
        id INTEGER PRIMARY KEY, box INTEGER NOT NULL, time REAL NOT NULL,
        command TEXT NOT NULL, exit INTEGER, output TEXT NOT NULL DEFAULT '',
        cut INTEGER NOT NULL DEFAULT 0
    ) STRICT""",
        "CREATE INDEX commands_of_box ON commands (box, id)",
    ),
)


def connect(path: str) -> sqlite3.Connection:
    db = sqlite3.connect(path, isolation_level=None)
    db.row_factory = sqlite3.Row
    # What is deleted is overwritten, and not only marked as free.
    db.execute("PRAGMA secure_delete = ON")
    return db


@contextlib.contextmanager
def transaction(db: sqlite3.Connection) -> Iterator[sqlite3.Connection]:
    """Everything in the block is saved, or nothing is. One inside another is part of that.
    Never await in the block: others would write into it."""
    if db.in_transaction:
        yield db
        return
    with db:  # commits, or rolls back after an error
        db.execute("BEGIN IMMEDIATE")
        yield db


def set_up(db: sqlite3.Connection) -> None:
    """Bring it to the newest version. Do so in a transaction."""
    version = db.execute("PRAGMA user_version").fetchone()[0]
    if version > len(VERSIONS):
        raise ValueError("The database was made by a newer version.")
    for statements in VERSIONS[version:]:
        for statement in statements:
            db.execute(statement)
    db.execute(f"PRAGMA user_version = {len(VERSIONS)}")
