"""What can be said about a box when it is added, and the code it joins with."""

import base64
import binascii
import hashlib
import secrets

WAYS = ("wireguard", "ssh", "tunnel")
LONGEST_NAME = 40
CODE_SECONDS = 15 * 60

# Without 0, 1, 8 and 9, which look like letters.
_CODE_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
_CODE_GROUPS = 5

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
            f"A name can have at most {LONGEST_NAME} characters, "
            "and no control characters."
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
        case "tunnel":
            return ""  # the tunnel is the owner's, and so is its key
        case _:
            raise ValueError("A box connects over WireGuard, SSH or your own tunnel.")


def _decoded(text: str) -> bytes:
    try:
        return base64.b64decode(text, validate=True)
    except (binascii.Error, ValueError):
        return b""


def new_code() -> str:
    """100 random bits, in groups that are easy to compare."""
    groups = (
        "".join(secrets.choice(_CODE_LETTERS) for _ in range(4))
        for _ in range(_CODE_GROUPS)
    )
    return "-".join(groups)


def hash_code(code: str) -> str:
    """Fast is enough: nobody can try 2**100 codes."""
    return hashlib.sha256(code.encode()).hexdigest()
