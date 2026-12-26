"""What the gate may know and change, and nothing else.

The gate can be open to the internet, so it cannot see the database: that also has your
login and the visited sites. This part can, but has no network. It answers the gate over
a Unix socket, and only the few questions in ``_route``. No answer has the login, the
sites that were visited, or anything about your devices, and nothing here gives an order.

Whoever takes over the gate can still pose as any box. So everything that comes from
there is checked here, as if the box itself had sent it.
"""

import asyncio
import json
import logging
import re
import time
from http import HTTPStatus

from .boxes import check_report
from .details import check_details, clean
from .orders import check_done
from .store import Store
from .web import MAX_BODY, HTTPError, answer_one, number, read_json, refusing, text

log = logging.getLogger(__name__)

# Of a box.
MAX_REPORT = 16 * 1024 * 1024
# Large reports are taken apart one after the other, so some wait.
ANSWER_SECONDS = 60
# Meanwhile. A socket turns away more than that, and the gate asks for up to 200 at once.
MOST_WAITING = 1000


class Records:
    """The side with the database."""

    def __init__(self, store: Store) -> None:
        self._store = store
        self._server: asyncio.Server | None = None

    async def start(self, path: str) -> None:
        self._server = await asyncio.start_unix_server(
            self._serve, path, backlog=MOST_WAITING
        )

    def close(self) -> None:
        self._server.close()

    async def _serve(
        self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter
    ) -> None:
        most = MAX_REPORT + MAX_BODY
        await answer_one(reader, writer, self._route, most, ANSWER_SECONDS)

    async def _route(
        self, _method: str, path: str, _headers: dict[str, str], body: bytes
    ) -> tuple[dict, None]:
        """The first line of the body is what the gate says. A report follows as the box
        sent it."""
        if path == "/health":
            return {}, None
        said, _, report = body.partition(b"\n")
        data = read_json(said)
        if path == "/fingerprint":
            self._store.save_fingerprint(_hash(data, "fingerprint"))
            return {}, None
        if path == "/join":
            joined = self._store.join(
                _hash(data, "code"), _hash(data, "request"), time.time()
            )
            return {"joined": joined}, None

        box = number(data, "box")
        if not self._store.may_come_in(box, number(data, "certificate")):
            raise HTTPError(HTTPStatus.FORBIDDEN, "This box has been removed.")
        match path:
            case "/box":
                return {}, None
            case "/report":
                self._save_report(box, data, read_json(report))
                return {}, None
            case "/orders":
                return {"orders": self._store.take_orders(box, time.time())}, None
            case "/certificate":
                return {"number": self._store.count_up(box)}, None
        raise HTTPError(HTTPStatus.NOT_FOUND, "No such question.")

    def _save_report(self, box: int, data: dict, sent: dict) -> None:
        address, ends = clean(text(data, "address")), number(data, "certificate_ends")
        with refusing():
            report = check_report(sent)
        self._store.save_report(box, time.time(), report, check_details(sent))
        self._store.save_connection(box, address, ends)
        self._store.finish_orders(box, check_done(sent))


def _hash(data: dict, name: str) -> str:
    value = text(data, name)
    if not re.fullmatch(r"[0-9a-f]{64}", value):
        raise HTTPError(HTTPStatus.BAD_REQUEST, f"“{name}” must be a SHA-256 hash.")
    return value


class RecordsClient:
    """The gate's side. Everything here can raise HTTPError, worded for the box.

    ``box`` and ``certificate`` are the numbers that the box's certificate has.
    """

    def __init__(self, path: str) -> None:
        self._path = path

    async def save_fingerprint(self, fingerprint: str) -> None:
        await self.ask("fingerprint", fingerprint=fingerprint)

    async def join(self, code_hash: str, request_hash: str) -> tuple[int, int] | None:
        """See ``Store.join``."""
        answer = await self.ask("join", code=code_hash, request=request_hash)
        return tuple(answer["joined"]) if answer["joined"] else None

    async def knows(self, box: int, certificate: int) -> bool:
        try:
            await self.ask("box", box=box, certificate=certificate)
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

    async def take_orders(self, box: int, certificate: int) -> list[dict]:
        return (await self.ask("orders", box=box, certificate=certificate))["orders"]

    async def new_certificate(self, box: int, certificate: int) -> int:
        """The number for the next certificate of this box."""
        answer = await self.ask("certificate", box=box, certificate=certificate)
        return answer["number"]

    async def ask(self, what: str, report: bytes = b"", **said: str | int) -> dict:
        first = json.dumps(said).encode() + b"\n"
        length = len(first) + len(report)
        head = f"POST /{what} HTTP/1.1\r\nContent-Length: {length}\r\n\r\n".encode()
        try:
            async with asyncio.timeout(ANSWER_SECONDS):
                reader, writer = await asyncio.open_unix_connection(self._path)
                try:
                    writer.write(head + first)
                    writer.write(report)
                    await writer.drain()
                    answer = await reader.read()
                finally:
                    writer.close()
            if not answer:
                raise ConnectionError("no answer")
        except OSError as error:  # or it took too long
            log.error("cannot reach the records: %s", error or "no answer in time")
            raise HTTPError(
                HTTPStatus.SERVICE_UNAVAILABLE,
                "The control center cannot reach its database. Try again later.",
            ) from None
        head, _, body = answer.partition(b"\r\n\r\n")
        status, data = HTTPStatus(int(head.split()[1])), json.loads(body)
        if status != HTTPStatus.OK:
            raise HTTPError(status, data["error"])
        return data
