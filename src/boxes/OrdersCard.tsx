import type { Order } from "../api";
import { Card } from "../components/Card";
import { Line } from "../components/Line";
import { clock } from "../format";
import { nameOf } from "../places";

/** What you had a box change, and what came of it. The box has the same in its log. */
export function OrdersCard({ orders, now }: { orders: Order[]; now: number }) {
  return (
    <Card title="Changes made from here" icon="activity">
      <ul className="divide-y divide-border border-t border-border">
        {orders.map((order) => {
          const [color, more] = outcome(order);
          return (
            <Line
              key={order.id}
              color={color}
              what={inWords(order)}
              more={more}
              when={clock(order.time, now)}
            />
          );
        })}
      </ul>
    </Card>
  );
}

function inWords({ action, user }: Order): string {
  const whom = user === null ? "a user deleted since" : user;
  switch (action) {
    case "add_user":
      return `Add ${whom}`;
    case "change_password":
      return `Change the password of ${whom}`;
    case "remove_user":
      return `Remove ${whom}`;
    case "disconnect":
      return `End a connection: ${nameOf(whom)}`;
  }
}

function outcome({ state, error }: Order): [string, string] {
  switch (state) {
    case "done":
      return ["", "Done"];
    case "waiting":
      return ["", "Waiting for the box"];
    case "failed":
      return ["text-warn", `Not done: ${error}`];
    case "missed":
      return ["text-warn", "Not done: the box did not ask for it in time"];
    case "unknown":
      return ["text-warn", "Not known: the box took it, but did not say what came of it"];
  }
}
