"""What the gate can ask the records for, also if somebody took the gate over."""

import asyncio
import json
import os
import sqlite3
import ssl
import subprocess
import sys
import tempfile
import time
import unittest
from unittest import mock

from center.authority import Authority, AuthorityClient
from center.boxes import hash_secret
from center.certificates import box_of, end_of, fingerprint
from center.records import Records, RecordsClient
from center.store import Store
from center.web import HTTPError
from tests.test_details import event, report

SECRETS = ("PASSWORD-HASH", "SECOND-FACTOR-SECRET", "site1.example", "laptop")


class RecordsTest(unittest.IsolatedAsyncioTestCase):
    @classmethod
    def setUpClass(cls):
        folder = tempfile.TemporaryDirectory()
        cls.addClassCleanup(folder.cleanup)
        cls.authority = Authority(folder.name, ["control.example.com"])
        cls.request = subprocess.run(
            ["openssl", "req", "-new", "-nodes", "-newkey", "ec", "-pkeyopt",
             "ec_paramgen_curve:prime256v1", "-subj", "/CN=box-2-1/O=other", "-keyout",
             os.path.join(folder.name, "x.key"),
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
        self.side = records = Records(self.store, AuthorityClient(signing))
        await records.introduce()
        await records.start(self.path)
        self.addCleanup(records.close)
        self.records = RecordsClient(self.path)
        self.home = self.read(await self.records.join("code", self.request))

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
        (visit,) = self.store.visits(1, "alice", time.time(), 0, 10)["visits"]
        self.assertEqual(visit["target"], "site1.example:443")
        connection = self.store.connection(1)
        self.assertEqual(connection["address"], "192.0.2.7")
        self.assertEqual(connection["certificate_ends"], 1800000000)

    async def test_no_answer_has_the_login_or_visited_sites(self):
        await self.send(report(events=[event(1)]))
        box = {"box": self.home[0], "certificate": self.home[1]}
        asked = {
            "box": box,
            "renew": box | {"request": self.request},
            "authority": {},
            "server": {"request": self.request},
            "orders": box,
            "join": {"secret": "code", "request": self.request},
            "report": box | {"address": "", "certificate_ends": 0},
        }
        for what, arguments in asked.items():
            body = json.dumps(report()).encode() if what == "report" else b""
            answer = str(await self.records.ask(what, body, **arguments))
            for secret in (*SECRETS, "PRIVATE KEY"):
                self.assertNotIn(secret, answer, what)
        for what in ("password", "state", "visits", "details", "login", ""):
            self.assertEqual(await self.refused(self.records.ask(what, **box)), 404)

    async def test_nothing_here_gives_an_order_or_changes_the_login(self):
        self.store.give_order(1, time.time(), "remove_user", "bob", {"user": "bob"})
        (order,) = await self.records.take_orders(*self.home)
        self.assertEqual(order["user"], "bob")
        self.assertEqual(await self.records.take_orders(*self.home), [])
        self.assertEqual(self.store.password(), "PASSWORD-HASH")
        self.assertEqual(self.store.second_factor(), ("SECOND-FACTOR-SECRET", 0))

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
            for what in ("server", "renew", "join"):
                said = {"box": box, "certificate": number, "secret": "other"}
                asking = self.records.ask(what, request=request, **said)
                self.assertEqual(await self.refused(asking), 400, what)
        # That did not use up the join code.
        await self.records.join("other", self.request)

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
        self.assertFalse(await self.records.knows(2, 1))
        asking = self.records.renew(2, 1, self.request)
        self.assertEqual(await self.refused(asking), 403)
        self.assertFalse(self.store.boxes()[1]["joined"])

    async def test_what_a_request_says_about_itself_does_not_count(self):
        self.assertEqual(self.home, (1, 1))
        self.assertNotIn("subjectAltName", self.certificate)
        renewed = await self.records.renew(*self.home, self.request)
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
        self.assertTrue(await self.records.knows(*self.home))
        self.store.remove_box(1)
        self.assertFalse(await self.records.knows(*self.home))
        for asking in (
            self.records.take_orders(*self.home),
            self.records.renew(*self.home, self.request),
            self.send(report()),
        ):
            self.assertEqual(await self.refused(asking), 403)

    async def test_a_large_report_gets_through(self):
        events = [event(n, detail="x" * 4000) for n in range(2000)]
        await self.send(report(events=events))
        found = self.store.visits(1, "alice", time.time(), 0, 10)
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
