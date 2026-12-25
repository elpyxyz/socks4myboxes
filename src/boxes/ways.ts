import type { Way } from "../api";

/** The port where the control center waits for boxes. See compose.center.yaml. */
export const PORT = 7443;
/** For ssh on the box. The first address is the box's own, as programs in Docker see it. */
export const FORWARD = `-L 172.17.0.1:${PORT}:127.0.0.1:${PORT}`;

interface Words {
  title: string;
  about: string;
  /** After "connected". */
  over: string;
  /** What is inside is the same for all of them. */
  through: string;
}

/** How a box can connect, in the order that "Add box" shows. */
export const WAYS: Record<Way, Words> = {
  https: {
    title: "HTTPS",
    about: "Nothing more to set up on the box.",
    over: "over HTTPS",
    through: "HTTPS",
  },
  wireguard: {
    title: "WireGuard",
    about: "HTTPS inside a private network.",
    over: "over WireGuard",
    through: "WireGuard, with HTTPS inside",
  },
  ssh: {
    title: "SSH",
    about: "If WireGuard is not possible.",
    over: "over SSH",
    through: "An SSH login, with HTTPS inside",
  },
  tunnel: {
    title: "My own SSH tunnel",
    about: "One you already keep running.",
    over: "over your SSH tunnel",
    through: "Your own SSH tunnel, with HTTPS inside",
  },
};
