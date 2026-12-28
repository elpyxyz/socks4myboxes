import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, test } from "vitest";
import { App } from "../App";
import { fake, type } from "./fakeCenter";

async function tryPassword(password: string) {
  type(await screen.findByLabelText("Password"), password);
  fireEvent.click(screen.getByRole("button", { name: "Log in" }));
}

test("the right password logs in, and Log out leaves", async () => {
  fake.loggedIn = false;
  render(<App />);
  await tryPassword("right");
  await screen.findByText("Your boxes");
  fireEvent.click(screen.getByRole("button", { name: "Log out" }));
  await screen.findByLabelText("Password");
  expect(fake.posted.map(({ path }) => path)).toEqual(["/api/login", "/api/logout"]);
});

test("a wrong password shows what the server says", async () => {
  fake.loggedIn = false;
  render(<App />);
  await tryPassword("wrong");
  await screen.findByText("That password is not right.");
  expect(screen.queryByText("Your boxes")).toBeNull();
});

test("logging out works when the login has ended by itself", async () => {
  render(<App />);
  const button = await screen.findByRole("button", { name: "Log out" });
  fake.loggedIn = false;
  fireEvent.click(button);
  await screen.findByLabelText("Password");
});

test("the login asks for a code once the password is right", async () => {
  fake.loggedIn = false;
  fake.center.second_factor = true;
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
  expect(fake.posted.at(-1)!.body).toEqual({ password: "right", code: "123456" });
});
