import type { CardPlace } from "../../components/page/CardTabs";

/** The cards on the page of a box: how a tab leads to each, and the icon that both have. */
export const CARDS = {
  permissions: { id: "card-permissions", icon: "settings", tab: "What you can do" },
  commands: { id: "card-commands", icon: "command", tab: "Commands" },
  users: { id: "card-users", icon: "users", tab: "Users" },
  orders: { id: "card-orders", icon: "activity", tab: "What you changed" },
  logs: { id: "card-logs", icon: "logs", tab: "Latest logs" },
  days: { id: "card-days", icon: "days", tab: "The last 30 days" },
  stored: { id: "card-stored", icon: "stored", tab: "What is stored" },
  connection: { id: "card-connection", icon: "lock", tab: "How it connects" },
} satisfies Record<string, CardPlace>;
