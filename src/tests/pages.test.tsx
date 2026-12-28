import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { App } from "../App";
import { Boundary } from "../components/page/Boundary";
import { fake } from "./fakeCenter";
import { entry, reporting } from "./samples";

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

test("the menu is on every page, and marks where you are", async () => {
  fake.center = { ...fake.center, second_factor: true, boxes: [reporting()] };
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

test("another page has a title of its own, and gets the keyboard", async () => {
  fake.center = { ...fake.center, second_factor: true, boxes: [reporting()] };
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

test("the pages for all boxes say what is missing", async () => {
  location.hash = "#users";
  fake.center = { ...fake.center, boxes: [] };
  const { unmount } = render(<App />);
  await screen.findByRole("heading", { name: "There are no users yet" });
  screen.getByText(/^You have no boxes yet\./);
  unmount();
  location.hash = "#connections";
  fake.center = { ...fake.center, boxes: [reporting()] };
  render(<App />);
  await screen.findByText(/not stored or shown while your second factor is off/);
  expect(fake.posted).toEqual([]);
});

test("an answer that the page cannot show does not leave it empty", async () => {
  const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    location.hash = "#logs";
    fake.logs = [entry(1, { severity: "notice" as "info" })];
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

test("it says so while the control center is down, and notices when it is back", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    fake.loggedIn = false;
    fake.down = true;
    render(<App />);
    await screen.findByText("Not answering");
    expect(screen.getByRole("alert").textContent).toMatch(/not answering/);
    fake.down = false;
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
    fake.down = true;
    await vi.advanceTimersByTimeAsync(1000);
    await screen.findByText("Not answering");
    expect(screen.getByRole("alert").textContent).toMatch(/Below is what it said last/);
    screen.getByText("home");
  } finally {
    vi.useRealTimers();
  }
});
