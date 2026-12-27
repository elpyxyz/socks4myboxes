"""Signed orders, so that a box can tell that an order is from you. What a box needs for its
WireGuard tunnel is signed in the same way, by the records.

Orders reach a box through the gate, which can be open to the internet. Whoever takes it
over could make some up. So the API signs each one, and the authority certifies the key,
which only the API and the records can ask it for. Boxes have had the authority's own
certificate since they joined. See ``open_order`` in socks4mybox/identity.py.
"""

import asyncio
import json
import logging
import tempfile
import time
from http import HTTPStatus
from pathlib import Path

from .authority import AuthorityClient
from .certificates import OpensslError, new_key, openssl
from .web import HTTPError

log = logging.getLogger(__name__)


class Signer:
    def __init__(self, authority: AuthorityClient) -> None:
        self._authority = authority
        self._last = 0.0

    async def sign(self, box: int, order: dict) -> str:
        """Return what the box can check, or raise HTTPError.

        Await one before you ask for the next: a box takes only orders that are newer
        than the last one, so that nobody can send it the same one again.
        """
        now = time.time()
        if self._last > now + 5:
            # The clock was wrong then. Boxes would refuse what is from the future.
            self._last = 0.0
        self._last = max(now, self._last + 0.001)
        signed = {"box": f"box-{box}", "time": self._last} | order
        try:
            return await self._sign(json.dumps(signed))
        except (OpensslError, OSError) as error:
            log.error("cannot sign an order: %s", error)
            raise HTTPError(
                HTTPStatus.INTERNAL_SERVER_ERROR,
                "The order could not be signed. See the log of the server.",
            ) from None

    async def _sign(self, order: str) -> str:
        with tempfile.TemporaryDirectory() as folder:
            # For this one order only, so there is no key to steal.
            key, certificate = Path(folder) / "order.key", Path(folder) / "order.pem"
            request = await asyncio.to_thread(new_key, key)
            certificate.write_text(await self._authority.sign_orders(request))
            return await asyncio.to_thread(
                openssl,
                *("cms", "-sign", "-binary", "-nodetach", "-md", "sha256"),
                *("-nosmimecap", "-signer", str(certificate), "-inkey", str(key)),
                *("-outform", "PEM"),
                given=order,
            )
