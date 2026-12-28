"""The control center's API over a real Unix socket, with a real database."""

import asyncio
import base64
import contextlib
import json
import os
import sqlite3
import stat
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

from center import second_factor
from center.api import Api
from center.authority import Authority, AuthorityClient
from center.boxes import CODE_SECONDS, hash_secret
from center.database import VERSIONS
from center.joining import Joining
from center.network import Network, replace_file
from center.passwords import hash_password, matches
from center.signing import Signer
from center.ssh import Ssh, authorized
from center.store import Store, Taken
from center.tunnel import on_the_machines_network, settings

FINGERPRINT = "0f" * 32
HOSTS = {
    "ssh": "172.17.0.1",
    "https": "control.example.com",
    "wireguard": "10.77.0.1",
    "tunnel": "172.17.0.1",
}
PASSWORD = "control password ž"
HASHED = hash_password(PASSWORD)  # slow, so only once
WIREGUARD_KEY = base64.b64encode(bytes(range(32))).decode()
CENTER_KEY = base64.b64encode(bytes(32)).decode()
SSH_KEY = "ssh-ed25519 " + (
    base64.b64encode(
        b"\x00\x00\x00\x0bssh-ed25519\x00\x00\x00\x20" + bytes(range(32))
    ).decode()
)
HOST_KEY = "ssh-ed25519 " + (
    base64.b64encode(
        b"\x00\x00\x00\x0bssh-ed25519\x00\x00\x00\x20" + bytes(32)
    ).decode()
)


class CenterCase(unittest.IsolatedAsyncioTestCase):
    """A control center to talk to, without tests of its own."""

    @classmethod
    def setUpClass(cls):
        folder = tempfile.TemporaryDirectory()
        cls.addClassCleanup(folder.cleanup)
        cls.authority = Authority(folder.name, ["127.0.0.1"])

    async def asyncSetUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = os.path.join(folder.name, "center.db")
        self.socket = os.path.join(folder.name, "api.sock")
        self.store = Store(self.path)
        self.addCleanup(self.store.close)
        self.store.save_password(HASHED)
        self.store.save_fingerprint(FINGERPRINT)
        self.network = Network(HOSTS["wireguard"], HOSTS["https"], folder.name)
        self.network.save_public_key(CENTER_KEY)
        self.ssh = Ssh(HOSTS["https"], 2222, folder.name)
        self.ssh.save_host_key(HOST_KEY)
        self.signing = signing = os.path.join(folder.name, "authority.sock")
        await self.authority.start(signing)
        self.addCleanup(self.authority.close)
        signer = Signer(AuthorityClient(signing))
        self.hosts = dict(HOSTS)
        self.joining = Joining(self.store, self.hosts, self.network, self.ssh)
        self.api = Api(self.store, self.hosts, self.joining, signer)
        await self.api.start(self.socket)
        self.addCleanup(self.api.close)
        self.cookie = ""

    async def call(self, path, data=None, visitor="10.0.0.2", kind="application/json"):
        """Return the status and the answer. Keeps the cookie, as a browser does."""
        body = b"" if data is None else json.dumps(data).encode()
        head = [
            f"{'GET' if data is None else 'POST'} /api/{path} HTTP/1.1",
            f"X-Real-IP: {visitor}",
            f"Cookie: {self.cookie}",
            f"Content-Type: {kind}",
            f"Content-Length: {len(body)}",
        ]
        reader, writer = await asyncio.open_unix_connection(self.socket)
        writer.write("\r\n".join(head).encode() + b"\r\n\r\n" + body)
        async with asyncio.timeout(5):
            response = await reader.read()
        writer.close()
        head, _, body = response.decode().partition("\r\n\r\n")
        for line in head.split("\r\n"):
            if line.startswith("Set-Cookie: "):
                self.set_cookie = line
                self.cookie = line.split()[1].rstrip(";")
        return int(head.split()[1]), json.loads(body)

    async def log_in(self):
        self.assertEqual(await self.call("login", {"password": PASSWORD}), (200, {}))

    async def add(self, name="home", way="wireguard", key=WIREGUARD_KEY):
        return await self.call("boxes/add", {"name": name, "way": way, "key": key})

    async def boxes(self):
        return (await self.call("state"))[1]["boxes"]


class CenterTest(CenterCase):
    async def test_nothing_but_health_works_without_a_login(self):
        self.assertEqual((await self.call("health"))[0], 200)
        self.assertEqual((await self.call("state"))[0], 401)
        for path in (
            *("password", "boxes/add", "boxes/code", "boxes/remove", "logout"),
            *("second-factor/new", "second-factor/on", "second-factor/off"),
            *("details", "details/visits", "details/delete", "logs"),
            *("commands/run", "commands/stop", "commands/output"),
        ):
            self.assertEqual((await self.call(path, {}))[0], 401, path)

    async def test_login_and_logout(self):
        await self.log_in()
        self.assertIn("HttpOnly; SameSite=Strict", self.set_cookie)
        cookie = self.cookie
        self.assertEqual((await self.call("state"))[0], 200)
        await self.call("logout", {})
        self.cookie = cookie
        self.assertEqual((await self.call("state"))[0], 401)

    async def test_other_sites_cannot_post(self):
        await self.log_in()
        status, _ = await self.call("boxes/remove", {"id": 1}, kind="text/plain")
        self.assertEqual(status, 415)

    async def test_wrong_passwords_run_out_for_that_visitor_only(self):
        for _ in range(10):
            self.assertEqual((await self.call("login", {"password": "x"}))[0], 403)
        with self.assertLogs("center.login", "WARNING") as logged:
            self.assertEqual((await self.call("login", {"password": PASSWORD}))[0], 429)
        self.assertIn("taking none from 10.0.0.2", logged.output[0])
        self.assertNotIn(PASSWORD, logged.output[0])
        status, _ = await self.call("login", {"password": PASSWORD}, visitor="10.0.0.3")
        self.assertEqual(status, 200)

    async def test_nobody_logs_in_before_a_password_is_set(self):
        self.store.save_password("")
        for guess in ("", PASSWORD):
            status, answer = await self.call("login", {"password": guess})
            self.assertEqual(status, 403)
            self.assertIn("No password is set yet", answer["error"])

    async def test_changing_the_password_logs_others_out(self):
        await self.log_in()
        other = self.cookie
        await self.log_in()
        wrong = {"current": "x", "new": "another password"}
        self.assertEqual((await self.call("password", wrong))[0], 403)
        short = {"current": PASSWORD, "new": "short"}
        self.assertEqual((await self.call("password", short))[0], 400)
        right = {"current": PASSWORD, "new": "another password"}
        self.assertEqual((await self.call("password", right))[0], 200)
        self.assertEqual((await self.call("state"))[0], 200)
        self.cookie = other
        self.assertEqual((await self.call("state"))[0], 401)

    async def test_the_old_password_lets_nobody_in_while_it_is_changed(self):
        for path, field in (("login", "password"), ("password", "current")):
            self.store.save_password(HASHED)
            await self.log_in()
            checking, go_on = threading.Event(), threading.Event()

            def slow(*what):
                checking.set()
                go_on.wait(3)
                return matches(*what)

            with mock.patch("center.login.matches", slow):
                data = {field: PASSWORD, "new": "of somebody else"}
                asked = asyncio.create_task(self.call(path, data))
                await asyncio.to_thread(checking.wait, 3)
                changed = hash_password("another password")
                self.store.save_password(changed)
                go_on.set()
                self.assertEqual((await asked)[0], 403, path)
            self.assertEqual(self.store.password(), changed)
            self.assertEqual((await self.call("state"))[0], 401)

    async def test_a_failure_after_the_change_is_said_and_logged(self):
        await self.log_in()
        full = OSError(28, "No space left on device")
        with (
            mock.patch.object(self.network, "save_peers", side_effect=full),
            self.assertLogs("center.web", "ERROR"),
        ):
            self.assertEqual((await self.add())[0], 500)

    async def test_a_password_set_on_the_server_logs_everyone_out(self):
        await self.log_in()
        self.store.save_password(hash_password("set on the server"))
        self.assertEqual((await self.call("state"))[0], 401)

    def stop_the_clock(self):
        """At the start of a step, whose number this returns."""
        step = int(time.time()) // second_factor.STEP
        clock = mock.patch("center.api.time.time", lambda: step * second_factor.STEP)
        clock.start()
        self.addCleanup(clock.stop)
        return step

    async def turn_on(self, step):
        """Return the secret. This uses up the code of the step."""
        _, offer = await self.call("second-factor/new", {"password": PASSWORD})
        code = second_factor.code_at(offer["secret"], step)
        self.assertEqual(await self.call("second-factor/on", {"code": code}), (200, {}))
        return offer["secret"]

    async def test_the_second_factor_is_asked_for_after_the_password(self):
        step = self.stop_the_clock()
        await self.log_in()
        other = self.cookie
        await self.log_in()
        secret = await self.turn_on(step - 1)
        self.assertTrue((await self.call("state"))[1]["second_factor"])
        mine, self.cookie = self.cookie, other
        self.assertEqual((await self.call("state"))[0], 401)

        self.cookie = ""
        self.assertEqual((await self.call("login", {"password": "x"}))[0], 403)
        self.assertEqual(
            await self.call("login", {"password": PASSWORD}),
            (200, {"needs_code": True}),
        )
        self.assertEqual(self.cookie, "")
        code = second_factor.code_at(secret, step)
        wrong = {"password": "x", "code": code}
        self.assertEqual((await self.call("login", wrong))[0], 403)
        used = {"password": PASSWORD, "code": second_factor.code_at(secret, step - 1)}
        self.assertEqual((await self.call("login", used))[0], 403)
        right = {"password": PASSWORD, "code": code}
        self.assertEqual(await self.call("login", right), (200, {}))
        self.assertEqual((await self.call("state"))[0], 200)
        # Not a second time, by somebody who saw it.
        self.assertEqual((await self.call("login", right))[0], 403)

        self.cookie = mine
        self.assertEqual((await self.call("second-factor/off", {"code": code}))[0], 403)
        code = second_factor.code_at(secret, step + 1)
        self.assertEqual(
            await self.call("second-factor/off", {"code": code}), (200, {})
        )
        self.assertFalse((await self.call("state"))[1]["second_factor"])
        await self.log_in()

    async def test_a_login_that_ended_does_not_come_back(self):
        step = self.stop_the_clock()
        await self.log_in()
        other = self.cookie
        await self.log_in()
        secret = await self.turn_on(step)
        code = second_factor.code_at(secret, step + 1)
        await self.call("second-factor/off", {"code": code})
        self.assertEqual((await self.call("state"))[0], 200)
        self.cookie = other
        self.assertEqual((await self.call("state"))[0], 401)

    async def test_the_second_factor_needs_the_password_and_a_code_to_start(self):
        step = self.stop_the_clock()
        await self.log_in()
        self.assertEqual(
            (await self.call("second-factor/new", {"password": "x"}))[0], 403
        )
        self.assertEqual(
            (await self.call("second-factor/on", {"code": "123456"}))[0], 409
        )
        self.assertEqual(
            (await self.call("second-factor/off", {"code": "123456"}))[0], 409
        )
        status, offer = await self.call("second-factor/new", {"password": PASSWORD})
        self.assertEqual((status, len(offer["qr"])), (200, 37))
        old = second_factor.code_at(offer["secret"], step - 5)
        self.assertEqual((await self.call("second-factor/on", {"code": old}))[0], 403)
        self.assertFalse((await self.call("state"))[1]["second_factor"])
        await self.turn_on(step)
        again = await self.call("second-factor/new", {"password": PASSWORD})
        self.assertEqual(again[0], 409)

    async def test_wrong_codes_run_out_for_everyone(self):
        step = self.stop_the_clock()
        await self.log_in()
        secret = await self.turn_on(step - 1)
        old = {"password": PASSWORD, "code": second_factor.code_at(secret, step - 5)}
        for visitor in range(5):
            status, _ = await self.call("login", old, visitor=f"10.0.0.{visitor}")
            self.assertEqual(status, 403)
        right = {"password": PASSWORD, "code": second_factor.code_at(secret, step)}
        status, _ = await self.call("login", right, visitor="10.0.0.9")
        self.assertEqual(status, 429)

    async def test_a_lost_phone_is_no_lockout_and_logs_everyone_out(self):
        step = self.stop_the_clock()
        await self.log_in()
        await self.turn_on(step)
        # What `python -m center second-factor off` does.
        self.store.save_second_factor("", 0)
        self.assertEqual((await self.call("state"))[0], 401)
        await self.log_in()

    async def test_adding_a_box_gives_a_code_that_is_not_kept(self):
        await self.log_in()
        status, answer = await self.add(" home ")
        self.assertEqual(status, 200)
        self.assertRegex(answer["code"], rf"^s4mb2-{FINGERPRINT}-box-1-[\w-]{{43}}$")
        (box,) = await self.boxes()
        self.assertEqual((box["name"], box["way"]), ("home", "wireguard"))
        self.assertAlmostEqual(box["code_expires"], time.time() + CODE_SECONDS, delta=5)
        self.assertNotIn("code_hash", box)
        with open(self.path, "rb") as file:
            content = file.read()
        secret = secret_of(answer)
        self.assertNotIn(secret.encode(), content)
        self.assertIn(hash_secret(secret).encode(), content)

    async def test_a_new_code_replaces_the_old_one(self):
        await self.log_in()
        first = (await self.add())[1]["code"]
        (box,) = await self.boxes()
        status, answer = await self.call("boxes/code", {"id": box["id"]})
        self.assertEqual(status, 200)
        self.assertNotEqual(answer["code"], first)
        with opened(self.path) as db:
            hashes = db.execute("SELECT code_hash FROM boxes").fetchall()
        self.assertEqual(hashes, [(hash_secret(secret_of(answer)),)])
        self.assertEqual((await self.call("boxes/code", {"id": 99}))[0], 404)

    async def test_no_codes_before_boxes_can_use_them(self):
        await self.log_in()
        self.store.save_fingerprint("")
        self.assertEqual((await self.add())[0], 503)

    async def test_a_code_comes_with_where_to_use_it(self):
        await self.log_in()
        for way, key in (("https", ""), ("wireguard", WIREGUARD_KEY), ("tunnel", "")):
            status, answer = await self.add(way, way, key)
            self.assertEqual((status, answer["host"]), (200, HOSTS[way]))
        for box in await self.boxes():
            _, answer = await self.call("boxes/code", {"id": box["id"]})
            self.assertEqual(answer["host"], HOSTS[box["way"]])

    async def test_https_needs_to_know_where_boxes_find_it(self):
        await self.log_in()
        self.hosts["https"] = ""
        status, answer = await self.add("office", "https", "")
        self.assertEqual(status, 409)
        self.assertIn("CONTROL_CENTER_HOST", answer["error"])
        self.assertEqual(await self.boxes(), [])

    async def test_a_box_gets_a_place_in_the_wireguard_network(self):
        await self.log_in()
        self.store.add_device("laptop", other_key(1))
        way_in = {
            "address": "10.77.0.16",
            "center_address": "10.77.0.1",
            "center_key": CENTER_KEY,
            "center_endpoint": "control.example.com:51820",
        }
        self.assertEqual((await self.add())[1]["tunnel"], way_in)
        self.assertNotIn("tunnel", (await self.add("office", "https", ""))[1])
        (home, _) = await self.boxes()
        _, answer = await self.call("boxes/code", {"id": home["id"]})
        self.assertEqual(answer["tunnel"], way_in)
        self.assertEqual(self.network.peers(), {WIREGUARD_KEY: 16, other_key(1): 2})
        await self.call("boxes/remove", {"id": home["id"]})
        self.assertEqual(self.network.peers(), {other_key(1): 2})
        # The place is free again.
        answer = (await self.add("garage", key=other_key(2)))[1]
        self.assertEqual(answer["tunnel"]["address"], "10.77.0.16")

    async def test_a_box_that_moves_to_wireguard_is_let_in_and_shown_so(self):
        await self.log_in()
        await self.add("home", "ssh", SSH_KEY)
        self.store.move_to_tunnel(1, WIREGUARD_KEY, 1.0)
        self.assertEqual(self.network.peers(), {})
        full = OSError("disk full")
        with mock.patch.object(self.network, "save_peers", side_effect=full):
            with self.assertRaises(OSError):
                self.joining.let_in_moved()
        self.joining.let_in_moved()
        self.assertEqual(self.network.peers(), {WIREGUARD_KEY: 16})
        with mock.patch.object(self.network, "save_peers") as save:
            self.joining.let_in_moved()
        save.assert_not_called()
        self.assertEqual((await self.boxes())[0]["way"], "ssh")
        self.store.allow_only_tunnel(1)
        self.assertEqual((await self.boxes())[0]["way"], "wireguard")
        connection = (await self.call("details", {"box": 1}))[1]["connection"]
        self.assertEqual(
            (connection["way"], connection["key"], connection["host"]),
            ("wireguard", WIREGUARD_KEY, "10.77.0.1"),
        )
        self.assertNotIn("moved_key", connection)
        # A new code is for the way that it was added with, whose key stays good for that.
        _, answer = await self.call("boxes/code", {"id": 1})
        self.assertEqual(answer["host"], "172.17.0.1")
        self.assertIn("ssh", answer)
        self.assertEqual(self.ssh.keys(), [SSH_KEY])
        self.assertEqual((await self.add("office"))[0], 409)  # the same key

    async def test_wireguard_needs_its_key_and_the_servers_name(self):
        await self.log_in()
        self.hosts["https"] = ""
        self.assertEqual((await self.add())[0], 409)
        self.hosts["https"] = self.network.server = "2001:db8::1"
        os.remove(self.network._public_key)
        self.assertEqual((await self.add())[0], 503)
        self.assertEqual(await self.boxes(), [])
        self.network.save_public_key(CENTER_KEY)
        tunnel = (await self.add())[1]["tunnel"]
        self.assertEqual(tunnel["center_endpoint"], "[2001:db8::1]:51820")
        self.network.port = 51821
        tunnel = (await self.add("office", key=other_key(1)))[1]["tunnel"]
        self.assertEqual(tunnel["center_endpoint"], "[2001:db8::1]:51821")

    async def test_a_box_that_uses_ssh_is_let_in_until_it_is_removed(self):
        await self.log_in()
        self.assertEqual(self.ssh.keys(), [])
        status, answer = await self.add(way="ssh", key=SSH_KEY)
        self.assertEqual((status, answer["host"]), (200, "172.17.0.1"))
        login = {
            "server": "control.example.com",
            "port": 2222,
            "host_key": HOST_KEY,
        }
        self.assertEqual(answer["ssh"], login)
        self.assertNotIn("tunnel", answer)
        self.assertEqual(self.ssh.keys(), [SSH_KEY])
        self.assertEqual(self.network.peers(), {})
        box = (await self.boxes())[0]["id"]
        _, answer = await self.call("boxes/code", {"id": box})
        self.assertEqual(answer["ssh"], login)
        await self.call("boxes/remove", {"id": box})
        self.assertEqual(self.ssh.keys(), [])

    async def test_nothing_but_keys_gets_from_the_other_parts_into_commands(self):
        await self.log_in()
        bad = "\nEND\ntouch /tmp/x #"
        self.ssh.save_host_key(HOST_KEY + bad)
        self.network.save_public_key(CENTER_KEY + bad)
        _, answer = await self.add(way="ssh", key=SSH_KEY)
        self.assertEqual(answer["ssh"]["host_key"], HOST_KEY)
        with self.assertLogs("center.web", "ERROR"):
            self.assertEqual((await self.add("office"))[0], 500)
        self.assertEqual(len(await self.boxes()), 1)

    def test_a_shared_file_is_never_written_through_a_link(self):
        with tempfile.TemporaryDirectory() as folder:
            database = Path(folder) / "center.db"
            database.write_text("precious")
            os.symlink(database, Path(folder) / "peers.json.new")
            shared = Path(folder) / "peers.json"
            replace_file(str(shared), "{}")
            self.assertEqual(database.read_text(), "precious")
            self.assertEqual(shared.read_text(), "{}")
            self.assertEqual(stat.S_IMODE(shared.stat().st_mode), 0o644)
            self.assertEqual(len(os.listdir(folder)), 3)

    async def test_ssh_needs_its_part_and_the_servers_name(self):
        await self.log_in()
        self.ssh.save_host_key("")
        self.assertEqual((await self.add(way="ssh", key=SSH_KEY))[0], 503)
        self.ssh.save_host_key(HOST_KEY)
        self.hosts["https"] = ""
        self.assertEqual((await self.add(way="ssh", key=SSH_KEY))[0], 409)
        self.assertEqual(await self.boxes(), [])

    def test_the_ssh_login_takes_nothing_but_keys(self):
        self.assertEqual(authorized([SSH_KEY]), f"restrict,port-forwarding {SSH_KEY}\n")
        for key in (f'command="reboot" {SSH_KEY}', "ssh-rsa AAAA", ""):
            with self.assertRaises(ValueError):
                authorized([key])

    async def test_devices_and_boxes_do_not_share_keys_or_run_out_unnoticed(self):
        await self.log_in()
        await self.add()
        with self.assertRaisesRegex(Taken, "home"):
            self.store.add_device("laptop", WIREGUARD_KEY)
        for number in range(14):
            self.store.add_device(f"device {number}", other_key(number))
        with self.assertRaisesRegex(Taken, "no room"):
            self.store.add_device("one more", other_key(99))
        self.assertEqual((await self.add("office", key=other_key(3)))[0], 409)
        self.assertTrue(self.store.remove_device("Device 5"))
        self.assertFalse(self.store.remove_device("Device 5"))
        self.assertEqual(self.store.add_device("one more", other_key(99)), 7)
        with self.assertRaises(Taken):
            self.store.add_device("ONE MORE", other_key(5))

    def test_the_tunnel_takes_nothing_but_peers(self):
        text = settings("secret", {WIREGUARD_KEY: 16}, self.network)
        self.assertIn(f"PublicKey = {WIREGUARD_KEY}\nAllowedIPs = 10.77.0.16/32", text)
        for key, host in (
            (WIREGUARD_KEY, 1), (WIREGUARD_KEY, 255), (WIREGUARD_KEY, "16/0"),
            (WIREGUARD_KEY + "\nAllowedIPs = 0.0.0.0/0", 16),
        ):  # fmt: skip
            with self.assertRaises(ValueError):
                settings("secret", {key: host}, self.network)
        for address in ("10.77.0.2", "8.8.8.1", "x"):
            with self.assertRaises(ValueError):
                Network(address, "", "")

    def test_the_tunnel_knows_the_machines_own_network(self):
        with tempfile.TemporaryDirectory() as folder:
            os.makedirs(f"{folder}/eth0")
            self.assertFalse(on_the_machines_network(folder))
            os.makedirs(f"{folder}/docker0/bridge")
            self.assertTrue(on_the_machines_network(folder))

    async def test_a_database_from_the_first_version_is_brought_up_to_date(self):
        path = self.path + ".old"
        with opened(path) as db:
            for statement in VERSIONS[0]:
                db.execute(statement)
            db.execute(
                "INSERT INTO boxes (name, folded, way, key, added, code_hash, code_expires) "
                "VALUES ('home', 'home', 'tunnel', '', 1, 'x', 2), "
                "('a', 'a', 'wireguard', 'k1', 1, 'y', 2), "
                "('b', 'b', 'wireguard', 'k2', 1, 'z', 2)"
            )
            db.execute("PRAGMA user_version = 1")
            db.commit()
        store = Store(path)
        self.addCleanup(store.close)
        self.assertEqual(store.peers(), {"k1": 16, "k2": 17})
        box = store.boxes()[-1]
        self.assertEqual(
            (box["name"], box["joined"], box["seen"]), ("home", False, None)
        )

    async def test_only_public_keys_are_taken(self):
        await self.log_in()
        cut = SSH_KEY[:-8]
        for way, key in (
            ("wireguard", ""),
            ("wireguard", SSH_KEY),
            ("wireguard", WIREGUARD_KEY[:-4]),
            ("wireguard", WIREGUARD_KEY + "\nPostUp = reboot"),
            ("ssh", ""),
            ("ssh", "ssh-ed25519"),
            ("ssh", WIREGUARD_KEY),
            ("ssh", cut),
            ("ssh", 'command="reboot" ' + SSH_KEY),
            ("ssh", SSH_KEY.replace("ssh-ed25519", "ssh-rsa")),
            ("telnet", ""),
        ):
            self.assertEqual((await self.add(way=way, key=key))[0], 400, (way, key))
        self.assertEqual(await self.boxes(), [])

    async def test_an_ssh_key_is_kept_without_what_follows_it(self):
        await self.log_in()
        status, _ = await self.add(way="ssh", key=f"{SSH_KEY} me@box\nssh-rsa more")
        self.assertEqual(status, 200)
        with opened(self.path) as db:
            self.assertEqual(
                db.execute("SELECT key FROM boxes").fetchall(), [(SSH_KEY,)]
            )

    async def test_names_and_keys_are_not_used_twice(self):
        await self.log_in()
        self.assertEqual((await self.add("Home"))[0], 200)
        self.assertEqual((await self.add("home", "tunnel", ""))[0], 409)
        self.assertEqual((await self.add("office"))[0], 409)
        # A tunnel of the owner's has no key here, so there can be several.
        self.assertEqual((await self.add("office", "tunnel", ""))[0], 200)
        self.assertEqual((await self.add("garage", "tunnel", ""))[0], 200)
        names = [box["name"] for box in await self.boxes()]
        self.assertEqual(names, ["garage", "Home", "office"])

    async def test_names_that_are_refused(self):
        await self.log_in()
        for name in ("", "  ", "x" * 41, "a\nb"):
            self.assertEqual((await self.add(name))[0], 400, name)
        self.assertEqual((await self.add("half \ud800"))[0], 200)

    async def test_a_removed_box_is_gone_and_its_number_not_used_again(self):
        await self.log_in()
        await self.add()
        (box,) = await self.boxes()
        self.assertEqual((await self.call("boxes/remove", {"id": box["id"]}))[0], 200)
        self.assertEqual(await self.boxes(), [])
        await self.add()
        self.assertNotEqual((await self.boxes())[0]["id"], box["id"])
        for wrong in ("1", True, -1, 2**63, None):
            status, _ = await self.call("boxes/remove", {"id": wrong})
            self.assertEqual(status, 400, wrong)

    async def test_what_it_knows_survives_a_restart(self):
        await self.log_in()
        await self.add()
        with_restart = Store(self.path)
        self.addCleanup(with_restart.close)
        self.assertEqual([box["name"] for box in with_restart.boxes()], ["home"])
        self.assertEqual(stat.S_IMODE(os.stat(self.path).st_mode), 0o600)

    async def test_nonsense_is_refused(self):
        for request, status in (
            (b"nonsense\r\n\r\n", 400),
            (b"POST /api/login HTTP/1.1\r\nContent-Length: 99999\r\n\r\n", 413),
            (b"POST /api/login HTTP/1.1\r\nContent-Length: -1\r\n\r\n", 400),
        ):
            reader, writer = await asyncio.open_unix_connection(self.socket)
            writer.write(request)
            self.assertEqual(int((await reader.read()).split()[1]), status)
            writer.close()


def secret_of(answer):
    return answer["code"].split("-", 2)[2]


def other_key(number):
    return base64.b64encode(bytes([number]) * 32).decode()


def opened(path):
    """A second look at the file, from outside."""
    return contextlib.closing(sqlite3.connect(path))


if __name__ == "__main__":
    unittest.main()
