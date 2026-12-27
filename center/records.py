"""What the gate may know and change, and nothing else.

The gate can be open to the internet, so it cannot see the database: that also has your
login and the visited sites. This part can, but has no network. It answers the gate over
a Unix socket, and only the few questions in ``_route``. No answer has the login, the
sites that were visited, or anything about your devices, and nothing here gives an order.
A box that asks for a place in the WireGuard network gets the answer signed, so the gate can
neither ask for one itself nor lead the box to somebody else.

It also asks the authority for the certificates, once it has checked who gets one. The
gate cannot reach the authority itself.

Whoever takes over the gate can still send reports in the name of any box, but get no
certificate for one: that takes its join code or its key, which the gate never sees.
Everything that comes from there is checked here, as if the box itself had sent it.
"""

import asyncio
import logging
import re
import sqlite3
import time
from http import HTTPStatus

from .authority import AuthorityClient
from .boxes import check_move, check_report, hash_secret, proves
from .certificates import check_request, fingerprint
from .commands import check_results
from .details import check_details, clean, count_left_out
from .inside import ask, serve
from .logs import INFO, WARNING
from .network import Network
from .orders import check_done
from .signing import Signer
from .sparing import Sparing
from .store import Store, Taken
from .web import MAX_BODY, HTTPError, number, read_json, refusing, text

log = logging.getLogger(__name__)

# Of a box.
MAX_REPORT = 16 * 1024 * 1024
# At most one refused join code in this time gets into the logs.
REFUSAL_SECONDS = 5


class Records:
    """The side with the database."""

    def __init__(
        self,
        store: Store,
        authority: AuthorityClient,
        wireguard: Network,
        gate_port: int,
    ) -> None:
        self._store = store
        self._authority = authority
        self._wireguard = wireguard
        self._gate_port = gate_port
        self._signer = Signer(authority)
        self._next_refusal = 0.0
        self._sparing = Sparing(log)
        self._server: asyncio.Server | None = None

    async def start(self, path: str) -> None:
        self._server = await serve(path, self._route, MAX_REPORT + MAX_BODY)

    def close(self) -> None:
        self._server.close()

    async def introduce(self) -> None:
        """Wait for the authority. From then on there are join codes, which have its
        fingerprint."""
        while True:
            try:
                authority = await self._authority.pem()
                return self._store.save_fingerprint(fingerprint(authority))
            except HTTPError:  # which is in the log
                pass
            except sqlite3.Error as error:  # such as while the API changes a lot
                log.error("cannot store the fingerprint yet: %s", error)
            await asyncio.sleep(1)

    async def _route(
        self, _method: str, path: str, _headers: dict[str, str], body: bytes
    ) -> tuple[dict, None]:
        """The first line of the body is what the gate says. A report follows as the box
        sent it."""
        if path == "/health":
            return {}, None
        said, _, report = body.partition(b"\n")
        data = read_json(said)
        match path:
            case "/authority":
                return {"authority": await self._authority.pem()}, None
            case "/server":
                request = _request(data)
                return {"certificate": await self._authority.sign_server(request)}, None
            case "/join":
                return await self._join(data), None

        box = number(data, "box")
        try:
            return await self._answer_box(path, box, data, report), None
        except HTTPError as error:
            # The gate asks that before each of the others, which say the same.
            if path != "/box":
                self._record_refused_box(box, error)
            raise

    async def _answer_box(self, path: str, box: int, data: dict, report: bytes) -> dict:
        if not self._store.may_come_in(box, number(data, "certificate")):
            raise HTTPError(HTTPStatus.FORBIDDEN, "This box has been removed.")
        host, only_tunnel = self._store.way_of(box)
        # WireGuard has checked that whoever comes from there has the key of the box.
        in_tunnel = host is not None and (
            text(data, "address") == self._wireguard.address_of(host)
        )
        if only_tunnel and not in_tunnel:
            raise HTTPError(
                HTTPStatus.FORBIDDEN, "This box may connect through WireGuard only."
            )
        match path:
            case "/box":
                return {}
            case "/report":
                self._save_report(box, data, read_json(report))
                if in_tunnel and not only_tunnel:
                    self._close_other_ways(box)
                return {}
            case "/orders":
                orders = self._store.orders.take(box, time.time(), in_tunnel)
                return {"orders": orders}
            case "/wireguard":
                return await self._move_to_tunnel(box, data)
            case "/renew":
                # The gate says which box this is. So the authority checks that the box
                # itself has signed the request, with the key of its last certificate.
                certificate = await self._authority.renew_box(
                    text(data, "signed"),
                    box,
                    number(data, "certificate"),
                    self._store.count_up(box),
                )
                log.info("box %d has a new certificate", box)
                self._record(box, "Certificate renewed", "has a new certificate")
                return {"certificate": certificate}
        raise HTTPError(HTTPStatus.NOT_FOUND, "No such question.")

    async def _move_to_tunnel(self, box: int, data: dict) -> dict:
        """What a box needs to set up its tunnel, signed, or nothing if it was added with
        WireGuard. The API tells the tunnel to let it in."""
        signed, certificate = text(data, "signed"), number(data, "certificate")
        content = await self._authority.read_signed(signed, box, certificate)
        with refusing():
            key, asked = check_move(read_json(content.encode()), time.time())
        if not self._wireguard.server or not self._wireguard.public_key():
            raise HTTPError(
                HTTPStatus.SERVICE_UNAVAILABLE, "The WireGuard network is not ready."
            )
        try:
            with refusing():
                host = self._store.move_to_tunnel(box, key, asked)
        except Taken as error:
            # The box does not get to know whose key it is, or anything about your devices.
            log.warning("no place in the WireGuard network for box %d: %s", box, error)
            raise HTTPError(
                HTTPStatus.CONFLICT, "There is no room, or the key is in use already."
            ) from None
        if host is None:
            return {}
        log.info("box %d has a place in the WireGuard network", box)
        way_in = {
            "action": "wireguard",
            "center_port": self._gate_port,
            **self._wireguard.way_in(host),
        }
        return {"signed": await self._signer.sign(box, way_in)}

    async def _join(self, data: dict) -> dict:
        request = _request(data)
        name = re.fullmatch(r"box-(\d{1,18})", text(data, "box"))
        code_hash = self._store.code_hash(int(name[1])) if name else ""
        said = code_hash, hash_secret(request), time.time()
        box = None
        if code_hash and proves(text(data, "proof"), code_hash, request):
            box = self._store.box_to_join(*said)
        if not box:
            self._record_refusal()
            raise HTTPError(
                HTTPStatus.FORBIDDEN,
                "This code is wrong, used or too old. Get another one.",
            )
        # The code is used up only once there is a certificate.
        certificate = await self._authority.sign_box(request, *box)
        with self._store.transaction():
            if self._store.join(*said) != box:
                raise HTTPError(
                    HTTPStatus.SERVICE_UNAVAILABLE,
                    "Something else came first. Try again.",
                )
            self._record(box[0], "Box joined", "has joined with its code")
        log.info("box %d joined", box[0])
        return {"certificate": certificate}

    def _record_refusal(self) -> None:
        """Not each one of a flood, as anybody on the internet can cause them, and every
        entry has to reach the disk."""
        if time.monotonic() < self._next_refusal:
            return
        self._next_refusal = time.monotonic() + REFUSAL_SECONDS
        log.warning("refused a join code")
        text = "Something tried to join with a code that is wrong, used or too old."
        self._store.logs.record(WARNING, "Join code refused", text, time.time())

    def _record_refused_box(self, box: int, why: HTTPError) -> None:
        """It asks again every few minutes, also long after it was removed. The log of the
        dashboard has only what is up to a box that is still there."""
        said = self._sparing.warning((box, str(why)), "refused box %d: %s", box, why)
        ours = why.status == HTTPStatus.SERVICE_UNAVAILABLE
        if said and not ours and self._store.connection(box):
            text = f"What “{self._store.name_of(box)}” sent was refused: {why}"
            self._store.logs.record(WARNING, "Box refused", text, time.time())

    def _record(self, box: int, event: str, what: str) -> None:
        text = f"“{self._store.name_of(box)}” {what}."
        self._store.logs.record(INFO, event, text, time.time())

    def _save_report(self, box: int, data: dict, sent: dict) -> None:
        address, ends = clean(text(data, "address")), number(data, "certificate_ends")
        with refusing():
            report = check_report(sent)
        details = check_details(sent)
        if details and (left_out := count_left_out(sent, details)):
            self._sparing.warning(
                ("left out", box),
                "left out %d entries in a report of box %d: wrong, too old or too many",
                left_out,
                box,
            )
        done, results = check_done(sent), check_results(sent)
        with self._store.transaction():
            self._store.save_report(box, time.time(), report, details)
            self._store.save_connection(box, address, ends)
            if self._store.has_second_factor():
                self._store.commands.finish(box, results)
            self._store.orders.finish(box, done, time.time())

    def _close_other_ways(self, box: int) -> None:
        """Its first report came through the tunnel, so that works. Not any earlier, or a
        box whose tunnel does not work would be shut out."""
        with self._store.transaction():
            self._store.allow_only_tunnel(box)
            self._record(
                box, "Only WireGuard", "reports through WireGuard, its only way now"
            )


def _request(data: dict) -> str:
    with refusing():
        return check_request(text(data, "request"))


class RecordsClient:
    """The gate's side. Everything here can raise HTTPError, worded for the box.

    ``box`` and ``certificate`` are the numbers that the box's certificate has, and
    ``address`` is where the box comes from, or "" if that cannot be told.
    """

    def __init__(self, path: str) -> None:
        self._path = path

    async def authority(self) -> str:
        """The certificate of the authority, which is public."""
        return (await self.ask("authority"))["authority"]

    async def certify_server(self, request: str) -> str:
        return (await self.ask("server", request=request))["certificate"]

    async def join(self, box: str, request: str, proof: str) -> str:
        """Return the first certificate of the box, which has proved to have its code."""
        answer = await self.ask("join", box=box, request=request, proof=proof)
        return answer["certificate"]

    async def renew(self, box: int, certificate: int, address: str, signed: str) -> str:
        """``signed`` is a request that the box has signed with its old key."""
        answer = await self.ask(
            "renew", box=box, certificate=certificate, address=address, signed=signed
        )
        return answer["certificate"]

    async def move_to_tunnel(
        self, box: int, certificate: int, address: str, signed: str
    ) -> dict:
        """``signed`` is the box's WireGuard key and the time, signed as for ``renew``."""
        return await self.ask(
            "wireguard",
            box=box,
            certificate=certificate,
            address=address,
            signed=signed,
        )

    async def knows(self, box: int, certificate: int, address: str) -> bool:
        """Whether it may come in, and from there."""
        try:
            await self.ask("box", box=box, certificate=certificate, address=address)
        except HTTPError as error:
            if error.status == HTTPStatus.FORBIDDEN:
                return False
            raise
        return True

    async def save_report(
        self, box: int, certificate: int, address: str, ends: int, report: bytes
    ) -> None:
        """``ends`` is when the certificate runs out, and ``report`` is still JSON."""
        await self.ask(
            "report",
            report,
            box=box,
            certificate=certificate,
            address=address,
            certificate_ends=ends,
        )

    async def take_orders(self, box: int, certificate: int, address: str) -> list[dict]:
        answer = await self.ask(
            "orders", box=box, certificate=certificate, address=address
        )
        return answer["orders"]

    async def ask(self, what: str, report: bytes = b"", **said: str | int) -> dict:
        return await ask(self._path, "records", what, report, **said)
