import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "./App";

// Stands in for the proxy: one password, and a login that is on or off.
let loggedIn: boolean;
let down: boolean;
let posted: { path: string; type: string | null }[];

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
    case "/api/settings":
      return loggedIn ? answer(200, {}) : answer(401, { error: "Log in first." });
    default:
      return answer(404, { error: "No such endpoint." });
  }
}

beforeEach(() => {
  loggedIn = false;
  down = false;
  posted = [];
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
  await screen.findByText("You are logged in");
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
  expect(screen.queryByText("You are logged in")).toBeNull();
});

test("someone who is logged in already does not see the login page", async () => {
  loggedIn = true;
  render(<App />);
  await screen.findByText("You are logged in");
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
