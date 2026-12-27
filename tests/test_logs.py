"""The log that the dashboard shows: what gets in, what does not, and for how long."""

import asyncio
import contextlib
import io
import json
import logging
import os
import sqlite3
import time
from unittest import mock

from center import __main__ as program
from center.logs import MOST_LOGS, ONE_ENTRY_SECONDS, QUIET_SECONDS, LogHandler
from center.passwords import matches
from tests.test_center import PASSWORD, WIREGUARD_KEY, other_key
from tests.test_details import DAY, NOW, DetailsCase, event


class LogsTest(DetailsCase):
    async def asyncSetUp(self):
        await super().asyncSetUp()
        with self.store.transaction() as db:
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
        self.store.logs.record("info", event, text, now)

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
        self.store.orders.take(1, time.time(), False)
        why = "There is no user “alice”."
        self.store.orders.finish(1, [(first["id"], ""), (second["id"], why)], NOW)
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
        self.store.orders.take(1, time.time(), False)
        self.store.orders.finish(2, [(order["id"], "")], NOW)
        self.assertEqual(await self.events(), [("info", "Change requested")])
        # Nor say the same twice.
        for _ in range(2):
            self.store.orders.finish(1, [(order["id"], "")], NOW)
        self.assertEqual((await self.events())[1:], [("info", "Change made")])

    async def test_a_box_that_goes_silent_is_noticed_once(self):
        self.report(now=NOW)
        self.store.logs.note_quiet_boxes(NOW + QUIET_SECONDS - 1, NOW - DAY)
        # Nobody could report while the control center was off.
        self.store.logs.note_quiet_boxes(NOW + DAY, NOW + DAY - 1)
        self.assertEqual(await self.events(), [])
        for more in (1, 60):
            self.store.logs.note_quiet_boxes(NOW + QUIET_SECONDS + more, NOW - DAY)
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

    async def test_it_is_kept_for_a_year(self):
        self.record(now=NOW - 366 * DAY)
        self.record("y", NOW - 364 * DAY)
        self.store.delete_old(NOW)
        (entry,) = (await self.logs())["entries"]
        self.assertEqual(entry["text"], "y")

    async def test_errors_of_the_server_get_in_and_nothing_less(self):
        log = logging.Logger("center.test")
        log.addHandler(LogHandler(self.store.logs))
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
        handler = LogHandler(self.store.logs)
        self.store.close()
        with mock.patch.object(handler, "handleError") as complained:
            handler.handle(logging.makeLogRecord({"name": "center", "msg": "x"}))
        complained.assert_called_once()

    async def test_adding_a_box_says_how_it_connects(self):
        await self.call("boxes/remove", {"id": 1})
        await self.add("garage", "wireguard", WIREGUARD_KEY)
        text = (await self.logs())["entries"][0]["text"]
        self.assertEqual(text, "“garage”, which connects over WireGuard.")

    async def test_the_page_can_tell_that_there_is_something_new(self):
        async def changes():
            return (await self.call("state"))[1]["log_changes"]

        before = await changes()
        self.assertEqual(await changes(), before)
        self.record()
        added = await changes()
        self.record()  # only counted
        self.assertEqual(len({before, added, await changes()}), 3)

    async def test_nothing_is_done_without_its_entry(self):
        self.report(orders="allow")
        order = {"box": 1, "user": "bob", "action": "remove_user"}
        before = await self.boxes()
        error = sqlite3.OperationalError("disk full")
        with mock.patch.object(self.store.logs, "record", side_effect=error):
            for path, data in {
                "boxes/remove": {"id": 1},
                "boxes/add": {"name": "garage", "way": "https", "key": ""},
                "boxes/code": {"id": 1},
                "password": {"current": PASSWORD, "new": "another password"},
                "details/delete": {},
                "orders/give": order,
                "logout": {},
            }.items():
                status, answer = await self.call(path, data)
                self.assertEqual(status, 500, path)
                self.assertIn("Nothing changed", answer["error"])
        # So it is still logged in, too.
        self.assertEqual(await self.boxes(), before)
        self.assertEqual(self.names(), ["alice", "bob"])
        self.assertEqual(self.store.orders.take(1, time.time(), False), [])

    async def test_nobody_logs_in_without_an_entry(self):
        self.store.save_second_factor("", 0)
        self.cookie = ""
        error = sqlite3.OperationalError("disk full")
        with mock.patch.object(self.store.logs, "record", side_effect=error):
            status, _ = await self.call("login", {"password": PASSWORD})
        self.assertEqual((status, self.cookie), (500, ""))

    async def test_words_that_are_not_ours_stay_out(self):
        handler = LogHandler(self.store.logs)
        try:
            raise KeyError("alice")
        except KeyError as error:
            info = (KeyError, error, None)
        message = "exception=KeyError('alice')"
        record = {"name": "asyncio", "msg": message, "exc_info": info}
        handler.handle(logging.makeLogRecord(record))
        (entry,) = (await self.logs())["entries"]
        self.assertEqual(entry["text"], "unexpected error in asyncio (KeyError)")

    async def test_an_error_does_not_wait_for_a_locked_database(self):
        handler = LogHandler(self.store.logs)
        with contextlib.closing(sqlite3.connect(self.path)) as other:
            other.execute("BEGIN IMMEDIATE")
            started = time.monotonic()
            with mock.patch.object(handler, "handleError") as complained:
                handler.handle(logging.makeLogRecord({"name": "center", "msg": "x"}))
            self.assertLess(time.monotonic() - started, 1)
            complained.assert_called_once()
        # Everything else still waits.
        (usual,) = self.store._db.execute("PRAGMA busy_timeout").fetchone()
        self.assertEqual(usual, 5000)

    async def test_the_program_keeps_looking_for_silent_boxes(self):
        self.report(now=NOW - 5)
        with (
            mock.patch("center.logs.QUIET_SECONDS", 0),
            mock.patch.object(program, "LOOK_SECONDS", 0.01),
        ):
            watching = asyncio.create_task(program.watch_boxes(self.store))
            await asyncio.sleep(0.1)
            watching.cancel()
        self.assertEqual(await self.events(), [("warning", "Box silent")])

    def run_command(self, *arguments):
        """As `python -m center` with these."""
        with (
            mock.patch.object(program, "DATABASE", self.path),
            mock.patch.object(program, "NETWORK", os.path.dirname(self.path)),
            mock.patch.dict(program.HOSTS, https="control.example.com"),
            mock.patch("sys.argv", ["center", *arguments]),
            mock.patch("getpass.getpass", return_value="set on the server"),
            mock.patch("logging.basicConfig"),
            contextlib.redirect_stdout(io.StringIO()),
        ):
            program.main()

    async def test_the_first_password_replaces_none(self):
        def leaves(*arguments, typed=""):
            with (
                mock.patch("sys.stdin", io.StringIO(typed)),
                self.assertRaises(SystemExit) as end,
            ):
                self.run_command("password", *arguments)
            return end.exception.code

        self.assertEqual(leaves("--is-set"), 0)
        before = self.store.password()
        self.assertIn("already", leaves("--first", typed="another password\n"))
        self.assertEqual(self.store.password(), before)

        self.store.save_password("")
        self.assertEqual(leaves("--is-set"), 3)
        self.assertIn("at least 12", leaves("--first", typed="eleven-long\n"))
        self.assertIn("characters", leaves("--first", typed="more than\none line\n"))
        self.assertEqual(self.store.password(), "")
        with mock.patch("sys.stdin", io.StringIO("the first password\n")):
            self.run_command("password", "--first")
        self.assertTrue(matches("the first password", self.store.password()))

    async def test_what_is_done_on_the_server_is_logged(self):
        self.run_command("device", "add", "laptop", other_key(1))
        self.run_command("device", "remove", "laptop")
        with self.assertRaises(SystemExit):
            self.run_command("device", "remove", "laptop")
        self.run_command("second-factor", "off")
        self.run_command("update-failed", "v0.3.0")
        self.run_command("update-failed", "")
        self.run_command("password")
        await self.call("login", {"password": "set on the server"})
        self.assertEqual(
            await self.events(),
            [
                ("info", "Device added"),
                ("info", "Device removed"),
                ("warning", "Second factor off"),
                ("warning", "Update failed"),
                ("warning", "Update failed"),
                ("info", "Password changed"),
                ("info", "Logged in"),
            ],
        )
        looked, installed = (await self.logs())["entries"][2:4]
        self.assertTrue(looked["text"].startswith("The server could not look for"))
        self.assertTrue(installed["text"].startswith("v0.3.0 was not installed."))
