import type { Order } from "../api";
import { Card } from "../components/Card";
import { Line } from "../components/Line";
import { clock } from "../format";
import { nameOf } from "../places";
import { CARDS } from "./cards";

/** What you had a box change, and what came of it. The box has the same in its log. */
export function OrdersCard({ orders, now }: { orders: Order[]; now: number }) {
  return (
    <Card
      title="What you changed from here"
      {...CARDS.orders}
      about="The box picks up each change within seconds and says what came of it. Changes that it does not pick up in 30 seconds are dropped."
    >
      <ul className="divide-y divide-border border-t border-border">
        {orders.map((order) => {
          const { color = "", what, more } = inWords(order);
          return (
            <Line
              key={order.id}
              color={color}
              what={what}
              more={more}
              when={clock(order.time, now)}
            />
          );
        })}
      </ul>
    </Card>
  );
}

/** What was to be done: after "You", and after "You tried to". */
function action({ action, user }: Order): [did: string, todo: string] {
  const whom = user === null ? "a user whose history you deleted since" : nameOf(user);
  const theUser = user === null ? whom : `the user ${user}`;
  switch (action) {
    case "add_user":
      return [`added ${theUser}`, `add ${theUser}`];
    case "change_password":
      return [`changed the password of ${whom}`, `change the password of ${whom}`];
    case "remove_user":
      return [`removed ${theUser}`, `remove ${theUser}`];
    case "disconnect":
      return [`ended a connection of ${whom}`, `end a connection of ${whom}`];
  }
}

function inWords(order: Order): { color?: string; what: string; more: string } {
  const [did, todo] = action(order);
  const failed = { color: "text-warn", what: `You tried to ${todo}, but nothing changed.` };
  switch (order.state) {
    case "done":
      return { what: `You ${did}.`, more: "Done. The box has confirmed it." };
    case "waiting":
      return { what: `You asked the box to ${todo}.`, more: "Waiting for the box to answer." };
    case "failed":
      return { ...failed, more: order.error };
    case "missed":
      return { ...failed, more: "The box did not pick it up in time, so it was dropped." };
    case "unknown":
      return {
        color: "text-warn",
        what: `You tried to ${todo}.`,
        more: "Nobody knows whether it worked: the box picked it up, but did not say what came of it.",
      };
  }
}
