"""Codes from an app on your phone, asked for besides the password (TOTP, RFC 6238).

The app and the control center share a secret. Both work out a code of 6 digits from it
and the time, so nothing is sent to the phone.
"""

import base64
import hashlib
import hmac
import secrets

STEP = 30  # seconds for which a code is good
NAME = "SOCKS4MyBOXES"


def new_secret() -> str:
    """160 random bits, as apps take them."""
    return base64.b32encode(secrets.token_bytes(20)).decode()


def link(secret: str) -> str:
    """What the QR code says. Apps know these links."""
    return f"otpauth://totp/{NAME}?secret={secret}&issuer={NAME}"


def code_at(secret: str, step: int) -> str:
    digest = hmac.digest(base64.b32decode(secret), step.to_bytes(8), hashlib.sha1)
    start = digest[-1] & 15
    number = int.from_bytes(digest[start : start + 4]) & 0x7FFFFFFF
    return f"{number % 1_000_000:06}"


def find(secret: str, code: str, now: float, used: int) -> int | None:
    """Return the step that the code is from, or None if it is wrong.

    One step to either side is fine, for clocks that differ. A code up to the step
    ``used`` is not, so nobody can use one again that they saw you type.
    """
    code = "".join(code.split())
    current = int(now) // STEP
    for step in range(current - 1, current + 2):
        right = code_at(secret, step)
        if step > used and hmac.compare_digest(right.encode(), code.encode()):
            return step
    return None
