"""Run the control center, or set its password.

python -m center             answer the dashboard until stopped
python -m center gate        let boxes join and report until stopped
python -m center authority   sign the certificates of boxes and the gate until stopped
python -m center records     store what the gate passes on until stopped
python -m center tunnel      run the WireGuard network until stopped
python -m center ssh         run the SSH login for boxes until stopped
python -m center password    ask for a password and set it
python -m center password --is-set   end with status 0 if there is one, or 3
python -m center password --first    read one from the input and set it, if there is none
python -m center update-failed VERSION     have the dashboard say so, for auto-update.sh
python -m center second-factor off    log in without a code, if you lost your phone

python -m center devices                    list what may open the dashboard over WireGuard
python -m center device add NAME KEY        let one in, by its WireGuard public key
python -m center device remove NAME         keep it out from now on
"""

import asyncio
import getpass
import logging
import os
import signal
import sqlite3
import sys
import time

from .api import Api
from .authority import Authority, AuthorityClient
from .boxes import check_key, check_name
from .gate import Gate
from .joining import Joining
from .logs import INFO, WARNING, LogHandler
from .network import PORT, Network
from .passwords import check_new_password, hash_password
from .records import Records, RecordsClient
from .signing import Signer
from .ssh import Ssh
from .ssh import run as run_ssh
from .store import Store, Taken
from .tunnel import run as run_tunnel

DATABASE = os.environ.get("CENTER_DATABASE", "/data/center.db")
SOCKET = os.environ.get("CENTER_SOCKET", "/run/center/api.sock")
RECORDS = os.environ.get("CENTER_RECORDS", "/run/records/records.sock")
SIGNING = os.environ.get("CENTER_SIGNING", "/run/authority/authority.sock")
AUTHORITY = os.environ.get("CENTER_AUTHORITY", "/authority")
TUNNEL = os.environ.get("CENTER_TUNNEL", "/tunnel")
NETWORK = os.environ.get("CENTER_NETWORK", "/network")
SSH = os.environ.get("CENTER_SSH", "/ssh")
SSH_PORT = os.environ.get("BOXES_SSH_PORT") or "2222"
WIREGUARD_PORT = os.environ.get("WIREGUARD_PORT") or PORT
GATE_PORT = 7443
DASHBOARD_PORT = 8089  # as in the Caddyfile
# How often it looks for boxes that have gone silent.
LOOK_SECONDS = 30
# And for boxes that move to WireGuard, which wait for that.
MOVED_SECONDS = 1

# The box's end of an SSH tunnel: where programs in Docker find the machine they run on.
_TUNNEL = "172.17.0.1"
# Where boxes find the control center, by how they connect.
HOSTS = {
    "https": os.environ.get("CONTROL_CENTER_HOST", ""),
    "wireguard": os.environ.get("WIREGUARD_ADDRESS") or "10.77.0.1",
    "ssh": _TUNNEL,
    "tunnel": _TUNNEL,
}


async def stopped() -> None:
    """Wait until somebody stops this program."""
    stop = asyncio.Event()
    for name in (signal.SIGINT, signal.SIGTERM):
        asyncio.get_running_loop().add_signal_handler(name, stop.set)
    await stop.wait()
    logging.info("stopping")


async def serve(store: Store, wireguard: Network, ssh: Ssh) -> None:
    signer = Signer(AuthorityClient(SIGNING))
    joining = Joining(store, HOSTS, wireguard, ssh)
    joining.let_in()
    api = Api(store, HOSTS, joining, signer)
    await api.start(SOCKET)
    logging.info("ready")
    if not store.password():
        logging.warning("nobody can log in until you set a password; see README.md")
    store.logs.record(INFO, "Control center started", "It is ready.", time.time())
    tasks = [
        asyncio.create_task(delete_old(store)),
        asyncio.create_task(watch_boxes(store)),
        asyncio.create_task(let_in_moved(joining)),
    ]
    await stopped()
    for task in tasks:
        task.cancel()
    api.close()


async def delete_old(store: Store) -> None:
    """Every hour, so that nothing stays much longer than it may."""
    while True:
        try:
            store.delete_old(time.time())
            store.copies.delete_old(time.time())
        except sqlite3.Error as error:
            logging.error("cannot delete old details: %s", error)
        await asyncio.sleep(60 * 60)


async def watch_boxes(store: Store) -> None:
    """For the log, which says when one goes silent."""
    started = time.time()
    while True:
        await asyncio.sleep(LOOK_SECONDS)
        try:
            store.logs.note_quiet_boxes(time.time(), started)
        except sqlite3.Error as error:
            logging.error("cannot look for silent boxes: %s", error)


async def let_in_moved(joining: Joining) -> None:
    """Soon after the records gave a box its place in the WireGuard network."""
    while True:
        await asyncio.sleep(MOVED_SECONDS)
        try:
            joining.let_in_moved()
        except (sqlite3.Error, OSError, ValueError) as error:
            logging.error("cannot let boxes into the WireGuard network: %s", error)


async def serve_records(store: Store, wireguard: Network) -> None:
    records = Records(store, AuthorityClient(SIGNING), wireguard, GATE_PORT)
    await records.start(RECORDS)
    introducing = asyncio.create_task(records.introduce())
    logging.info("ready")
    await stopped()
    introducing.cancel()
    records.close()


async def serve_authority() -> None:
    # The last one is for a box without Docker at the end of a tunnel.
    addresses = sorted({*filter(None, HOSTS.values()), "127.0.0.1"})
    authority = Authority(AUTHORITY, addresses)
    await authority.start(SIGNING)
    logging.info("signing for the control center at %s", ", ".join(addresses))
    await stopped()
    authority.close()


async def serve_boxes() -> None:
    gate = asyncio.create_task(Gate(RecordsClient(RECORDS)).run("0.0.0.0", GATE_PORT))
    stop = asyncio.create_task(stopped())
    done, _ = await asyncio.wait([gate, stop], return_when=asyncio.FIRST_COMPLETED)
    if gate in done:
        gate.result()  # raises what went wrong


def set_password(store: Store) -> None:
    password = getpass.getpass("New password: ")
    check_new_password(password)
    if getpass.getpass("Again: ") != password:
        raise ValueError("The two passwords are not the same.")
    hashed = hash_password(password)
    with store.transaction():
        store.save_password(hashed)
        text = "On the server. All are logged out."
        store.logs.record(INFO, "Password changed", text, time.time())
    print("Password set. All browsers are logged out.")


def set_first_password(store: Store) -> None:
    """For install.sh, which must not replace a password."""
    password = sys.stdin.read().removesuffix("\n")
    check_new_password(password)
    hashed = hash_password(password)
    with store.transaction():
        if store.password():
            raise ValueError("There is a password already.")
        store.save_password(hashed)
        text = "The first one, by install.sh."
        store.logs.record(INFO, "Password changed", text, time.time())


def note_failed_update(store: Store, version: str) -> None:
    """``version`` is "" if the server could not even look for one."""
    what = (
        f"{version} was not installed."
        if version
        else "The server could not look for a new release."
    )
    text = f"{what} To see why, run on the server: journalctl -u socks4myboxes-update"
    store.logs.record(WARNING, "Update failed", text, time.time())


def add_device(store: Store, wireguard: Network, name: str, key: str) -> None:
    name, key = check_name(name), check_key("wireguard", key)
    if not wireguard.server:
        raise ValueError("Set CONTROL_CENTER_HOST first, as the README says.")
    if not wireguard.public_key():
        raise ValueError("The WireGuard network has not started yet. See its log.")
    with store.transaction():
        way_in = wireguard.way_in(store.add_device(name, key))
        text = f"“{name}” may open the dashboard over WireGuard."
        store.logs.record(INFO, "Device added", text, time.time())
    wireguard.save_peers(store.peers())
    print(f"""Add this to the tunnel on {name}, below its PrivateKey:

Address = {way_in["address"]}/32

[Peer]
PublicKey = {way_in["center_key"]}
Endpoint = {way_in["center_endpoint"]}
AllowedIPs = {way_in["center_address"]}/32

Then switch the tunnel on and open http://{wireguard.address}:{DASHBOARD_PORT}""")


def remove_device(store: Store, wireguard: Network, name: str) -> None:
    with store.transaction():
        if not store.remove_device(name):
            raise ValueError(f"There is no device “{name}”.")
        store.logs.record(INFO, "Device removed", f"“{name}”.", time.time())
    wireguard.save_peers(store.peers())
    print(f"Removed {name}.")


def list_devices(store: Store, wireguard: Network) -> None:
    for device in store.devices():
        print(wireguard.address_of(device["host"]), device["key"], device["name"])


def main() -> None:
    logging.basicConfig(
        level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s"
    )
    try:
        wireguard = Network(
            HOSTS["wireguard"], HOSTS["https"], NETWORK, int(WIREGUARD_PORT)
        )
        if sys.argv[1:] == ["tunnel"]:
            # Without the database, which it cannot see.
            run_tunnel(wireguard, TUNNEL, DASHBOARD_PORT, GATE_PORT)
        ssh = Ssh(HOSTS["https"], int(SSH_PORT), NETWORK)
        if sys.argv[1:] == ["ssh"]:
            run_ssh(ssh, SSH, "/tmp", GATE_PORT)  # without it too
        if sys.argv[1:] == ["authority"]:
            return asyncio.run(serve_authority())
        if sys.argv[1:] == ["gate"]:
            return asyncio.run(serve_boxes())
    except ValueError as error:
        sys.exit(str(error))
    store = Store(DATABASE)
    try:
        match sys.argv[1:]:
            case []:
                logging.getLogger().addHandler(LogHandler(store.logs))
                asyncio.run(serve(store, wireguard, ssh))
            case ["records"]:
                logging.getLogger().addHandler(LogHandler(store.logs))
                asyncio.run(serve_records(store, wireguard))
            case ["password"]:
                set_password(store)
            case ["password", "--is-set"]:
                sys.exit(0 if store.password() else 3)
            case ["password", "--first"]:
                set_first_password(store)
            case ["update-failed", version]:
                note_failed_update(store, version)
            case ["second-factor", "off"]:
                with store.transaction():
                    store.save_second_factor("", 0)
                    text = "On the server. The password is enough to log in now."
                    store.logs.record(WARNING, "Second factor off", text, time.time())
                print("Turned off. The password is enough now. Log in again.")
            case ["devices"]:
                list_devices(store, wireguard)
            case ["device", "add", name, key]:
                add_device(store, wireguard, name, key)
            case ["device", "remove", name]:
                remove_device(store, wireguard, name)
            case _:
                sys.exit(__doc__)
    except (ValueError, EOFError, Taken) as error:
        sys.exit(f"Nothing changed. {error}")
    finally:
        store.close()


if __name__ == "__main__":
    main()
