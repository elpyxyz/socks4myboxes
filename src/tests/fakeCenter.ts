// Stands in for center/api.py. Importing this puts it in place of the server in all tests of a
// file, and starts it afresh for each.

import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, vi } from "vitest";
import type { Box, Center, Details, LogEntry } from "../types";
import { command, HOME, NOW, OPEN, SSH, TUNNEL, visit } from "./samples";

interface Fake {
  center: Center;
  details: Details;
  logs: LogEntry[];
  loggedIn: boolean;
  /** Whether the control center is not running. */
  down: boolean;
  /** Answers to these paths wait for this. */
  held: { path: string; until: Promise<void> } | undefined;
  /** Why the box refuses an order, or "". */
  refusal: string;
  /** What the page sent. */
  posted: { path: string; body: unknown }[];
}
/** What it knows and does. A test changes what it needs. */
export const fake = {} as Fake;

/** The second factor is on, and these are the boxes. */
export function haveBoxes(...boxes: Box[]) {
  fake.center = { ...fake.center, second_factor: true, boxes };
}

export const answer = (status: number, body: object) =>
  new Response(JSON.stringify(body), { status });

export async function fakeCenter(path: string, options: RequestInit = {}) {
  if (fake.down) return new Response("", { status: 502 }); // as Caddy does
  if (path === "/api/state")
    return fake.loggedIn ? answer(200, fake.center) : answer(401, { error: "Log in first." });
  const body = JSON.parse(String(options.body));
  // The server refuses other types, as other sites could send those.
  expect(new Headers(options.headers).get("content-type")).toBe("application/json");
  fake.posted.push({ path, body });
  if (fake.held?.path === path) {
    const late = answer(200, fake.details); // as it was when asked
    const { until } = fake.held;
    fake.held = undefined;
    await until;
    return late;
  }
  switch (path) {
    case "/api/boxes/add":
      if (fake.center.boxes.some(({ name }) => name === body.name))
        return answer(409, { error: `There is already a box “${body.name}”.` });
      fake.center = {
        ...fake.center,
        boxes: [...fake.center.boxes, { ...HOME, id: 2, name: body.name, way: body.way }],
      };
      return answer(200, {
        code: "s4mb1-AAAA",
        host: "control.example.com",
        tunnel: body.way === "wireguard" ? TUNNEL : undefined,
        ssh: body.way === "ssh" ? SSH : undefined,
      });
    case "/api/login":
      if (body.password !== "right") return answer(403, { error: "That password is not right." });
      if (fake.center.second_factor && !body.code) return answer(200, { needs_code: true });
      if (fake.center.second_factor && body.code !== "123456")
        return answer(403, { error: "That code is not right." });
      fake.loggedIn = true;
      return answer(200, {});
    case "/api/logout":
      if (!fake.loggedIn) return answer(401, { error: "Log in first." });
      fake.loggedIn = false;
      return answer(200, {});
    case "/api/password":
      return answer(200, {});
    case "/api/second-factor/new":
      return answer(200, { secret: "ABCDEFGHIJ", qr: ["10", "01"] });
    case "/api/second-factor/on":
    case "/api/second-factor/off":
      fake.center = { ...fake.center, second_factor: path.endsWith("on") };
      return answer(200, {});
    case "/api/details":
      return answer(200, fake.details);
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
      const left = fake.logs.filter(({ number }) => !body.before || number < body.before);
      const entries = left.slice(0, body.most);
      return answer(200, { entries, more: left.length > body.most, total: fake.logs.length });
    }
    case "/api/details/delete":
      fake.details = {
        ...fake.details,
        users: fake.details.users.filter(({ name }) => name !== body.user),
      };
      return answer(200, {});
    case "/api/orders/give":
      fake.details = {
        ...fake.details,
        orders: [
          {
            ...body,
            id: 5,
            time: NOW,
            state: fake.refusal ? "failed" : "done",
            error: fake.refusal,
          },
        ],
      };
      return answer(200, { id: 5 });
    case "/api/orders/state":
      return answer(
        200,
        fake.refusal ? { state: "failed", error: fake.refusal } : { state: "done" },
      );
    case "/api/commands/run":
      if (body.code !== "123456" && !fake.details.unlocked_until)
        return answer(403, { error: "That code is not right." });
      fake.details = {
        ...fake.details,
        unlocked_until: NOW + 900,
        commands: [command({ id: 5, command: body.command, state: "running" })],
      };
      return answer(200, { id: 5 });
    case "/api/commands/stop":
      if (fake.refusal) return answer(200, { id: 6 }); // which says so once the box has answered
      fake.details = {
        ...fake.details,
        commands: [command({ state: "failed", error: "Stopped.", has_output: true })],
      };
      return answer(200, { id: 6 });
    case "/api/commands/output":
      return answer(200, { output: "<b>root</b>\n", cut: true });
    case "/api/boxes/code":
      return answer(200, { code: "s4mb1-CCCC", host: "10.77.0.1" });
    case "/api/boxes/remove":
      fake.center = { ...fake.center, boxes: fake.center.boxes.filter(({ id }) => id !== body.id) };
      return answer(200, {});
    default:
      return answer(404, { error: "No such endpoint." });
  }
}

beforeEach(() => {
  location.hash = "";
  fake.posted = [];
  fake.loggedIn = true;
  fake.down = false;
  fake.held = undefined;
  fake.refusal = "";
  fake.details = {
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
  fake.center = {
    now: NOW,
    started: NOW - 9000,
    second_factor: false,
    log_changes: 0,
    boxes: [HOME],
  };
  fake.logs = [];
  vi.stubGlobal("fetch", vi.fn(fakeCenter));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

export const type = (field: HTMLElement, value: string) =>
  fireEvent.change(field, { target: { value } });

/** The texts in a table, by row, without the button in the last column. */
export const cells = () =>
  screen
    .getAllByRole("row")
    .map((row) => [...row.children].slice(0, -1).map((cell) => cell.textContent));
