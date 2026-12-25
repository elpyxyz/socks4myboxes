"""Counting wrong passwords, so that nobody can guess endlessly."""

import ipaddress
import time


def network(host: str) -> str:
    """What to count a visitor by: the IPv4 address, or the IPv6 network.

    A single IPv6 user has a whole /64 of addresses to choose from.
    """
    try:
        address = ipaddress.ip_address(host.partition("%")[0])
    except ValueError:
        return host
    if address.version == 4:
        return str(address)
    return str(ipaddress.ip_network((address, 64), strict=False))


class Throttle:
    """Blocks whoever has failed ``limit`` times in the last ``seconds``."""

    def __init__(self, limit: int, seconds: float = 60) -> None:
        self._limit = limit
        self._seconds = seconds
        self._failures: dict[str, list[float]] = {}

    def blocked(self, who: str) -> bool:
        return len(self._recent(who)) >= self._limit

    def failed(self, who: str) -> None:
        # Forgets those who stopped, so that this does not grow without end.
        self._failures = {
            key: recent for key in self._failures if (recent := self._recent(key))
        }
        self._failures[who] = [*self._recent(who), time.monotonic()]

    def _recent(self, who: str) -> list[float]:
        since = time.monotonic() - self._seconds
        return [when for when in self._failures.get(who, ()) if when > since]
