// Every page of the dashboard: what is on it, and what it asks the server for. The site map
// page shows this list, so this is the only place to change when a page changes.

export interface SitePage {
  name: string;
  /** Its address after "#", or undefined if it has none of its own. */
  hash?: string;
  about: string;
  holds: string[];
  calls: string[];
}

export const SITE: SitePage[] = [
  {
    name: "Log in",
    about: "The first page, until the browser has logged in, and again after Log out.",
    holds: ["The password of the control center, and a code if there is a second factor"],
    calls: ["POST /api/login"],
  },
  {
    name: "Overview",
    hash: "",
    about: "How your boxes are doing, and which of them need you.",
    holds: [
      "Each box: how it is doing and what that means, with its connections, users, traffic and the system of its machine",
      "What to check on a box that has stopped reporting, and how long a join code still works",
      "What the words box, report, user and connection mean",
      "Without any boxes: how to add the first one, and the ways it can connect",
      "Dialogs to add a box, with the command to run on it, get another join code and remove a box",
    ],
    calls: [
      "GET /api/state",
      "POST /api/boxes/add",
      "POST /api/boxes/code",
      "POST /api/boxes/remove",
    ],
  },
  {
    name: "One box",
    about:
      "Its users, its traffic and what it lets you do. Open a box on the overview to get here.",
    holds: [
      "How the box is doing, and what to check if it has stopped reporting",
      "The system and the architecture of its machine, and how long the machine and the proxy have been running",
      "What the box lets you do from here, and how to change that",
      "A console for commands that the box runs as root, if that is allowed on the box, and the ones that it ran before",
      "Each user, their open connections and their traffic",
      "Dialogs to add a user, change a password and remove a user, if the box allows it",
      "What you changed from here, and what came of it",
      "The latest logs of the box and whom each is about, if it sends them and the second factor is on",
      "The last 30 days",
      "What is stored about the box for how long, and when you last looked at whose visited sites",
      "Dialogs to delete the history of one user or of the whole box",
      "How the box reaches the control center: the way, the address, the key and the certificate",
      "On a phone: the icons of the cards at the bottom, which lead to each, and the menu above the page",
    ],
    calls: [
      "GET /api/state",
      "POST /api/details",
      "POST /api/details/delete",
      "POST /api/orders/give",
      "POST /api/orders/state",
      "POST /api/commands/run",
      "POST /api/commands/stop",
      "POST /api/commands/output",
    ],
  },
  {
    name: "Visited sites",
    about: "What one user of a box connected to. Only while the second factor is on.",
    holds: [
      "What the user has open, with Disconnect if the box allows it",
      "What ended, failed or was refused in the last 30 days, latest first",
    ],
    calls: [
      "GET /api/state",
      "POST /api/details/visits",
      "POST /api/orders/give",
      "POST /api/orders/state",
    ],
  },
  {
    name: "Connections",
    hash: "connections",
    about: "Who is connected through which box. To where is on the page of each user.",
    holds: [
      "Each box: how many connections were open when it last reported",
      "Each user who is connected, with a link to their visited sites",
    ],
    calls: ["GET /api/state", "POST /api/details"],
  },
  {
    name: "Users",
    hash: "users",
    about: "The users of all boxes, one box after the other.",
    holds: [
      "Each user, their open connections and their traffic",
      "Dialogs to add a user, change a password and remove a user, if the box allows it",
      "A dialog to delete the history of one user",
    ],
    calls: [
      "GET /api/state",
      "POST /api/details",
      "POST /api/details/delete",
      "POST /api/orders/give",
      "POST /api/orders/state",
    ],
  },
  {
    name: "Connect a box",
    hash: "connect",
    about: "How another box gets here.",
    holds: [
      "The three steps, and the ways a box can connect",
      "Dialogs to add a box, with the command to run on it",
    ],
    calls: ["GET /api/state", "POST /api/boxes/add"],
  },
  {
    name: "Logs",
    hash: "logs",
    about: "What you and your boxes did, and what went wrong. Without user names and sites.",
    holds: [
      "Each event: how serious it is, when it happened and what happened, latest first",
      "Expand, for a text that does not fit on its line",
    ],
    calls: ["GET /api/state", "POST /api/logs"],
  },
  {
    name: "Settings",
    hash: "settings",
    about: "What the control center itself can be set to.",
    holds: [
      "The password of the control center",
      "The second factor: whether logging in also takes a code from your phone",
      "What is stored about your boxes for how long, and a dialog to delete all of it",
    ],
    calls: [
      "POST /api/password",
      "POST /api/second-factor/new",
      "POST /api/second-factor/on",
      "POST /api/second-factor/off",
      "POST /api/details/delete",
    ],
  },
  {
    name: "Site map",
    hash: "sitemap",
    about: "This page.",
    holds: ["Every page, what is on it, and what it asks the server for"],
    calls: [],
  },
];
