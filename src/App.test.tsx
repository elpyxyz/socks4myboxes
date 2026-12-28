import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Box, Center, Command, Details, LogEntry } from "./api";
import { App } from "./App";
import { Boundary } from "./components/Boundary";
import { summaryOf } from "./boxes/status";
import { ago } from "./format";
import { monogram } from "./components/Monogram";
import { LOGOS, logoOf } from "./components/SystemIcon";

// Stands in for center/api.py.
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
const SSH = { server: "control.example.com", port: 2222, host_key: "ssh-ed25519 HOSTKEY" };
const OPEN = {
  id: 7,
  client: "192.0.2.7:5000",
  user: "alice",
  host: "example.net",
  port: 443,
  udp: false,
  started: NOW - 90,
  sent: 1000,
  received: 2000,
};
const visit = (number: number, changed = {}) => ({
  number,
  kind: "closed",
  target: `site${number}.example:443`,
  client: "192.0.2.7:4000",
  detail: "",
  sent: 1,
  received: 1,
  seconds: 5,
  time: NOW - 100,
  ...changed,
});
const entry = (number: number, changed = {}): LogEntry => ({
  number,
  time: NOW - 100,
  severity: "info",
  event: "Logged in",
  text: `From 192.0.2.${number}.`,
  count: 1,
  ...changed,
});
const command = (changed = {}): Command => ({
  id: 5,
  time: NOW - 5,
  command: "id",
  state: "done",
  error: "",
  exit: null,
  has_output: false,
  ...changed,
});
let logs: LogEntry[];
let details: Details;
let center: Center;
let loggedIn: boolean;
let down: boolean;
/** Answers to these paths wait for this. */
let held: { path: string; until: Promise<void> } | undefined;
/** Why the box refuses an order, or "". */
let refusal: string;
let posted: { path: string; body: unknown }[];

const answer = (status: number, body: object) => new Response(JSON.stringify(body), { status });

async function fakeCenter(path: string, options: RequestInit = {}) {
  if (down) return new Response("", { status: 502 }); // as Caddy does
  if (path === "/api/state")
    return loggedIn ? answer(200, center) : answer(401, { error: "Log in first." });
  const body = JSON.parse(String(options.body));
  // The server refuses other types, as other sites could send those.
  expect(new Headers(options.headers).get("content-type")).toBe("application/json");
  posted.push({ path, body });
  if (held?.path === path) {
    const late = answer(200, details); // as it was when asked
    const { until } = held;
    held = undefined;
    await until;
    return late;
  }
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
        ssh: body.way === "ssh" ? SSH : undefined,
      });
    case "/api/login":
      if (body.password !== "right") return answer(403, { error: "That password is not right." });
      if (center.second_factor && !body.code) return answer(200, { needs_code: true });
      if (center.second_factor && body.code !== "123456")
        return answer(403, { error: "That code is not right." });
      loggedIn = true;
      return answer(200, {});
    case "/api/logout":
      if (!loggedIn) return answer(401, { error: "Log in first." });
      loggedIn = false;
      return answer(200, {});
    case "/api/password":
      return answer(200, {});
    case "/api/second-factor/new":
      return answer(200, { secret: "ABCDEFGHIJ", qr: ["10", "01"] });
    case "/api/second-factor/on":
    case "/api/second-factor/off":
      center = { ...center, second_factor: path.endsWith("on") };
      return answer(200, {});
    case "/api/details":
      return answer(200, details);
    case "/api/details/visits":
      if (body.before)
        return answer(200, { connections: [], visits: [visit(1)], more: false, total: 21 });
      return answer(200, {
        connections: [OPEN],
        visits: [
          visit(9, { kind: "login", detail: "wrong login", target: "" }),
          visit(8, { target: "<b>example.org</b>:443" }),
        ],
        more: true,
        total: 21,
      });
    case "/api/logs": {
      const left = logs.filter(({ number }) => !body.before || number < body.before);
      const entries = left.slice(0, body.most);
      return answer(200, { entries, more: left.length > body.most, total: logs.length });
    }
    case "/api/details/delete":
      details = { ...details, users: details.users.filter(({ name }) => name !== body.user) };
      return answer(200, {});
    case "/api/orders/give":
      details = {
        ...details,
        orders: [{ ...body, id: 5, time: NOW, state: refusal ? "failed" : "done", error: refusal }],
      };
      return answer(200, { id: 5 });
    case "/api/orders/state":
      return answer(200, refusal ? { state: "failed", error: refusal } : { state: "done" });
    case "/api/commands/run":
      if (body.code !== "123456" && !details.unlocked_until)
        return answer(403, { error: "That code is not right." });
      details = {
        ...details,
        unlocked_until: NOW + 900,
        commands: [command({ id: 5, command: body.command, state: "running" })],
      };
      return answer(200, { id: 5 });
    case "/api/commands/stop":
      if (refusal) return answer(200, { id: 6 }); // which says so once the box has answered
      details = {
        ...details,
        commands: [command({ state: "failed", error: "Stopped.", has_output: true })],
      };
      return answer(200, { id: 6 });
    case "/api/commands/output":
      return answer(200, { output: "<b>root</b>\n", cut: true });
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
  loggedIn = true;
  down = false;
  held = undefined;
  refusal = "";
  details = {
    stored: true,
    users: [
      { name: "alice", known: true, open: 1, sent: 1e6, received: 2e6 },
      { name: "a/b ü", known: false, open: 0, sent: 0, received: 0 },
      { name: "", known: false, open: 0, sent: 5, received: 5 },
    ],
    days: [],
    looks: [
      { time: NOW - 5, user: "alice" },
      { time: NOW - 9, user: null },
    ],
    orders: [],
    commands: [],
    unlocked_until: 0,
    authority: "abcdef",
    logs: [],
    connection: {
      way: "wireguard",
      host: "10.77.0.1",
      address: "10.77.0.16",
      key: "BOX-KEY=",
      certificate_ends: NOW + 20 * 24 * 60 * 60,
      added: NOW - 9000,
    },
  };
  center = { now: NOW, started: NOW - 9000, second_factor: false, log_changes: 0, boxes: [HOME] };
  logs = [];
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

const SYSTEM = {
  os: "Debian GNU/Linux 13 (trixie)",
  os_id: "debian",
  os_like: "",
  arch: "x86_64",
  booted: NOW - 12 * 86400,
};
const showBox = (path: string, changed: Partial<Box["report"] & object>, seen = NOW - 5) => {
  const report = { ...REPORT, ...changed };
  center = { ...center, boxes: [{ ...HOME, joined: true, seen, report }] };
  location.hash = path;
  render(<App />);
};
const logo = () => document.querySelector('use[href^="/systems.svg"]')?.getAttribute("href");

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

test("adding a box shows once what to run on it, and when it has joined", async () => {
  const dialog = await openAdd();
  type(dialog.getByLabelText("Name"), "office");
  fireEvent.click(dialog.getByRole("button", { name: "Next" }));
  await screen.findByRole("heading", { name: "Connect office" });
  expect(document.querySelector("pre")!.textContent).toBe(
    "CONTROL_CENTER_HOST=control.example.com CONTROL_CENTER_PORT=7443 \\\n" +
      "CONTROL_CENTER_JOIN_CODE=s4mb1-AAAA \\\n./deploy/install.sh\n",
  );
  expect(posted).toEqual([
    { path: "/api/boxes/add", body: { name: "office", way: "https", key: "" } },
  ]);
  screen.getByText(/^Waiting for office/);
  center.boxes = center.boxes.map((box) => ({ ...box, code_expires: 0 }));
  await screen.findByText(/^office has joined\./, {}, { timeout: 3000 });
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
  fireEvent.click(dialog.getByRole("button", { name: "Next" }));
  await screen.findByRole("heading", { name: "Connect office" });
  expect(posted[0]!.body).toEqual({ name: "office", way: "wireguard", key: "a key" });
  expect(document.querySelector("pre")!.textContent).toBe(
    "sudo ./deploy/wireguard.sh --address 10.77.0.16 \\\n" +
      "  --center-address 10.77.0.1 --center-key KEY= \\\n" +
      "  --center-endpoint control.example.com:51820 && \\\n" +
      "CONTROL_CENTER_HOST=control.example.com CONTROL_CENTER_PORT=7443 \\\n" +
      "CONTROL_CENTER_JOIN_CODE=s4mb1-AAAA \\\n./deploy/install.sh\n",
  );
});

test("a box that uses SSH gets a service that keeps it logged in", async () => {
  const dialog = await openAdd();
  type(dialog.getByLabelText("Name"), "garage");
  fireEvent.click(dialog.getByRole("radio", { name: "SSH" }));
  type(dialog.getByLabelText("SSH public key of the box"), "ssh-ed25519 KEY");
  fireEvent.click(dialog.getByRole("button", { name: "Next" }));
  await screen.findByRole("heading", { name: "Connect garage" });
  const script = document.querySelector("pre")!.textContent;
  expect(script).toContain("\ncenter ssh-ed25519 HOSTKEY\n");
  expect(script).toContain("-p 2222 \\\n");
  expect(script).toContain("-L 172.17.0.1:7443:127.0.0.1:7443 boxes@control.example.com\n");
  expect(script).toMatch(/CONTROL_CENTER_JOIN_CODE=s4mb1-AAAA \\\n\.\/deploy\/install\.sh\n$/);
});

test("a box that is refused keeps the dialog open, and says why", async () => {
  const dialog = await openAdd();
  type(dialog.getByLabelText("Name"), "home");
  fireEvent.click(dialog.getByRole("button", { name: "Next" }));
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
  await screen.findByRole("heading", { name: "Add your first box" });
});

test("the site map lists every page", async () => {
  location.hash = "#sitemap";
  render(<App />);
  const map = within(await screen.findByRole("region", { name: "Site map" }));
  map.getByRole("heading", { name: "Visited sites" });
  const links = map.getAllByRole("link").map((link) => link.getAttribute("href"));
  expect(links).toEqual([
    "#",
    "#connections",
    "#users",
    "#connect",
    "#logs",
    "#settings",
    "#sitemap",
  ]);
});

async function tryPassword(password: string) {
  type(await screen.findByLabelText("Password"), password);
  fireEvent.click(screen.getByRole("button", { name: "Log in" }));
}

test("the right password logs in, and Log out leaves", async () => {
  loggedIn = false;
  render(<App />);
  await tryPassword("right");
  await screen.findByText("Your boxes");
  fireEvent.click(screen.getByRole("button", { name: "Log out" }));
  await screen.findByLabelText("Password");
  expect(posted.map(({ path }) => path)).toEqual(["/api/login", "/api/logout"]);
});

test("a wrong password shows what the server says", async () => {
  loggedIn = false;
  render(<App />);
  await tryPassword("wrong");
  await screen.findByText("That password is not right.");
  expect(screen.queryByText("Your boxes")).toBeNull();
});

test("logging out works when the login has ended by itself", async () => {
  render(<App />);
  const button = await screen.findByRole("button", { name: "Log out" });
  loggedIn = false;
  fireEvent.click(button);
  await screen.findByLabelText("Password");
});

test("it says so while the control center is down, and notices when it is back", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    loggedIn = false;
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

test("a control center that stops leaves its last answer, marked as old", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    render(<App />);
    await screen.findByText("Your boxes");
    down = true;
    await vi.advanceTimersByTimeAsync(1000);
    await screen.findByText("Not answering");
    expect(screen.getByRole("alert").textContent).toMatch(/Below is what it said last/);
    screen.getByText("home");
  } finally {
    vi.useRealTimers();
  }
});

test("the password changes only if the new one was typed the same twice", async () => {
  location.hash = "#settings";
  render(<App />);
  const own = within(await screen.findByRole("region", { name: "Password" }));
  type(own.getByLabelText("Current password"), "right");
  type(own.getByLabelText("New password"), "long enough 1");
  type(own.getByLabelText("New password again"), "long enough 2");
  fireEvent.click(own.getByRole("button", { name: "Change password" }));
  await own.findByText("The two new passwords are not the same.");
  expect(posted).toEqual([]);
  type(own.getByLabelText("New password again"), "long enough 1");
  fireEvent.click(own.getByRole("button", { name: "Change password" }));
  await screen.findByText("Changed the password");
  expect(posted).toEqual([
    { path: "/api/password", body: { current: "right", new: "long enough 1" } },
  ]);
  expect(own.getByLabelText<HTMLInputElement>("New password").value).toBe("");
});

test("the login asks for a code once the password is right", async () => {
  loggedIn = false;
  center.second_factor = true;
  render(<App />);
  type(await screen.findByLabelText("Password"), "right");
  expect(screen.queryByLabelText("Code")).toBeNull();
  const button = screen.getByRole("button", { name: "Log in" });
  fireEvent.click(button);
  const code = await screen.findByLabelText("Code");
  type(code, "000000");
  await waitFor(() => expect(button.getAttribute("aria-disabled")).toBe("false"));
  fireEvent.click(button);
  await screen.findByText("That code is not right.");
  type(code, "123456");
  fireEvent.click(button);
  await screen.findByRole("button", { name: "Add box" });
  expect(posted.at(-1)!.body).toEqual({ password: "right", code: "123456" });
});

test("the second factor is set up with a code, and turned off with one", async () => {
  location.hash = "#settings";
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Set up second factor" }));
  type(screen.getByLabelText("Your password"), "a password");
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  await screen.findByText("ABCD EFGH IJ");
  const picture = screen.getByRole("img", { name: /QR code/ });
  expect(picture.querySelector("path")!.getAttribute("d")).toBe("M0 0h1v1h-1zM1 1h1v1h-1z");
  type(screen.getByLabelText("Code that the app shows"), "123456");
  fireEvent.click(screen.getByRole("button", { name: "Turn on" }));
  await screen.findByText(/^On\. /);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

  fireEvent.click(screen.getByRole("button", { name: "Turn off second factor" }));
  const dialog = within(screen.getByRole("dialog"));
  type(dialog.getByLabelText("Code that the app shows"), "654321");
  fireEvent.click(dialog.getByRole("button", { name: "Turn off" }));
  await screen.findByText(/^Off\. /);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(posted.map(({ path, body }) => [path, body])).toEqual([
    ["/api/second-factor/new", { password: "a password" }],
    ["/api/second-factor/on", { code: "123456" }],
    ["/api/second-factor/off", { code: "654321" }],
  ]);
});

const reporting = (more = {}): Box => ({
  ...HOME,
  joined: true,
  seen: NOW - 20,
  report: { ...REPORT, detailed: true, ...more },
});

test("a box shows how it connects", async () => {
  center = { ...center, boxes: [reporting()] };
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

test("a box shows its users, and deletes the history of one", async () => {
  center = { ...center, second_factor: true, boxes: [reporting()] };
  render(<App />);
  expect((await screen.findByRole("link", { name: "home" })).getAttribute("href")).toBe("#box-1");
  location.hash = "#box-1";
  await screen.findByText("Online now with 1 connection. Used 3 MB in the last 30 days.");
  const links = screen.getAllByRole("link", { name: /^Visited sites of/ });
  expect(links.map((link) => link.getAttribute("href"))).toEqual([
    "#box-1/alice",
    "#box-1/a%2Fb%20%C3%BC",
    "#box-1/",
  ]);
  screen.getByText(/^No longer a user of home\. Not connected now\./);
  screen.getByRole("heading", { name: "Not a user of home" });
  screen.getByText(/, those of alice$/);
  screen.getByText(/, those of a user whose history you deleted since$/);
  fireEvent.click(screen.getByRole("button", { name: "Delete history of alice" }));
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.click(dialog.getByRole("button", { name: "Delete history" }));
  await screen.findByText("Deleted the history of alice");
  await waitFor(() => expect(screen.queryByRole("heading", { name: "alice" })).toBeNull());
  expect(posted.filter(({ path }) => path === "/api/details/delete")).toEqual([
    { path: "/api/details/delete", body: { box: 1, user: "alice" } },
  ]);
});

test("a box shows its latest logs as text, in the table of the logs page", async () => {
  location.hash = "#box-1";
  center = { ...center, second_factor: true, boxes: [reporting()] };
  const { unmount } = render(<App />);
  await screen.findByRole("link", { name: "Visited sites of alice" });
  expect(screen.queryByRole("table")).toBeNull(); // a box that sends none
  unmount();
  details.logs = [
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
  center.boxes = [reporting({ detailed: false })];
  const { unmount } = render(<App />);
  await screen.findByText(/not stored or shown while your second factor is off/);
  unmount();
  center.second_factor = true;
  render(<App />);
  await screen.findByText(/sends only totals.* is still stored until you delete it/);
  expect(screen.queryByRole("heading", { name: "The last 30 days" })).toBeNull();
});

test("visited sites are asked for once, and shown as text", async () => {
  location.hash = "#box-1/a%2Fb%20%C3%BC";
  center = { ...center, second_factor: true, boxes: [reporting()] };
  render(<App />);
  await screen.findByText("<b>example.org</b>:443, open for 5 s");
  screen.getByText("example.net:443, open for 1 min");
  screen.getByText("Wrong username or password");
  screen.getByText("1 to 2 of 21");
  fireEvent.click(screen.getByRole("button", { name: "Older" }));
  await screen.findByText(/^site1\.example/);
  screen.getByText("21 to 21 of 21");
  expect(screen.queryByText(/^example\.net/)).toBeNull(); // open now, so on the first page
  const older = screen.getByRole("button", { name: "Older" });
  expect(older.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Newer" }));
  await screen.findByText(/^example\.net/);
  type(screen.getByLabelText("Per page"), "100");
  await waitFor(() => expect(posted).toHaveLength(4));
  expect(posted.map(({ body }) => body)).toEqual([
    { box: 1, user: "a/b ü", most: 20, before: 0 },
    { box: 1, user: "a/b ü", most: 20, before: 8 },
    { box: 1, user: "a/b ü", most: 20, before: 0 },
    { box: 1, user: "a/b ü", most: 100, before: 0 },
  ]);
});

test("a box that allows it gets its users changed from here", async () => {
  location.hash = "#box-1";
  center = { ...center, second_factor: true, boxes: [reporting({ allows_orders: true })] };
  render(<App />);
  // Only its own users, and not everybody in the records.
  await screen.findByRole("button", { name: "Remove user alice" });
  expect(screen.queryByRole("button", { name: "Remove user a/b ü" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Change password of alice" }));
  const dialog = within(screen.getByRole("dialog"));
  type(dialog.getByLabelText("Password"), "correct horse");
  refusal = "There is no user “alice”.";
  fireEvent.click(dialog.getByRole("button", { name: "Change password" }));
  await dialog.findByText(refusal);
  refusal = "";
  fireEvent.click(dialog.getByRole("button", { name: "Change password" }));
  await screen.findByText("Changed the password of alice");
  await screen.findByText("You changed the password of alice.");
  screen.getByText("Done. The box has confirmed it.");
  expect(posted.filter(({ path }) => path === "/api/orders/give").at(-1)!.body).toEqual({
    box: 1,
    action: "change_password",
    user: "alice",
    password: "correct horse",
  });
});

test("adding a user sends the password that was generated", async () => {
  location.hash = "#box-1";
  center = { ...center, second_factor: true, boxes: [reporting({ allows_orders: true })] };
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Add user" }));
  const dialog = within(screen.getByRole("dialog"));
  type(dialog.getByLabelText("Username"), "tablet");
  fireEvent.click(dialog.getByRole("button", { name: "Generate password" }));
  const { value } = dialog.getByLabelText<HTMLInputElement>("Password");
  expect(value).toMatch(/^[A-Za-z0-9]{20}$/);
  fireEvent.click(dialog.getByRole("button", { name: "Add user" }));
  await screen.findByText("Added tablet");
  expect(posted.find(({ path }) => path === "/api/orders/give")!.body).toEqual({
    box: 1,
    action: "add_user",
    user: "tablet",
    password: value,
  });
});

test("removing a user asks first, and warns before the last one goes", async () => {
  location.hash = "#box-1";
  const box = (users: number) => reporting({ allows_orders: true, users });
  center = { ...center, second_factor: true, boxes: [box(2)] };
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Remove user alice" }));
  expect(screen.queryByText(/This is the last user/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(posted.some(({ path }) => path === "/api/orders/give")).toBe(false);

  center = { ...center, boxes: [box(1)] };
  fireEvent.click(screen.getByRole("button", { name: "Remove user alice" }));
  await screen.findByText(/This is the last user/, {}, { timeout: 3000 });
  fireEvent.click(screen.getByRole("button", { name: "Remove user" }));
  await screen.findByText("Removed alice");
});

test("each change from here says what came of it", async () => {
  location.hash = "#box-1";
  center = { ...center, second_factor: true, boxes: [reporting({ allows_orders: true })] };
  const order = { time: NOW, action: "add_user" as const, user: "tv", error: "" };
  details.orders = [
    { ...order, id: 5, state: "waiting" },
    { ...order, id: 4, state: "failed", error: "There is already a user “tv”." },
    { ...order, id: 3, state: "missed", action: "remove_user", user: null },
    { ...order, id: 2, state: "unknown", action: "disconnect", user: "" },
  ];
  render(<App />);
  const card = within(await screen.findByRole("region", { name: "What you changed from here" }));
  const lines = card.getAllByRole("listitem").map((line) => line.querySelector("div")!);
  expect(lines.map((line) => [...line.children].map((part) => part.textContent))).toEqual([
    ["You asked the box to add the user tv.", "Waiting for the box to answer."],
    ["You tried to add the user tv, but nothing changed.", "There is already a user “tv”."],
    [
      "You tried to remove a user whose history you deleted since, but nothing changed.",
      "The box did not pick it up in time, so it was dropped.",
    ],
    [
      "You tried to end a connection of programs without a user.",
      expect.stringMatching(/^Nobody knows whether it worked/),
    ],
  ]);
});

test("a user is shown by two letters", () => {
  expect(["laptop", "my-phone", "x", "--"].map(monogram)).toEqual(["La", "MP", "X", "?"]);
});

test("an open connection is ended from the visited sites", async () => {
  location.hash = "#box-1/alice";
  center = { ...center, second_factor: true, boxes: [reporting({ allows_orders: true })] };
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Disconnect example.net" }));
  await screen.findByText("Disconnected example.net");
  expect(posted.find(({ path }) => path === "/api/orders/give")!.body).toEqual({
    box: 1,
    action: "disconnect",
    user: "alice",
    connection: 7,
  });
});

test("nothing can be changed on a box that does not allow it", async () => {
  location.hash = "#box-1";
  center = { ...center, second_factor: true, boxes: [reporting()] };
  render(<App />);
  await screen.findByRole("button", { name: "Delete history of alice" });
  screen.getByText(/go to Settings and choose “Make changes”/);
  for (const name of [/^Add user/, /^Change password/, /^Remove user/])
    expect(screen.queryByRole("button", { name })).toBeNull();
});

test("a box runs a command after a code, and shows what it printed", async () => {
  location.hash = "#box-1";
  center = { ...center, second_factor: true, boxes: [reporting({ allows_commands: true })] };
  render(<App />);
  type(await screen.findByLabelText("Command"), "echo a\nid");
  type(screen.getByLabelText("Code that your app shows:"), "000000");
  fireEvent.click(screen.getByRole("button", { name: "Run command" }));
  await screen.findByText("That code is not right.");
  // What you typed is still there.
  expect(screen.getByLabelText<HTMLTextAreaElement>("Command").value).toBe("echo a\nid");
  type(screen.getByLabelText("Code that your app shows:"), "123456");
  fireEvent.click(screen.getByRole("button", { name: "Run command" }));
  await screen.findByRole("button", { name: "Stop command" });
  expect(posted.filter(({ path }) => path === "/api/commands/run").at(-1)!.body).toEqual({
    box: 1,
    command: "echo a\nid",
    code: "123456",
  });
  // The box remembers the code for a while.
  expect(screen.queryByLabelText("Code that your app shows:")).toBeNull();
  expect(screen.queryByLabelText("Command")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Stop command" }));
  const printed = /\[Only the end of it\]\s<b>root<\/b>/;
  // The console prints it by itself, the history once you ask.
  const terminal = within(screen.getByRole("group", { name: "Console" }));
  await terminal.findByText(printed);
  terminal.getByText("Stopped.");
  const history = within(screen.getByRole("list", { name: "History of commands" }));
  history.getByText("Stopped.");
  expect(history.queryByText(printed)).toBeNull();
  fireEvent.click(history.getByRole("button", { name: "Show output" }));
  await history.findByText(printed);
  fireEvent.click(history.getByRole("button", { name: "Hide output" }));
  expect(history.queryByText(printed)).toBeNull();
});

test("a command that the box could not stop says why", async () => {
  location.hash = "#box-1";
  center = { ...center, second_factor: true, boxes: [reporting({ allows_commands: true })] };
  details.unlocked_until = NOW + 900;
  details.commands = [command({ state: "running" })];
  refusal = "The machine could not stop the command.";
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Stop command" }));
  await screen.findByText("The machine could not stop the command.");
  screen.getByRole("button", { name: "Stop command" });
});

test("the console runs a command on Enter, and is the second card", async () => {
  location.hash = "#box-1";
  center = { ...center, second_factor: true, boxes: [reporting({ allows_commands: true })] };
  details.unlocked_until = NOW + 900;
  details.commands = [command({ id: 2, command: "before", has_output: true })];
  render(<App />);
  const field = await screen.findByLabelText("Command");
  const cards = screen.getAllByRole("region").map((card) => card.getAttribute("aria-label"));
  expect(cards.slice(0, 3)).toEqual(["What you can do from here", "Commands", "Users"]);
  // It starts empty, and nothing asks for the output of what ran before.
  const terminal = within(screen.getByRole("group", { name: "Console" }));
  expect(terminal.queryByText("before")).toBeNull();
  within(screen.getByRole("list", { name: "History of commands" })).getByText("before");
  expect(posted.some(({ path }) => path === "/api/commands/output")).toBe(false);
  const runs = () => posted.filter(({ path }) => path === "/api/commands/run");
  type(field, "uptime");
  fireEvent.keyDown(field, { key: "Enter", shiftKey: true });
  fireEvent.keyDown(field, { key: "Enter", isComposing: true });
  expect(runs()).toEqual([]);
  field.focus();
  fireEvent.keyDown(field, { key: "Enter" });
  await screen.findByRole("button", { name: "Stop command" });
  terminal.getByText("uptime");
  expect(runs().map(({ body }) => body)).toEqual([{ box: 1, command: "uptime" }]);
  // Not on the button, where a second Enter would stop it.
  expect(document.activeElement).toBe(screen.getByRole("group", { name: "Console" }));
});

test("on a phone, a box has a tab for each card that it shows", async () => {
  location.hash = "#box-1";
  center = { ...center, second_factor: true, boxes: [reporting({ allows_commands: true })] };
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

test("the menu is on every page, and marks where you are", async () => {
  center = { ...center, second_factor: true, boxes: [reporting()] };
  render(<App />);
  const current = () =>
    screen
      .getAllByRole("link")
      .filter((link) => link.getAttribute("aria-current") === "page")
      .map((link) => link.textContent);
  await screen.findByText("Your boxes");
  for (const [hash, name] of [
    ["", "Overview"],
    ["#box-1", "Overview"], // where it was opened
    ["#box-1/alice", "Overview"],
    ["#connections", "Connections12"], // with how many are open
    ["#users", "Users3"],
    ["#connect", "Connect a box"],
    ["#logs", "Logs"],
    ["#settings", "Settings"],
    ["#sitemap", "Site map"],
  ] as const) {
    location.hash = hash;
    await waitFor(() => expect(current()).toEqual([name]));
    screen.getByRole("button", { name: "Log out" });
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  }
});

test("commands say how they ended", async () => {
  location.hash = "#box-1";
  center = { ...center, second_factor: true, boxes: [reporting({ allows_commands: true })] };
  details.commands = [
    command({ id: 4, exit: 0 }),
    command({ id: 3, exit: 2 }),
    command({ id: 2, state: "missed" }),
    command({ id: 1, state: "unknown" }),
  ];
  render(<App />);
  await screen.findByText("Done");
  screen.getByText(/^Ended with status 2,/);
  screen.getByText(/did not pick it up in time/);
  screen.getByText(/did not say what came of it/);
});

test("commands are switched on at the box, and need WireGuard and a second factor", async () => {
  location.hash = "#box-1";
  const box = reporting({ allows_commands: true });
  center = { ...center, second_factor: true, boxes: [reporting({ allows_orders: true })] };
  const { unmount } = render(<App />);
  await screen.findByText("sudo ./deploy/machine-control.sh on box-1 abcdef");
  expect(screen.queryByRole("button", { name: "Run command" })).toBeNull();
  unmount();
  center = { ...center, boxes: [{ ...box, way: "https" }] };
  const second = render(<App />);
  await screen.findByText(/commands go through WireGuard only/);
  expect(screen.queryByRole("button", { name: "Run command" })).toBeNull();
  second.unmount();
  center = { ...center, second_factor: false, boxes: [box] };
  render(<App />);
  await screen.findByRole("region", { name: "What is stored about home" });
  screen.getByText(/it also takes a second factor/);
  expect(screen.queryByRole("region", { name: "Commands" })).toBeNull();
});

test("the history of all boxes are deleted in the settings", async () => {
  location.hash = "#settings";
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Delete all history of all boxes" }));
  fireEvent.click(screen.getByRole("button", { name: "Delete history" }));
  await screen.findByText("Deleted the history of all boxes");
  expect(posted).toEqual([{ path: "/api/details/delete", body: {} }]);
});

const cells = () =>
  screen
    .getAllByRole("row")
    .map((row) => [...row.children].slice(0, -1).map((cell) => cell.textContent));

test("the logs are a table, newest first, that follows what happens", async () => {
  logs = [
    entry(3, { severity: "error", event: "Error", text: "<b>disk full</b>" }),
    entry(2, { severity: "warning", event: "Wrong password", count: 4 }),
    entry(1),
  ];
  render(<App />);
  fireEvent.click((await screen.findAllByRole("link", { name: "Logs" }))[0]!);
  location.hash = "#logs"; // as a browser does
  await screen.findByText("<b>disk full</b>");
  const when = new Date((NOW - 100) * 1000).toLocaleString([], {
    dateStyle: "medium",
    timeStyle: "medium",
  });
  expect(cells()).toEqual([
    ["Severity", "Event", "Date and time", "What happened"],
    ["Error", "Error", when, "<b>disk full</b>"],
    ["Warning", "Wrong password", when, "From 192.0.2.2. 4 times within 10 minutes."],
    ["Information", "Logged in", when, "From 192.0.2.1."],
  ]);
  expect(screen.queryByRole("button", { name: /^Expand/ })).toBeNull(); // all of it fits
  logs = [entry(4), ...logs];
  center = { ...center, log_changes: 1 };
  await screen.findByText("From 192.0.2.4.", {}, { timeout: 3000 });
  logs = [entry(4, { count: 2 }), ...logs.slice(1)];
  center = { ...center, log_changes: 2 };
  await screen.findByText("From 192.0.2.4. 2 times within 10 minutes.", {}, { timeout: 3000 });
});

test("a text that does not fit on its line can be expanded", async () => {
  const width = vi.spyOn(Element.prototype, "scrollWidth", "get").mockReturnValue(900);
  try {
    location.hash = "#logs";
    logs = [entry(1)];
    render(<App />);
    const button = await screen.findByRole("button", { name: "Expand Logged in" });
    const text = screen.getByText("From 192.0.2.1.");
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(text.className).toContain("truncate");
    fireEvent.click(button);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(text.className).not.toContain("truncate");
    fireEvent.click(screen.getByRole("button", { name: "Collapse Logged in" }));
    expect(text.className).toContain("truncate");
  } finally {
    width.mockRestore();
  }
});

test("older logs are on the next pages, which stay as they are", async () => {
  location.hash = "#logs";
  logs = Array.from({ length: 21 }, (_, index) => entry(21 - index));
  render(<App />);
  await screen.findByText("1 to 20 of 21");
  fireEvent.click(screen.getByRole("button", { name: "Older" }));
  await screen.findByText("21 to 21 of 21");
  const asked = posted.length;
  const polled = vi.mocked(fetch).mock.calls.length;
  center = { ...center, log_changes: 1 };
  await waitFor(() => expect(vi.mocked(fetch).mock.calls.length).toBeGreaterThan(polled + 1), {
    timeout: 4000,
  });
  expect(posted).toHaveLength(asked);
  screen.getByText("21 to 21 of 21");
});

test("without any logs it says so", async () => {
  location.hash = "#logs";
  render(<App />);
  await screen.findByText(/^Nothing has happened yet\./);
});

test("a page that does not come leaves the one before, and can be asked for again", async () => {
  location.hash = "#logs";
  logs = Array.from({ length: 21 }, (_, index) => entry(21 - index));
  render(<App />);
  await screen.findByText("1 to 20 of 21");
  const older = screen.getByRole("button", { name: "Older" });
  down = true;
  fireEvent.click(older);
  await screen.findByText(/^The server is not answering.*running\.$/);
  screen.getByText("1 to 20 of 21");
  down = false;
  await waitFor(() => expect(older.getAttribute("aria-disabled")).toBe("false"));
  fireEvent.click(older);
  await screen.findByText("21 to 21 of 21");
});

test("a box says of each thing whether you can do it from here", async () => {
  location.hash = "#box-1";
  const allowed = async (box: Box, second_factor = true) => {
    center = { ...center, second_factor, boxes: [box] };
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

test("a box shows no traffic of 0 while its details are missing, and asks again", async () => {
  location.hash = "#box-1";
  center = { ...center, second_factor: true, boxes: [reporting({ detailed: true })] };
  let release = () => {};
  held = { path: "/api/details", until: new Promise((resolve) => (release = resolve)) };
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
  center = { ...center, second_factor: true, boxes: [reporting()] };
  render(<App />);
  await screen.findByRole("heading", { name: "alice" });
  let release = () => {};
  held = { path: "/api/details", until: new Promise((resolve) => (release = resolve)) };
  center = { ...center, boxes: [{ ...reporting(), seen: NOW - 1 }] };
  await waitFor(() => expect(held).toBeUndefined(), { timeout: 3000 }); // it was asked for
  fireEvent.click(screen.getByRole("button", { name: "Delete history of alice" }));
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.click(dialog.getByRole("button", { name: "Delete history" }));
  await waitFor(() => expect(screen.queryByRole("heading", { name: "alice" })).toBeNull());
  release();
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(screen.queryByRole("heading", { name: "alice" })).toBeNull();
});

test("a list that does not come can be asked for again", async () => {
  location.hash = "#logs";
  logs = [entry(1)];
  let release = () => {};
  vi.mocked(fetch).mockImplementation(async (path, options) => {
    if (path !== "/api/logs") return fakeCenter(String(path), options);
    await new Promise<void>((resolve) => (release = resolve));
    return answer(502, {});
  });
  render(<App />);
  await screen.findByText("Loading");
  release();
  const again = await screen.findByRole("button", { name: "Try again" });
  expect(screen.queryByText("Loading")).toBeNull();
  vi.mocked(fetch).mockImplementation((path, options) => fakeCenter(String(path), options));
  fireEvent.click(again);
  await screen.findByText("From 192.0.2.1.");
  expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
});

test("an answer that the page cannot show does not leave it empty", async () => {
  const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    location.hash = "#logs";
    logs = [entry(1, { severity: "notice" as "info" })];
    render(
      <Boundary>
        <App />
      </Boundary>,
    );
    await screen.findByRole("heading", { name: "This page cannot be shown" });
    screen.getByRole("button", { name: "Load again" });
    screen.getByRole("button", { name: "Go to the overview" });
  } finally {
    quiet.mockRestore();
  }
});

test("log lines of a box that are the same go when they are gone", async () => {
  location.hash = "#box-1";
  center = { ...center, second_factor: true, boxes: [reporting()] };
  const line = { time: NOW - 5, severity: "info" as const, event: "Same", user: null, text: "x" };
  details.logs = [line, line, { ...line, event: "Other" }];
  render(<App />);
  await waitFor(() => expect(screen.getAllByText("Same")).toHaveLength(2));
  details.logs = [{ ...line, event: "Other" }];
  center = { ...center, boxes: [{ ...reporting(), seen: NOW - 1 }] };
  await waitFor(() => expect(screen.queryByText("Same")).toBeNull(), { timeout: 3000 });
});

test("another page has a title of its own, and gets the keyboard", async () => {
  center = { ...center, second_factor: true, boxes: [reporting()] };
  render(<App />);
  await screen.findByText("Your boxes");
  expect(document.title).toBe("Overview, SOCKS4MyBOXES");
  expect(document.activeElement).toBe(document.body);
  location.hash = "#box-1/alice";
  await screen.findByText("Sites visited by alice");
  expect(document.title).toBe("Sites visited by alice, SOCKS4MyBOXES");
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("main")));
  fireEvent.click(screen.getByRole("button", { name: "Log out" }));
  await screen.findByLabelText("Password");
  expect(document.title).toBe("Log in, SOCKS4MyBOXES");
});

test("an output that does not come is not shown as one", async () => {
  location.hash = "#box-1";
  center = { ...center, second_factor: true, boxes: [reporting({ allows_commands: true })] };
  details.commands = [command({ has_output: true })];
  render(<App />);
  const show = await screen.findByRole("button", { name: "Show output" });
  vi.mocked(fetch).mockImplementation(async (path, options) =>
    path === "/api/commands/output" ? answer(502, {}) : fakeCenter(String(path), options),
  );
  fireEvent.click(show);
  const alert = await screen.findByText("The server gave an answer that makes no sense here.");
  expect(alert.closest("pre")).toBeNull();
  screen.getByRole("button", { name: "Show output" });
});

test("there being no more pages does not count as being busy", async () => {
  location.hash = "#logs";
  logs = [entry(1)];
  render(<App />);
  const older = await screen.findByRole("button", { name: "Older" });
  expect(older.getAttribute("aria-disabled")).toBe("true");
  expect(older.getAttribute("aria-busy")).toBe("false");
});

test("the address of a box that is gone says so", async () => {
  location.hash = "#box-99";
  render(<App />);
  await screen.findByText(/^The box of this address is not here any more\./);
  screen.getByText("Your boxes");
});

test("the connections of all boxes are counted while they report, without the sites", async () => {
  location.hash = "#connections";
  const silent = { ...reporting({ open: 5 }), id: 2, name: "office", seen: NOW - 7200 };
  center = { ...center, second_factor: true, boxes: [reporting(), silent, { ...HOME, id: 3 }] };
  render(<App />);
  await screen.findByRole("heading", { name: "12 connections open" });
  const home = within(screen.getByRole("region", { name: "Through home" }));
  const link = await home.findByRole("link", { name: "Visited sites of alice on home" });
  expect(link.getAttribute("href")).toBe("#box-1/alice");
  screen.getByText(/^office has stopped reporting\. This is what it said last, 2 hours ago\.$/);
  expect(screen.getAllByRole("region")).toHaveLength(2); // not one that never reported
  // Looking at visited sites is written down, so this page must not do it by itself.
  expect(posted.every(({ path }) => path === "/api/details")).toBe(true);
});

test("the users of each box are changed on that box", async () => {
  location.hash = "#users";
  const office = { ...reporting({ allows_orders: true }), id: 2, name: "office" };
  center = { ...center, second_factor: true, boxes: [reporting(), office] };
  render(<App />);
  await screen.findByRole("heading", { name: "6 users can log in" });
  const home = within(screen.getByRole("region", { name: "Users of home" }));
  await home.findByRole("heading", { name: "alice" });
  expect(home.queryByRole("button", { name: "Add user" })).toBeNull(); // it does not allow it
  const card = within(screen.getByRole("region", { name: "Users of office" }));
  fireEvent.click(await card.findByRole("button", { name: "Remove user alice" }));
  fireEvent.click(screen.getByRole("button", { name: "Remove user" }));
  await screen.findByText("Removed alice");
  expect(posted.find(({ path }) => path === "/api/orders/give")!.body).toEqual({
    box: 2,
    action: "remove_user",
    user: "alice",
  });
});

test("the pages for all boxes say what is missing", async () => {
  location.hash = "#users";
  center = { ...center, boxes: [] };
  const { unmount } = render(<App />);
  await screen.findByRole("heading", { name: "There are no users yet" });
  screen.getByText(/^You have no boxes yet\./);
  unmount();
  location.hash = "#connections";
  center = { ...center, boxes: [reporting()] };
  render(<App />);
  await screen.findByText(/not stored or shown while your second factor is off/);
  expect(posted).toEqual([]);
});

test("a box is added from the page for that too", async () => {
  location.hash = "#connect";
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Add box" }));
  const dialog = within(screen.getByRole("dialog"));
  type(dialog.getByLabelText("Name"), "office");
  fireEvent.click(dialog.getByRole("button", { name: "Next" }));
  await screen.findByRole("heading", { name: "Connect office" });
});
