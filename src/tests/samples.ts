// What the control center knows in the tests. All names and addresses are made up.

import type { Box, Command, LogEntry } from "../types";

export const NOW = Date.UTC(2026, 11, 25, 12) / 1000;
export const HOME: Box = {
  id: 1,
  name: "home",
  way: "wireguard",
  code_expires: NOW + 700,
  joined: false,
  seen: null,
  report: null,
};
export const REPORT = {
  version: "0.1.0",
  started: NOW - 9000,
  open: 12,
  opened: 340,
  sent: 1e6,
  received: 73e6,
  users: 3,
  needs_login: true,
  local: false,
};
export const TUNNEL = {
  address: "10.77.0.16",
  center_address: "10.77.0.1",
  center_key: "KEY=",
  center_endpoint: "control.example.com:51820",
};
export const SSH = { server: "control.example.com", port: 2222, host_key: "ssh-ed25519 HOSTKEY" };
export const OPEN = {
  id: 7,
  client: "192.0.2.7:5000",
  user: "alice",
  host: "example.net",
  port: 443,
  udp: false,
  started: NOW - 90,
  sent: 1000,
  received: 2000,
};
export const visit = (number: number, changed = {}) => ({
  number,
  kind: "closed",
  target: `site${number}.example:443`,
  client: "192.0.2.7:4000",
  detail: "",
  sent: 1,
  received: 1,
  seconds: 5,
  time: NOW - 100,
  ...changed,
});
export const entry = (number: number, changed = {}): LogEntry => ({
  number,
  time: NOW - 100,
  severity: "info",
  event: "Logged in",
  text: `From 192.0.2.${number}.`,
  count: 1,
  ...changed,
});
export const command = (changed = {}): Command => ({
  id: 5,
  time: NOW - 5,
  command: "id",
  state: "done",
  error: "",
  exit: null,
  has_output: false,
  ...changed,
});
export const reporting = (more = {}): Box => ({
  ...HOME,
  joined: true,
  seen: NOW - 20,
  report: { ...REPORT, detailed: true, ...more },
});
