import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import type { Box } from "../types";
import { App } from "../App";
import { answer, cells, fake, fakeCenter } from "./fakeCenter";
import { NOW, reporting } from "./samples";

test("a box shows how it connects", async () => {
  fake.center = { ...fake.center, boxes: [reporting()] };
  location.hash = "#box-1";
  render(<App />);
  const card = within(await screen.findByRole("region", { name: "How home connects" }));
  card.getByText(/^Through WireGuard, a private and encrypted network, with HTTPS inside\./);
  for (const text of [
    "10.77.0.1:7443",
    "10.77.0.16",
    "WireGuard key BOX-KEY=",
    /^Certificate until/,
  ])
    card.getByText(text);
  screen.getByRole("heading", { name: "home is working" });
  screen.getByText(/^It reported 20 seconds ago/);
  screen.getByText("12 connections");
});

test("a box shows its latest logs as text, in the table of the logs page", async () => {
  location.hash = "#box-1";
  fake.center = { ...fake.center, second_factor: true, boxes: [reporting()] };
  const { unmount } = render(<App />);
  await screen.findByRole("link", { name: "Visited sites of alice" });
  expect(screen.queryByRole("table")).toBeNull(); // a box that sends none
  unmount();
  fake.details.logs = [
    { time: NOW - 5, severity: "warning", event: "Login refused", user: "<i>al</i>", text: "<b>" },
    { time: NOW - 9, severity: "info", event: "Started", user: null, text: "" },
  ];
  render(<App />);
  await screen.findByText("<b>");
  screen.getByRole("heading", { name: "Latest logs received from: home" });
  expect(cells().map((row) => [row[0], row[1], row[2], row[4]])).toEqual([
    ["Severity", "Event", "User", "What happened"],
    ["Warning", "Login refused", "<i>al</i>", "<b>"],
    ["Information", "Started", "", "No message"],
  ]);
  const marked = screen.getAllByRole("row").map((row) => row.classList.contains("missing"));
  expect(marked).toEqual([false, false, true]);
});

test("a box says why it has no names", async () => {
  location.hash = "#box-1";
  fake.center.boxes = [reporting({ detailed: false })];
  const { unmount } = render(<App />);
  await screen.findByText(/not stored or shown while your second factor is off/);
  unmount();
  fake.center.second_factor = true;
  render(<App />);
  await screen.findByText(/sends only totals.* is still stored until you delete it/);
  expect(screen.queryByRole("heading", { name: "The last 30 days" })).toBeNull();
});

test("a box says of each thing whether you can do it from here", async () => {
  location.hash = "#box-1";
  const allowed = async (box: Box, second_factor = true) => {
    fake.center = { ...fake.center, second_factor, boxes: [box] };
    const { unmount } = render(<App />);
    const card = within(await screen.findByRole("region", { name: "What you can do from here" }));
    const said = card.getAllByRole("listitem").map((row) => row.firstElementChild!.textContent);
    unmount();
    return said.map((words) => words === "Allowed");
  };
  // See how it is doing, change its users, run commands.
  expect(await allowed(reporting())).toEqual([true, false, false]);
  expect(await allowed(reporting({ allows_orders: true }))).toEqual([true, true, false]);
  expect(await allowed(reporting({ allows_commands: true }))).toEqual([true, false, true]);
  const all = reporting({ allows_orders: true, allows_commands: true });
  expect(await allowed(all)).toEqual([true, true, true]);
  expect(await allowed({ ...all, way: "https" })).toEqual([true, true, false]);
  expect(await allowed(all, false)).toEqual([true, false, false]);
});

test("on a phone, a box has a tab for each card that it shows", async () => {
  location.hash = "#box-1";
  fake.center = {
    ...fake.center,
    second_factor: true,
    boxes: [reporting({ allows_commands: true })],
  };
  render(<App />);
  await screen.findByRole("region", { name: "Commands" });
  const tabs = within(screen.getByRole("navigation", { name: "Cards" })).getAllByRole("button");
  const icons = (within: Element) => within.querySelector("use")!.getAttribute("href");
  // One for each, in the same order and with the same icon.
  const cards = screen.getAllByRole("region");
  expect(tabs.map(icons)).toEqual(cards.map(icons));
  const scrolled = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
  fireEvent.click(screen.getByRole("button", { name: "Commands" }));
  expect(scrolled.mock.contexts).toEqual([screen.getByRole("region", { name: "Commands" })]);
  scrolled.mockRestore();
  // The other pages have the pages there.
  location.hash = "#logs";
  await screen.findByRole("heading", { name: "Logs" });
  expect(screen.queryByRole("navigation", { name: "Cards" })).toBeNull();
});

test("a box shows no traffic of 0 while its details are missing, and asks again", async () => {
  location.hash = "#box-1";
  fake.center = { ...fake.center, second_factor: true, boxes: [reporting({ detailed: true })] };
  let release = () => {};
  fake.held = { path: "/api/details", until: new Promise((resolve) => (release = resolve)) };
  const { unmount } = render(<App />);
  await screen.findByText("Loading");
  expect(screen.queryByText("The last 30 days")).toBeNull();
  release();
  await screen.findByText("The last 30 days");
  expect(screen.queryByText("Loading")).toBeNull();
  unmount();

  vi.mocked(fetch).mockImplementation(async (path, options) =>
    path === "/api/details" ? answer(502, {}) : fakeCenter(String(path), options),
  );
  render(<App />);
  const again = await screen.findByRole("button", { name: "Try again" });
  expect(screen.queryByText("The last 30 days")).toBeNull();
  vi.mocked(fetch).mockImplementation((path, options) => fakeCenter(String(path), options));
  fireEvent.click(again);
  await screen.findByText("The last 30 days");
  expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
});

test("an answer that comes late does not bring back what was deleted", async () => {
  location.hash = "#box-1";
  fake.center = { ...fake.center, second_factor: true, boxes: [reporting()] };
  render(<App />);
  await screen.findByRole("heading", { name: "alice" });
  let release = () => {};
  fake.held = { path: "/api/details", until: new Promise((resolve) => (release = resolve)) };
  fake.center = { ...fake.center, boxes: [{ ...reporting(), seen: NOW - 1 }] };
  await waitFor(() => expect(fake.held).toBeUndefined(), { timeout: 3000 }); // it was asked for
  fireEvent.click(screen.getByRole("button", { name: "Delete history of alice" }));
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.click(dialog.getByRole("button", { name: "Delete history" }));
  await waitFor(() => expect(screen.queryByRole("heading", { name: "alice" })).toBeNull());
  release();
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(screen.queryByRole("heading", { name: "alice" })).toBeNull();
});

test("log lines of a box that are the same go when they are gone", async () => {
  location.hash = "#box-1";
  fake.center = { ...fake.center, second_factor: true, boxes: [reporting()] };
  const line = { time: NOW - 5, severity: "info" as const, event: "Same", user: null, text: "x" };
  fake.details.logs = [line, line, { ...line, event: "Other" }];
  render(<App />);
  await waitFor(() => expect(screen.getAllByText("Same")).toHaveLength(2));
  fake.details.logs = [{ ...line, event: "Other" }];
  fake.center = { ...fake.center, boxes: [{ ...reporting(), seen: NOW - 1 }] };
  await waitFor(() => expect(screen.queryByText("Same")).toBeNull(), { timeout: 3000 });
});

test("the address of a box that is gone says so", async () => {
  location.hash = "#box-99";
  render(<App />);
  await screen.findByText(/^The box of this address is not here any more\./);
  screen.getByText("Your boxes");
});
