"""Warnings that anybody can cause: each is there, but no flood of them."""

import logging
import unittest
from unittest import mock

from center import sparing
from center.sparing import SAID_SECONDS, Sparing


class SparingTest(unittest.TestCase):
    def setUp(self):
        self.log = logging.getLogger("center.test")
        self.sparing = Sparing(self.log)
        clock = mock.patch.object(sparing.time, "monotonic", lambda: self.now)
        clock.start()
        self.addCleanup(clock.stop)
        self.now = 5.0  # as on a machine that has just started

    def said(self, about, message="no", *values):
        """What gets into the log, or None."""
        with mock.patch.object(self.log, "handle") as handle:
            told = self.sparing.warning(about, message, *values)
        self.assertEqual(told, handle.called)
        return handle.call_args.args[0].getMessage() if told else None

    def test_the_same_is_said_once_an_hour_and_then_how_often(self):
        self.assertEqual(self.said(1, "box %d", 1), "box 1")
        self.assertIsNone(self.said(1, "box %d", 1))
        self.assertEqual(self.said(2, "box %d", 2), "box 2")
        self.now += SAID_SECONDS - 1
        self.assertIsNone(self.said(1, "box %d", 1))
        self.now += 1
        self.assertEqual(
            self.said(1, "box %d", 1),
            "box 1 (2 more times since this was said last)",
        )
        self.now += SAID_SECONDS
        self.assertEqual(self.said(1, "box %d", 1), "box 1")

    def test_it_remembers_only_so_many(self):
        with mock.patch.object(sparing, "MOST_SAID", 3):
            told = [self.said(number) for number in range(5)]
            self.assertEqual(told, ["no", "no", "no", None, None])
            self.now += SAID_SECONDS
            self.assertEqual(self.said(4), "no")
        self.assertEqual(len(self.sparing._said), 1)


if __name__ == "__main__":
    unittest.main()
