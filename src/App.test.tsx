import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { ProxyEvent, State } from "./api";
import { App } from "./App";
import { webUiAddress } from "./overview/Boxes";

// Stands in for the proxy: one password, and a login that is on or off.
let loggedIn: boolean;
let down: boolean;
let state: State;
let posted: { path: string; type: string | null }[];

const NOW = Date.UTC(2026, 11, 25, 12) / 1000;
const EVENT: ProxyEvent = {
  kind: "closed",
  client: "192.168.1.21:51180",
  user: "laptop",
  target: "example.net:443",
  detail: "",
  sent: 12e3,
  received: 900e3,
  seconds: 60,
  time: NOW - 60,
};

function answer(status: number, body: object) {
  return new Response(JSON.stringify(body), { status });
}

async function fakeProxy(path: string, options: RequestInit = {}) {
  if (down) return new Response("", { status: 502 }); // as Caddy does
  if (options.method === "POST")
    posted.push({ path, type: new Headers(options.headers).get("content-type") });
  switch (path) {
    case "/api/login": {
      const { password } = JSON.parse(String(options.body));
      if (password !== "right") return answer(403, { error: "That password is not right." });
      loggedIn = true;
      return answer(200, {});
    }
    case "/api/logout":
      if (!loggedIn) return answer(401, { error: "Log in first." });
      loggedIn = false;
      return answer(200, {});
    case "/api/state":
      return loggedIn ? answer(200, state) : answer(401, { error: "Log in first." });
    case "/api/settings":
      return answer(200, { docker: { UI_BIND: "127.0.0.1", UI_PORT: "8088", UI_DOMAIN: "" } });
    default:
      return answer(404, { error: "No such endpoint." });
  }
}

beforeEach(() => {
  loggedIn = false;
  down = false;
  posted = [];
  state = {
    now: NOW,
    started: NOW - 9000,
    public_address: "198.51.100.42",
    public_address_failed: false,
    opened: 214,
    sent: 0.3e9,
    received: 1e9,
    history: [
      [0, 0],
      [543e3, 1.2e6],
    ],
    users: ["laptop", "phone"],
    connections: [{}, {}, {}],
    events: [EVENT],
    days: [
      { day: "2026-12-01", opened: 1000, sent: 1e9, received: 50e9 },
      { day: "2026-12-25", opened: 1, sent: 1e9, received: 3e9 },
    ],
  };
  vi.stubGlobal("fetch", vi.fn(fakeProxy));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function tryPassword(password: string) {
  fireEvent.change(await screen.findByLabelText("Password"), { target: { value: password } });
  fireEvent.click(screen.getByRole("button", { name: "Log in" }));
}

test("the right password logs in, and Log out leaves", async () => {
  render(<App />);
  await tryPassword("right");
  await screen.findByText("Your boxes");
  fireEvent.click(screen.getByRole("button", { name: "Log out" }));
  await screen.findByLabelText("Password");
  expect(loggedIn).toBe(false);
  // The proxy refuses other types, as other sites could send those.
  expect(posted).toEqual([
    { path: "/api/login", type: "application/json" },
    { path: "/api/logout", type: "application/json" },
  ]);
});

test("a wrong password shows what the proxy says", async () => {
  render(<App />);
  await tryPassword("wrong");
  await screen.findByText("That password is not right.");
  expect(screen.queryByText("Your boxes")).toBeNull();
});

test("someone who is logged in already does not see the login page", async () => {
  loggedIn = true;
  render(<App />);
  await screen.findByText("Your boxes");
  expect(screen.queryByLabelText("Password")).toBeNull();
});

test("logging out works when the login has ended by itself", async () => {
  loggedIn = true;
  render(<App />);
  const button = await screen.findByRole("button", { name: "Log out" });
  loggedIn = false;
  fireEvent.click(button);
  await screen.findByLabelText("Password");
});

test("it says so while the proxy is down, and notices when it is back", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    down = true;
    render(<App />);
    await screen.findByText("Not answering");
    expect(screen.getByRole("alert").textContent).toMatch(/not answering/);
    down = false;
    await vi.advanceTimersByTimeAsync(5000);
    await screen.findByText("Running");
    expect(screen.getByRole("alert").textContent).toBe("");
  } finally {
    vi.useRealTimers();
  }
});

test("the overview shows what the proxy says", async () => {
  loggedIn = true;
  render(<App />);
  const boxes = await screen.findByRole("region", { name: "Your boxes" });
  // Written with spaces that do not break.
  const text = (node: Element) => node.textContent!.replaceAll("\u00a0", " ");
  expect(text(boxes)).toContain("198.51.100.42");
  const row = boxes.querySelector("li")!;
  expect(text(row)).toContain("Running for 2 h 30 min");
  expect(text(row)).toContain("Connections 3");
  expect(text(row)).toContain("Users 2");
  expect(text(row)).toContain("Today (UTC) 4 GB");

  const traffic = text(screen.getByRole("region", { name: "Traffic" }));
  expect(traffic).toContain("Received1.2 MB/s");
  expect(traffic).toContain("Sent543 kB/s");
  expect(traffic).toContain("1.3 GB in 214 connections since the start.");

  const days = text(screen.getByRole("region", { name: "The last 30 days" }));
  expect(days).toContain("53 GB received");
  expect(days).toContain("2 GB sent");
  expect(days).toContain("1001 connections");
});

test("recent activity says what happened, and to whom", async () => {
  loggedIn = true;
  state.events = [
    EVENT,
    { ...EVENT, kind: "failed", detail: "connection refused", time: NOW - 70 },
    { ...EVENT, kind: "login", detail: "wrong login", user: "guest", time: NOW - 80 },
    { ...EVENT, user: null, time: NOW - 90 },
  ];
  render(<App />);
  const activity = await screen.findByRole("region", { name: "Recent activity" });
  const rows = [...activity.querySelectorAll("li")].map((row) =>
    [...row.querySelectorAll("p")].map((line) => line.textContent!.replaceAll("\u00a0", " ")),
  );
  expect(rows).toEqual([
    ["example.net:443, open for 1 min", "laptop, 912 kB"],
    ["example.net:443: connection refused", "laptop"],
    ["Wrong username or password", "guest, from 192.168.1.21"],
    ["example.net:443, open for 1 min", "No login, 912 kB"],
  ]);
});

test("a proxy that stops leaves its last numbers, marked as old", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    loggedIn = true;
    render(<App />);
    await screen.findByText("Your boxes");
    down = true;
    await vi.advanceTimersByTimeAsync(1000);
    await screen.findByText("Not answering");
    expect(screen.getByRole("alert").textContent).toMatch(/Below is what it said last/);
    expect(screen.getByText("198.51.100.42")).toBeTruthy();
  } finally {
    vi.useRealTimers();
  }
});

test("Manage leads to where the web UI listens", () => {
  const docker = { UI_BIND: "127.0.0.1", UI_PORT: "8088", UI_DOMAIN: "" };
  expect(webUiAddress(docker, "localhost")).toBe("http://localhost:8088");
  expect(webUiAddress({ ...docker, UI_BIND: "0.0.0.0" }, "box")).toBe("http://box:8088");
  expect(webUiAddress({ ...docker, UI_BIND: "192.168.1.5" }, "box")).toBe(
    "http://192.168.1.5:8088",
  );
  expect(webUiAddress({ ...docker, UI_DOMAIN: "ui.example.com" }, "box")).toBe(
    "https://ui.example.com",
  );
});
