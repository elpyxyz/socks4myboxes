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

/** The dashboard of the proxy on this machine. */
export const SITE: SitePage[] = [
  {
    name: "Log in",
    about: "The first page, until the browser has logged in, and again after Log out.",
    holds: ["The web UI password"],
    calls: ["POST /api/login"],
  },
  {
    name: "Overview",
    hash: "",
    about: "What your boxes are doing. There is one so far: the proxy on this machine.",
    holds: [
      "Your boxes, with Manage, which opens the web UI",
      "Traffic, received and sent",
      "The last 30 days",
      "Recent activity",
    ],
    calls: ["GET /api/state", "GET /api/settings"],
  },
  {
    name: "Connections",
    hash: "connections",
    about: "Who is connected to what now.",
    holds: [
      "Open connections, grouped by user and sortable",
      "Details of each connection, with Disconnect",
    ],
    calls: ["GET /api/state", "POST /api/connections/close"],
  },
  {
    name: "Users",
    hash: "users",
    about: "Who may use the proxy.",
    holds: [
      "Each user, their open connections and their traffic",
      "Dialogs to add a user, change a password and remove a user",
    ],
    calls: ["GET /api/state", "POST /api/users/save", "POST /api/users/remove"],
  },
  {
    name: "Settings",
    hash: "settings",
    about: "What this dashboard itself can be set to. The proxy’s settings are in its web UI.",
    holds: ["The password, which is also the one of the web UI"],
    calls: ["POST /api/password"],
  },
  {
    name: "Site map",
    hash: "sitemap",
    about: "This page.",
    holds: ["Every page, what is on it, and what it asks the proxy for"],
    calls: [],
  },
];

/** The control center. */
export const CENTER_SITE: SitePage[] = [
  {
    name: "Log in",
    about: "The first page, until the browser has logged in, and again after Log out.",
    holds: ["The password of the control center, and a code if there is a second factor"],
    calls: ["POST /api/login"],
  },
  {
    name: "Overview",
    hash: "",
    about: "Your boxes, and how each one connects.",
    holds: [
      "Each box: whether it reports, how long it has been running, its connections, users and traffic",
      "How long a join code can still be used",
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
    about: "Its connection, its users and its traffic. Click a box on the overview to get here.",
    holds: [
      "How the box is doing",
      "How it reaches the control center: the way, the address, the key and the certificate",
      "Each user, their open connections and their traffic",
      "The last 30 days",
      "When you looked last at whose visited sites",
      "Dialogs to add a user, change a password and remove a user, if the box allows it",
      "What you changed from here, and what came of it",
      "Dialogs to delete the details of one user or of the whole box",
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
    name: "Settings",
    hash: "settings",
    about: "What the control center itself can be set to.",
    holds: [
      "The password of the control center",
      "The second factor: whether logging in also takes a code from your phone",
      "A dialog to delete the stored details of all boxes",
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
