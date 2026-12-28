import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { App } from "../App";
import { fake, type } from "./fakeCenter";
import { HOME, NOW, reporting } from "./samples";

test("visited sites are asked for once, and shown as text", async () => {
  location.hash = "#box-1/a%2Fb%20%C3%BC";
  fake.center = { ...fake.center, second_factor: true, boxes: [reporting()] };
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
  await waitFor(() => expect(fake.posted).toHaveLength(4));
  expect(fake.posted.map(({ body }) => body)).toEqual([
    { box: 1, user: "a/b ü", most: 20, before: 0 },
    { box: 1, user: "a/b ü", most: 20, before: 8 },
    { box: 1, user: "a/b ü", most: 20, before: 0 },
    { box: 1, user: "a/b ü", most: 100, before: 0 },
  ]);
});

test("an open connection is ended from the visited sites", async () => {
  location.hash = "#box-1/alice";
  fake.center = {
    ...fake.center,
    second_factor: true,
    boxes: [reporting({ allows_orders: true })],
  };
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Disconnect example.net" }));
  await screen.findByText("Disconnected example.net");
  expect(fake.posted.find(({ path }) => path === "/api/orders/give")!.body).toEqual({
    box: 1,
    action: "disconnect",
    user: "alice",
    connection: 7,
  });
});

test("the connections of all boxes are counted while they report, without the sites", async () => {
  location.hash = "#connections";
  const silent = { ...reporting({ open: 5 }), id: 2, name: "office", seen: NOW - 7200 };
  fake.center = {
    ...fake.center,
    second_factor: true,
    boxes: [reporting(), silent, { ...HOME, id: 3 }],
  };
  render(<App />);
  await screen.findByRole("heading", { name: "12 connections open" });
  const home = within(screen.getByRole("region", { name: "Through home" }));
  const link = await home.findByRole("link", { name: "Visited sites of alice on home" });
  expect(link.getAttribute("href")).toBe("#box-1/alice");
  screen.getByText(/^office has stopped reporting\. This is what it said last, 2 hours ago\.$/);
  expect(screen.getAllByRole("region")).toHaveLength(2); // not one that never reported
  // Looking at visited sites is written down, so this page must not do it by itself.
  expect(fake.posted.every(({ path }) => path === "/api/details")).toBe(true);
});
