"""How the parts of the control center ask each other: JSON over HTTP on a Unix socket.

Only the containers that share the folder with the socket can ask (see compose.yaml). The
one that answers checks everything again, as the other could have been taken over.
"""

import asyncio
import json
import logging
from http import HTTPStatus

from .web import MAX_BODY, HTTPError, Route, answer_one

log = logging.getLogger(__name__)

# Large reports are taken apart one after the other, so some wait.
ANSWER_SECONDS = 60
# Meanwhile. A socket turns away more than that, and the gate asks for up to 200 at once.
MOST_WAITING = 1000


async def serve(path: str, route: Route, max_body: int = MAX_BODY) -> asyncio.Server:
    async def answer(
        reader: asyncio.StreamReader, writer: asyncio.StreamWriter
    ) -> None:
        await answer_one(reader, writer, route, max_body, ANSWER_SECONDS)

    return await asyncio.start_unix_server(answer, path, backlog=MOST_WAITING)


async def ask(
    path: str, whom: str, what: str, more: bytes = b"", **said: str | int
) -> dict:
    """The answer of ``whom``, or HTTPError, worded for a box or the dashboard.

    ``more`` follows on the line after what is ``said``.
    """
    first = json.dumps(said).encode() + b"\n"
    length = len(first) + len(more)
    head = f"POST /{what} HTTP/1.1\r\nContent-Length: {length}\r\n\r\n".encode()
    try:
        async with asyncio.timeout(ANSWER_SECONDS):
            reader, writer = await asyncio.open_unix_connection(path)
            try:
                writer.write(head + first)
                writer.write(more)
                await writer.drain()
                answer = await reader.read()
            finally:
                writer.close()
        head, _, body = answer.partition(b"\r\n\r\n")
        status, data = HTTPStatus(int(head.split()[1])), json.loads(body)
    except (OSError, ValueError, IndexError) as error:
        # It is not there, took too long, or stopped in the middle of its answer.
        log.error("no answer from the %s: %s", whom, error or "it took too long")
        raise HTTPError(
            HTTPStatus.SERVICE_UNAVAILABLE,
            f"A part of the control center is down, the {whom}. Try again later.",
        ) from None
    if status != HTTPStatus.OK:
        raise HTTPError(status, data["error"])
    return data
