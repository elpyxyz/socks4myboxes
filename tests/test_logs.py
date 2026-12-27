"""The log that the dashboard shows: what gets in, what does not, and for how long."""

import json
import logging
import time
from unittest import mock

from center.logs import MOST_LOGS, ONE_ENTRY_SECONDS, LogHandler
from center.store import QUIET_SECONDS
from tests.test_center import PASSWORD, WIREGUARD_KEY
from tests.test_details import DAY, NOW, DetailsCase, event


class LogsTest(DetailsCase):
    async def asyncSetUp(self):
        await super().asyncSetUp()
        with self.store._transaction() as db:
            db.execute("DELETE FROM logs")  # of logging in and adding the boxes

    async def logs(self, before=0, most=100):
        status, answer = await self.call("logs", {"before": before, "most": most})
        self.assertEqual(status, 200)
        return answer

    async def events(self):
        """Oldest first."""
        entries = (await self.logs())["entries"]
        return [(entry["severity"], entry["event"]) for entry in reversed(entries)]

    def record(self, text="x", now=NOW, event="Test"):
        self.store.record("info", event, text, now)

    async def test_it_takes_a_login(self):
        self.cookie = ""
        self.assertEqual((await self.call("logs", {"before": 0, "most": 20}))[0], 401)

    async def test_what_you_do_is_logged(self):
        await self.call("boxes/code", {"id": 1})
        await self.call("details/delete", {"box": 1})
        await self.call("boxes/remove", {"id": 2})
        await self.call("password", {"current": "x", "new": "another password"})
        await self.call("password", {"current": PASSWORD, "new": "another password"})
        await self.call("logout", {})
        self.store.save_second_factor("SECRETAB", 0)
        await self.call("login", {"password": "another password", "code": "000000"})
        self.store.save_second_factor("", 0)
        await self.call("login", {"password": "another password"})
        self.assertEqual(
            await self.events(),
            [
                ("info", "New join code"),
                ("info", "Details deleted"),
                ("info", "Box removed"),
                ("warning", "Wrong password"),
                ("info", "Password changed"),
                ("info", "Logged out"),
                ("warning", "Wrong code"),
                ("info", "Logged in"),
            ],
        )
        entries = (await self.logs())["entries"]
        self.assertEqual(entries[0]["text"], "From 10.0.0.2.")
        self.assertIn("“office”", entries[5]["text"])

    async def test_no_passwords_users_or_sites_get_in(self):
        self.report(orders="allow", events=[event(1)])
        await self.visits()
        given = {"box": 1, "user": "alice", "password": "a secret"}
        _, first = await self.call("orders/give", given | {"action": "add_user"})
        _, second = await self.call("orders/give", given | {"action": "remove_user"})
        self.store.take_orders(1, time.time())
        why = "There is no user “alice”."
        self.store.finish_orders(1, [(first["id"], ""), (second["id"], why)], NOW)
        await self.call("details/delete", {"box": 1, "user": "alice"})
        self.assertEqual(
            await self.events(),
            [
                ("info", "Visited sites opened"),
                ("info", "Change requested"),
                ("info", "Change requested"),
                ("info", "Change made"),
                ("warning", "Change failed"),
                ("info", "Details deleted"),
            ],
        )
        shown = json.dumps(await self.logs())
        for secret in ("alice", "a secret", "site1"):
            self.assertNotIn(secret, shown)

    async def test_a_box_cannot_log_for_another(self):
        self.report(orders="allow")
        given = {"box": 1, "user": "bob", "action": "remove_user"}
        _, order = await self.call("orders/give", given)
        self.store.take_orders(1, time.time())
        self.store.finish_orders(2, [(order["id"], "")], NOW)
        self.assertEqual(await self.events(), [("info", "Change requested")])
        # Nor say the same twice.
        for _ in range(2):
            self.store.finish_orders(1, [(order["id"], "")], NOW)
        self.assertEqual((await self.events())[1:], [("info", "Change made")])

    async def test_a_box_that_goes_silent_is_noticed_once(self):
        self.report(now=NOW)
        self.store.note_quiet_boxes(NOW + QUIET_SECONDS - 1, NOW - DAY)
        # Nobody could report while the control center was off.
        self.store.note_quiet_boxes(NOW + DAY, NOW + DAY - 1)
        self.assertEqual(await self.events(), [])
        for more in (1, 60):
            self.store.note_quiet_boxes(NOW + QUIET_SECONDS + more, NOW - DAY)
        self.report(now=NOW + 600)
        self.report(now=NOW + 660)
        self.assertEqual(
            await self.events(), [("warning", "Box silent"), ("info", "Box is back")]
        )
        self.assertIn("“home”", (await self.logs())["entries"][0]["text"])

    async def test_a_box_that_starts_again_is_noticed(self):
        self.report()
        self.report()
        self.report(started=int(NOW))
        self.report(started=int(NOW) + 1, version="0.2.0")
        newest, before = (await self.logs())["entries"]
        self.assertEqual(newest["event"], "Box restarted")
        self.assertIn("0.2.0 instead of 0.1.0", newest["text"])
        self.assertNotIn("instead", before["text"])

    async def test_the_same_again_is_counted_and_not_repeated(self):
        for seconds in (0, 1, ONE_ENTRY_SECONDS - 1, ONE_ENTRY_SECONDS + 1):
            self.record(now=NOW + seconds)
        self.record("y", NOW + ONE_ENTRY_SECONDS + 2)
        entries = (await self.logs())["entries"]
        self.assertEqual(
            [(entry["text"], entry["count"]) for entry in entries],
            [("y", 1), ("x", 1), ("x", 3)],
        )

    async def test_a_flood_of_one_event_pushes_out_no_other(self):
        self.record(event="Other")
        for number in range(MOST_LOGS + 5):
            self.record(str(number))
        answer = await self.logs()
        self.assertEqual(answer["total"], MOST_LOGS + 1)
        self.assertEqual(answer["entries"][0]["text"], str(MOST_LOGS + 4))

    async def test_pages(self):
        for number in range(45):
            self.record(str(number))
        first = await self.logs(most=20)
        self.assertEqual((len(first["entries"]), first["total"]), (20, 45))
        second = await self.logs(first["entries"][-1]["number"], 20)
        self.assertEqual(second["entries"][0]["text"], "24")
        last = await self.logs(second["entries"][-1]["number"], 20)
        self.assertEqual(
            [first["more"], second["more"], last["more"]], [True, True, False]
        )
        self.assertEqual(
            (await self.call("logs", {"before": 0, "most": 10**9}))[0], 400
        )
        newest = (await self.call("state"))[1]["last_log"]
        self.assertEqual(newest, first["entries"][0]["number"])

    async def test_it_is_kept_for_a_year(self):
        self.record(now=NOW - 366 * DAY)
        self.record("y", NOW - 364 * DAY)
        self.store.delete_old(NOW)
        (entry,) = (await self.logs())["entries"]
        self.assertEqual(entry["text"], "y")

    async def test_errors_of_the_server_get_in_and_nothing_less(self):
        log = logging.Logger("test")
        log.addHandler(LogHandler(self.store))
        log.warning("not this")
        log.error("cannot store: %s", "disk\u202e full" + "x" * 5000)
        try:
            raise KeyError("a private thing")
        except KeyError:
            log.exception("request failed")
        failed, stored = (await self.logs())["entries"]
        self.assertEqual((stored["severity"], stored["event"]), ("error", "Error"))
        self.assertTrue(stored["text"].startswith("cannot store: disk\ufffd full"))
        self.assertLess(len(stored["text"]), 1100)
        self.assertEqual(failed["text"], "request failed (KeyError)")

    async def test_a_log_that_cannot_be_written_stops_nothing(self):
        handler = LogHandler(self.store)
        self.store.close()
        with mock.patch.object(handler, "handleError") as complained:
            handler.handle(logging.makeLogRecord({"msg": "x"}))
        complained.assert_called_once()

    async def test_adding_a_box_says_how_it_connects(self):
        await self.call("boxes/remove", {"id": 1})
        await self.add("garage", "wireguard", WIREGUARD_KEY)
        self.assertIn("garage", (await self.logs())["entries"][0]["text"])
