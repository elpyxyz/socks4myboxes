"""Checking the password without keeping it. The same as in SOCKS4MyBOX."""

import hashlib
import hmac
import secrets

# About 50 ms and 16 MB per password, so that whoever gets hold of the hash cannot try
# billions of them.
_COST = {"n": 2**14, "r": 8, "p": 1}

SHORTEST_PASSWORD = 12
LONGEST_PASSWORD = 1000


def hash_password(password: str) -> str:
    """Return ``scrypt$n$r$p$salt$hash``, slow to compute and to guess from."""
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, **_COST)
    return "$".join(["scrypt", *map(str, _COST.values()), salt.hex(), digest.hex()])


def matches(password: str, hashed: str) -> bool:
    """Slow, so use a thread."""
    _, n, r, p, salt, expected = hashed.split("$")
    digest = hashlib.scrypt(
        password.encode(errors="replace"),
        salt=bytes.fromhex(salt),
        n=int(n),
        r=int(r),
        p=int(p),
    )
    return hmac.compare_digest(digest, bytes.fromhex(expected))


def check_new_password(password: str) -> None:
    """Raise ValueError, worded for the dashboard, for what the password cannot be."""
    if len(password) < SHORTEST_PASSWORD:
        raise ValueError(
            f"The new password needs at least {SHORTEST_PASSWORD} characters."
        )
    if len(password) > LONGEST_PASSWORD or not password.isprintable():
        raise ValueError(
            f"A password can have at most {LONGEST_PASSWORD} characters, "
            "and no control characters."
        )
