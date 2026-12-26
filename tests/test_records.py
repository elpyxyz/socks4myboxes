"""What the gate can ask the records for, also if somebody took the gate over."""

import json
import os
import subprocess
import sys
import tempfile
import time
import unittest

from center.boxes import hash_secret
from center.records import Records, RecordsClient
from center.store import Store
from center.web import HTTPError
from tests.test_details import event, report

SECRETS = ("PASSWORD-HASH", "SECOND-FACTOR-SECRET", "site1.example", "laptop")
FINGERPRINT = "ab" * 32


class RecordsTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.store = Store(os.path.join(folder.name, "center.db"))
        self.addCleanup(self.store.close)
        self.store.save_password("PASSWORD-HASH")
        self.store.save_second_factor("SECOND-FACTOR-SECRET", 0)
        self.store.add_device("laptop", "device key")
        now = time.time()
        self.store.add_box("home", "https", "", now, hash_secret("code"), now + 60)
        self.store.add_box("office", "https", "", now, hash_secret("other"), now + 60)
        self.path = os.path.join(folder.name, "records.sock")
        records = Records(self.store)
        await records.start(self.path)
        self.addCleanup(records.close)
        self.records = RecordsClient(self.path)
        self.home = await self.records.join(hash_secret("code"), hash_secret("request"))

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
            "certificate": box,
            "orders": box,
            "join": {"code": hash_secret("code"), "request": hash_secret("request")},
            "fingerprint": {"fingerprint": FINGERPRINT},
            "report": box | {"address": "", "certificate_ends": 0},
        }
        for what, arguments in asked.items():
            body = json.dumps(report()).encode() if what == "report" else b""
            answer = str(await self.records.ask(what, body, **arguments))
            for secret in SECRETS:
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
        for fingerprint in ("", "x" * 64, FINGERPRINT + "\n"):
            asking = self.records.save_fingerprint(fingerprint)
            self.assertEqual(await self.refused(asking), 400, fingerprint)
        self.assertEqual(self.store.fingerprint(), "")
        await self.records.save_fingerprint(FINGERPRINT)
        self.assertEqual(self.store.fingerprint(), FINGERPRINT)

    async def test_an_old_code_cannot_be_used_without_a_request(self):
        now = time.time()
        self.store.add_box("late", "https", "", now, hash_secret("late"), now - 1)
        joining = self.records.join(hash_secret("late"), "")
        self.assertEqual(await self.refused(joining), 400)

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
            self.records.new_certificate(*self.home),
            self.send(report()),
        ):
            self.assertEqual(await self.refused(asking), 403)

    async def test_a_large_report_gets_through(self):
        events = [event(n, detail="x" * 4000) for n in range(2000)]
        await self.send(report(events=events))
        found = self.store.visits(1, "alice", time.time(), 0, 10)
        self.assertEqual(found["total"], 2000)


class GateTest(unittest.TestCase):
    def test_the_gate_never_opens_the_database(self):
        """It starts without one, waits for the records, and makes none itself."""
        with tempfile.TemporaryDirectory() as folder:
            database = os.path.join(folder, "center.db")
            settings = {
                "CENTER_DATABASE": database, "CENTER_AUTHORITY": folder,
                "CENTER_RECORDS": os.path.join(folder, "records.sock"),
            }  # fmt: skip
            gate = subprocess.Popen(
                [sys.executable, "-m", "center", "gate"],
                env=os.environ | settings, stderr=subprocess.PIPE, text=True,
            )  # fmt: skip
            self.addCleanup(gate.stderr.close)
            self.addCleanup(gate.wait)
            self.addCleanup(gate.kill)
            self.assertIn("records", gate.stderr.readline())
            self.assertFalse(os.path.exists(database))


if __name__ == "__main__":
    unittest.main()
