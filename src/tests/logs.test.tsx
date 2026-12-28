import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { App } from "../App";
import { answer, cells, fake, fakeCenter } from "./fakeCenter";
import { NOW, entry } from "./samples";

test("the logs are a table, newest first, that follows what happens", async () => {
  fake.logs = [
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
  fake.logs = [entry(4), ...fake.logs];
  fake.center = { ...fake.center, log_changes: 1 };
  await screen.findByText("From 192.0.2.4.", {}, { timeout: 3000 });
  fake.logs = [entry(4, { count: 2 }), ...fake.logs.slice(1)];
  fake.center = { ...fake.center, log_changes: 2 };
  await screen.findByText("From 192.0.2.4. 2 times within 10 minutes.", {}, { timeout: 3000 });
});

test("a text that does not fit on its line can be expanded", async () => {
  const width = vi.spyOn(Element.prototype, "scrollWidth", "get").mockReturnValue(900);
  try {
    location.hash = "#logs";
    fake.logs = [entry(1)];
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
  fake.logs = Array.from({ length: 21 }, (_, index) => entry(21 - index));
  render(<App />);
  await screen.findByText("1 to 20 of 21");
  fireEvent.click(screen.getByRole("button", { name: "Older" }));
  await screen.findByText("21 to 21 of 21");
  const asked = fake.posted.length;
  const polled = vi.mocked(fetch).mock.calls.length;
  fake.center = { ...fake.center, log_changes: 1 };
  await waitFor(() => expect(vi.mocked(fetch).mock.calls.length).toBeGreaterThan(polled + 1), {
    timeout: 4000,
  });
  expect(fake.posted).toHaveLength(asked);
  screen.getByText("21 to 21 of 21");
});

test("without any logs it says so", async () => {
  location.hash = "#logs";
  render(<App />);
  await screen.findByText(/^Nothing has happened yet\./);
});

test("a page that does not come leaves the one before, and can be asked for again", async () => {
  location.hash = "#logs";
  fake.logs = Array.from({ length: 21 }, (_, index) => entry(21 - index));
  render(<App />);
  await screen.findByText("1 to 20 of 21");
  const older = screen.getByRole("button", { name: "Older" });
  fake.down = true;
  fireEvent.click(older);
  await screen.findByText(/^The server is not answering.*running\.$/);
  screen.getByText("1 to 20 of 21");
  fake.down = false;
  await waitFor(() => expect(older.getAttribute("aria-disabled")).toBe("false"));
  fireEvent.click(older);
  await screen.findByText("21 to 21 of 21");
});

test("a list that does not come can be asked for again", async () => {
  location.hash = "#logs";
  fake.logs = [entry(1)];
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

test("there being no more pages does not count as being busy", async () => {
  location.hash = "#logs";
  fake.logs = [entry(1)];
  render(<App />);
  const older = await screen.findByRole("button", { name: "Older" });
  expect(older.getAttribute("aria-disabled")).toBe("true");
  expect(older.getAttribute("aria-busy")).toBe("false");
});
