import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { App } from "../App";
import { fake, type } from "./fakeCenter";
import { NOW, reporting } from "./samples";

test("a box shows its users, and deletes the history of one", async () => {
  fake.center = { ...fake.center, second_factor: true, boxes: [reporting()] };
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
  expect(fake.posted.filter(({ path }) => path === "/api/details/delete")).toEqual([
    { path: "/api/details/delete", body: { box: 1, user: "alice" } },
  ]);
});

test("a box that allows it gets its users changed from here", async () => {
  location.hash = "#box-1";
  fake.center = {
    ...fake.center,
    second_factor: true,
    boxes: [reporting({ allows_orders: true })],
  };
  render(<App />);
  // Only its own users, and not everybody in the records.
  await screen.findByRole("button", { name: "Remove user alice" });
  expect(screen.queryByRole("button", { name: "Remove user a/b ü" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Change password of alice" }));
  const dialog = within(screen.getByRole("dialog"));
  type(dialog.getByLabelText("Password"), "correct horse");
  fake.refusal = "There is no user “alice”.";
  fireEvent.click(dialog.getByRole("button", { name: "Change password" }));
  await dialog.findByText(fake.refusal);
  fake.refusal = "";
  fireEvent.click(dialog.getByRole("button", { name: "Change password" }));
  await screen.findByText("Changed the password of alice");
  await screen.findByText("You changed the password of alice.");
  screen.getByText("Done. The box has confirmed it.");
  expect(fake.posted.filter(({ path }) => path === "/api/orders/give").at(-1)!.body).toEqual({
    box: 1,
    action: "change_password",
    user: "alice",
    password: "correct horse",
  });
});

test("adding a user sends the password that was generated", async () => {
  location.hash = "#box-1";
  fake.center = {
    ...fake.center,
    second_factor: true,
    boxes: [reporting({ allows_orders: true })],
  };
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Add user" }));
  const dialog = within(screen.getByRole("dialog"));
  type(dialog.getByLabelText("Username"), "tablet");
  fireEvent.click(dialog.getByRole("button", { name: "Generate password" }));
  const { value } = dialog.getByLabelText<HTMLInputElement>("Password");
  expect(value).toMatch(/^[A-Za-z0-9]{20}$/);
  fireEvent.click(dialog.getByRole("button", { name: "Add user" }));
  await screen.findByText("Added tablet");
  expect(fake.posted.find(({ path }) => path === "/api/orders/give")!.body).toEqual({
    box: 1,
    action: "add_user",
    user: "tablet",
    password: value,
  });
});

test("removing a user asks first, and warns before the last one goes", async () => {
  location.hash = "#box-1";
  const box = (users: number) => reporting({ allows_orders: true, users });
  fake.center = { ...fake.center, second_factor: true, boxes: [box(2)] };
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Remove user alice" }));
  expect(screen.queryByText(/This is the last user/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(fake.posted.some(({ path }) => path === "/api/orders/give")).toBe(false);

  fake.center = { ...fake.center, boxes: [box(1)] };
  fireEvent.click(screen.getByRole("button", { name: "Remove user alice" }));
  await screen.findByText(/This is the last user/, {}, { timeout: 3000 });
  fireEvent.click(screen.getByRole("button", { name: "Remove user" }));
  await screen.findByText("Removed alice");
});

test("each change from here says what came of it", async () => {
  location.hash = "#box-1";
  fake.center = {
    ...fake.center,
    second_factor: true,
    boxes: [reporting({ allows_orders: true })],
  };
  const order = { time: NOW, action: "add_user" as const, user: "tv", error: "" };
  fake.details.orders = [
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

test("nothing can be changed on a box that does not allow it", async () => {
  location.hash = "#box-1";
  fake.center = { ...fake.center, second_factor: true, boxes: [reporting()] };
  render(<App />);
  await screen.findByRole("button", { name: "Delete history of alice" });
  screen.getByText(/go to Settings and choose “Make changes”/);
  for (const name of [/^Add user/, /^Change password/, /^Remove user/])
    expect(screen.queryByRole("button", { name })).toBeNull();
});

test("the users of each box are changed on that box", async () => {
  location.hash = "#users";
  const office = { ...reporting({ allows_orders: true }), id: 2, name: "office" };
  fake.center = { ...fake.center, second_factor: true, boxes: [reporting(), office] };
  render(<App />);
  await screen.findByRole("heading", { name: "6 users can log in" });
  const home = within(screen.getByRole("region", { name: "Users of home" }));
  await home.findByRole("heading", { name: "alice" });
  expect(home.queryByRole("button", { name: "Add user" })).toBeNull(); // it does not allow it
  const card = within(screen.getByRole("region", { name: "Users of office" }));
  fireEvent.click(await card.findByRole("button", { name: "Remove user alice" }));
  fireEvent.click(screen.getByRole("button", { name: "Remove user" }));
  await screen.findByText("Removed alice");
  expect(fake.posted.find(({ path }) => path === "/api/orders/give")!.body).toEqual({
    box: 2,
    action: "remove_user",
    user: "alice",
  });
});
