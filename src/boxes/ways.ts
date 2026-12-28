import type { Way } from "../types";

/** The port where the control center waits for boxes. See compose.yaml. */
export const PORT = 7443;
/** For ssh on the box. The first address is the box's own, as programs in Docker see it. */
export const FORWARD = `-L 172.17.0.1:${PORT}:127.0.0.1:${PORT}`;

interface Words {
  title: string;
  /** A few words, next to the others in "Add box". */
  about: string;
  /** The same for somebody who sees these for the first time. */
  meaning: string;
  /** After "reported" or "joined". */
  over: string;
  /** After "Through". What is inside is the same for all of them. */
  through: string;
}

/** How a box can connect, in the order that "Add box" shows. */
export const WAYS: Record<Way, Words> = {
  https: {
    title: "HTTPS",
    about: "The simplest. Nothing more to set up on the box.",
    meaning: `The simplest. The box calls port ${PORT} of this server over the internet, with nothing more to set up on the box.`,
    over: "over HTTPS",
    through: "HTTPS, straight to this server",
  },
  wireguard: {
    title: "WireGuard",
    about: "A private network between the two machines.",
    meaning:
      "A private network between the two machines from the start. You first copy a public key from the box.",
    over: "over WireGuard, a private and encrypted network",
    through: "WireGuard, a private and encrypted network, with HTTPS inside",
  },
  ssh: {
    title: "SSH",
    about: "For a box that cannot use WireGuard.",
    meaning:
      "For a box that cannot use WireGuard, for example because its network blocks it. You first copy a public key from the box.",
    over: "over SSH",
    through: "an SSH login on this server, with HTTPS inside",
  },
  tunnel: {
    title: "My own SSH tunnel",
    about: "One that you already keep running.",
    meaning:
      "If you already keep a tunnel running from the box to this server. You add one option to it.",
    over: "over your SSH tunnel",
    through: "your own SSH tunnel, with HTTPS inside",
  },
};
