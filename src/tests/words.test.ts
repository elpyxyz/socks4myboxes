import { expect, test } from "vitest";
import { ago } from "../format";
import { monogram } from "../components/icons/Monogram";

test("how long ago something was is written out", () => {
  const hour = 60 * 60;
  expect([0.4, 1, 59.9, 60, 2 * hour, 47.9 * hour, 48 * hour].map(ago)).toEqual([
    "just now",
    "1 second ago",
    "59 seconds ago",
    "1 minute ago",
    "2 hours ago",
    "47 hours ago",
    "2 days ago",
  ]);
});

test("a user is shown by two letters", () => {
  expect(["laptop", "my-phone", "x", "--"].map(monogram)).toEqual(["La", "MP", "X", "?"]);
});
