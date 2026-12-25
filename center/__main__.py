"""Run the control center, or set its password.

python -m center             answer the dashboard until stopped
python -m center password    ask for a password and set it
"""

import asyncio
import getpass
import logging
import os
import signal
import sys

from .api import Api
from .passwords import check_new_password, hash_password
from .store import Store

DATABASE = os.environ.get("CENTER_DATABASE", "/data/center.db")
SOCKET = os.environ.get("CENTER_SOCKET", "/run/center/api.sock")


async def serve(store: Store) -> None:
    api = Api(store)
    # Caddy runs as another user. Only its container sees the socket.
    await api.start(SOCKET, mode=0o666)
    stop = asyncio.Event()
    for name in (signal.SIGINT, signal.SIGTERM):
        asyncio.get_running_loop().add_signal_handler(name, stop.set)
    logging.info("ready")
    if not store.password():
        logging.warning("nobody can log in until you set a password; see README.md")
    await stop.wait()
    api.close()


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
