import { readFileSync } from "node:fs";
import { render, screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import type { Box } from "../types";
import { App } from "../App";
import { summaryOf } from "../boxes/status";
import { LOGOS, logoOf } from "../components/icons/SystemIcon";
import { fake } from "./fakeCenter";
import { HOME, NOW, REPORT } from "./samples";

const SYSTEM = {
  os: "Debian GNU/Linux 13 (trixie)",
  os_id: "debian",
  os_like: "",
  arch: "x86_64",
  booted: NOW - 12 * 86400,
};
const showBox = (path: string, changed: Partial<Box["report"] & object>, seen = NOW - 5) => {
  const report = { ...REPORT, ...changed };
  fake.center = { ...fake.center, boxes: [{ ...HOME, joined: true, seen, report }] };
  location.hash = path;
  render(<App />);
};
const logo = () => document.querySelector('use[href^="/systems.svg"]')?.getAttribute("href");

test("the control center lists its boxes, and what is with each", async () => {
  const joined = { ...HOME, way: "https" as const, joined: true, code_expires: 0 };
  fake.center.boxes = [
    HOME,
    { ...HOME, id: 2, name: "late", way: "tunnel", code_expires: NOW - 1 },
    { ...joined, id: 3, name: "new" },
    { ...joined, id: 4, name: "quiet", seen: NOW - 600, report: REPORT },
    { ...joined, id: 5, name: "well", seen: NOW - 50, report: REPORT },
  ];
  render(<App />);
  await screen.findByRole("heading", { name: "3 of your 5 boxes need you" });
  screen.getByText(
    "well is working. new has just joined. quiet has stopped reporting. home and late have not joined yet.",
  );
  const list = within(screen.getByRole("region", { name: "Your boxes" }));
  const headings = list.getAllByRole("heading", { level: 3 });
  expect(headings.map((heading) => heading.textContent)).toEqual([
    "home is waiting for you to join it",
    "late is waiting for you to join it",
    "new has just joined",
    "quiet has stopped reporting",
    "well is working",
  ]);
  expect(headings.map((heading) => heading.nextElementSibling!.textContent)).toEqual([
    expect.stringContaining("It works for 12 more minutes."),
    expect.stringContaining("its join code has run out"),
    "It joined over HTTPS. Its first report comes within a minute or so.",
    expect.stringMatching(/^Its last report came 10 minutes ago, over HTTPS\./),
    "It reported 50 seconds ago, over HTTPS.",
  ]);
  list.getByText(/say that quiet was refused/); // what to check, for that one only
  const numbers = [...document.querySelectorAll("dl")[0]!.children];
  expect(numbers.map((number) => number.textContent)).toEqual([
    "Proxy running for2 h 30 min",
    "Open connections12",
    "Users who can log in3",
    "Traffic since it started74\u00a0MB",
  ]);
  screen.getByRole("button", { name: "New join code for quiet" });
  expect(screen.queryByRole("button", { name: "New join code for well" })).toBeNull();
});

test("a box shows the system of its machine and how long that has been running", async () => {
  showBox("", { system: SYSTEM });
  const fact = async (name: string) => (await screen.findByText(name)).nextElementSibling!;
  expect((await fact("System")).textContent).toBe("Debian GNU/Linux 13 (trixie)");
  expect((await fact("Architecture")).textContent).toBe("x86_64");
  expect((await fact("Machine running for")).textContent).toBe("12 days");
  expect((await fact("Proxy running for")).textContent).toBe("2 h 30 min");
  expect(logo()).toBe("/systems.svg#debian");
});

test("a box says what it does not know about its machine", async () => {
  showBox("#box-1", { system: { ...SYSTEM, os: null, os_id: null, os_like: null } });
  const about = await screen.findByText("is the system of its machine");
  expect(about.previousElementSibling!.textContent).toBe("Not known");
  expect(logo()).toBe("/systems.svg#unknown");
  expect(screen.queryByText(/does not say what machine/)).toBeNull();
});

test("an older box is to be updated to show its machine", async () => {
  showBox("#box-1", {});
  await screen.findByText(/^home does not say what machine it runs on/);
  expect(logo()).toBeUndefined();
});

test("the time that a silent box has been running does not go on", async () => {
  showBox("#box-1", { system: SYSTEM }, NOW - 2 * 86400);
  const about = await screen.findByText("since the machine itself started");
  expect(about.previousElementSibling!.textContent).toBe("10 days");
});

test("the overview says in one sentence how all boxes are", () => {
  const box = (name: string, seen: number | null): Box => ({ ...HOME, name, joined: true, seen });
  const working = ["a", "b", "c", "d"].map((name) => box(name, NOW - 5));
  const title = (boxes: Box[]) => summaryOf(boxes, NOW).title;
  expect(title([])).toBe("You have no boxes yet");
  expect(title(working.slice(0, 1))).toBe("a is working");
  expect(title(working)).toBe("All 4 boxes are working");
  expect(title([box("e", NOW - 180)])).toBe("Your box needs you");
  expect(title([...working, box("e", null)])).toBe("Nothing needs you right now");
  expect(summaryOf([...working, HOME], NOW)).toEqual({
    title: "1 of your 5 boxes needs you",
    about: "4 are working. home has not joined yet.",
  });
});

test("every system has a logo that is there", () => {
  const drawings = readFileSync("public/systems.svg", "utf8");
  for (const [id, like, logo] of [
    ["ubuntu", "debian", "ubuntu"],
    ["raspbian", "debian", "raspberrypi"],
    ["pop", "ubuntu debian", "ubuntu"],
    ["ol", "fedora", "fedora"],
    ["constructor", null, "linux"],
    [null, null, "unknown"],
  ] as const)
    expect(logoOf(id, like)).toBe(logo);
  for (const logo of [...LOGOS.values(), "linux", "unknown"])
    expect(drawings).toContain(`<symbol id="${logo}"`);
});
