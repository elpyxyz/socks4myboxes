"""What boxes connect to: they join here, report, and get new certificates.

It is the only part of the control center that can be open to the internet. The website
and its login are not here. The box's side, and the rules for this one, are in
docs/control-center.md of the socks4mybox repository.
"""

import asyncio
import contextlib
import functools
import logging
import re
import socket
import ssl
import time
from http import HTTPStatus

from .authority import Authority, AuthorityError, box_of, end_of
from .boxes import check_report, hash_secret
from .details import check_details
from .network import seen_address
from .orders import check_done
from .store import Store
from .web import HTTPError, answer_one, json_object, refusing, text

log = logging.getLogger(__name__)

# At once, for everybody together. The memory in compose.center.yaml is enough for them and
# for the largest report.
PLACES = 200
HANDSHAKE_TIMEOUT = 10
SHUTDOWN_TIMEOUT = 5
# For a request without the certificate of a box, which is small.
STRANGER_TIMEOUT = 10
# Of a report. Strangers cannot send as much.
MAX_REPORT = 16 * 1024 * 1024
# A box that asks for orders waits this long for one, so that it gets them at once. Not all
# places are for those who wait: the other boxes get their answer right away.
WAIT_SECONDS = 25
MOST_WAITING = PLACES // 2
LOOK_SECONDS = 0.5
# For the last request of the same box to end, such as when it starts again.
BUSY_SECONDS = 2
NEW_CERTIFICATE_SECONDS = 24 * 60 * 60

_REQUEST = re.compile(
    r"-----BEGIN CERTIFICATE REQUEST-----\n[A-Za-z0-9+/=\n]+"
    r"-----END CERTIFICATE REQUEST-----\n?"
)


class Gate:
    def __init__(
        self, store: Store, authority: Authority, addresses: list[str]
    ) -> None:
        self._store = store
        self._authority = authority
        self._addresses = addresses
        # One at a time, so that a box asking all the time cannot take up the machine.
        self._signing = asyncio.Lock()
        # Every connection takes memory, also before it has said who it is.
        self._places = asyncio.Semaphore(PLACES)
        # The boxes that are being answered.
        self._busy: set[int] = set()
        self._waiting = 0
        self._open: set[asyncio.Task] = set()
        self._accepting: asyncio.Task | None = None

    async def run(self, host: str, port: int) -> None:
        """Answer until cancelled, with a new certificate every day."""
        while True:
            await self.start(host, port)
            await asyncio.sleep(NEW_CERTIFICATE_SECONDS)
            self.close()

    async def start(self, host: str, port: int) -> int:
        """Return the port, which is of use if ``port`` is 0."""
        tls = await asyncio.to_thread(self._authority.tls, self._addresses)
        listening = socket.create_server((host, port), backlog=PLACES)
        listening.setblocking(False)
        self._accepting = asyncio.create_task(self._accept(listening, tls))
        return listening.getsockname()[1]

    def close(self) -> None:
        """Take no more. Those that are open get their answer."""
        self._accepting.cancel()

    async def _accept(self, listening: socket.socket, tls: ssl.SSLContext) -> None:
        """asyncio's own servers take any number at once. Here the others wait."""
        with listening:
            while True:
                await self._places.acquire()
                try:
                    accepted, _ = await asyncio.get_running_loop().sock_accept(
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
                answering = asyncio.create_task(self._answer(accepted, tls))
                self._open.add(answering)  # or Python may drop it halfway
                answering.add_done_callback(self._open.discard)
                answering.add_done_callback(lambda _: self._places.release())

    async def _answer(self, accepted: socket.socket, tls: ssl.SSLContext) -> None:
        loop = asyncio.get_running_loop()
        reader = asyncio.StreamReader()
        protocol = asyncio.StreamReaderProtocol(reader)
        # A handshake that fails ends here, as do those who hang up.
        with contextlib.suppress(OSError):
            transport, _ = await loop.connect_accepted_socket(
                lambda: protocol,
                accepted,
                ssl=tls,
                ssl_handshake_timeout=HANDSHAKE_TIMEOUT,
                ssl_shutdown_timeout=SHUTDOWN_TIMEOUT,
            )
            writer = asyncio.StreamWriter(transport, protocol, reader, loop)
            await self._serve(reader, writer)
            await writer.wait_closed()

    async def _serve(
        self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter
    ) -> None:
        certificate = writer.get_extra_info("peercert")
        box = box_of(certificate)
        address, *_ = writer.get_extra_info("peername")
        connection = (seen_address(address), end_of(certificate)) if box else ("", 0.0)
        route = functools.partial(self._route, box, connection, reader)
        # A certificate outlives the removal of its box, so it is not enough.
        if not box or not self._store.may_come_in(*box):
            await answer_one(reader, writer, route, seconds=STRANGER_TIMEOUT)
        elif await self._is_busy(box[0]):
            await answer_one(reader, writer, _busy, seconds=STRANGER_TIMEOUT)
        else:
            self._busy.add(box[0])
            try:
                await answer_one(reader, writer, route, max_body=MAX_REPORT)
            finally:
                self._busy.discard(box[0])

    async def _is_busy(self, box: int) -> bool:
        until = time.monotonic() + BUSY_SECONDS
        while box in self._busy and time.monotonic() < until:
            await asyncio.sleep(0.1)
        return box in self._busy

    async def _route(
        self,
        certified: tuple[int, int] | None,
        connection: tuple[str, float],
        reader: asyncio.StreamReader,
        method: str,
        path: str,
        headers: dict[str, str],
        body: bytes,
    ) -> tuple[dict | str, None]:
        if (method, path) == ("GET", "/v1/ca"):
            return self._authority.pem, None
        if (method, path) == ("POST", "/v1/join"):
            return await self._join(json_object(headers, body)), None

        if not certified:
            raise HTTPError(HTTPStatus.UNAUTHORIZED, "Join first.")
        box, number = certified
        if not self._store.may_come_in(box, number):
            raise HTTPError(HTTPStatus.FORBIDDEN, "This box has been removed.")

        match method, path:
            case "POST", "/v1/report":
                data = json_object(headers, body)
                with refusing():
                    report = check_report(data)
                self._store.save_report(box, time.time(), report, check_details(data))
                self._store.save_connection(box, *connection)
                self._store.finish_orders(box, check_done(data))
                return {}, None
            case "POST", "/v1/orders":
                return {"orders": await self._orders(box, reader)}, None
            case "POST", "/v1/renew":
                request = _request(json_object(headers, body))
                answer = await self._certify(request, box, self._store.count_up(box))
                log.info("box %d has a new certificate", box)
                return answer, None
        raise HTTPError(HTTPStatus.NOT_FOUND, "No such endpoint.")

    async def _orders(self, box: int, reader: asyncio.StreamReader) -> list[dict]:
        """Wait for some. They are not taken if the box has hung up meanwhile."""
        until = time.monotonic() + WAIT_SECONDS
        if self._waiting >= MOST_WAITING:
            until = 0
        self._waiting += 1
        try:
            while not reader.at_eof():
                orders = self._store.take_orders(box, time.time())
                if orders or time.monotonic() > until:
                    return orders
                await asyncio.sleep(LOOK_SECONDS)
            return []
        finally:
            self._waiting -= 1

    async def _join(self, data: dict) -> dict:
        request = _request(data)
        joined = self._store.join(
            hash_secret(text(data, "secret")), hash_secret(request), time.time()
        )
        if not joined:
            log.warning("refused a join code")
            raise HTTPError(
                HTTPStatus.FORBIDDEN,
                "This code is wrong, used or too old. Get another one.",
            )
        box, number = joined
        answer = await self._certify(request, box, number)
        log.info("box %d joined", box)
        return answer

    async def _certify(self, request: str, box: int, number: int) -> dict:
        try:
            async with self._signing:
                certificate = await asyncio.to_thread(
                    self._authority.sign_box, request, box, number
                )
        except AuthorityError as error:
            log.warning("no certificate for box %d: %s", box, error)
            raise HTTPError(
                HTTPStatus.BAD_REQUEST, "That certificate request does not work."
            ) from None
        return {"certificate": certificate}


async def _busy(*_request) -> tuple[dict, None]:
    raise HTTPError(HTTPStatus.TOO_MANY_REQUESTS, "One request at a time.")


def _request(data: dict) -> str:
    request = text(data, "request")
    if not _REQUEST.fullmatch(request):
        raise HTTPError(
            HTTPStatus.BAD_REQUEST, "“request” must be a certificate request."
        )
    return request
