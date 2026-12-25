import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Connection, ProxyEvent, Settings, State } from "./api";
import { App } from "./App";
import { consequences } from "./settings/consequences";
import { webUiAddress } from "./webUi";
import { monogram } from "./users/UserList";

// Stands in for the proxy: one password, and a login that is on or off.
let loggedIn: boolean;
let down: boolean;
let state: State;
let settings: Settings;
let passwords: Record<string, string>;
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

const CONNECTION: Connection = {
  id: 1,
  client: "192.168.1.22:52210",
  user: "phone",
  host: "example.org",
  port: 443,
  ip: "203.0.113.20",
  started: NOW - 41,
  sent: 88e3,
  received: 2.1e6,
  udp: false,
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
      return answer(200, settings);
    case "/api/settings/save": {
      const changes = JSON.parse(String(options.body));
      if (changes.udp_address === "x") return answer(400, { error: "“x” is not an IP address." });
      settings = { ...settings, settings: { ...settings.settings, ...changes } };
      return answer(200, settings);
    }
    case "/api/restart": {
      const request = { values: JSON.parse(String(options.body)), applying: false };
      settings = { ...settings, restart: { ...settings.restart!, request } };
      return answer(200, {});
    }
    case "/api/restart/cancel":
      settings = { ...settings, restart: { ...settings.restart!, request: null } };
      return answer(200, {});
    case "/api/password": {
      const { current, new: chosen } = JSON.parse(String(options.body));
      if (current !== "right") return answer(403, { error: "That password is not right." });
      passwords.own = chosen;
      return answer(200, {});
    }
    case "/api/connections/close": {
      const { id } = JSON.parse(String(options.body));
      state = { ...state, connections: state.connections.filter((c) => c.id !== id) };
      return answer(200, {});
    }
    case "/api/users/save": {
      const { name, password, replace } = JSON.parse(String(options.body));
      if (!replace && state.users.includes(name))
        return answer(409, { error: `There is already a user “${name}”.` });
      passwords[name] = password;
      state = { ...state, users: [...new Set([...state.users, name])].sort() };
      return answer(200, {});
    }
    case "/api/users/remove": {
      const { name } = JSON.parse(String(options.body));
      state = { ...state, users: state.users.filter((user) => user !== name) };
      return answer(200, {});
    }
    default:
      return answer(404, { error: "No such endpoint." });
  }
}

beforeEach(() => {
  location.hash = "";
  loggedIn = false;
  down = false;
  posted = [];
  passwords = {};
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
    needs_login: true,
    local: false,
    usage: { laptop: { opened: 9, sent: 1e9, received: 60e9 } },
    connections: [
      CONNECTION,
      { ...CONNECTION, id: 2, user: "laptop", host: "example.com", started: NOW - 300 },
      { ...CONNECTION, id: 3, host: "example.net", received: 5e6, started: NOW - 10 },
    ],
    events: [EVENT],
    days: [
      { day: "2026-12-01", opened: 1000, sent: 1e9, received: 50e9 },
      { day: "2026-12-25", opened: 1, sent: 1e9, received: 3e9 },
    ],
  };
  const live = {
    anonymous: "local" as const,
    private_network: "block" as const,
    block_networks: [],
    udp_address: "127.0.0.1",
    connections_per_user: 500,
    connections_in_total: 750,
    wrong_passwords: 10,
  };
  settings = {
    settings: { ...live, block_networks: ["203.0.113.7"], wrong_passwords: 20 },
    defaults: live,
    most_connections: 750,
    docker: {
      SOCKS_BIND: "127.0.0.1",
      SOCKS_PORT: "1080",
      UDP_PORTS: "20000-20099",
      PROXY_MEMORY: "512",
      UI_BIND: "127.0.0.1",
      UI_PORT: "8088",
      UI_DOMAIN: "",
    },
    local: true,
    restart: { request: null, watched: false, error: "" },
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

/** The first cells of the rows, as "who" for a user and "who > where" for a connection. */
const tableRows = () =>
  screen
    .getAllByRole("row")
    .slice(1) // the headings
    .map((row) =>
      [...row.querySelectorAll("td")]
        .slice(0, 2)
        // Before the second text is a label that only a phone shows.
        .map((cell, index) => cell.childNodes[index]?.textContent),
    )
    .map(([who, where]) => (where?.startsWith("example") ? `${who} > ${where}` : who));

test("the connections page groups by user, sorts, and folds", async () => {
  loggedIn = true;
  location.hash = "#connections";
  render(<App />);
  await screen.findByText("3 connections open");
  const [phone, laptop, address] = ["phone", "laptop", "192.168.1.22"];
  expect(tableRows()).toEqual([
    phone,
    `${address} > example.net`,
    `${address} > example.org`,
    laptop,
    `${address} > example.com`,
  ]);
  fireEvent.click(screen.getByRole("button", { name: /^Connection time/ }));
  expect(tableRows()).toEqual([
    laptop,
    `${address} > example.com`,
    phone,
    `${address} > example.org`,
    `${address} > example.net`,
  ]);
  fireEvent.click(screen.getByRole("button", { name: "Hide the connections of phone" }));
  expect(tableRows()).toEqual([laptop, `${address} > example.com`, phone]);
});

test("Disconnect closes that connection only, and says so", async () => {
  loggedIn = true;
  location.hash = "#connections";
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Details of example.org:443" }));
  expect(screen.getByText("192.168.1.22:52210")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Disconnect example.org:443" }));
  await screen.findByText("2 connections open");
  expect(screen.getByText("Disconnected example.org:443")).toBeTruthy();
  expect(state.connections.map(({ id }) => id)).toEqual([2, 3]);
  expect(posted).toEqual([{ path: "/api/connections/close", type: "application/json" }]);
});

test("a disconnect that fails says why", async () => {
  loggedIn = true;
  location.hash = "#connections";
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Details of example.org:443" }));
  down = true;
  fireEvent.click(screen.getByRole("button", { name: "Disconnect example.org:443" }));
  await screen.findByText("Not answering");
  expect(screen.queryByText(/^Disconnected/)).toBeNull();
  expect(screen.getByText("3 connections open")).toBeTruthy();
});

async function openUsers() {
  loggedIn = true;
  location.hash = "#users";
  render(<App />);
  await screen.findByRole("heading", { name: "Users" });
}

test("the users page says who uses the proxy, and how much", async () => {
  state.users.push("constructor"); // a name that every object has something for
  await openUsers();
  const rows = [...document.querySelectorAll("li")].map((row) =>
    row.querySelector("p")!.textContent!.replaceAll("\u00a0", " "),
  );
  expect(rows).toEqual([
    "1 connection open, 2.2 MB so far, 61 GB in the last year",
    "2 connections open, 7.3 MB so far",
    "Not connected",
  ]);
});

test("adding a user sends the name and the password", async () => {
  await openUsers();
  fireEvent.click(screen.getByRole("button", { name: "Add user" }));
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.change(dialog.getByLabelText("Username"), { target: { value: "tablet" } });
  fireEvent.click(dialog.getByRole("button", { name: "Generate password" }));
  const { value } = dialog.getByLabelText<HTMLInputElement>("Password");
  expect(value).toMatch(/^[A-Za-z0-9]{20}$/);
  fireEvent.click(dialog.getByRole("button", { name: "Add user" }));
  await screen.findByText("Added tablet");
  await screen.findByRole("button", { name: "Remove tablet" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(passwords).toEqual({ tablet: value });
});

test("a name that is taken keeps the dialog open, and says so", async () => {
  await openUsers();
  fireEvent.click(screen.getByRole("button", { name: "Add user" }));
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.change(dialog.getByLabelText("Username"), { target: { value: "phone" } });
  fireEvent.change(dialog.getByLabelText("Password"), { target: { value: "secret" } });
  fireEvent.click(dialog.getByRole("button", { name: "Add user" }));
  await dialog.findByText("There is already a user “phone”.");
  expect(passwords).toEqual({});
});

test("changing a password replaces that user's", async () => {
  await openUsers();
  fireEvent.click(screen.getByRole("button", { name: "Change password of phone" }));
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.change(dialog.getByLabelText("Password"), { target: { value: "secret" } });
  fireEvent.click(dialog.getByRole("button", { name: "Change password" }));
  await screen.findByText("Changed the password of phone");
  expect(passwords).toEqual({ phone: "secret" });
});

test("removing asks first, and warns before the last user goes", async () => {
  await openUsers();
  fireEvent.click(screen.getByRole("button", { name: "Remove phone" }));
  expect(screen.queryByText(/This is the last user/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(state.users).toEqual(["laptop", "phone"]);

  for (const name of ["phone", "laptop"]) {
    fireEvent.click(await screen.findByRole("button", { name: `Remove ${name}` }));
    if (name === "laptop") screen.getByText(/This is the last user/);
    fireEvent.click(screen.getByRole("button", { name: "Remove user" }));
    await screen.findByText(`Removed ${name}`);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  }
  screen.getByText(/^Nobody can use the proxy yet/);
});

async function openSettings() {
  loggedIn = true;
  location.hash = "#settings";
  render(<App />);
  await screen.findByRole("region", { name: "Access" });
}
const card = (name: string) => within(screen.getByRole("region", { name }));
const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });

test("saving the access settings sends them as the proxy wants them", async () => {
  await openSettings();
  const access = card("Access");
  const blocked = access.getByLabelText<HTMLTextAreaElement>("Blocked addresses");
  expect(blocked.value).toBe("203.0.113.7");
  type(blocked, "203.0.113.7\n198.51.100.0/24, 192.0.2.1\n");
  fireEvent.click(access.getByLabelText("Allowed"));
  fireEvent.click(access.getByRole("button", { name: "Save" }));
  await screen.findByText("Saved the settings");
  expect(settings.settings).toMatchObject({
    anonymous: "local",
    private_network: "allow",
    block_networks: ["203.0.113.7", "198.51.100.0/24", "192.0.2.1"],
    wrong_passwords: 20,
  });
  expect(blocked.value).toBe("203.0.113.7\n198.51.100.0/24\n192.0.2.1");
});

test("a setting the proxy refuses stays in its field, with the reason", async () => {
  await openSettings();
  const address = card("Access").getByLabelText<HTMLInputElement>("Address for UDP");
  type(address, "x");
  fireEvent.click(card("Access").getByRole("button", { name: "Save" }));
  await screen.findByText("“x” is not an IP address.");
  expect(address.value).toBe("x");
});

test("letting anyone in without a login asks first", async () => {
  await openSettings();
  fireEvent.click(card("Access").getByLabelText("From any machine"));
  fireEvent.click(card("Access").getByRole("button", { name: "Save" }));
  const dialog = within(await screen.findByRole("dialog"));
  expect(settings.settings.anonymous).toBe("local");
  fireEvent.click(dialog.getByRole("button", { name: "Let anyone in" }));
  await screen.findByText("Saved the settings");
  expect(settings.settings.anonymous).toBe("anyone");
});

test("Defaults fills in the limits, and only Save uses them", async () => {
  await openSettings();
  const limits = card("Limits");
  const wrong = limits.getByLabelText<HTMLInputElement>("Wrong passwords a minute");
  expect(wrong.value).toBe("20");
  fireEvent.click(limits.getByRole("button", { name: "Defaults" }));
  expect(wrong.value).toBe("10");
  expect(settings.settings.wrong_passwords).toBe(20);
  fireEvent.click(limits.getByRole("button", { name: "Save" }));
  await screen.findByText("Saved the settings");
  expect(settings.settings.wrong_passwords).toBe(10);
  expect(settings.settings.block_networks).toEqual(["203.0.113.7"]);
});

test("a restart with another port asks first, waits, and can be cancelled", async () => {
  await openSettings();
  const restart = card("Addresses and memory");
  type(restart.getAllByLabelText("Port")[0]!, "1081");
  fireEvent.click(restart.getByRole("button", { name: "Save and restart" }));
  const dialog = within(await screen.findByRole("dialog"));
  dialog.getByText("Programs that use the proxy have to be set to port 1081.");
  fireEvent.click(dialog.getByRole("button", { name: "Save and restart" }));
  await screen.findByText(/^Waiting to restart/);
  expect(settings.restart!.request!.values).toEqual({ ...settings.docker, SOCKS_PORT: "1081" });
  fireEvent.click(restart.getByRole("button", { name: "Cancel the restart" }));
  await restart.findByRole("button", { name: "Restart" });
  expect(settings.restart!.request).toBeNull();
});

test("a restart warns before it opens the proxy or moves the web UI", () => {
  const { docker } = settings;
  const effects = (changes: object, hasUsers = true) =>
    consequences({ ...docker, ...changes }, settings, hasUsers, "localhost").join(" ");
  expect(effects({})).toBe("");
  expect(effects({ PROXY_MEMORY: "1024" })).toBe("");
  expect(effects({ SOCKS_BIND: "0.0.0.0" })).toMatch(/Every program needs a login/);
  expect(effects({ SOCKS_BIND: "0.0.0.0" }, false)).toMatch(/There is no user yet/);
  settings.settings.anonymous = "anyone";
  expect(effects({ SOCKS_BIND: "0.0.0.0" })).toMatch(/anyone who finds it can use it/);
  expect(effects({ UI_BIND: "0.0.0.0" })).toMatch(/plain HTTP/);
  expect(effects({ UI_PORT: "9000" })).toMatch(/moves to http:\/\/localhost:9000/);
  expect(effects({ UI_DOMAIN: "a.example" })).toMatch(/Everyone can open.*https:\/\/a\.example/);
});

test("the password changes only if the new one was typed the same twice", async () => {
  await openSettings();
  const own = card("Web UI password");
  type(own.getByLabelText("Current password"), "right");
  type(own.getByLabelText("New password"), "long enough 1");
  type(own.getByLabelText("New password again"), "long enough 2");
  fireEvent.click(own.getByRole("button", { name: "Change password" }));
  await own.findByText("The two new passwords are not the same.");
  type(own.getByLabelText("New password again"), "long enough 1");
  fireEvent.click(own.getByRole("button", { name: "Change password" }));
  await screen.findByText("Changed the web UI’s password");
  expect(passwords.own).toBe("long enough 1");
  expect(own.getByLabelText<HTMLInputElement>("New password").value).toBe("");
});

test("the site map leads to every page that is built", async () => {
  loggedIn = true;
  location.hash = "#sitemap";
  render(<App />);
  const map = within(await screen.findByRole("region", { name: "Site map" }));
  const links = map.getAllByRole("link").map((link) => link.getAttribute("href"));
  expect(links).toEqual(["#", "#connections", "#users", "#settings", "#sitemap"]);
});

test("a user is shown by two letters", () => {
  expect(["laptop", "my-phone", "x", "--"].map(monogram)).toEqual(["La", "MP", "X", "?"]);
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
