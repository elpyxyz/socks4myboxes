// Every page of the dashboard: what is on it, and what it asks the proxy for. The site map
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
    about: "What the proxy lets programs do, and where it listens.",
    holds: [
      "Access and limits, which apply as soon as you save",
      "Addresses, ports and memory, which need a restart",
      "Export of the database, the activity and the traffic",
      "The web UI password",
    ],
    calls: [
      "GET /api/settings",
      "POST /api/settings/save",
      "POST /api/restart",
      "POST /api/restart/cancel",
      "GET /api/export/…",
      "POST /api/password",
    ],
  },
  {
    name: "Site map",
    hash: "sitemap",
    about: "This page.",
    holds: ["Every page, what is on it, and what it asks the proxy for"],
    calls: [],
  },
];
