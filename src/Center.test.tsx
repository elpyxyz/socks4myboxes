import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Box, Center } from "./api";
import { App } from "./App";

// Stands in for center/api.py, after the login.
const NOW = Date.UTC(2026, 11, 25, 12) / 1000;
const HOME: Box = { id: 1, name: "home", way: "wireguard", added: NOW, code_expires: NOW + 700 };
let center: Center;
let posted: { path: string; body: unknown }[];

const answer = (status: number, body: object) => new Response(JSON.stringify(body), { status });

async function fakeCenter(path: string, options: RequestInit = {}) {
  if (path === "/api/state") return answer(200, center);
  const body = JSON.parse(String(options.body));
  posted.push({ path, body });
  switch (path) {
    case "/api/boxes/add":
      if (center.boxes.some(({ name }) => name === body.name))
        return answer(409, { error: `There is already a box “${body.name}”.` });
      center = {
        ...center,
        boxes: [...center.boxes, { ...HOME, id: 2, name: body.name, way: body.way }],
      };
      return answer(200, { name: body.name, code: "AAAA-BBBB" });
    case "/api/boxes/code":
      return answer(200, { code: "CCCC-DDDD" });
    case "/api/boxes/remove":
      center = { ...center, boxes: center.boxes.filter(({ id }) => id !== body.id) };
      return answer(200, {});
    default:
      return answer(404, { error: "No such endpoint." });
  }
}

beforeEach(() => {
  location.hash = "";
  posted = [];
  center = { now: NOW, started: NOW - 9000, boxes: [HOME] };
  vi.stubGlobal("fetch", vi.fn(fakeCenter));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });

async function openAdd() {
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Add box" }));
  return within(screen.getByRole("dialog"));
}

test("the control center lists its boxes, and how long their codes work", async () => {
  center.boxes.push({ ...HOME, id: 2, name: "office", way: "ssh", code_expires: NOW - 1 });
  render(<App />);
  await screen.findByText("home");
  const rows = [...document.querySelectorAll("li p")].map((row) => row.textContent);
  expect(rows).toEqual([
    "Over WireGuard. Has not joined yet. Its code works for 12 more minutes.",
    "Over SSH. Has not joined, and its code has run out.",
  ]);
});

test("adding a box shows its join code once", async () => {
  const dialog = await openAdd();
  type(dialog.getByLabelText("Name"), "office");
  type(dialog.getByLabelText("WireGuard public key of the box"), "a key");
  fireEvent.click(dialog.getByRole("button", { name: "Get join code" }));
  await screen.findByRole("heading", { name: "Join code for office" });
  screen.getByText("AAAA-BBBB");
  expect(posted).toEqual([
    { path: "/api/boxes/add", body: { name: "office", way: "wireguard", key: "a key" } },
  ]);
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  screen.getByRole("button", { name: "Remove office" });
  expect(screen.queryByText("AAAA-BBBB")).toBeNull();
});

test("each way to connect asks for what it needs, and keeps no key of another", async () => {
  const dialog = await openAdd();
  type(dialog.getByLabelText("Name"), "office");
  type(dialog.getByLabelText("WireGuard public key of the box"), "a key");
  fireEvent.click(dialog.getByRole("radio", { name: "SSH" }));
  expect(dialog.getByLabelText<HTMLInputElement>("SSH public key of the box").value).toBe("");
  fireEvent.click(dialog.getByRole("radio", { name: "My own SSH tunnel" }));
  dialog.getByText("-L 127.0.0.1:7443:127.0.0.1:7443");
  fireEvent.click(dialog.getByRole("button", { name: "Get join code" }));
  await screen.findByText("AAAA-BBBB");
  expect(posted[0]!.body).toEqual({ name: "office", way: "tunnel", key: "" });
});

test("a box that is refused keeps the dialog open, and says why", async () => {
  const dialog = await openAdd();
  type(dialog.getByLabelText("Name"), "home");
  type(dialog.getByLabelText("WireGuard public key of the box"), "a key");
  fireEvent.click(dialog.getByRole("button", { name: "Get join code" }));
  await dialog.findByText("There is already a box “home”.");
});

test("a new code is asked for first, then shown", async () => {
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "New join code for home" }));
  fireEvent.click(screen.getByRole("button", { name: "Get new code" }));
  await screen.findByText("CCCC-DDDD");
  expect(posted).toEqual([{ path: "/api/boxes/code", body: { id: 1 } }]);
});

test("removing asks first", async () => {
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Remove home" }));
  expect(posted).toEqual([]);
  fireEvent.click(screen.getByRole("button", { name: "Remove box" }));
  await screen.findByText("Removed home");
  await screen.findByText(/^There are no boxes yet/);
});

test("the control center has its own pages and site map", async () => {
  location.hash = "#sitemap";
  render(<App />);
  const map = within(await screen.findByRole("region", { name: "Site map" }));
  const links = map.getAllByRole("link").map((link) => link.getAttribute("href"));
  expect(links).toEqual(["#", "#settings", "#sitemap"]);
  expect(screen.queryByRole("link", { name: "Users" })).toBeNull();
});
