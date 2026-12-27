"""What the gate can ask the records for, also if somebody took the gate over."""

import asyncio
import base64
import json
import os
import sqlite3
import ssl
import subprocess
import sys
import tempfile
import time
import unittest
from http import HTTPStatus
from pathlib import Path
from unittest import mock

from center.authority import Authority, AuthorityClient
from center.boxes import hash_secret
from center.certificates import box_of, end_of, fingerprint, new_key, openssl
from center.records import Records, RecordsClient
from center.store import Store
from center.web import HTTPError
from tests.test_details import event, report
from tests.test_gate import WIREGUARD_KEY, network_in, prove, sign

KEY = base64.b64encode(bytes(range(32))).decode()
OTHER_KEY = base64.b64encode(bytes(range(1, 33))).decode()
SECRETS = ("PASSWORD-HASH", "SECOND-FACTOR-SECRET", "site1.example", "laptop")


class RecordsTest(unittest.IsolatedAsyncioTestCase):
    @classmethod
    def setUpClass(cls):
        folder = tempfile.TemporaryDirectory()
        cls.addClassCleanup(folder.cleanup)
        cls.authority = Authority(folder.name, ["control.example.com"])
        cls.key = os.path.join(folder.name, "x.key")
        cls.request = subprocess.run(
            ["openssl", "req", "-new", "-nodes", "-newkey", "ec", "-pkeyopt",
             "ec_paramgen_curve:prime256v1", "-subj", "/CN=box-2-1/O=other", "-keyout",
             cls.key,
             "-addext", "subjectAltName=DNS:evil.example"],
            capture_output=True, text=True, check=True,
        ).stdout  # fmt: skip

    async def asyncSetUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.store = Store(os.path.join(folder.name, "center.db"))
        self.addCleanup(self.store.close)
        self.store.save_password("PASSWORD-HASH")
        self.store.save_second_factor("SECOND-FACTOR-SECRET", 0)
        self.store.add_device("laptop", "device key")
        now = time.time()
        for name, code in (("home", "code"), ("office", "other")):
            box = self.store.add_box(name, "https", "", now)
            self.store.replace_code(box, hash_secret(code), now + 60)
        self.path = os.path.join(folder.name, "records.sock")
        signing = os.path.join(folder.name, "authority.sock")
        await self.authority.start(signing)
        self.addCleanup(self.authority.close)
        self.side = records = Records(
            self.store, AuthorityClient(signing), network_in(folder.name), 7443
        )
        await records.introduce()
        await records.start(self.path)
        self.addCleanup(records.close)
        self.records = RecordsClient(self.path)
        self.pem = await self.records.join(**self.joining("box-1", "code"))
        self.home = self.read(self.pem)

    def read(self, certificate):
        """Which box it is for, and its number."""
        with tempfile.NamedTemporaryFile("w") as file:
            file.write(certificate)
            file.flush()
            self.certificate = ssl._ssl._test_decode_cert(file.name)
        return box_of(self.certificate)

    async def send(self, data, address="192.0.2.7"):
        body = json.dumps(data).encode()
        await self.records.save_report(*self.home, address, 1800000000, body)

    async def refused(self, asking):
        with self.assertRaises(HTTPError) as caught:
            await asking
        return caught.exception.status

    async def test_a_report_is_stored(self):
        await self.send(report(events=[event(1)]))
        (visit,) = self.store.details.visits(1, "alice", time.time(), 0, 10)["visits"]
        self.assertEqual(visit["target"], "site1.example:443")
        connection = self.store.connection(1)
        self.assertEqual(connection["address"], "192.0.2.7")
        self.assertEqual(connection["certificate_ends"], 1800000000)

    async def test_a_report_is_stored_as_a_whole_or_not_at_all(self):
        broken = sqlite3.OperationalError("disk full")
        with (
            mock.patch.object(self.store.orders, "finish", side_effect=broken),
            self.assertLogs("center.web", "ERROR"),
        ):
            self.assertEqual(await self.refused(self.send(report())), 500)
        self.assertIsNone(self.store.boxes()[0]["seen"])

    async def test_no_answer_has_the_login_or_visited_sites(self):
        await self.send(report(events=[event(1)]))
        box = {"box": self.home[0], "certificate": self.home[1], "address": ""}
        asked = {
            "box": box,
            "renew": box | {"signed": self.signed()},
            "authority": {},
            "server": {"request": self.request},
            "orders": box,
            "wireguard": box | {"signed": self.moving()},
            "join": self.joining("box-1", "code"),
            "report": box | {"certificate_ends": 0},
        }
        for what, arguments in asked.items():
            body = json.dumps(report()).encode() if what == "report" else b""
            answer = str(await self.records.ask(what, body, **arguments))
            for secret in (*SECRETS, "PRIVATE KEY"):
                self.assertNotIn(secret, answer, what)
        for what in ("password", "state", "visits", "details", "login", ""):
            self.assertEqual(await self.refused(self.records.ask(what, **box)), 404)

    async def test_nothing_here_gives_an_order_or_changes_the_login(self):
        self.store.orders.give(1, time.time(), "remove_user", "bob", {"user": "bob"})
        (order,) = await self.records.take_orders(*self.home, "")
        self.assertEqual(order["user"], "bob")
        self.assertEqual(await self.records.take_orders(*self.home, ""), [])
        self.assertEqual(self.store.password(), "PASSWORD-HASH")
        self.assertEqual(self.store.second_factor(), ("SECOND-FACTOR-SECRET", 0))

    async def test_a_command_needs_the_address_in_the_tunnel(self):
        await self.move(self.moving())
        now = time.time()
        number = self.store.orders.give(1, now, "run_command", "", {"signed": "x"})
        self.store.commands.add(number, 1, now, "id")
        for address in ("", "192.0.2.7", "10.77.0.17"):
            self.assertEqual(await self.records.take_orders(*self.home, address), [])
        orders = await self.records.take_orders(*self.home, "10.77.0.16")
        self.assertEqual([order["id"] for order in orders], [number])
        done = {"id": number, "error": "", "exit": 0, "output": "root\n", "cut": False}
        await self.send(report(report="totals", done=[done]), "10.77.0.16")
        self.assertEqual(self.store.orders.state(number, now), ("done", ""))
        self.assertEqual(self.store.commands.output(number)["output"], "root\n")

    async def test_joining_is_logged_and_a_flood_of_wrong_codes_is_cheap(self):
        with self.assertLogs("center.records", "WARNING") as logged:
            for _ in range(5):
                joining = self.records.join("box-9", self.request, "x")
                self.assertEqual(await self.refused(joining), 403)
        self.assertEqual(len(logged.output), 1)
        entries = self.store.logs.page(0, 20)["entries"]
        self.assertEqual(
            [(entry["event"], entry["count"]) for entry in entries],
            [("Join code refused", 1), ("Box joined", 1)],
        )
        self.assertIn("“home”", entries[1]["text"])

    async def test_the_logs_say_once_why_a_box_is_refused(self):
        def refusals():
            entries = self.store.logs.page(0, 20)["entries"]
            return [e["text"] for e in entries if e["event"] == "Box refused"]

        with self.assertLogs("center.records", "WARNING") as logged:
            for _ in range(3):
                nonsense = self.send(report(started="soon"))
                self.assertEqual(await self.refused(nonsense), 400)
        self.assertEqual(
            logged.output,
            ["WARNING:center.records:refused box 1: “started” is missing or wrong."],
        )
        told = ["What “home” sent was refused: “started” is missing or wrong."]
        self.assertEqual(refusals(), told)

        # Neither what is wrong here nor a box that you removed belongs on the dashboard.
        down = HTTPError(HTTPStatus.SERVICE_UNAVAILABLE, "Not ready.")
        with (
            self.assertLogs("center.records", "WARNING") as logged,
            mock.patch.object(self.side, "_save_report", side_effect=down),
        ):
            self.assertEqual(await self.refused(self.send(report())), 503)
            self.store.remove_box(1)
            self.assertEqual(await self.refused(self.send(report())), 403)
        self.assertEqual(len(logged.output), 2)
        self.assertIn("removed", logged.output[1])
        self.assertEqual(refusals(), told)

    async def test_what_is_left_out_of_a_report_is_logged(self):
        private = event(2) | {"kind": "nonsense", "target": "private.example"}
        with self.assertLogs("center.records", "WARNING") as logged:
            await self.send(report(events=[event(1), private], logs=["x"]))
        self.assertIn("left out 2 entries in a report of box 1", logged.output[0])
        self.assertNotIn("private.example", logged.output[0])
        with self.assertNoLogs("center.records", "WARNING"):
            await self.send(report(events=[event(3)]))
            await self.send(report(report="totals"))

    async def test_nonsense_is_refused(self):
        box, number = self.home
        for arguments in (
            {}, {"box": box}, {"box": "1", "certificate": number},
            {"box": True, "certificate": number}, {"box": -1, "certificate": number},
            {"box": 2**70, "certificate": number},
        ):  # fmt: skip
            status = await self.refused(self.records.ask("orders", **arguments))
            self.assertEqual(status, 400, arguments)
        for request in ("", "x", "-config /etc/passwd", self.request * 2):
            for what, said in (("server", {}), ("join", {"box": "box-2", "proof": ""})):
                asking = self.records.ask(what, request=request, **said)
                self.assertEqual(await self.refused(asking), 400, what)
        for name in ("", "box-", "2", "box-2-1", "box-99", "box-" + "9" * 30):
            asking = self.records.join(name, self.request, prove("other", self.request))
            self.assertEqual(await self.refused(asking), 403, name)
        # That did not use up the join code.
        await self.records.join(**self.joining("box-2", "other"))

    def joining(self, box, code):
        return {"box": box, "request": self.request, "proof": prove(code, self.request)}

    def signed(self, request=None, by=None):
        """A renewal, signed by the box "home" or with another certificate."""
        with tempfile.NamedTemporaryFile("w") as file:
            file.write(by or self.pem)
            file.flush()
            return sign(request or self.request, self.key, file.name)

    def moving(self, key=KEY, ago=0.0, by=None, **changed):
        """What a box asks for its tunnel with."""
        said = {"wireguard_key": key, "time": time.time() - ago} | changed
        return self.signed(json.dumps(said), by)

    async def move(self, signed, address=""):
        return await self.records.move_to_tunnel(*self.home, address, signed)

    async def test_a_box_gets_its_tunnel_signed(self):
        first = self.read_order(await self.move(self.moving()))
        self.assertAlmostEqual(first.pop("time"), time.time(), delta=5)
        self.assertEqual(
            first,
            {
                "box": "box-1",
                "action": "wireguard",
                "address": "10.77.0.16",
                "center_address": "10.77.0.1",
                "center_port": 7443,
                "center_key": WIREGUARD_KEY,
                "center_endpoint": "control.example.com:51820",
            },
        )
        self.assertEqual(self.store.peers(), {KEY: 16, "device key": 2})
        # The same key again, and then another one, which replaces it.
        for key in (KEY, OTHER_KEY):
            again = self.read_order(await self.move(self.moving(key)))
            self.assertEqual(again["address"], "10.77.0.16")
        self.assertEqual(self.store.peers(), {OTHER_KEY: 16, "device key": 2})
        self.store.remove_box(1)
        self.assertEqual(self.store.peers(), {"device key": 2})

    def read_order(self, answer):
        """As a box checks it."""
        with tempfile.NamedTemporaryFile("w") as file:
            file.write(self.authority.pem)
            file.flush()
            return json.loads(
                openssl(
                    *("cms", "-verify", "-inform", "PEM", "-binary", "-CAfile", file.name),
                    *("-no-CApath", "-no-CAstore", "-purpose", "smimesign"),
                    given=answer["signed"],
                )
            )

    async def test_a_box_added_with_wireguard_has_its_tunnel_already(self):
        box = self.store.add_box("garage", "wireguard", OTHER_KEY, 0)
        self.store.replace_code(box, hash_secret("third"), time.time() + 60)
        self.pem = await self.records.join(**self.joining(f"box-{box}", "third"))
        self.home = self.read(self.pem)
        self.assertEqual(await self.move(self.moving()), {})
        self.assertEqual(self.store.peers(), {OTHER_KEY: 16, "device key": 2})
        # And no other way, once it has used that.
        await self.send(report(), address="10.77.0.16")
        self.assertEqual(await self.refused(self.send(report())), 403)

    async def test_only_the_box_itself_can_ask_for_its_tunnel_and_only_now(self):
        office = self.authority.sign_box(self.request, 2, 1)
        used = self.moving()
        await self.move(used)
        with self.assertLogs("center.authority", "WARNING"):
            for signed in ("", "x", self.moving(by=office)):
                self.assertEqual(await self.refused(self.move(signed)), 400)
        for signed in (
            used,  # which the gate could send again
            self.moving(ago=1),
            self.moving(ago=301),
            self.moving(ago=-301),
            self.moving(time="now"),
            self.moving(time=True),
            self.moving(time=float("nan")),
            self.moving(time=10**400),
            self.moving(wireguard_key=None),
            self.moving(KEY + "\nAllowedIPs = 0.0.0.0/0"),
            self.signed(),  # a renewal
        ):
            self.assertEqual(await self.refused(self.move(signed)), 400)
        self.assertEqual(self.store.peers()[KEY], 16)

    async def test_a_key_that_is_in_use_or_no_room_leaves_a_box_as_it_is(self):
        self.store.add_device("phone", KEY)
        self.store.add_box("garage", "wireguard", OTHER_KEY, 0)
        for key in (KEY, OTHER_KEY):
            with (
                self.assertLogs("center.records", "WARNING"),
                self.assertRaises(HTTPError) as caught,
            ):
                await self.move(self.moving(key))
            self.assertEqual(caught.exception.status, 409)
            self.assertNotIn("phone", str(caught.exception))
        with mock.patch("center.store.BOXES", range(16, 17)):
            with self.assertLogs("center.records", "WARNING"):
                refused = await self.refused(self.move(self.moving(WIREGUARD_KEY)))
        self.assertEqual(refused, 409)
        self.side._wireguard.server = ""
        self.assertEqual(await self.refused(self.move(self.moving())), 503)
        await self.send(report())
        self.assertEqual(self.store.boxes()[1]["way"], "https")

    async def test_only_a_report_from_its_own_address_moves_a_box(self):
        await self.send(report(), address="10.77.0.16")  # it has none yet
        await self.move(self.moving())
        for address in ("10.77.0.17", "192.0.2.7", ""):
            await self.send(report(), address=address)
        # A lost answer must not lock it out.
        self.assertTrue(await self.records.knows(*self.home, "10.77.0.16"))
        await self.records.take_orders(*self.home, "10.77.0.16")
        self.assertTrue(await self.records.knows(*self.home, ""))
        self.assertEqual(self.way(), "https")
        await self.send(report(), address="10.77.0.16")
        await self.send(report(), address="10.77.0.16")
        self.assertEqual(self.way(), "wireguard")
        self.assertFalse(await self.records.knows(*self.home, "10.77.0.17"))
        entries = self.store.logs.page(0, 20)["entries"]
        moved = [entry for entry in entries if entry["event"] == "Only WireGuard"]
        self.assertEqual([entry["count"] for entry in moved], [1])

    def way(self):
        (home,) = [box for box in self.store.boxes() if box["name"] == "home"]
        return home["way"]

    async def test_a_new_code_lifts_that_once_it_is_used(self):
        await self.move(self.moving())
        await self.send(report(), address="10.77.0.16")
        way, _ = self.store.replace_code(1, hash_secret("new"), time.time() + 60)
        self.assertEqual(way, "https")  # which the command for the box is made for
        self.assertFalse(await self.records.knows(*self.home, ""))
        self.pem = await self.records.join(**self.joining("box-1", "new"))
        self.home = self.read(self.pem)
        await self.send(report())
        self.assertEqual(self.way(), "https")
        # It starts afresh, also if a clock was ahead before.
        self.assertEqual(self.store.move_to_tunnel(1, KEY, 1.0), 16)
        await self.move(self.moving())
        await self.send(report(), address="10.77.0.16")
        self.assertEqual(self.way(), "wireguard")
        # The gate could send again what the box joined with.
        await self.records.join(**self.joining("box-1", "new"))
        self.assertEqual(self.way(), "wireguard")

    async def test_the_gate_gets_no_certificate_in_the_name_of_a_box(self):
        """It has everything that boxes send, and a certificate for the server."""
        # To join, the code itself is needed. What a box sent is for its own key.
        sent = self.joining("box-2", "other")
        with tempfile.TemporaryDirectory() as folder:
            theirs = new_key(Path(folder) / "x.key")
        asking = self.records.join("box-2", theirs, sent["proof"])
        self.assertEqual(await self.refused(asking), 403)
        await self.records.join(**sent)
        # To renew, the key of that box is needed. Every certificate here is for the same
        # key, as if the gate had it, but only the box's own counts.
        server = await self.records.certify_server(self.request)
        orders = self.authority.sign_orders(self.request)
        with tempfile.TemporaryDirectory() as folder:
            other = Authority(folder, []).sign_box(self.request, 1, 1)
        office = self.authority.sign_box(self.request, 2, 1)
        older = self.authority.sign_box(self.request, 1, 0)
        with self.assertLogs("center.authority", "WARNING"):
            for certificate in (server, orders, other, office, older):
                asking = self.records.renew(1, 1, "", self.signed(by=certificate))
                self.assertEqual(await self.refused(asking), 400)
            both = self.signed_by_two(office)
            for box in (1, 2):
                self.assertEqual(await self.refused(self.records.renew(box, 1, "", both)), 400)
        self.assertEqual(self.read(await self.records.renew(1, 1, "", self.signed()))[0], 1)

    def signed_by_two(self, other):
        with tempfile.TemporaryDirectory() as folder:
            first, second = Path(folder) / "1.pem", Path(folder) / "2.pem"
            first.write_text(self.pem)
            second.write_text(other)
            return openssl(
                *("cms", "-sign", "-binary", "-nodetach", "-outform", "PEM"),
                *("-signer", str(first), "-inkey", self.key),
                *("-signer", str(second), "-inkey", self.key),
                given=self.request,
            )

    async def test_the_join_codes_have_the_fingerprint_of_the_authority(self):
        self.assertEqual(self.store.fingerprint(), fingerprint(self.authority.pem))
        self.assertEqual(await self.records.authority(), self.authority.pem)

    async def test_the_fingerprint_is_stored_later_if_the_database_is_busy(self):
        self.store.save_fingerprint("")
        save = self.store.save_fingerprint
        busy = [sqlite3.OperationalError("database is locked"), mock.DEFAULT]
        with (
            mock.patch.object(self.store, "save_fingerprint", side_effect=busy, wraps=save),
            self.assertLogs("center.records", "ERROR"),
        ):
            await self.side.introduce()
        self.assertEqual(self.store.fingerprint(), fingerprint(self.authority.pem))

    async def test_half_an_answer_is_none(self):
        for half in (b"", b"HTTP/1.1", b'HTTP/1.1 200 OK\r\n\r\n{"autho'):

            async def answer(reader, writer, half=half):
                await reader.readuntil(b"\r\n\r\n")
                writer.write(half)
                writer.close()

            path = self.path + ".half"
            async with await asyncio.start_unix_server(answer, path):
                with self.assertLogs("center.inside", "ERROR"):
                    status = await self.refused(RecordsClient(path).authority())
            self.assertEqual(status, 503)

    async def test_a_box_that_never_joined_gets_nothing(self):
        self.assertFalse(await self.records.knows(2, 1, ""))
        asking = self.records.renew(2, 1, "", self.signed())
        self.assertEqual(await self.refused(asking), 403)
        self.assertFalse(self.store.boxes()[1]["joined"])

    async def test_what_a_request_says_about_itself_does_not_count(self):
        self.assertEqual(self.home, (1, 1))
        self.assertNotIn("subjectAltName", self.certificate)
        renewed = await self.records.renew(*self.home, "", self.signed())
        self.assertEqual(self.read(renewed), (1, 2))
        # The gate gets one only for the addresses in the settings.
        self.assertIsNone(self.read(await self.records.certify_server(self.request)))
        names = self.certificate["subjectAltName"]
        self.assertEqual(names, (("DNS", "control.example.com"),))
        lasts = end_of(self.certificate) - time.time()
        self.assertLess(lasts, 2 * 24 * 60 * 60 + 60)

    async def test_the_address_is_cut_and_cannot_hide_anything(self):
        await self.send(report(), address="a\u202eb" + "x" * 5000)
        address = self.store.connection(1)["address"]
        self.assertTrue(address.startswith("a\ufffdbx"))
        self.assertLessEqual(len(address), 100)

    async def test_a_removed_box_gets_nothing(self):
        self.assertTrue(await self.records.knows(*self.home, ""))
        self.store.remove_box(1)
        self.assertFalse(await self.records.knows(*self.home, ""))
        for asking in (
            self.records.take_orders(*self.home, ""),
            self.records.renew(*self.home, "", self.signed()),
            self.send(report()),
        ):
            self.assertEqual(await self.refused(asking), 403)

    async def test_a_large_report_gets_through(self):
        events = [event(n, detail="x" * 4000) for n in range(2000)]
        await self.send(report(events=events))
        found = self.store.details.visits(1, "alice", time.time(), 0, 10)
        self.assertEqual(found["total"], 2000)


class GateTest(unittest.TestCase):
    def test_the_gate_opens_neither_the_database_nor_the_authority(self):
        """It starts without them, waits for the records, and makes none itself."""
        with tempfile.TemporaryDirectory() as folder:
            settings = {
                "CENTER_DATABASE": os.path.join(folder, "center.db"),
                "CENTER_AUTHORITY": folder,
                "CENTER_RECORDS": os.path.join(folder, "records.sock"),
            }
            gate = subprocess.Popen(
                [sys.executable, "-m", "center", "gate"],
                env=os.environ | settings, stderr=subprocess.PIPE, text=True,
            )  # fmt: skip
            self.addCleanup(gate.stderr.close)
            self.addCleanup(gate.wait)
            self.addCleanup(gate.kill)
            self.assertIn("records", gate.stderr.readline())
            self.assertEqual(os.listdir(folder), [])


if __name__ == "__main__":
    unittest.main()
