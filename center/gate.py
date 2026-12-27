"""What boxes connect to: they join here, report, and get new certificates.

It is the only part of the control center that can be open to the internet. The website
and its login are not here, and neither are the database and the key that signs
certificates: see records.py. The box's side, and the rules for this one, are in
docs/control-center.md of the socks4mybox repository.
"""

import asyncio
import collections
import contextlib
import functools
import logging
import socket
import ssl
import time
from http import HTTPStatus

from .certificates import OpensslError, box_of, end_of, server_tls
from .network import seen_address
from .records import MAX_REPORT, RecordsClient
from .sparing import Sparing
from .throttle import network
from .web import HTTPError, Route, answer_one, json_object, text

log = logging.getLogger(__name__)

# At once, for everybody together. The memory in compose.yaml is enough for them and
# for the largest report.
PLACES = 200
# Of those, for strangers from one address. Boxes do not count once they have shown their
# certificate, so many can share an address.
MOST_STRANGERS = 20
# Of those, for one box, or one that was taken over could keep out all others. It needs one,
# and another when it starts again before the last one has ended.
MOST_OF_ONE_BOX = 3
HANDSHAKE_TIMEOUT = 10
SHUTDOWN_TIMEOUT = 5
# For a request without the certificate of a box, which is small.
STRANGER_TIMEOUT = 10
# A box that asks for orders waits this long for one, so that it gets them at once. Not all
# places are for those who wait: the other boxes get their answer right away.
WAIT_SECONDS = 25
MOST_WAITING = PLACES // 2
LOOK_SECONDS = 0.5
# For the last request of the same box to end, such as when it starts again.
BUSY_SECONDS = 2
NEW_CERTIFICATE_SECONDS = 24 * 60 * 60
# How often it looks whether that is over. If there is no new one then, the old one is still
# good for a day.
CHECK_SECONDS = 60


class Gate:
    def __init__(self, records: RecordsClient) -> None:
        self._records = records
        self._authority = ""
        self._tls: ssl.SSLContext | None = None
        self._renew_at = 0.0
        # Every connection takes memory, also before it has said who it is.
        self._places = asyncio.Semaphore(PLACES)
        # The boxes that are being answered, and by whom. Those that only wait for orders are
        # not, so that they can report meanwhile. And how many connections each one has.
        self._busy: dict[int, asyncio.Task] = {}
        self._held: collections.Counter[int] = collections.Counter()
        self._waiting = 0
        # Who answers the last question of a box for orders.
        self._asked: dict[int, asyncio.Task] = {}
        self._open: set[asyncio.Task] = set()
        # Those of them that are not from a box, as far as we know, and their address.
        self._strangers: dict[asyncio.Task, str] = {}
        self._accepting: asyncio.Task | None = None
        self._sparing = Sparing(log)

    async def run(self, host: str, port: int) -> None:
        """Answer until cancelled, with a new certificate every day."""
        while not await self._renewed():
            await asyncio.sleep(1)  # Docker may start the others later
        self.start(host, port)
        log.info("boxes can join")
        while True:
            # Not all at once, as a machine that sleeps does not count that time.
            await asyncio.sleep(CHECK_SECONDS)
            if time.time() >= self._renew_at:
                await self._renewed()

    async def _renewed(self) -> bool:
        """Whether there is a new certificate. If not, the old one stays."""
        try:
            await self.renew()
        except (HTTPError, OpensslError, OSError, ValueError) as error:
            log.error("no new certificate for the gate: %s", error)
            return False
        log.info("new certificate for the gate")
        return True

    async def renew(self) -> None:
        """Get a certificate, which ``start`` needs. It is for connections from now on."""
        authority = await self._records.authority()
        tls = await server_tls(authority, self._records.certify_server)
        self._authority, self._tls = authority, tls
        self._renew_at = time.time() + NEW_CERTIFICATE_SECONDS

    def start(self, host: str, port: int) -> int:
        """Return the port, which is of use if ``port`` is 0."""
        listening = socket.create_server((host, port), backlog=PLACES)
        listening.setblocking(False)
        self._accepting = asyncio.create_task(self._accept(listening))
        return listening.getsockname()[1]

    def close(self) -> None:
        """Take no more. Those that are open get their answer."""
        self._accepting.cancel()

    async def _accept(self, listening: socket.socket) -> None:
        """asyncio's own servers take any number at once. Here the others wait."""
        with listening:
            while True:
                await self._places.acquire()
                try:
                    accepted, peer = await asyncio.get_running_loop().sock_accept(
                        listening
                    )
                except OSError as error:
                    self._places.release()
                    log.error("cannot take a connection: %s", error)
                    await asyncio.sleep(1)
                    continue
                except asyncio.CancelledError:
                    self._places.release()
                    raise
                # "" is for many, such as all who come through an SSH login.
                address = network(seen_address(peer[0]))
                if address and self._strangers_from(address) >= MOST_STRANGERS:
                    self._sparing.warning(
                        "strangers", "too many connections at once from %s", address
                    )
                    accepted.close()
                    self._places.release()
                    await asyncio.sleep(
                        0
                    )  # or many of them keep everybody else waiting
                    continue
                answering = asyncio.create_task(self._answer(accepted, address))
                self._strangers[answering] = address
                self._open.add(answering)  # or Python may drop it halfway
                answering.add_done_callback(self._open.discard)
                answering.add_done_callback(lambda _: self._places.release())
                answering.add_done_callback(
                    lambda done: self._strangers.pop(done, None)
                )

    def _strangers_from(self, address: str) -> int:
        return list(self._strangers.values()).count(address)

    async def _answer(self, accepted: socket.socket, address: str) -> None:
        loop = asyncio.get_running_loop()
        reader = asyncio.StreamReader()
        protocol = asyncio.StreamReaderProtocol(reader)
        # Those who hang up end here.
        with contextlib.suppress(OSError):
            try:
                transport, _ = await loop.connect_accepted_socket(
                    lambda: protocol,
                    accepted,
                    ssl=self._tls,
                    ssl_handshake_timeout=HANDSHAKE_TIMEOUT,
                    ssl_shutdown_timeout=SHUTDOWN_TIMEOUT,
                )
            except ssl.SSLError as error:
                self._say_why(error, address)
                return
            writer = asyncio.StreamWriter(transport, protocol, reader, loop)
            await self._serve(reader, writer)
            await writer.wait_closed()

    def _say_why(self, error: ssl.SSLError, address: str) -> None:
        """Why there is no connection: a box cannot tell, as it is only hung up on."""
        if isinstance(error, ssl.SSLCertVerificationError):
            what, why = "a certificate", error.verify_message
        else:
            what, why = "a connection", error.reason
        whence = address or "an unknown address"
        self._sparing.warning((what, why), "refused %s from %s: %s", what, whence, why)

    async def _serve(
        self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter
    ) -> None:
        certificate = writer.get_extra_info("peercert")
        box = box_of(certificate)
        peer, *_ = writer.get_extra_info("peername")
        # The numbers of the box and of its certificate, and where it comes from.
        certified = (*box, seen_address(peer)) if box else None
        ends = end_of(certificate) if box else 0
        route = functools.partial(self._route, certified, ends, reader)
        # A certificate outlives the removal of its box, so it is not enough.
        known = False
        if box:
            try:
                known = await self._records.knows(*certified)
            except HTTPError:
                known = True  # maybe, but ``route`` asks them again and says so
        if not known:
            await answer_one(reader, writer, route, seconds=STRANGER_TIMEOUT)
            return
        self._strangers.pop(asyncio.current_task(), None)
        if self._held[box[0]] >= MOST_OF_ONE_BOX:
            self._sparing.warning(
                ("connections", box[0]), "box %d has too many connections", box[0]
            )
            writer.transport.abort()  # without waiting for it to say goodbye
            return
        self._held[box[0]] += 1
        try:
            await self._serve_box(box[0], reader, writer, route)
        finally:
            self._held[box[0]] -= 1

    async def _serve_box(
        self,
        box: int,
        reader: asyncio.StreamReader,
        writer: asyncio.StreamWriter,
        route: Route,
    ) -> None:
        if await self._is_busy(box):
            self._sparing.warning(("busy", box), "box %d asks twice at once", box)
            await answer_one(reader, writer, _busy, seconds=STRANGER_TIMEOUT)
            return
        self._busy[box] = asyncio.current_task()
        try:
            await answer_one(reader, writer, route, max_body=MAX_REPORT)
        finally:
            _give_up(self._busy, box)

    async def _is_busy(self, box: int) -> bool:
        until = time.monotonic() + BUSY_SECONDS
        while box in self._busy and time.monotonic() < until:
            await asyncio.sleep(0.1)
        return box in self._busy

    async def _route(
        self,
        certified: tuple[int, int, str] | None,
        certificate_ends: int,
        reader: asyncio.StreamReader,
        method: str,
        path: str,
        headers: dict[str, str],
        body: bytes,
    ) -> tuple[dict | str, None]:
        if (method, path) == ("GET", "/v1/ca"):
            return self._authority, None
        if (method, path) == ("POST", "/v1/join"):
            data = json_object(headers, body)
            if "proof" not in data:
                raise self._too_old("a box")
            said = (text(data, name) for name in ("box", "request", "proof"))
            return {"certificate": await self._records.join(*said)}, None

        if not certified:
            raise HTTPError(HTTPStatus.UNAUTHORIZED, "Join first.")
        # The records refuse each of these if the box has been removed, or if it has moved
        # to WireGuard and this did not come through its tunnel.
        match method, path:
            case "POST", "/v1/report":
                await self._records.save_report(*certified, certificate_ends, body)
                return {}, None
            case "POST", "/v1/orders":
                return {"orders": await self._orders(certified, reader)}, None
            case "POST", "/v1/renew":
                data = json_object(headers, body)
                if "signed" not in data:
                    raise self._too_old(f"box {certified[0]}")
                renewed = await self._records.renew(*certified, text(data, "signed"))
                return {"certificate": renewed}, None
            case "POST", "/v1/wireguard":
                signed = text(json_object(headers, body), "signed")
                return await self._records.move_to_tunnel(*certified, signed), None
        raise HTTPError(HTTPStatus.NOT_FOUND, "No such endpoint.")

    def _too_old(self, who: str) -> HTTPError:
        """For a box that would have us trust the gate."""
        self._sparing.warning(
            ("too old", who),
            "%s needs an update before it can join or renew its certificate",
            who,
        )
        return HTTPError(HTTPStatus.BAD_REQUEST, "Update SOCKS4MyBOX on the box first.")

    async def _orders(
        self, certified: tuple[int, int, str], reader: asyncio.StreamReader
    ) -> list[dict]:
        """Wait for some. They are not taken if the box has hung up or asked again meanwhile.

        If it does so just as they are taken, they are lost: better never than twice.
        """
        box, *_ = certified
        _give_up(self._busy, box)
        self._asked[box] = asyncio.current_task()
        until = time.monotonic() + WAIT_SECONDS
        if self._waiting >= MOST_WAITING:
            until = 0
        self._waiting += 1
        try:
            while (
                not reader.at_eof() and self._asked.get(box) is asyncio.current_task()
            ):
                orders = await self._records.take_orders(*certified)
                if orders or time.monotonic() > until:
                    return orders
                await asyncio.sleep(LOOK_SECONDS)
            return []
        finally:
            self._waiting -= 1
            _give_up(self._asked, box)


def _give_up(places: dict[int, asyncio.Task], box: int) -> None:
    """The place of this box, unless another request has it by now."""
    if places.get(box) is asyncio.current_task():
        del places[box]


async def _busy(*_request) -> tuple[dict, None]:
    raise HTTPError(HTTPStatus.TOO_MANY_REQUESTS, "One request at a time.")
