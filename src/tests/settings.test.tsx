import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { App } from "../App";
import { fake, type } from "./fakeCenter";

test("the password changes only if the new one was typed the same twice", async () => {
  location.hash = "#settings";
  render(<App />);
  const own = within(await screen.findByRole("region", { name: "Password" }));
  type(own.getByLabelText("Current password"), "right");
  type(own.getByLabelText("New password"), "long enough 1");
  type(own.getByLabelText("New password again"), "long enough 2");
  fireEvent.click(own.getByRole("button", { name: "Change password" }));
  await own.findByText("The two new passwords are not the same.");
  expect(fake.posted).toEqual([]);
  type(own.getByLabelText("New password again"), "long enough 1");
  fireEvent.click(own.getByRole("button", { name: "Change password" }));
  await screen.findByText("Changed the password");
  expect(fake.posted).toEqual([
    { path: "/api/password", body: { current: "right", new: "long enough 1" } },
  ]);
  expect(own.getByLabelText<HTMLInputElement>("New password").value).toBe("");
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
  expect(fake.posted.map(({ path, body }) => [path, body])).toEqual([
    ["/api/second-factor/new", { password: "a password" }],
    ["/api/second-factor/on", { code: "123456" }],
    ["/api/second-factor/off", { code: "654321" }],
  ]);
});

test("the history of all boxes are deleted in the settings", async () => {
  location.hash = "#settings";
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Delete all history of all boxes" }));
  fireEvent.click(screen.getByRole("button", { name: "Delete history" }));
  await screen.findByText("Deleted the history of all boxes");
  expect(fake.posted).toEqual([{ path: "/api/details/delete", body: {} }]);
});
