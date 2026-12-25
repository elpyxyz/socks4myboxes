"""Run the control center, or set its password.

python -m center             answer the dashboard until stopped
python -m center gate        let boxes join and report until stopped
python -m center password    ask for a password and set it
"""

import asyncio
import getpass
import logging
import os
import signal
import sys

from .api import Api
from .authority import Authority
from .gate import Gate
from .passwords import check_new_password, hash_password
from .store import Store

DATABASE = os.environ.get("CENTER_DATABASE", "/data/center.db")
SOCKET = os.environ.get("CENTER_SOCKET", "/run/center/api.sock")
AUTHORITY = os.environ.get("CENTER_AUTHORITY", "/authority")
GATE_PORT = 7443

# The box's end of an SSH tunnel: where programs in Docker find the machine they run on.
_TUNNEL = "172.17.0.1"
# Where boxes find the control center, by how they connect.
HOSTS = {
    "https": os.environ.get("CENTER_HOST", ""),
    "wireguard": os.environ.get("CENTER_WIREGUARD_ADDRESS", "10.77.0.1"),
    "ssh": _TUNNEL,
    "tunnel": _TUNNEL,
}


async def stopped() -> None:
    """Wait until somebody stops this program."""
    stop = asyncio.Event()
    for name in (signal.SIGINT, signal.SIGTERM):
        asyncio.get_running_loop().add_signal_handler(name, stop.set)
    await stop.wait()


async def serve(store: Store) -> None:
    api = Api(store, HOSTS)
    await api.start(SOCKET)
    logging.info("ready")
    if not store.password():
        logging.warning("nobody can log in until you set a password; see README.md")
    await stopped()
    api.close()


async def serve_boxes(store: Store) -> None:
    authority = Authority(AUTHORITY)
    # The last one is for a box without Docker at the end of a tunnel.
    addresses = sorted({*filter(None, HOSTS.values()), "127.0.0.1"})
    gate = asyncio.create_task(
        Gate(store, authority, addresses).run("0.0.0.0", GATE_PORT)
    )
    # From now on there are join codes, which have it.
    store.save_fingerprint(authority.fingerprint)
    logging.info("boxes can join at %s", ", ".join(addresses))
    stop = asyncio.create_task(stopped())
    done, _ = await asyncio.wait([gate, stop], return_when=asyncio.FIRST_COMPLETED)
    if gate in done:
        gate.result()  # raises what went wrong


def set_password(store: Store) -> None:
    password = getpass.getpass("New password: ")
    check_new_password(password)
    if getpass.getpass("Again: ") != password:
        raise ValueError("The two passwords are not the same.")
    store.save_password(hash_password(password))
    print("Password set. All browsers are logged out.")


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    store = Store(DATABASE)
    try:
        match sys.argv[1:]:
            case []:
                asyncio.run(serve(store))
            case ["gate"]:
                asyncio.run(serve_boxes(store))
            case ["password"]:
                set_password(store)
            case _:
                sys.exit(__doc__)
    except (ValueError, EOFError) as error:
        sys.exit(f"Nothing changed. {error}")
    finally:
        store.close()


if __name__ == "__main__":
    main()
