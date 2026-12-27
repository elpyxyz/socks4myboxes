"""The certificate authority: it says which box is which, and that this is the server.

It does nothing else, and is a part of its own because of its key. Whoever has that can
let any box in, and pose as the control center. So only this part can see it, and it has
no network. It signs what the records ask for over a Unix socket. What the gate gets that
way is a certificate for the server, with the names in the settings, and for few days. The
API asks for certificates too, to sign orders with.

Each kind is for one purpose. So a box cannot pose as the server, and neither a box nor
the gate can sign orders.
"""

import asyncio
import ipaddress
import logging
import os
import re
import secrets
import tempfile
from http import HTTPStatus
from pathlib import Path

from .certificates import NEW_KEY, OpensslError, check_request, openssl, signed_by
from .inside import ask, serve
from .web import HTTPError, number, read_json, refusing, text

log = logging.getLogger(__name__)

BOX_DAYS = 30
# The gate gets itself a new one every day. If somebody copies it from there, together with
# its key, it is soon of no use.
SERVER_DAYS = 2
# The API gets one for each order.
ORDERS_DAYS = 1
# Every box has to join again if the authority changes, so it stays for long.
AUTHORITY_DAYS = 20 * 365


class Authority:
    def __init__(self, folder: str, addresses: list[str]) -> None:
        """Use the authority in this folder, or make one if there is none yet.

        ``addresses`` are where boxes find the server.
        """
        self._names = ",".join(f"{_kind(address)}:{address}" for address in addresses)
        self._key = Path(folder) / "ca.key"
        self._certificate = Path(folder) / "ca.pem"
        if not self._certificate.exists():
            self._make()
        self.pem = self._certificate.read_text()
        # One at a time, so that a box asking all the time cannot take up the machine.
        self._signing = asyncio.Lock()
        self._server: asyncio.Server | None = None

    def _make(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            config = Path(folder) / "openssl.cnf"
            config.write_text(
                "[req]\nprompt=no\ndistinguished_name=name\nx509_extensions=ca\n"
                "[name]\nCN=SOCKS4MyBOX control center\n"
                "[ca]\nbasicConstraints=critical,CA:TRUE,pathlen:0\n"
                "keyUsage=critical,keyCertSign\nsubjectKeyIdentifier=hash\n"
            )
            made = openssl(
                *("req", "-new", "-x509", "-config", str(config), *NEW_KEY),
                *("-days", str(AUTHORITY_DAYS), "-keyout", str(self._key)),
            )
        self._key.chmod(0o600)
        # Last and at once, as from then on this is the authority.
        new = self._certificate.with_suffix(".new")
        new.write_text(made)
        os.replace(new, self._certificate)

    async def start(self, path: str) -> None:
        self._server = await serve(path, self._route)

    def close(self) -> None:
        self._server.close()

    async def _route(
        self, _method: str, path: str, _headers: dict[str, str], body: bytes
    ) -> tuple[dict, None]:
        if path == "/health":
            return {}, None
        if path == "/authority":
            return {"authority": self.pem}, None
        data = read_json(body)
        if path not in ("/renew", "/signed"):
            with refusing():
                request = check_request(text(data, "request"))
        match path:
            case "/renew":
                numbers = (number(data, name) for name in ("box", "old", "number"))
                asked = self.renew_box, text(data, "signed"), *numbers
            case "/signed":
                numbers = (number(data, name) for name in ("box", "certificate"))
                asked = self.read_signed, text(data, "signed"), *numbers
            case "/box":
                box, count = number(data, "box"), number(data, "number")
                asked = self.sign_box, request, box, count
            case "/server":
                asked = self.sign_server, request
            case "/orders":
                asked = self.sign_orders, request
            case _:
                raise HTTPError(HTTPStatus.NOT_FOUND, "No such question.")
        try:
            async with self._signing:
                answer = await asyncio.to_thread(*asked)
        except OpensslError as error:
            log.warning("refused %s: %s", path, error)
            raise HTTPError(
                HTTPStatus.BAD_REQUEST,
                "That certificate request or signature does not work.",
            ) from None
        return {"said" if path == "/signed" else "certificate": answer}, None

    def sign_box(self, request: str, box: int, number: int) -> str:
        """Certify the key in ``request`` as this box's. Slow, so use a thread.

        Whatever else the request says is ignored, such as a name. ``number`` counts the
        certificates of this box.
        """
        return self._sign(request, f"box-{box}-{number}", "clientAuth", BOX_DAYS)

    def renew_box(self, signed: str, box: int, old: int, number: int) -> str:
        """Certify a new key for a box, if the box has signed the request for it.

        That takes the key of its certificate number ``old``.
        """
        request = self.read_signed(signed, box, old)
        try:
            check_request(request)
        except ValueError as error:
            raise OpensslError(str(error)) from None
        return self.sign_box(request, box, number)

    def read_signed(self, signed: str, box: int, certificate: int) -> str:
        """What the box says in this message, if it has signed it with the key of this
        certificate."""
        try:
            name, said = signed_by(signed, self._certificate, "sslclient")
        except ValueError as error:  # such as not even text
            raise OpensslError(str(error)) from None
        if name != f"box-{box}-{certificate}":
            raise OpensslError(f"signed by {name}, and not by box-{box}-{certificate}")
        return said

    def sign_server(self, request: str) -> str:
        names = f"subjectAltName={self._names}"
        return self._sign(request, "server", "serverAuth", SERVER_DAYS, names)

    def sign_orders(self, request: str) -> str:
        # openssl accepts no others when it checks a signed message.
        return self._sign(request, "orders", "emailProtection", ORDERS_DAYS)

    def _sign(
        self, request: str, name: str, usage: str, days: int, more: str = ""
    ) -> str:
        with tempfile.TemporaryDirectory() as folder:
            extensions = Path(folder) / "extensions"
            extensions.write_text(
                "basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\n"
                f"extendedKeyUsage={usage}\nsubjectKeyIdentifier=hash\n"
                f"authorityKeyIdentifier=keyid\n{more}\n"
            )
            asked = Path(folder) / "request.pem"
            asked.write_text(request)
            return openssl(
                *("x509", "-req", "-in", str(asked), "-sha256", "-days", str(days)),
                *("-CA", str(self._certificate), "-CAkey", str(self._key)),
                *("-set_serial", f"0x{secrets.token_hex(16)}", "-subj", f"/CN={name}"),
                *("-extfile", str(extensions)),
            )


class AuthorityClient:
    """The side of the records and the API. Everything here can raise HTTPError."""

    def __init__(self, path: str) -> None:
        self._path = path

    async def pem(self) -> str:
        """The authority's own certificate, which is public."""
        return (await self._ask("authority"))["authority"]

    async def sign_box(self, request: str, box: int, number: int) -> str:
        answer = await self._ask("box", request=request, box=box, number=number)
        return answer["certificate"]

    async def renew_box(self, signed: str, box: int, old: int, number: int) -> str:
        said = {"signed": signed, "box": box, "old": old, "number": number}
        return (await self._ask("renew", **said))["certificate"]

    async def read_signed(self, signed: str, box: int, certificate: int) -> str:
        """What this box has signed, or HTTPError if somebody else has."""
        said = {"signed": signed, "box": box, "certificate": certificate}
        return (await self._ask("signed", **said))["said"]

    async def sign_server(self, request: str) -> str:
        return (await self._ask("server", request=request))["certificate"]

    async def sign_orders(self, request: str) -> str:
        return (await self._ask("orders", request=request))["certificate"]

    async def _ask(self, what: str, **said: str | int) -> dict:
        return await ask(self._path, "authority", what, **said)


def _kind(address: str) -> str:
    try:
        ipaddress.ip_address(address)
        return "IP"
    except ValueError:
        # It goes into openssl's settings, so nothing but a name gets through.
        if not re.fullmatch(r"[A-Za-z0-9.-]{1,253}", address):
            raise ValueError(
                f"“{address}” is neither a domain nor an IP address."
            ) from None
        return "DNS"
