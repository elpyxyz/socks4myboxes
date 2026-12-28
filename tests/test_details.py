"""Who visited what: what is stored, for how long, and how it is deleted."""

import asyncio
import contextlib
import json
import sqlite3
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

from center.authority import AuthorityClient
from center.boxes import check_report
from center.certificates import OpensslError, new_key, openssl
from center.details import check_details, day_before
from center.passwords import matches
from center.signing import Signer
from center.web import HTTPError
from tests.test_center import SSH_KEY, WIREGUARD_KEY, CenterCase

NOW = time.time()
DAY = 24 * 60 * 60


def event(number, **changed):
    return {
        "id": number, "kind": "closed", "client": "192.0.2.7:50311", "user": "alice",
        "target": f"site{number}.example:443", "detail": "", "sent": 900, "received": 4100,
        "seconds": 2.5, "time": NOW - 60,
    } | changed  # fmt: skip


def connection(**changed):
    return {
        "id": 7, "client": "192.0.2.7:50312", "user": "alice", "host": "open.example",
        "port": 443, "ip": "203.0.113.9", "udp": False, "started": NOW - 9, "sent": 1,
        "received": 2,
    } | changed  # fmt: skip


def total(days_ago=0, **changed):
    return {
        "day": day_before(NOW, days_ago), "user": "alice", "opened": 3, "sent": 10,
        "received": 20,
    } | changed  # fmt: skip


def entry(**changed):
    return {
        "severity": "warning", "event": "Login refused", "time": NOW - 60,
        "message": "192.0.2.7:50310: login failed for 'alice'",
    } | changed  # fmt: skip


def report(**changed):
    return {
        "report": "all", "version": "0.1.0", "started": int(NOW) - 1000, "opened": 9,
        "open": 0, "sent": 1, "received": 2, "user_count": 2, "needs_login": True,
        "local": False, "users": ["alice", "bob"], "connections": [], "events": [],
        "dropped": 0, "traffic": [], "settings": {"anonymous": "local"},
    } | changed  # fmt: skip


class CheckTest(unittest.TestCase):
    def visits(self, *events):
        return check_details(report(events=list(events)), NOW)["visits"]

    def test_what_makes_no_sense_is_left_out(self):
        bad = [
            None, [], {}, "x", event(1, id=-1), event(1, id=True), event(1, kind="other"),
            event(1, target=None), event(1, time="now"), event(1, time=float("nan")),
            event(1, sent=2**60), event(1, user=5), event(1, time=NOW - 31 * DAY),
        ]  # fmt: skip
        (kept,) = self.visits(*bad, event(2))
        self.assertEqual(kept[0], 2)
        rows = [None, total(day="soon"), total(400), total(-3), total(sent=-1), total()]
        self.assertEqual(
            check_details(report(traffic=rows), NOW)["traffic"],
            [(day_before(NOW, 0), "alice", 3, 10, 20)],
        )
        odd = report(users=[5, None, "", "alice"], connections="x", events=3)
        self.assertEqual(check_details(odd, NOW)["users"], ["alice"])

    def test_text_cannot_hide_anything(self):
        (visit,) = self.visits(event(1, target="a\u202eb\nc\ud800" + "x" * 1000))
        self.assertTrue(visit[3].startswith("a\ufffdb\ufffdc\ufffdx"))

    def test_long_text_is_cut_by_the_room_it_takes(self):
        wide = "\U0001f600" * 1000
        texts = {"user": wide, "target": wide, "client": wide, "detail": wide}
        (visit,) = self.visits(event(1, **texts))
        room = sum(len(text.encode()) for text in visit if isinstance(text, str))
        self.assertLess(room, 800)
        # The longest that a program can ask for stays whole.
        target = "a" * 255 + ":65535"
        self.assertEqual(self.visits(event(1, target=target))[0][3], target)

    def test_the_name_of_a_refused_login_is_kept_only_if_it_is_a_user(self):
        bob, secret, closed = self.visits(
            event(1, kind="login", user="bob"),
            event(2, kind="login", user="my password"),
            event(3, user="removed since"),
        )
        self.assertEqual((bob[1], secret[1], closed[1]), ("bob", "", "removed since"))
        self.assertNotIn("my password", str(secret))

    def test_of_the_logs_only_what_makes_sense_is_kept(self):
        bad = [
            None, "x", {}, entry(severity="fatal"), entry(severity=[]), entry(event=5),
            entry(message=5), entry(user=5), entry(time="now"), entry(time=NOW - 31 * DAY),
        ]  # fmt: skip
        good = entry(
            event="e" * 500, message="a\n b\u202ec" + "x" * 9000, time=NOW + DAY
        )
        (kept,) = check_details(report(logs=[*bad, good]), NOW)["logs"]
        self.assertEqual(kept["time"], NOW)
        self.assertEqual(len(kept["event"]), 40)
        self.assertTrue(kept["text"].startswith("a b\ufffdcx"))
        self.assertLessEqual(len(kept["text"].encode()), 4000)
        rows = [
            entry(message=None, user="alice"), entry(message=" "), entry(user="b\u202e" * 300)
        ]  # fmt: skip
        named, blank, long = check_details(report(logs=rows), NOW)["logs"]
        self.assertEqual((named["text"], named["user"]), ("", "alice"))
        self.assertEqual((blank["text"], blank["user"]), ("", None))  # an older box
        self.assertTrue(long["user"].startswith("b\ufffdb"))
        self.assertLessEqual(len(long["user"].encode()), 255)
        many = [entry(message=str(n)) for n in range(50)]
        self.assertEqual(len(check_details(report(logs=many), NOW)["logs"]), 20)
        self.assertEqual(check_details(report(logs="x"), NOW)["logs"], [])

    def test_the_future_does_not_count(self):
        (visit,) = self.visits(event(1, time=NOW + 900 * DAY))
        self.assertEqual(visit[-1], NOW)

    def test_only_totals(self):
        self.assertIsNone(check_details(report(report="totals")))
        self.assertIsNone(check_details({"users": 3}))
        self.assertFalse(check_report(report(report="totals"))["detailed"])

    def test_the_system_of_a_box(self):
        def system(said):
            return check_report(report(report="totals", system=said))["system"]

        said = {
            "os": "Debian GNU/Linux 13 (trixie)", "os_id": "debian", "os_like": None,
            "arch": "x86_64", "booted": int(NOW) - 5000,
        }  # fmt: skip
        self.assertEqual(system(said | {"other": 1}), said)
        # What is wrong is left out, but never the report with it.
        odd = {"os": "a\u202eb" + "x" * 1000, "os_id": 5, "arch": [], "booted": True}
        kept = system(odd)
        self.assertEqual(kept.pop("os"), "a\ufffdb" + "x" * 95)
        self.assertEqual(set(kept.values()), {None})
        for nothing in (None, "x", 5, [], {}, {"booted": -1}, {"os": ""}):
            self.assertIsNone(system(nothing), nothing)
        self.assertIsNone(check_report(report())["system"])  # an older box


class DetailsCase(CenterCase):
    async def asyncSetUp(self):
        await super().asyncSetUp()
        await self.log_in()
        await self.add()
        await self.add("office", "https", "")
        self.store.save_second_factor("SECRET", 0)
        # The login from before took no second factor.
        self.api._login._sessions = {
            token: (ends, self.api._login._takes())
            for token, (ends, _) in self.api._login._sessions.items()
        }

    def report(self, box=1, now=NOW, **changed):
        data = report(**changed)
        self.store.save_report(box, now, check_report(data), check_details(data, now))

    def names(self, box=1):
        return [user["name"] for user in self.store.details.of(box, NOW)["users"]]

    async def visits(self, user="alice", before=0, box=1, most=100):
        status, answer = await self.call(
            "details/visits", {"box": box, "user": user, "before": before, "most": most}
        )
        self.assertEqual(status, 200)
        return answer

    def open(self, signed):
        """As a box does, in ``open_order`` of socks4mybox/identity.py."""
        with tempfile.NamedTemporaryFile("w") as file:
            file.write(self.authority.pem)
            file.flush()
            return openssl(
                *("cms", "-verify", "-inform", "PEM", "-binary", "-CAfile", file.name),
                *("-no-CApath", "-no-CAstore", "-purpose", "smimesign"),
                given=signed,
            )


class DetailsTest(DetailsCase):
    async def test_a_box_and_its_users(self):
        self.report(
            connections=[connection(), connection(user=None)],
            traffic=[total(), total(3), total(40), total(user="bob")],
        )
        status, answer = await self.call("details", {"box": 1})
        self.assertEqual(status, 200)
        self.assertTrue(answer["stored"])
        self.assertEqual(
            answer["users"],
            [
                {"name": "alice", "known": True, "open": 1, "sent": 20, "received": 40},
                {"name": "bob", "known": True, "open": 0, "sent": 10, "received": 20},
                {"name": "", "known": False, "open": 1, "sent": 0, "received": 0},
            ],
        )
        self.assertEqual([day["sent"] for day in answer["days"]], [10, 20])
        self.assertNotIn("example", str(answer))  # no sites
        self.assertEqual((await self.call("details", {"box": 99}))[0], 404)

    async def logs(self, box=1):
        answer = (await self.call("details", {"box": box}))[1]
        return [kept["text"] for kept in answer["logs"]]

    async def test_each_report_replaces_the_latest_logs(self):
        self.report(logs=[entry(message="older"), entry(message="newer")])
        self.assertEqual(await self.logs(), ["newer", "older"])
        self.report(logs=[entry(message="newest")])
        self.assertEqual(await self.logs(), ["newest"])
        self.report()  # from a box that does not send them
        self.assertEqual(await self.logs(), [])
        self.report(logs=[entry()])
        self.report(report="totals", logs=[entry()])
        self.assertEqual(await self.logs(), [])

    async def test_the_latest_logs_are_deleted_as_they_can_name_users(self):
        for whose in ({"box": 1, "user": "bob"}, {"box": 1}, {}):
            with self.subTest(whose):
                for box in (1, 2):
                    self.report(box=box, users=[], logs=[entry(message="secret")])
                self.assertTrue((await self.call("details", {"box": 1}))[1]["stored"])
                await self.call("details/delete", whose)
                self.assertEqual(await self.logs(), [])
                self.assertEqual(await self.logs(2), ["secret"] if whose else [])
        with open(self.path, "rb") as file:
            self.assertNotIn(b"secret", file.read())

    async def test_the_latest_logs_of_a_box_that_went_silent_get_old(self):
        self.report(
            logs=[entry(message="old", time=NOW - 9 * DAY), entry(message="new")]
        )
        self.store.delete_old(NOW + 22 * DAY)
        self.assertEqual(await self.logs(), ["new"])
        self.store.delete_old(NOW + 31 * DAY)
        self.assertEqual(await self.logs(), [])

    async def test_how_a_box_connects(self):
        self.store.save_connection(1, "10.77.0.16", NOW)
        home = (await self.call("details", {"box": 1}))[1]["connection"]
        self.assertAlmostEqual(home.pop("added"), time.time(), delta=5)
        self.assertEqual(
            home,
            {
                "way": "wireguard", "host": "10.77.0.1", "address": "10.77.0.16",
                "key": WIREGUARD_KEY, "certificate_ends": NOW,
            },
        )  # fmt: skip
        await self.add("cabin", "ssh", SSH_KEY)
        cabin = (await self.call("details", {"box": 3}))[1]["connection"]
        self.assertRegex(cabin["key"], "^SHA256:[A-Za-z0-9+/]{43}$")

    async def test_visited_sites_of_one_user_and_every_look_is_kept(self):
        self.report(
            connections=[connection()],
            events=[*(event(n) for n in range(1, 106)), event(200, user="bob")],
        )
        self.report(events=[event(105), event(106)])  # 105 again
        first = await self.visits()
        self.assertEqual(first["connections"], [])  # gone with the second report
        self.assertEqual(len(first["visits"]), 100)
        self.assertEqual(first["visits"][0]["target"], "site106.example:443")
        self.assertTrue(first["more"])
        rest = await self.visits(before=first["visits"][-1]["number"])
        self.assertEqual(len(rest["visits"]), 6)
        self.assertFalse(rest["more"])
        self.assertEqual((first["total"], rest["total"]), (106, 106))
        short = await self.visits(most=20)
        self.assertEqual(short["visits"], first["visits"][:20])
        asked = {"box": 1, "user": "alice", "before": 0, "most": 10**6}
        self.assertEqual((await self.call("details/visits", asked))[0], 400)
        self.assertEqual((await self.visits(box=2))["visits"], [])
        looks = (await self.call("details", {"box": 1}))[1]["looks"]
        self.assertEqual([look["user"] for look in looks], ["alice"])

    async def test_a_look_is_kept_wherever_it_starts(self):
        self.report(events=[event(1)])
        self.assertEqual(len((await self.visits(before=2**62))["visits"]), 1)
        looks = self.store.details.of(1, NOW)["looks"]
        self.assertEqual([look["user"] for look in looks], ["alice"])

    async def test_looks_within_a_few_minutes_are_one(self):
        for minutes in (0, 5, 11):
            self.store.details.visits(1, "alice", NOW + minutes * 60, 0, 1)
        self.store.details.visits(1, "bob", NOW, 0, 1)
        looks = [look["user"] for look in self.store.details.of(1, NOW)["looks"]]
        self.assertEqual(sorted(looks), ["alice", "alice", "bob"])

    async def test_totals_that_no_number_can_hold_break_nothing(self):
        most = 2**53 - 1
        self.report(traffic=[total(user=f"user{n}", sent=most) for n in range(1100)])
        status, answer = await self.call("details", {"box": 1})
        self.assertEqual(status, 200)
        self.assertGreater(answer["days"][0]["sent"], 2**62)

    async def test_the_same_number_after_a_restart_is_another_one(self):
        self.report(events=[event(1)])
        self.report(events=[event(1)], started=int(NOW))
        self.assertEqual(len((await self.visits())["visits"]), 2)

    async def test_nothing_is_shown_or_stored_without_a_second_factor(self):
        self.report(events=[event(1)], logs=[entry()])
        self.store.save_second_factor("", 0)
        self.assertEqual(len(self.store.details.of(1, NOW)["logs"]), 1)
        self.api._login._sessions = {
            token: (ends, self.api._login._takes())
            for token, (ends, _) in self.api._login._sessions.items()
        }
        self.assertEqual(await self.logs(), [])
        self.report(events=[event(2)], users=["carol"], logs=[entry()])
        self.assertEqual(self.store.details.of(1, NOW)["logs"], [])
        self.cookie = ""
        await self.log_in()
        answer = (await self.call("details", {"box": 1}))[1]
        del answer["connection"]
        self.assertEqual(
            answer,
            {
                "users": [], "days": [], "looks": [], "orders": [], "logs": [],
                "stored": True, "commands": [], "unlocked_until": 0,
                "authority": self.store.fingerprint(),
            },
        )  # fmt: skip
        look = {"box": 1, "user": "alice", "before": 0}
        self.assertEqual((await self.call("details/visits", look))[0], 403)
        self.assertEqual(self.names(), ["alice", "bob"])

    async def test_after_a_switch_to_totals_the_details_stay(self):
        self.report(events=[event(1)], connections=[connection()])
        self.report(report="totals")
        self.assertEqual(self.names(), ["alice", "bob"])
        answer = await self.visits()
        self.assertEqual((len(answer["visits"]), answer["connections"]), (1, []))

    async def test_deleting_one_user(self):
        both = [event(1), event(2, user="bob")]
        self.report(events=both, traffic=[total(2), total(), total(2, user="bob")])
        self.report(box=2, events=both)
        await self.visits()
        status, _ = await self.call("details/delete", {"box": 1, "user": "alice"})
        self.assertEqual(status, 200)
        self.assertEqual(self.names(), ["bob"])
        self.assertEqual(self.names(2), ["alice", "bob"])
        self.assertIsNone(self.store.details.of(1, NOW)["looks"][0]["user"])
        # The box starts again and sends its last 30 days.
        self.report(traffic=[total(2), total(), total(2, user="bob", sent=99)])
        alice, bob = self.store.details.of(1, NOW)["users"]
        self.assertEqual((alice["sent"], bob["sent"]), (0, 99))

    async def test_deleting_all(self):
        for box in (1, 2):
            self.report(box=box, events=[event(1)], traffic=[total()])
        bad = {"user": "alice"}
        self.assertEqual((await self.call("details/delete", bad))[0], 400)
        await self.call("details/delete", {"box": 1})
        self.assertEqual((self.names(), self.names(2)), ([], ["alice", "bob"]))
        await self.call("details/delete", {})
        self.assertEqual(self.names(2), [])

    async def test_deleted_details_are_gone_from_the_file(self):
        self.report(events=[event(1, target="secret-site.example:443")])
        with open(self.path, "rb") as file:
            self.assertIn(b"secret-site", file.read())
        await self.call("details/delete", {"box": 1})
        with open(self.path, "rb") as file:
            self.assertNotIn(b"secret-site", file.read())

    async def test_removing_a_box_deletes_its_details(self):
        self.report(events=[event(1)], traffic=[total()])
        await self.visits()
        await self.call("boxes/remove", {"id": 1})
        self.report(events=[event(1)], traffic=[total()])  # was on its way
        for table in ("visits", "totals", "looks"):
            rows = self.store._db.execute(f"SELECT count(*) FROM {table}").fetchone()
            self.assertEqual(rows[0], 0, table)

    def copies(self):
        """What an update and a rollback leave, see deploy/."""
        self.report(events=[event(1), event(2, user="bob")], traffic=[total()])
        folder = Path(self.path).parent
        paths = [folder / "before-update.db", folder / "undone-update.db"]
        for path in paths:
            with contextlib.closing(sqlite3.connect(path)) as copy:
                self.store._db.backup(copy)
        return paths

    def visited(self, path):
        with contextlib.closing(sqlite3.connect(path)) as copy:
            return [user for (user,) in copy.execute("SELECT user FROM visits")]

    async def test_details_are_deleted_from_copies_too(self):
        paths = self.copies()
        await self.call("details/delete", {"box": 1, "user": "bob"})
        for path in paths:
            self.assertEqual(self.visited(path), ["alice"])
        await self.call("boxes/remove", {"id": 1})
        for path in paths:
            self.assertEqual(self.visited(path), [])
            self.assertNotIn(b"site1.example", path.read_bytes())

    async def test_old_ones_are_deleted_from_copies_too(self):
        paths = self.copies()
        self.store.copies.delete_old(NOW + 31 * DAY)
        for path in paths:
            self.assertEqual(self.visited(path), [])

    async def test_a_copy_that_cannot_be_read_is_no_secret(self):
        (path, _) = self.copies()
        path.write_bytes(b"not a database" * 1000)
        with self.assertLogs("center.api", "ERROR"):
            status, answer = await self.call("details/delete", {})
        self.assertEqual(status, 500)
        self.assertIn("copy", answer["error"])
        self.assertEqual(self.names(), [])

    async def test_old_ones_are_deleted(self):
        self.report(events=[event(1), event(2, user="bob")], traffic=[total()])
        self.store.delete_old(NOW + 29 * DAY)
        self.assertEqual(len((await self.visits())["visits"]), 1)
        self.store.delete_old(NOW + 31 * DAY)
        self.assertEqual((await self.visits())["visits"], [])
        self.assertEqual(len(self.store.details.of(1, NOW)["days"]), 1)
        self.store.delete_old(NOW + 367 * DAY)
        self.assertEqual(self.store.details.of(1, NOW)["days"], [])


class OrdersTest(DetailsCase):
    async def asyncSetUp(self):
        await super().asyncSetUp()
        self.report(orders="allow", connections=[connection()])

    async def give(self, action="add_user", box=1, **values):
        order = {"box": box, "action": action, "user": "carol"} | values
        return await self.call("orders/give", order)

    async def log(self):
        return (await self.call("details", {"box": 1}))[1]["orders"]

    async def test_a_password_is_never_stored_and_its_hash_not_for_long(self):
        status, answer = await self.give(password="correct horse")
        self.assertEqual(status, 200)
        (order,) = self.store.orders.take(1, time.time(), False)
        self.assertEqual(set(order), {"id", "action", "user", "hash", "signed"})
        self.assertTrue(matches("correct horse", order["hash"]))
        self.store.close()
        with open(self.path, "rb") as file:
            content = file.read()
        self.assertNotIn(b"correct horse", content)
        self.assertNotIn(order["hash"].encode(), content)
        self.assertNotIn(order["signed"][100:200].encode(), content)

    async def test_orders_are_signed_for_one_box_and_in_their_order(self):
        given = [self.give("remove_user", user=name) for name in ("bob", "dora", "eve")]
        for status, _ in await asyncio.gather(*given):
            self.assertEqual(status, 200)
        orders = self.store.orders.take(1, time.time(), False)
        opened = [json.loads(self.open(order["signed"])) for order in orders]
        self.assertEqual({order["user"] for order in opened}, {"bob", "dora", "eve"})
        for order, inside in zip(orders, opened, strict=True):
            self.assertEqual(inside["user"], order["user"])
            self.assertEqual(inside["action"], "remove_user")
            self.assertEqual(inside["box"], "box-1")
            self.assertAlmostEqual(inside["time"], time.time(), delta=5)
        times = [order["time"] for order in opened]
        self.assertEqual(times, sorted(set(times)))

    async def test_a_clock_that_was_wrong_does_not_stop_orders(self):
        signer, now = Signer(AuthorityClient(self.signing)), time.time()
        with mock.patch("center.signing.time.time", return_value=now + 3600):
            await signer.sign(1, {})
        times = [json.loads(self.open(await signer.sign(1, {})))["time"] for _ in "ab"]
        self.assertAlmostEqual(times[0], now, delta=30)
        self.assertLess(*times)

    async def test_without_openssl_there_is_no_order(self):
        with (
            mock.patch("center.signing.openssl", side_effect=OpensslError("no")),
            self.assertLogs("center.signing", "ERROR"),
            self.assertRaisesRegex(HTTPError, "could not be signed"),
        ):
            await Signer(AuthorityClient(self.signing)).sign(1, {})

    async def test_only_the_certificate_for_orders_can_sign_them(self):
        with tempfile.TemporaryDirectory() as folder:
            key = Path(folder) / "key.pem"
            request = new_key(key)
            for certificate, good in (
                (self.authority.sign_orders(request), True),
                (self.authority.sign_box(request, 1, 1), False),
                (self.authority.sign_server(request), False),
            ):
                (Path(folder) / "cert.pem").write_text(certificate)
                signed = openssl(
                    *("cms", "-sign", "-nodetach", "-outform", "PEM"),
                    *("-signer", f"{folder}/cert.pem", "-inkey", str(key)),
                    given="{}",
                )
                if good:
                    self.assertEqual(self.open(signed).strip(), "{}")
                else:
                    with self.assertRaises(OpensslError):
                        self.open(signed)

    async def test_twenty_long_orders_fit_into_the_answers(self):
        """A box reads at most 64 KB at once."""
        user = "\U0001f600" * 63
        for _ in range(20):
            self.assertEqual((await self.give(user=user, password="x"))[0], 200)
        for _ in range(2):
            orders = self.store.orders.take(1, time.time(), False)
            self.assertEqual(len(orders), 10)
            self.assertLess(len(json.dumps({"orders": orders})), 60_000)

    async def test_without_the_authority_no_order_is_given(self):
        self.authority.close()
        self.assertEqual((await self.give("remove_user", user="bob"))[0], 503)
        self.assertEqual(self.store.orders.take(1, time.time(), False), [])

    async def test_the_log_says_what_came_of_it(self):
        _, answer = await self.give("remove_user", user="bob")
        self.assertEqual(
            await self.call("orders/state", answer),
            (200, {"state": "waiting", "error": ""}),
        )
        self.store.orders.take(1, time.time(), False)
        self.store.orders.finish(1, [(answer["id"], "")], time.time())
        self.assertEqual((await self.call("orders/state", answer))[1]["state"], "done")
        (order,) = await self.log()
        self.assertEqual(
            (order["action"], order["user"], order["state"]),
            ("remove_user", "bob", "done"),
        )
        self.store.details.delete(time.time(), 1, "bob")
        self.assertIsNone((await self.log())[0]["user"])
        self.store.delete_old(time.time() + 366 * DAY)
        self.assertEqual(await self.log(), [])

    async def test_disconnect_names_the_start_of_the_proxy_too(self):
        self.assertEqual((await self.visits())["connections"][0]["id"], 7)
        status, _ = await self.give("disconnect", user="alice", connection=7)
        self.assertEqual(status, 200)
        (order,) = self.store.orders.take(1, time.time(), False)
        self.assertEqual((order["connection"], order["started"]), (7, int(NOW) - 1000))

    async def test_what_is_refused(self):
        for values, status in (
            ({"action": "save_settings"}, 400),
            ({"password": ""}, 400),
            ({"password": "a\nb"}, 400),
            ({"password": "x" * 256}, 400),
            ({"user": "a:b", "password": "x"}, 400),
            ({"user": "", "action": "remove_user"}, 400),
            ({"action": "disconnect", "connection": "7"}, 400),
            ({"box": 2, "password": "x"}, 409),  # has not reported
            ({"box": 9, "password": "x"}, 404),
        ):
            with self.subTest(values):
                self.assertEqual((await self.give(**values))[0], status)
        self.assertEqual((await self.call("orders/state", {"id": 5}))[0], 404)
        self.report(orders="refuse")
        self.assertEqual((await self.give(password="x"))[0], 409)
        self.report()  # from before there were orders
        self.assertEqual((await self.give(password="x"))[0], 409)
        self.assertEqual(await self.log(), [])

    async def test_not_without_a_second_factor(self):
        self.store.save_second_factor("", 0)
        self.api._login._sessions = {
            token: (ends, self.api._login._takes())
            for token, (ends, _) in self.api._login._sessions.items()
        }
        self.assertEqual((await self.give(password="x"))[0], 403)
