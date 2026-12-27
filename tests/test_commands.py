"""Commands for boxes: who may give one, which box gets it, and what stays of it."""

import asyncio
import contextlib
import json
import sqlite3
import time
import unittest

from center.commands import check_results, clean_output
from center.database import VERSIONS
from center.orders import MOST_ORDERS
from center.second_factor import STEP, code_at, new_secret
from tests.test_details import DAY, DetailsCase


class CheckTest(unittest.TestCase):
    def test_output_is_only_text(self):
        for sent, shown in {
            "a\r\nb\rc\td": "a\nb\nc\td",
            "\x1b[1;31mred\x1b[0m \x1b]0;title\x07ok": "red ok",
            "\u202eabc\x00": "\ufffdabc\ufffd",
            "\ud800": "?",
        }.items():
            self.assertEqual(clean_output(sent), shown)

    def test_what_makes_no_sense_is_left_out(self):
        done = [
            None, {}, {"id": "1", "output": ""}, {"id": -1, "output": ""},
            {"id": 1, "output": None}, {"id": 2, "error": ""},
            {"id": 3, "output": "x", "exit": 256}, {"id": 4, "output": "x", "exit": True},
            {"id": 5, "output": "x" * 70_000, "exit": 1},
        ]  # fmt: skip
        self.assertEqual(
            check_results({"done": done}),
            [
                (3, None, "x", False),
                (4, None, "x", False),
                (5, 1, "x" * 65_536, True),
            ],
        )
        for nonsense in ({}, {"done": 5}, {"done": None}):
            self.assertEqual(check_results(nonsense), [])


class CommandsTest(DetailsCase):
    async def asyncSetUp(self):
        await super().asyncSetUp()
        self.secret = new_secret()
        self.store.save_second_factor(self.secret, 0)
        self.log_in_again()
        self.report(machine="allow")

    def log_in_again(self):
        login = self.api._login
        login._sessions = {
            token: (ends, login._takes()) for token, (ends, _) in login._sessions.items()
        }

    def code(self):
        """One that works, however many there were before."""
        self.store.save_second_factor(self.secret, 0)
        return code_at(self.secret, int(time.time()) // STEP)

    async def run_command(self, command="id", box=1, **more):
        given = {"box": box, "command": command} | more
        return await self.call("commands/run", given)

    async def details(self, box=1):
        return (await self.call("details", {"box": box}))[1]

    def take(self, in_tunnel=True):
        return self.store.orders.take(1, time.time(), in_tunnel)

    def finish(self, number, error="", box=1, **result):
        """As the records do with a report."""
        done = {"done": [{"id": number, "error": error} | result]}
        self.store.commands.finish(box, check_results(done))
        self.store.orders.finish(box, [(number, error)], time.time())

    async def test_one_code_is_good_for_one_box_one_login_and_some_minutes(self):
        self.assertEqual((await self.run_command())[0], 403)
        self.assertEqual((await self.run_command(code="000000x"))[0], 403)
        self.assertEqual(self.take(), [])
        code = self.code()
        status, first = await self.run_command(code=code)
        self.assertEqual(status, 200)
        until = (await self.details())["unlocked_until"]
        self.assertAlmostEqual(until, time.time() + 15 * 60, delta=5)
        self.take()
        self.finish(first["id"], output="", exit=0)
        self.assertEqual((await self.run_command())[0], 200)
        # Neither another box nor another login, and the code is used up.
        self.store.move_to_tunnel(2, "KEY", 1.0)
        self.store.allow_only_tunnel(2)
        self.report(box=2, machine="allow")
        self.assertEqual((await self.run_command(box=2))[0], 403)
        self.assertEqual((await self.run_command(box=2, code=code))[0], 403)
        self.assertEqual((await self.details(2))["unlocked_until"], 0)
        login = self.api._login
        (session,) = login._sessions
        self.assertEqual(login.unlocked_until("another", 1), 0)
        login._unlocked[session, 1] = time.time() - 1
        self.assertEqual((await self.call("commands/stop", {"box": 1}))[0], 403)

    async def test_the_box_gets_it_signed_and_only_through_the_tunnel(self):
        command = "echo 'ü'\n\tuptime"
        _, answer = await self.run_command(command, code=self.code())
        self.assertEqual(self.take(in_tunnel=False), [])
        (order,) = self.take()
        self.assertEqual(set(order), {"id", "action", "signed"})
        self.assertEqual((order["id"], order["action"]), (answer["id"], "run_command"))
        self.assertEqual(self.take(), [])
        signed = json.loads(self.open(order["signed"]))
        self.assertAlmostEqual(signed.pop("time"), time.time(), delta=5)
        self.assertEqual(
            signed, {"box": "box-1", "action": "run_command", "command": command}
        )

    async def test_one_at_a_time_until_it_ends_or_is_given_up_on(self):
        code = self.code()
        both = await asyncio.gather(
            self.run_command(code=code), self.run_command(code=code)
        )
        self.assertEqual(sorted(status for status, _ in both), [200, 409])
        (order,) = self.take()
        self.assertEqual((await self.run_command())[0], 409)
        self.assertEqual((await self.call("commands/stop", {"box": 1}))[0], 200)
        (stop,) = self.take()
        self.assertEqual(stop["action"], "stop_command")
        (shown,) = (await self.details())["commands"]
        self.assertEqual(shown["state"], "running")
        now = time.time()
        orders = self.store.orders
        self.assertTrue(orders.runs_command(1, now + 34 * 60))
        self.assertFalse(orders.runs_command(1, now + 36 * 60))
        self.assertEqual(orders.state(order["id"], now + 36 * 60)[0], "unknown")
        # It can still come later, such as after a restart of the machine.
        self.finish(order["id"], "Stopped.", output="half", exit=None)
        self.finish(stop["id"])
        (shown,) = (await self.details())["commands"]
        self.assertEqual((shown["state"], shown["error"]), ("failed", "Stopped."))
        self.assertEqual((await self.run_command())[0], 200)

    async def test_a_result_counts_once_and_only_from_the_box_that_ran_it(self):
        _, answer = await self.run_command(code=self.code())
        number = answer["id"]
        self.finish(number, output="too early", exit=0)  # not even sent yet
        self.take()
        self.finish(number, box=2, output="from another box", exit=0)
        self.finish(number, output="<b>root</b>\n", exit=3, cut=True)
        self.finish(number, output="again", exit=0)
        (shown,) = (await self.details())["commands"]
        self.assertEqual((shown["state"], shown["exit"]), ("done", 3))
        self.assertNotIn("output", shown)
        self.assertEqual(
            await self.call("commands/output", {"id": number}),
            (200, {"output": "<b>root</b>\n", "cut": True}),
        )
        self.assertEqual((await self.call("commands/output", {"id": 99}))[0], 404)

    async def test_what_is_refused_uses_up_no_code(self):
        code = self.code()
        for command in ("", " \n", "x" * 4001, "ü" * 2001, "a\x00", "a\x1b[0m", "\u202e"):
            self.assertEqual((await self.run_command(command, code=code))[0], 400)
        self.assertEqual((await self.run_command(box=9, code=code))[0], 404)
        self.report(box=2, machine="allow")
        status, answer = await self.run_command(box=2, code=code)
        self.assertEqual(status, 409)
        self.assertIn("WireGuard", answer["error"])
        for machine in ("refuse", True, None):
            self.report(machine=machine, orders="allow")
            self.assertEqual((await self.run_command(code=code))[0], 409)
        self.report(orders="allow")  # from before there were commands
        self.assertEqual((await self.run_command(code=code))[0], 409)
        self.report(machine="allow")
        given = {"box": 1, "user": "", "action": "run_command", "command": "id"}
        self.assertEqual((await self.call("orders/give", given))[0], 400)
        self.assertEqual((await self.run_command("x" * 4000, code=code))[0], 200)

    async def test_wrong_codes_run_out(self):
        for _ in range(5):
            self.assertEqual((await self.run_command(code="1"))[0], 403)
        self.assertEqual((await self.run_command(code=self.code()))[0], 429)

    async def test_nothing_without_a_second_factor(self):
        _, answer = await self.run_command(code=self.code())
        self.store.save_second_factor("", 0)
        self.log_in_again()
        self.assertEqual((await self.run_command())[0], 403)
        self.assertEqual((await self.call("commands/stop", {"box": 1}))[0], 403)
        self.assertEqual((await self.call("commands/output", answer))[0], 403)
        self.assertEqual((await self.call("orders/state", answer))[0], 403)
        self.assertEqual((await self.details())["commands"], [])

    async def test_no_log_has_the_command_or_its_output(self):
        with self.assertLogs("center", "INFO") as logged:
            _, answer = await self.run_command("echo s3cret", code=self.code())
            self.take()
            self.finish(answer["id"], "Because of s3cret", output="s3cret", exit=None)
        self.assertNotIn("s3cret", str(logged.output))
        logs = self.store.logs.page(0, 100)["entries"]
        self.assertNotIn("s3cret", str([dict(entry) for entry in logs]))
        self.assertIn("“home”, by 10.0.0.2.", [entry["text"] for entry in logs])
        self.assertEqual((await self.details())["orders"], [])

    async def test_it_goes_after_thirty_days_or_with_the_details_or_the_box(self):
        async def ran():
            # A code would do for some minutes, but not after the box was removed.
            _, answer = await self.run_command("echo s3cret", code=self.code())
            self.take()
            self.finish(answer["id"], output="s3cret-output", exit=0)

        def kept():
            return self.store._db.execute("SELECT count(*) FROM commands").fetchone()[0]

        await ran()
        self.store.delete_old(time.time() + 29 * DAY)
        self.assertEqual(kept(), 1)
        await self.call("details/delete", {"box": 1, "user": "alice"})
        self.assertEqual(kept(), 1)
        self.store.delete_old(time.time() + 31 * DAY)
        self.assertEqual(kept(), 0)
        await ran()
        await self.call("details/delete", {"box": 2})
        self.assertEqual(kept(), 1)
        await self.call("details/delete", {"box": 1})
        self.assertEqual(kept(), 0)
        await ran()
        await self.call("boxes/remove", {"id": 1})
        self.assertEqual(kept(), 0)
        self.store.close()
        with open(self.path, "rb") as file:
            content = file.read()
        self.assertNotIn(b"s3cret", content)

    async def test_deleting_leaves_nothing_of_it_in_its_order(self):
        path = self.path.replace("center.db", "before-update.db")
        _, waiting = await self.run_command("echo s3cret", code=self.code())
        with contextlib.closing(sqlite3.connect(path)) as copy:
            self.store._db.backup(copy)
        self.assertEqual((await self.call("details/delete", {"box": 1}))[0], 200)
        self.assertEqual(self.take(), [])
        _, failed = await self.run_command()
        self.assertGreater(failed["id"], waiting["id"])  # a late result fits no other
        self.take()
        self.finish(failed["id"], "Because of s3cret")
        self.store.delete_old(time.time() + 31 * DAY)
        for database in (self.path, path):
            with contextlib.closing(sqlite3.connect(database)) as db:
                self.assertEqual(db.execute("SELECT * FROM orders").fetchall(), [])

    async def test_a_copy_from_before_there_were_commands_is_no_problem(self):
        path = self.path.replace("center.db", "before-update.db")
        with contextlib.closing(sqlite3.connect(path)) as copy:
            for statements in VERSIONS[:-1]:
                for statement in statements:
                    copy.execute(statement)
            copy.commit()
        self.assertEqual((await self.call("details/delete", {"box": 1}))[0], 200)
        self.store.copies.delete_old(time.time())

    async def test_with_the_longest_other_orders_it_fits_into_the_answers(self):
        self.report(machine="allow", orders="allow")
        user = {"box": 1, "action": "add_user", "password": "x"}
        for number in range(MOST_ORDERS - 1):
            name = f"{number}" + "ü" * 127
            status, _ = await self.call("orders/give", user | {"user": name})
            self.assertEqual(status, 200)
        self.assertEqual((await self.run_command("ü" * 2000, code=self.code()))[0], 200)
        taken = []
        while orders := self.take():
            self.assertLess(len(json.dumps({"orders": orders})), 64 * 1024)
            taken += [order["id"] for order in orders]
        self.assertEqual(taken, list(range(1, MOST_ORDERS + 1)))
