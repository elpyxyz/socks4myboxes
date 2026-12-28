import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { App } from "../App";
import { answer, fake, fakeCenter, type } from "./fakeCenter";
import { NOW, command, reporting } from "./samples";

test("a box runs a command after a code, and shows what it printed", async () => {
  location.hash = "#box-1";
  fake.center = {
    ...fake.center,
    second_factor: true,
    boxes: [reporting({ allows_commands: true })],
  };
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
  expect(fake.posted.filter(({ path }) => path === "/api/commands/run").at(-1)!.body).toEqual({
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
  fake.center = {
    ...fake.center,
    second_factor: true,
    boxes: [reporting({ allows_commands: true })],
  };
  fake.details.unlocked_until = NOW + 900;
  fake.details.commands = [command({ state: "running" })];
  fake.refusal = "The machine could not stop the command.";
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Stop command" }));
  await screen.findByText("The machine could not stop the command.");
  screen.getByRole("button", { name: "Stop command" });
});

test("the console runs a command on Enter, and is the second card", async () => {
  location.hash = "#box-1";
  fake.center = {
    ...fake.center,
    second_factor: true,
    boxes: [reporting({ allows_commands: true })],
  };
  fake.details.unlocked_until = NOW + 900;
  fake.details.commands = [command({ id: 2, command: "before", has_output: true })];
  render(<App />);
  const field = await screen.findByLabelText("Command");
  const cards = screen.getAllByRole("region").map((card) => card.getAttribute("aria-label"));
  expect(cards.slice(0, 3)).toEqual(["What you can do from here", "Commands", "Users"]);
  // It starts empty, and nothing asks for the output of what ran before.
  const terminal = within(screen.getByRole("group", { name: "Console" }));
  expect(terminal.queryByText("before")).toBeNull();
  within(screen.getByRole("list", { name: "History of commands" })).getByText("before");
  expect(fake.posted.some(({ path }) => path === "/api/commands/output")).toBe(false);
  const runs = () => fake.posted.filter(({ path }) => path === "/api/commands/run");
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

test("commands say how they ended", async () => {
  location.hash = "#box-1";
  fake.center = {
    ...fake.center,
    second_factor: true,
    boxes: [reporting({ allows_commands: true })],
  };
  fake.details.commands = [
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
  fake.center = {
    ...fake.center,
    second_factor: true,
    boxes: [reporting({ allows_orders: true })],
  };
  const { unmount } = render(<App />);
  await screen.findByText("sudo ./deploy/machine-control.sh on box-1 abcdef");
  expect(screen.queryByRole("button", { name: "Run command" })).toBeNull();
  unmount();
  fake.center = { ...fake.center, boxes: [{ ...box, way: "https" }] };
  const second = render(<App />);
  await screen.findByText(/commands go through WireGuard only/);
  expect(screen.queryByRole("button", { name: "Run command" })).toBeNull();
  second.unmount();
  fake.center = { ...fake.center, second_factor: false, boxes: [box] };
  render(<App />);
  await screen.findByRole("region", { name: "What is stored about home" });
  screen.getByText(/it also takes a second factor/);
  expect(screen.queryByRole("region", { name: "Commands" })).toBeNull();
});

test("an output that does not come is not shown as one", async () => {
  location.hash = "#box-1";
  fake.center = {
    ...fake.center,
    second_factor: true,
    boxes: [reporting({ allows_commands: true })],
  };
  fake.details.commands = [command({ has_output: true })];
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
