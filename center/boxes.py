"""What can be said about a box, the code it joins with, and what it can report."""

import base64
import hashlib
import hmac
import secrets

from .commands import allows_commands
from .details import check_count, clean, has_details
from .orders import allows_orders

LONGEST_NAME = 40
CODE_SECONDS = 15 * 60
# How far the clock of a box may be off when it asks for its tunnel. As for orders.
CLOCK_SECONDS = 5 * 60

# An Ed25519 public key as SSH writes it: the length and name of its kind, then the
# length of the key and the key.
_ED25519_START = b"\x00\x00\x00\x0bssh-ed25519\x00\x00\x00\x20"


def check_name(name: str) -> str:
    """Return the name without spaces around it, or raise ValueError."""
    name = name.strip()
    if not name:
        raise ValueError("Give the box a name.")
    if len(name) > LONGEST_NAME or not name.isprintable():
        raise ValueError(
            f"A name can have at most {LONGEST_NAME} characters, and no control characters."
        )
    return name


def check_key(way: str, key: str) -> str:
    """Return the public key in the one form it is stored in, or raise ValueError.

    It ends up in the settings of WireGuard and SSH later, so nothing but a key gets
    through, not even the comment that SSH keys can have.
    """
    key = key.strip()
    match way:
        case "wireguard":
            if len(raw := _decoded(key)) != 32:
                raise ValueError(
                    "That is not a WireGuard public key. It has 44 characters and "
                    "ends with “=”."
                )
            return base64.b64encode(raw).decode()
        case "ssh":
            kind, _, rest = key.partition(" ")
            raw = _decoded(rest.split()[0]) if rest.split() else b""
            if (
                kind != "ssh-ed25519"
                or not raw.startswith(_ED25519_START)
                or len(raw) != len(_ED25519_START) + 32
            ):
                raise ValueError(
                    "That is not an Ed25519 public key. Paste the line from the .pub "
                    "file, which starts with “ssh-ed25519”."
                )
            return f"ssh-ed25519 {base64.b64encode(raw).decode()}"
        case "https" | "tunnel":
            return ""  # nothing around it, or the owner's own tunnel
        case _:
            raise ValueError(
                "A box connects over HTTPS, WireGuard, SSH or your own tunnel."
            )


def fingerprint_of(ssh_key: str) -> str:
    """As ``ssh-keygen -lf`` shows it."""
    digest = hashlib.sha256(_decoded(ssh_key.split()[1])).digest()
    return f"SHA256:{base64.b64encode(digest).decode().rstrip('=')}"


def _decoded(text: str) -> bytes:
    try:
        return base64.b64decode(text, validate=True)
    except ValueError:
        return b""


def new_secret() -> str:
    """256 random bits."""
    return secrets.token_urlsafe(32)


def secret_for(box: int) -> str:
    """For a join code. It says which box it is for, so that nobody in between can make the
    box believe that it is another one."""
    return f"box-{box}-{new_secret()}"


def join_code(fingerprint: str, secret: str) -> str:
    """In the form that the box expects. See ``JoinCode`` in socks4mybox/identity.py.

    It began with "s4mb1" until boxes proved that they have it. Older ones would send the
    secret, so they must not take it.
    """
    return f"s4mb2-{fingerprint}-{secret}"


def hash_secret(secret: str) -> str:
    """Fast is enough: nobody can try 2**256 secrets."""
    return hashlib.sha256(secret.encode()).hexdigest()


def proves(proof: str, code_hash: str, request: str) -> bool:
    """Whether somebody with the join code asks for this certificate.

    The code itself is never sent, so nobody in between can use it for a key of their own.
    See ``JoinCode`` in socks4mybox/identity.py.
    """
    right = hmac.new(code_hash.encode(), request.encode(), hashlib.sha256).hexdigest()
    return hmac.compare_digest(right.encode(), proof.encode())


def check_move(said: dict, now: float) -> tuple[str, float]:
    """Return the WireGuard key with which a box asks for its place in the network, and when
    it did, or raise ValueError."""
    key, asked = said.get("wireguard_key"), said.get("time")
    if not isinstance(key, str):
        raise ValueError("“wireguard_key” must be text.")
    # Or a box whose clock was ahead once could not ask again until then.
    if type(asked) not in (int, float) or not (
        now - CLOCK_SECONDS <= asked <= now + CLOCK_SECONDS
    ):
        raise ValueError(
            "The clocks of the box and of the control center are more than 5 minutes apart."
        )
    return check_key("wireguard", key), asked


# What we keep of a report. A new entry here also goes into ``Report`` in src/types.ts.
_REPORT = {
    "version": str,
    "started": int,
    "open": int,
    "opened": int,
    "sent": int,
    "received": int,
    "users": int,
    "needs_login": bool,
    "local": bool,
    "detailed": bool,
    "allows_orders": bool,
    "allows_commands": bool,
}
LONGEST_REPORTED_TEXT = 100


def check_report(data: dict) -> dict:
    """Return the totals in a report, or raise ValueError.

    A box that was taken over can send anything, so this is what it claims. Newer boxes
    also say who connects to what, unless they are set to send only totals. That is only
    counted here. See details.py for the rest.
    """
    data = data | {
        "detailed": has_details(data),
        "allows_orders": allows_orders(data),
        "allows_commands": allows_commands(data),
    }
    if "user_count" in data:
        data = data | {"users": data["user_count"]}
    elif isinstance(data.get("users"), list):
        data = data | {"users": len(data["users"])}
    if isinstance(data.get("connections"), list):
        data = data | {"open": len(data["connections"])}
    report = {}
    for name, kind in _REPORT.items():
        value = data.get(name)
        # A bool is an int in Python, but not here.
        right = type(value) is kind
        if right and kind is int:
            right = 0 <= value < 2**53  # what the browser can count to
        if right and kind is str:
            right = value.isprintable() and len(value) <= LONGEST_REPORTED_TEXT
        if not right:
            raise ValueError(f"“{name}” is missing or wrong.")
        report[name] = value
    return report | {"system": _check_system(data.get("system"))}


# What a box can say about the machine it runs on. As ``System`` in src/types.ts. The
# ``machine`` in a report is something else: whether it runs commands from here.
_SYSTEM = {
    "os": clean,  # such as "Debian GNU/Linux 13 (trixie)"
    "os_id": clean,  # such as "debian"
    "os_like": clean,  # what it is based on, for systems that few know
    "arch": clean,
    "booted": check_count,
}


def _check_system(said: object) -> dict | None:
    """What is right in it, or None if nothing is.

    Older boxes do not send it, and it is only shown. So what is wrong is left out, and
    the rest of the report still counts.
    """
    system = {}
    for name, check in _SYSTEM.items():
        try:
            system[name] = check(said[name]) or None
        except (ValueError, TypeError, KeyError):
            system[name] = None
    return system if any(system.values()) else None
