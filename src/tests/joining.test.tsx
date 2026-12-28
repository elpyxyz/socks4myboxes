import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { App } from "../App";
import { fake, type } from "./fakeCenter";

async function openAdd() {
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Add box" }));
  return within(screen.getByRole("dialog"));
}

test("adding a box shows once what to run on it, and when it has joined", async () => {
  const dialog = await openAdd();
  type(dialog.getByLabelText("Name"), "office");
  fireEvent.click(dialog.getByRole("button", { name: "Next" }));
  await screen.findByRole("heading", { name: "Connect office" });
  expect(document.querySelector("pre")!.textContent).toBe(
    "CONTROL_CENTER_HOST=control.example.com CONTROL_CENTER_PORT=7443 \\\n" +
      "CONTROL_CENTER_JOIN_CODE=s4mb1-AAAA \\\n./deploy/install.sh\n",
  );
  expect(fake.posted).toEqual([
    { path: "/api/boxes/add", body: { name: "office", way: "https", key: "" } },
  ]);
  screen.getByText(/^Waiting for office/);
  fake.center.boxes = fake.center.boxes.map((box) => ({ ...box, code_expires: 0 }));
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
  expect(fake.posted[0]!.body).toEqual({ name: "office", way: "wireguard", key: "a key" });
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
  expect(fake.posted).toEqual([{ path: "/api/boxes/code", body: { id: 1 } }]);
});

test("removing asks first", async () => {
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Remove home" }));
  expect(fake.posted).toEqual([]);
  fireEvent.click(screen.getByRole("button", { name: "Remove box" }));
  await screen.findByText("Removed home");
  await screen.findByRole("heading", { name: "Add your first box" });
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
