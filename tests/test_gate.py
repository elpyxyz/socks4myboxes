"""What boxes connect to, over real TLS and with real certificates."""

import asyncio
import base64
import contextlib
import hashlib
import hmac
import json
import os
import socket
import ssl
import subprocess
import tempfile
import time
import unittest
from unittest import mock

from center import authority
from center.authority import Authority, AuthorityClient
from center.boxes import CODE_SECONDS, hash_secret
from center.certificates import OpensslError, openssl
from center.gate import Gate
from center.network import Network
from center.records import Records, RecordsClient
from center.store import Store

SECRET = "s" * 43
WIREGUARD_KEY = base64.b64encode(bytes(32)).decode()
ADDRESSES = ["control.example.com", "127.0.0.1"]
REPORT = {
    "version": "0.1.0", "started": 1798223162, "open": 12, "opened": 340,
    "sent": 1048576, "received": 73400320, "users": 3, "needs_login": True, "local": False,
}  # fmt: skip
KEPT = REPORT | {
    "detailed": False, "allows_orders": False, "allows_commands": False, "system": None,
}  # fmt: skip


class Box:
    """The box's side, as in socks4mybox/agent.py."""

    def __init__(self, folder, name):
        self.key = os.path.join(folder, f"{name}.key")
        self.file = os.path.join(folder, f"{name}.pem")
        self.request = subprocess.run(
            ["openssl", "req", "-new", "-nodes", "-newkey", "ec", "-pkeyopt",
             "ec_paramgen_curve:prime256v1", "-subj", "/CN=box-1-1", "-keyout", self.key],
            capture_output=True, text=True, check=True,
        ).stdout  # fmt: skip

    def keep(self, certificate):
        with open(self.file, "w") as file:
            file.write(certificate)

    def renewal(self, request):
        """What it asks for a new certificate with."""
        return {"signed": sign(request, self.key, self.file)}


def sign(text, key, certificate):
    return openssl(
        *("cms", "-sign", "-binary", "-nodetach", "-nosmimecap", "-outform", "PEM"),
        *("-signer", certificate, "-inkey", key),
        given=text,
    )


def prove(secret, request):
    key = hashlib.sha256(secret.encode()).hexdigest()
    return hmac.new(key.encode(), request.encode(), hashlib.sha256).hexdigest()


def network_in(folder):
    """The WireGuard network, as if the tunnel had started."""
    wireguard = Network("10.77.0.1", "control.example.com", folder)
    wireguard.save_public_key(WIREGUARD_KEY)
    return wireguard


class GateTest(unittest.IsolatedAsyncioTestCase):
    @classmethod
    def setUpClass(cls):
        folder = tempfile.TemporaryDirectory()
        cls.addClassCleanup(folder.cleanup)
        cls.folder = folder.name
        cls.authority = Authority(cls.folder, ADDRESSES)
        cls.box, cls.other = Box(cls.folder, "box"), Box(cls.folder, "other")

    async def asyncSetUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.store = Store(os.path.join(folder.name, "center.db"))
        self.addCleanup(self.store.close)
        # As in compose.yaml: the gate has only the socket of the records, which have the
        # database and the socket of the authority, which has the key.
        self.signing = os.path.join(folder.name, "authority.sock")
        await self.authority.start(self.signing)
        self.addCleanup(self.authority.close)
        self.socket = os.path.join(folder.name, "records.sock")
        self.records = Records(
            self.store, AuthorityClient(self.signing), network_in(folder.name), 7443
        )
        await self.records.start(self.socket)
        self.addCleanup(self.records.close)
        self.gate = Gate(RecordsClient(self.socket))
        await self.gate.renew()
        self.port = self.gate.start("127.0.0.1", 0)
        self.addCleanup(self.gate.close)
        self.names = {}  # of the boxes, by the secret in their code
        self.add("home", SECRET)

    def add(self, name, secret, seconds=CODE_SECONDS):
        now = time.time()
        box = self.store.add_box(name, "https", "", now)
        self.store.replace_code(box, hash_secret(secret), now + seconds)
        self.names[secret] = f"box-{box}"

    async def connect(self, box=None, host="127.0.0.1"):
        """Checks the server as a box does."""
        tls = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        tls.load_verify_locations(cadata=self.authority.pem)
        if box:
            tls.load_cert_chain(box.file, box.key)
        return await asyncio.open_connection(
            "127.0.0.1", self.port, ssl=tls, server_hostname=host
        )

    async def ask(self, path, data=None, box=None, host="127.0.0.1"):
        """Return the status and the body."""
        body = b"" if data is None else json.dumps(data).encode()
        reader, writer = await self.connect(box, host)
        writer.write(
            f"{'GET' if data is None else 'POST'} /v1/{path} HTTP/1.0\r\n"
            f"Content-Type: application/json\r\nContent-Length: {len(body)}\r\n\r\n".encode()
            + body
        )
        try:
            async with asyncio.timeout(10):
                head, _, body = (await reader.read()).decode().partition("\r\n\r\n")
        finally:
            writer.close()
        return int(head.split()[1]), body

    async def join(self, box, secret=SECRET):
        joining = {
            "box": self.names.get(secret, "box-1"),
            "request": box.request,
            "proof": prove(secret, box.request),
        }
        status, body = await self.ask("join", joining)
        if status == 200:
            box.keep(json.loads(body)["certificate"])
        return status

    async def report(self, box, **changed):
        return (await self.ask("report", REPORT | changed, box))[0]

    async def test_a_box_joins_and_reports(self):
        self.assertEqual(await self.ask("ca"), (200, self.authority.pem))
        self.assertFalse(self.store.boxes()[0]["joined"])
        self.assertEqual(await self.join(self.box), 200)
        (home,) = self.store.boxes()
        self.assertTrue(home["joined"])
        self.assertIsNone(home["report"])
        self.assertEqual(await self.report(self.box, more="from a newer box"), 200)
        (home,) = self.store.boxes()
        self.assertEqual(home["report"], KEPT)
        self.assertAlmostEqual(home["seen"], time.time(), delta=5)
        system = {
            "os": "Alpine Linux v3.24", "os_id": "alpine", "os_like": None,
            "arch": "aarch64", "booted": 1798000000,
        }  # fmt: skip
        self.assertEqual(await self.report(self.box, system=system), 200)
        self.assertEqual(self.store.boxes()[0]["report"], KEPT | {"system": system})

    async def test_it_knows_how_a_box_connects(self):
        await self.join(self.box)
        self.assertIsNone(self.store.connection(1)["certificate_ends"])
        with mock.patch("center.gate.seen_address", lambda address: f"from {address}"):
            await self.report(self.box)
        connection = self.store.connection(1)
        self.assertEqual(connection["address"], "from 127.0.0.1")
        month = authority.BOX_DAYS * 24 * 60 * 60
        self.assertAlmostEqual(
            connection["certificate_ends"], time.time() + month, delta=60
        )
        await self.report(self.box)
        self.assertEqual(self.store.connection(1)["address"], "")  # says nothing

    async def test_a_box_moves_to_wireguard_and_then_has_no_other_way(self):
        await self.join(self.box)
        key = base64.b64encode(bytes(range(32))).decode()
        content = json.dumps({"wireguard_key": key, "time": time.time()})
        self.assertEqual((await self.ask("wireguard", {}))[0], 401)
        self.assertEqual((await self.ask("wireguard", {}, self.box))[0], 400)
        status, body = await self.ask(
            "wireguard", self.box.renewal(content), self.box
        )
        self.assertEqual(status, 200)
        self.assertIn("BEGIN CMS", json.loads(body)["signed"])
        # Until it has reported through the tunnel, the old way stays open.
        self.assertEqual(await self.report(self.box), 200)
        with mock.patch("center.gate.seen_address", lambda _: "10.77.0.16"):
            self.assertEqual(await self.report(self.box), 200)
            self.assertEqual(await self.report(self.box), 200)
        for path in ("report", "orders", "renew", "wireguard"):
            asking = self.ask(path, REPORT | self.box.renewal("x"), self.box)
            self.assertEqual((await asking)[0], 403, path)
        self.assertEqual((await self.ask("ca"))[0], 200)
        # A new code is the way back.
        self.store.replace_code(1, hash_secret("again"), time.time() + 60)
        self.names["again"] = "box-1"
        self.assertEqual(await self.report(self.box), 403)
        self.assertEqual(await self.join(self.box, "again"), 200)
        self.assertEqual(await self.report(self.box), 200)

    async def test_details_are_stored_only_with_a_second_factor(self):
        await self.join(self.box)
        now = time.time()
        event = {
            "id": 1, "kind": "closed", "client": "192.0.2.7:50311", "user": "alice",
            "target": "example.org:443", "detail": "", "sent": 9, "received": 4,
            "seconds": 2.5, "time": now - 5,
        }  # fmt: skip
        details = {"users": ["alice", "bob"], "connections": [], "events": [event]}
        report = without(REPORT, "open") | details
        self.assertEqual((await self.ask("report", report, self.box))[0], 200)
        self.assertEqual(
            self.store.boxes()[0]["report"],
            KEPT | {"users": 2, "open": 0, "detailed": True},
        )
        self.assertEqual(self.store.details.of(1, now)["users"], [])
        self.store.save_second_factor("SECRET", 0)
        self.assertEqual((await self.ask("report", report, self.box))[0], 200)
        names = [user["name"] for user in self.store.details.of(1, now)["users"]]
        self.assertEqual(names, ["alice", "bob"])
        (visit,) = self.store.details.visits(1, "alice", now, 0, 10)["visits"]
        self.assertEqual(visit["target"], "example.org:443")

    async def test_reports_may_count_the_users_and_name_none(self):
        """As a box sends it that is set to send only totals, and then everything."""
        await self.join(self.box)
        totals = without(REPORT, "users") | {"report": "totals", "user_count": 3}
        status, _ = await self.ask("report", totals, self.box)
        self.assertEqual(status, 200)
        self.assertEqual(self.store.boxes()[0]["report"], KEPT)
        everything = totals | {
            "report": "all", "users": ["alice", "bob"], "user_count": 2, "connections": [],
            "open": 0,
        }  # fmt: skip
        status, _ = await self.ask("report", everything, self.box)
        self.assertEqual(status, 200)
        self.assertEqual(
            self.store.boxes()[0]["report"],
            KEPT | {"users": 2, "open": 0, "detailed": True},
        )

    async def allow_orders(self):
        await self.join(self.box)
        self.assertEqual(await self.report(self.box, orders="allow"), 200)

    def order(self, seconds_ago=0):
        values = {"user": "bob"}
        when = time.time() - seconds_ago
        return self.store.orders.give(1, when, "remove_user", "bob", values)

    async def orders(self):
        status, body = await self.ask("orders", {}, self.box)
        self.assertEqual(status, 200)
        return json.loads(body)["orders"]

    async def test_a_box_waits_for_an_order_and_gets_it_once(self):
        await self.allow_orders()
        self.assertTrue(self.store.boxes()[0]["report"]["allows_orders"])
        self.order(seconds_ago=40)  # you have given up on that one
        waiting = asyncio.create_task(self.orders())
        await asyncio.sleep(0.3)
        self.assertFalse(waiting.done())
        number = self.order()
        self.assertEqual(
            await waiting, [{"id": number, "action": "remove_user", "user": "bob"}]
        )
        with mock.patch("center.gate.WAIT_SECONDS", 0):
            self.assertEqual(await self.orders(), [])
        self.assertEqual(self.store.orders.state(number, time.time()), ("waiting", ""))
        done = [
            {"id": number, "error": "No\nuser."},
            {"id": "x"},
            {"id": 1, "error": ""},
        ]
        await self.report(self.box, done=done)
        self.assertEqual(
            self.store.orders.state(number, time.time()), ("failed", "No\ufffduser.")
        )
        self.assertEqual(self.store.orders.state(1, time.time()), ("missed", ""))

    async def test_a_box_cannot_answer_for_another(self):
        await self.allow_orders()
        number = self.order()
        await self.orders()
        self.add("other", "t" * 43)
        await self.join(self.other, "t" * 43)
        await self.report(self.other, done=[{"id": number, "error": ""}])
        self.assertEqual(self.store.orders.state(number, time.time())[0], "waiting")
        self.assertEqual(self.store.orders.state(number, time.time() + 90)[0], "unknown")

    async def test_a_box_that_hung_up_leaves_the_orders_and_can_come_back(self):
        await self.allow_orders()
        _, writer = await self.connect(self.box)
        writer.write(
            b"POST /v1/orders HTTP/1.0\r\nContent-Type: application/json\r\n"
            b"Content-Length: 2\r\n\r\n{}"
        )
        await asyncio.sleep(0.2)
        writer.close()
        # Such as the last report before it stops.
        self.assertEqual(await self.report(self.box), 200)
        number = self.order()
        self.assertEqual([order["id"] for order in await self.orders()], [number])

    async def test_only_so_many_boxes_wait(self):
        await self.allow_orders()
        with mock.patch("center.gate.MOST_WAITING", 0):
            self.assertEqual(await self.orders(), [])

    async def test_a_box_can_report_while_it_waits_for_orders(self):
        await self.allow_orders()
        waiting = asyncio.create_task(self.orders())
        await asyncio.sleep(0.3)
        # What came of a command, for example. The second one waits for the first.
        reports = await asyncio.gather(self.report(self.box), self.report(self.box))
        self.assertEqual(reports, [200, 200])
        self.assertFalse(waiting.done())
        number = self.order()
        self.assertEqual([order["id"] for order in await waiting], [number])

    async def test_only_the_last_to_ask_gets_an_order(self):
        # The first can be from before the box lost its connection, and nobody reads it.
        await self.allow_orders()
        first = asyncio.create_task(self.orders())
        await asyncio.sleep(0.3)
        last = asyncio.create_task(self.orders())
        self.assertEqual(await asyncio.wait_for(first, 5), [])
        number = self.order()
        self.assertEqual([order["id"] for order in await last], [number])

    async def test_strangers_get_no_orders(self):
        self.assertEqual((await self.ask("orders", {}))[0], 401)
        await self.join(self.box)
        self.store.remove_box(1)
        self.assertEqual((await self.ask("orders", {}, self.box))[0], 403)

    async def test_without_the_records_boxes_are_told_to_come_back(self):
        await self.join(self.box)
        self.records.close()
        with self.assertLogs("center.inside", "ERROR"):
            self.assertEqual(await self.report(self.box), 503)
            self.assertEqual(await self.report(self.box, more="x" * 60_000), 503)
            self.assertEqual(await self.join(self.other), 503)
        self.assertEqual((await self.ask("ca"))[0], 200)
        await self.records.start(self.socket)
        self.assertEqual(await self.report(self.box), 200)

    async def test_without_the_authority_boxes_still_report(self):
        await self.join(self.box)
        self.authority.close()
        renewal = self.box.renewal(self.box.request)
        with self.assertLogs("center.inside", "ERROR"):
            self.assertEqual((await self.ask("renew", renewal, self.box))[0], 503)
        self.assertEqual(await self.report(self.box), 200)

    async def test_a_code_is_not_used_up_without_a_certificate(self):
        self.authority.close()
        with self.assertLogs("center.inside", "ERROR"):
            self.assertEqual(await self.join(self.other), 503)
        await self.authority.start(self.signing)
        # In the form of a request, but openssl refuses it.
        head, _, tail = self.box.request.partition("\n")
        self.other.request, real = f"{head}\nAAAA{tail}", self.other.request
        try:
            with self.assertLogs("center.authority", "WARNING"):
                self.assertEqual(await self.join(self.other), 400)
        finally:
            self.other.request = real
        # The box started again meanwhile, so it has another key.
        self.assertEqual(await self.join(self.box), 200)
        self.assertEqual(await self.report(self.box), 200)

    async def test_the_gate_keeps_its_certificate_until_it_gets_a_new_one(self):
        with (
            mock.patch("center.gate.NEW_CERTIFICATE_SECONDS", 0.1),
            mock.patch("center.gate.CHECK_SECONDS", 0.1),
        ):
            self.gate.close()
            with socket.create_server(("127.0.0.1", 0)) as free:
                self.port = free.getsockname()[1]
            running = asyncio.create_task(self.gate.run("127.0.0.1", self.port))
            self.addCleanup(running.cancel)
            await asyncio.sleep(0.5)
            first = await self.serial_number()
            await asyncio.sleep(0.5)
            self.assertNotEqual(await self.serial_number(), first)
            self.records.close()
            with self.assertLogs("center", "ERROR"):
                await asyncio.sleep(0.5)
                kept = await self.serial_number()
                await asyncio.sleep(0.5)
                self.assertEqual(await self.serial_number(), kept)
                # openssl can fail too, or there is no room for its files.
                for error in (OpensslError("no"), OSError("no"), ssl.SSLError("no")):
                    with mock.patch("center.gate.server_tls", side_effect=error):
                        await asyncio.sleep(0.2)
                self.assertFalse(running.done())
            await self.records.start(self.socket)
            await asyncio.sleep(0.5)
            self.assertNotEqual(await self.serial_number(), kept)

    async def serial_number(self):
        """Of the certificate that the gate shows."""
        _, writer = await self.connect()
        writer.close()
        return writer.get_extra_info("peercert")["serialNumber"]

    async def test_strangers_cannot_send_much(self):
        status, _ = await self.ask("join", {"secret": "x" * 20_000})
        self.assertEqual(status, 413)

    async def test_a_removed_box_cannot_send_much_either(self):
        await self.join(self.box)
        self.store.remove_box(1)
        self.assertEqual(await self.report(self.box, more="x" * 20_000), 413)

    async def test_a_box_gets_one_answer_at_a_time(self):
        await self.join(self.box)
        reader, writer = await self.connect(self.box)
        self.addCleanup(writer.close)
        body = json.dumps(REPORT).encode()
        writer.write(
            b"POST /v1/report HTTP/1.0\r\nContent-Type: application/json\r\n"
            b"Content-Length: %d\r\n\r\n" % len(body)
        )
        await asyncio.sleep(0.2)
        self.assertEqual(await self.report(self.box), 429)
        writer.write(body)
        self.assertIn(b" 200 ", await reader.readline())
        self.assertEqual(await self.report(self.box), 200)

    async def test_a_box_can_hold_only_a_few_connections(self):
        await self.join(self.box)
        held = [await self.connect(self.box) for _ in range(3)]
        await asyncio.sleep(0.2)
        with self.assertLogs("center.gate", "WARNING") as logged:
            reader, writer = await self.connect(self.box)
            async with asyncio.timeout(1):
                with contextlib.suppress(ConnectionError):  # it is cut off
                    self.assertEqual(await reader.read(), b"")
        self.assertIn("box 1 has too many connections", logged.output[0])
        for _, each in [*held, (reader, writer)]:
            each.close()
        await asyncio.sleep(0.2)
        self.assertEqual(await self.report(self.box), 200)

    async def test_silent_strangers_take_up_only_so_many_places(self):
        with mock.patch("center.gate.PLACES", 2, create=True):
            gate = Gate(RecordsClient(self.socket))
        await gate.renew()
        self.port = gate.start("127.0.0.1", 0)
        self.addCleanup(gate.close)
        silent = [
            await asyncio.open_connection("127.0.0.1", self.port) for _ in range(2)
        ]
        waiting = asyncio.create_task(self.ask("ca"))
        done, _ = await asyncio.wait([waiting], timeout=0.5)
        self.assertFalse(done)
        for _, writer in silent:
            writer.close()
        self.assertEqual((await waiting)[0], 200)

    async def test_strangers_have_to_be_quick(self):
        with mock.patch("center.gate.STRANGER_TIMEOUT", 0.2, create=True):
            reader, writer = await self.connect()
            self.addCleanup(writer.close)
            async with asyncio.timeout(3):
                self.assertEqual(await reader.read(), b"")

    async def test_the_server_has_all_its_names_and_no_others(self):
        self.assertEqual((await self.ask("ca", host="control.example.com"))[0], 200)
        with self.assertRaises(ssl.SSLCertVerificationError):
            await self.ask("ca", host="other.example.com")

    async def test_which_box_it_is_does_not_come_from_the_request(self):
        """Every request here says that it is box 1."""
        self.add("office", "o" * 43)
        self.assertEqual(await self.join(self.other, "o" * 43), 200)
        self.assertEqual(await self.report(self.other), 200)
        home, office = self.store.boxes()
        self.assertIsNone(home["report"])
        self.assertEqual(office["report"], KEPT)

    async def test_a_code_is_good_for_one_key(self):
        self.assertEqual(await self.join(self.box), 200)
        self.assertEqual(await self.join(self.other), 403)
        self.assertEqual(await self.join(self.box), 200)  # its answer may have got lost
        self.assertEqual(await self.report(self.box), 200)
        self.assertEqual(self.store.boxes()[0]["code_expires"], 0)
        with mock.patch(
            "center.records.time.time", return_value=time.time() + CODE_SECONDS + 1
        ):
            self.assertEqual(await self.join(self.box), 403)

    async def test_boxes_from_before_the_proofs_are_told_to_update(self):
        old = {"secret": SECRET, "request": self.box.request}
        with self.assertLogs("center.gate", "WARNING"):
            self.assertEqual((await self.ask("join", old))[0], 400)
        await self.join(self.box)
        with self.assertLogs("center.gate", "WARNING"):
            self.assertEqual((await self.ask("renew", old, self.box))[0], 400)
        self.assertEqual(await self.report(self.box), 200)

    async def test_a_stranger_can_hold_only_so_many_connections(self):
        def silent():
            return asyncio.open_connection("127.0.0.1", self.port)

        await self.join(self.box)
        with (
            mock.patch("center.gate.seen_address", lambda _: "192.0.2.7"),
            mock.patch("center.gate.MOST_STRANGERS", 2),
        ):
            # A box does not count once it has shown its certificate.
            _, known = await self.connect(self.box)
            await asyncio.sleep(0.1)
            held = [(await silent())[1] for _ in range(2)]
            with self.assertLogs("center.gate", "WARNING") as logged:
                reader, turned_away = await silent()
                async with asyncio.timeout(3):
                    self.assertEqual(await reader.read(), b"")
            self.assertIn("too many connections at once from 192.0.2.7", logged.output[0])
            with mock.patch("center.gate.seen_address", lambda _: "192.0.2.8"):
                self.assertEqual((await self.ask("ca"))[0], 200)
            # Those whose address nobody can tell are not counted as one.
            with mock.patch("center.gate.seen_address", lambda _: ""):
                held += [(await silent())[1] for _ in range(3)]
                self.assertEqual((await self.ask("ca"))[0], 200)
            for writer in (known, turned_away, *held):
                writer.close()
            await asyncio.sleep(0.2)
            self.assertEqual((await self.ask("ca"))[0], 200)
        async with asyncio.timeout(3):
            while self.gate._strangers:
                await asyncio.sleep(0.05)

    async def test_wrong_and_old_codes(self):
        self.add("late", "l" * 43, seconds=-1)
        for secret in ("l" * 43, "x" * 43, "", hash_secret(SECRET)):
            self.assertEqual(await self.join(self.box, secret), 403, secret)

    async def test_without_a_certificate_only_joining_works(self):
        for path in ("report", "renew", "nonsense"):
            self.assertEqual((await self.ask(path, {}))[0], 401, path)

    async def test_a_removed_box_is_out(self):
        await self.join(self.box)
        self.store.remove_box(self.store.boxes()[0]["id"])
        self.assertEqual(await self.report(self.box), 403)
        renewal = self.box.renewal(self.box.request)
        self.assertEqual((await self.ask("renew", renewal, self.box))[0], 403)
        self.assertEqual(await self.join(self.box), 403)

    async def test_renewing_ends_the_old_key_once_the_new_one_is_used(self):
        await self.join(self.box)
        status, body = await self.ask(
            "renew", self.box.renewal(self.other.request), self.box
        )
        self.assertEqual(status, 200)
        self.assertEqual(
            await self.report(self.box), 200
        )  # the answer may have got lost
        self.other.keep(json.loads(body)["certificate"])
        self.assertEqual(await self.report(self.other), 200)
        self.assertEqual(await self.report(self.box), 403)

    async def test_joining_with_a_new_code_puts_the_old_key_out(self):
        await self.join(self.box)
        home = self.store.boxes()[0]["id"]
        self.store.replace_code(home, hash_secret("n" * 43), time.time() + 60)
        self.assertEqual(await self.report(self.box), 200)  # not before it is used
        self.assertEqual(await self.join(self.other, "n" * 43), 200)
        self.assertEqual(await self.report(self.box), 403)
        self.assertEqual(await self.join(self.box), 403)

    async def test_certificates_from_elsewhere_and_expired_ones_are_refused(self):
        with tempfile.TemporaryDirectory() as folder:
            self.box.keep(Authority(folder, ADDRESSES).sign_box(self.box.request, 1, 1))
        with (
            self.assertLogs("center.gate", "WARNING") as logged,
            self.assertRaises((ssl.SSLError, ConnectionError, IndexError)),
        ):
            await self.report(self.box)
        self.assertIn("refused a certificate from", logged.output[0])
        with mock.patch.object(authority, "BOX_DAYS", 0):
            await self.join(self.box)
        await asyncio.sleep(1.1)
        with (
            self.assertLogs("center.gate", "WARNING") as logged,
            self.assertRaises((ssl.SSLError, ConnectionError, IndexError)),
        ):
            await self.report(self.box)
        self.assertIn("certificate has expired", logged.output[0])

    async def test_a_box_cannot_pose_as_the_control_center(self):
        await self.join(self.box)
        tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        tls.load_cert_chain(self.box.file, self.box.key)
        server = await asyncio.start_server(lambda *_: None, "127.0.0.1", 0, ssl=tls)
        self.addCleanup(server.close)
        client = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        client.load_verify_locations(cadata=self.authority.pem)
        client.check_hostname = False
        with self.assertRaisesRegex(ssl.SSLCertVerificationError, "purpose"):
            await asyncio.open_connection(*server.sockets[0].getsockname(), ssl=client)

    async def test_nonsense_is_refused(self):
        await self.join(self.box)
        for changed in (
            {"version": "<b>\n"}, {"version": "x" * 101}, {"open": -1}, {"open": True},
            {"sent": 1.5}, {"received": 2**53}, {"local": 0}, {"users": None},
        ):  # fmt: skip
            self.assertEqual(await self.report(self.box, **changed), 400, changed)
        self.assertIsNone(self.store.boxes()[0]["report"])
        broken = self.box.request.replace("MI", "MM", 1)
        for request in ("", "x", "-config /etc/passwd", self.box.request * 2, broken):
            renewal = self.box.renewal(request)
            with self.assertLogs("center.authority", "WARNING"):
                status, _ = await self.ask("renew", renewal, self.box)
            self.assertEqual(status, 400, request)
        for signed in ("", "x", self.box.request, "\ud800"):
            with self.assertLogs("center.authority", "WARNING"):
                status, _ = await self.ask("renew", {"signed": signed}, self.box)
            self.assertEqual(status, 400, signed)

    async def test_the_authority_is_kept_and_its_key_private(self):
        again = Authority(self.folder, ADDRESSES)
        self.assertEqual(again.pem, self.authority.pem)
        mode = os.stat(os.path.join(self.folder, "ca.key")).st_mode
        self.assertEqual(mode & 0o777, 0o600)

    async def test_only_names_and_addresses_get_into_the_certificate(self):
        for wrong in ("a b", "x,IP:1.2.3.4", "a\nb", ""):
            with self.assertRaises(ValueError):
                Authority(self.folder, [wrong])


def without(report, name):
    return {key: value for key, value in report.items() if key != name}


if __name__ == "__main__":
    unittest.main()
