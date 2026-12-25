import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Box, Center } from "./api";
import { App } from "./App";

// Stands in for center/api.py, after the login.
const NOW = Date.UTC(2026, 11, 25, 12) / 1000;
const HOME: Box = {
  id: 1,
  name: "home",
  way: "wireguard",
  code_expires: NOW + 700,
  joined: false,
  seen: null,
  report: null,
};
const REPORT = {
  version: "0.1.0",
  started: NOW - 9000,
  open: 12,
  opened: 340,
  sent: 1e6,
  received: 73e6,
  users: 3,
  needs_login: true,
  local: false,
};
const TUNNEL = {
  address: "10.77.0.16",
  center_address: "10.77.0.1",
  center_key: "KEY=",
  center_endpoint: "control.example.com:51820",
};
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
      return answer(200, {
        code: "s4mb1-AAAA",
        host: "control.example.com",
        tunnel: body.way === "wireguard" ? TUNNEL : undefined,
      });
    case "/api/boxes/code":
      return answer(200, { code: "s4mb1-CCCC", host: "10.77.0.1" });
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

test("the control center lists its boxes, and what is with each", async () => {
  const joined = { ...HOME, way: "https" as const, joined: true, code_expires: 0 };
  center.boxes = [
    HOME,
    { ...HOME, id: 2, name: "late", way: "tunnel", code_expires: NOW - 1 },
    { ...joined, id: 3, name: "new" },
    { ...joined, id: 4, name: "quiet", seen: NOW - 600, report: REPORT },
    { ...joined, id: 5, name: "well", seen: NOW - 50, report: REPORT },
  ];
  render(<App />);
  await screen.findByText("home");
  const rows = screen.getAllByRole("listitem").map((row) => row.querySelector("p")!.textContent);
  expect(rows).toEqual([
    "Waiting for it to join over WireGuard. Its code works for 12 more minutes.",
    "Waiting for it to join over your SSH tunnel. Its code has run out.",
    "Has joined over HTTPS. Its first report is on the way.",
    "No report for 10 min, over HTTPS.",
    "Connected over HTTPS",
  ]);
  const numbers = [...screen.getAllByRole("listitem")[4]!.querySelectorAll("p")].slice(1);
  expect(numbers.map((number) => number.textContent)).toEqual([
    "Running for 2 h 30 min",
    "Connections 12",
    "Users 3",
    "Traffic 74\u00a0MB",
  ]);
  screen.getByRole("button", { name: "New join code for quiet" });
  expect(screen.queryByRole("button", { name: "New join code for well" })).toBeNull();
});

test("adding a box shows once what to enter on it", async () => {
  const dialog = await openAdd();
  type(dialog.getByLabelText("Name"), "office");
  fireEvent.click(dialog.getByRole("button", { name: "Get join code" }));
  await screen.findByRole("heading", { name: "Join code for office" });
  expect(document.querySelector("pre")!.textContent).toBe(
    "CONTROL_CENTER_HOST=control.example.com\n" +
      "CONTROL_CENTER_PORT=7443\nCONTROL_CENTER_JOIN_CODE=s4mb1-AAAA\n",
  );
  expect(posted).toEqual([
    { path: "/api/boxes/add", body: { name: "office", way: "https", key: "" } },
  ]);
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  screen.getByRole("button", { name: "Remove office" });
  expect(screen.queryByText(/s4mb1/)).toBeNull();
});

test("each way to connect asks for what it needs", async () => {
  const dialog = await openAdd();
  type(dialog.getByLabelText("Name"), "office");
  fireEvent.click(dialog.getByRole("radio", { name: "My own SSH tunnel" }));
  dialog.getByText("-L 172.17.0.1:7443:127.0.0.1:7443");
  fireEvent.click(dialog.getByRole("radio", { name: "WireGuard" }));
  type(dialog.getByLabelText("WireGuard public key of the box"), "a key");
  fireEvent.click(dialog.getByRole("button", { name: "Get join code" }));
  await screen.findByRole("heading", { name: "Tunnel for office" });
  expect(posted[0]!.body).toEqual({ name: "office", way: "wireguard", key: "a key" });
  screen.getByText(
    "sudo ./deploy/wireguard.sh --address 10.77.0.16 --center-address 10.77.0.1 " +
      "--center-key KEY= --center-endpoint control.example.com:51820",
  );
  expect(screen.queryByText(/s4mb1/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  await screen.findByText(/s4mb1-AAAA/);
  await waitFor(() => expect(screen.getAllByRole("dialog")).toHaveLength(1));
});

test("a box that is refused keeps the dialog open, and says why", async () => {
  const dialog = await openAdd();
  type(dialog.getByLabelText("Name"), "home");
  fireEvent.click(dialog.getByRole("button", { name: "Get join code" }));
  await dialog.findByText("There is already a box “home”.");
});

test("a new code is asked for first, then shown", async () => {
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "New join code for home" }));
  fireEvent.click(screen.getByRole("button", { name: "Get new code" }));
  await screen.findByText(/s4mb1-CCCC/);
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
