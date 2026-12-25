"""What boxes connect to: they join here, report, and get new certificates.

It is the only part of the control center that can be open to the internet. The website
and its login are not here. The box's side, and the rules for this one, are in
docs/control-center.md of the socks4mybox repository.
"""

import asyncio
import functools
import logging
import re
import time
from http import HTTPStatus

from .authority import Authority, AuthorityError, box_of, end_of
from .boxes import check_report, hash_secret
from .details import check_details
from .network import seen_address
from .store import Store
from .web import MAX_BODY, HTTPError, answer_one, json_object, refusing, text

log = logging.getLogger(__name__)

HANDSHAKE_TIMEOUT = 10
# Of a report. Strangers cannot send as much.
MAX_REPORT = 16 * 1024 * 1024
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
        self._server: asyncio.Server | None = None

    async def run(self, host: str, port: int) -> None:
        """Answer until cancelled, with a new certificate every day."""
        while True:
            await self.start(host, port)
            await asyncio.sleep(NEW_CERTIFICATE_SECONDS)
            self.close()

    async def start(self, host: str, port: int) -> int:
        """Return the port, which is of use if ``port`` is 0."""
        tls = await asyncio.to_thread(self._authority.tls, self._addresses)
        self._server = await asyncio.start_server(
            self._serve, host, port, ssl=tls, ssl_handshake_timeout=HANDSHAKE_TIMEOUT
        )
        return self._server.sockets[0].getsockname()[1]

    def close(self) -> None:
        self._server.close()

    async def _serve(
        self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter
    ) -> None:
        certificate = writer.get_extra_info("peercert")
        box = box_of(certificate)
        address, *_ = writer.get_extra_info("peername")
        connection = (seen_address(address), end_of(certificate)) if box else ("", 0.0)
        await answer_one(
            reader,
            writer,
            functools.partial(self._route, box, connection),
            max_body=MAX_REPORT if box else MAX_BODY,
        )

    async def _route(
        self,
        certified: tuple[int, int] | None,
        connection: tuple[str, float],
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
                return {}, None
            case "POST", "/v1/renew":
                request = _request(json_object(headers, body))
                answer = await self._certify(request, box, self._store.count_up(box))
                log.info("box %d has a new certificate", box)
                return answer, None
        raise HTTPError(HTTPStatus.NOT_FOUND, "No such endpoint.")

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


def _request(data: dict) -> str:
    request = text(data, "request")
    if not _REQUEST.fullmatch(request):
        raise HTTPError(
            HTTPStatus.BAD_REQUEST, "“request” must be a certificate request."
        )
    return request
