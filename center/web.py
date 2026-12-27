"""HTTP, as far as the two APIs of the control center need it.

One request per connection, answered in JSON.
"""

import asyncio
import contextlib
import json
import logging
import sqlite3
from collections.abc import Awaitable, Callable
from http import HTTPStatus

log = logging.getLogger(__name__)

MAX_BODY = 16 * 1024
READ_TIMEOUT = 20

# Gets the method, path, headers and body. Returns the answer, which is sent as JSON
# unless it is text, and the cookie to set, if any.
Route = Callable[
    [str, str, dict[str, str], bytes], Awaitable[tuple[dict | str, str | None]]
]


class HTTPError(Exception):
    def __init__(self, status: HTTPStatus, message: str) -> None:
        super().__init__(message)
        self.status = status


async def answer_one(
    reader: asyncio.StreamReader,
    writer: asyncio.StreamWriter,
    route: Route,
    max_body: int = MAX_BODY,
    seconds: float = READ_TIMEOUT,
) -> None:
    """Answer one request, which has to be here within ``seconds``, then hang up."""
    cookie = None
    path = ""
    try:
        try:
            async with asyncio.timeout(seconds):
                request = await _read_request(reader, max_body)
        except (TimeoutError, asyncio.IncompleteReadError, OSError):
            writer.close()
            return
        path = request[1][:100]
        answer, cookie = await route(*request)
        status = HTTPStatus.OK
    except HTTPError as error:
        status, answer = error.status, {"error": str(error)}
    except sqlite3.Error as error:
        log.error("%r failed, because of the database: %s", path, error)
        status = HTTPStatus.INTERNAL_SERVER_ERROR
        answer = {"error": f"Nothing changed: the database failed ({error})."}
    except Exception:
        log.exception("%r failed", path)
        status = HTTPStatus.INTERNAL_SERVER_ERROR
        answer = {"error": "The control center hit an unexpected error. See its log."}

    is_text = isinstance(answer, str)
    content = (answer if is_text else json.dumps(answer)).encode()
    lines = [
        f"HTTP/1.1 {status.value} {status.phrase}",
        f"Content-Type: {'text/plain' if is_text else 'application/json'}",
        f"Content-Length: {len(content)}",
        "Cache-Control: no-store",
        "Connection: close",
    ]
    if cookie is not None:
        lines.append(f"Set-Cookie: {cookie}")
    with contextlib.suppress(OSError):
        writer.write("\r\n".join(lines).encode() + b"\r\n\r\n" + content)
        await writer.drain()
    writer.close()


async def _read_request(
    reader: asyncio.StreamReader, max_body: int
) -> tuple[str, str, dict[str, str], bytes]:
    try:
        head = await reader.readuntil(b"\r\n\r\n")
        request, *lines = head.decode("latin-1").split("\r\n")
        method, path, _version = request.split(" ")
        headers = {}
        for line in filter(None, lines):
            name, _, value = line.partition(":")
            headers[name.lower()] = value.strip()
        length = int(headers.get("content-length", 0))
        if length < 0:
            raise ValueError
    except (ValueError, asyncio.LimitOverrunError):
        raise HTTPError(HTTPStatus.BAD_REQUEST, "Malformed request.") from None
    if length > max_body:
        raise HTTPError(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, "Request too large.")
    return method, path, headers, await reader.readexactly(length)


@contextlib.contextmanager
def refusing():
    """Turn a ValueError, worded for the dashboard, into an answer."""
    try:
        yield
    except ValueError as error:
        raise HTTPError(HTTPStatus.BAD_REQUEST, str(error)) from None


def json_object(headers: dict[str, str], body: bytes) -> dict:
    # Another site cannot send this type without the browser asking us first, so it
    # cannot act through a logged-in browser.
    if headers.get("content-type") != "application/json":
        raise HTTPError(HTTPStatus.UNSUPPORTED_MEDIA_TYPE, "Send JSON.")
    return read_json(body)


def read_json(body: bytes) -> dict:
    try:
        data = json.loads(body)
    except (ValueError, RecursionError):
        data = None
    if not isinstance(data, dict):
        raise HTTPError(HTTPStatus.BAD_REQUEST, "Send a JSON object.")
    return data


def text(data: dict, name: str) -> str:
    value = data.get(name)
    if not isinstance(value, str):
        raise HTTPError(HTTPStatus.BAD_REQUEST, f"“{name}” must be text.")
    # JSON can hold half a character, which no file can.
    return value.encode(errors="replace").decode()


def number(data: dict, name: str) -> int:
    value = data.get(name)
    if type(value) is not int or not 0 <= value < 2**63:
        raise HTTPError(HTTPStatus.BAD_REQUEST, f"“{name}” must be a number.")
    return value
