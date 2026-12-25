import { Fragment, useState } from "react";
import { disconnect, messageOf, type Connection, type State } from "../api";
import { Button } from "../components/Button";
import { NO_LOGIN, bytes, counted, duration, rate, withoutPort } from "../format";
import { BUTTON_CELL, ConnectionRow, NumberCell, targetOf } from "./ConnectionRow";
import { age, choose, grouped, speed, type Column, type Group, type Order } from "./order";

const COLUMNS: Record<Column, string> = {
  from: "From",
  to: "To",
  time: "Connection time",
  down: "Down",
  up: "Up",
  speed: "Avg. speed",
};

interface Props {
  state: State;
  /** Get the state again now. */
  refresh: () => Promise<void>;
  /** Tell what came of it. */
  say: (text: string) => void;
}

/** The open connections, by user. On a phone the rows are blocks instead of a table; the
    roles keep it a table for screen readers there too. */
export function ConnectionTable({ state: { connections, now }, refresh, say }: Props) {
  const [order, setOrder] = useState<Order>({ by: "time", up: true }); // the newest first
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set()); // keys of groups

  function toggle(key: string) {
    const next = new Set(hidden);
    if (!next.delete(key)) next.add(key);
    setHidden(next);
  }

  async function close(connection: Connection) {
    try {
      await disconnect(connection.id);
      say(`Disconnected ${targetOf(connection)}`);
    } catch (error) {
      say(messageOf(error));
    }
    await refresh();
  }

  if (connections.length === 0)
    return (
      <p className="text-text-muted">
        Programs that use the proxy show up here while they are connected.
      </p>
    );
  return (
    <>
      <SortBy order={order} onChange={setOrder} />
      <table role="table" className="w-full mobile:block">
        <thead role="rowgroup" className="mobile:hidden">
          <tr role="row" className="border-b border-border text-new-small">
            {(Object.keys(COLUMNS) as Column[]).map((column) => (
              <Heading key={column} column={column} order={order} onChange={setOrder} />
            ))}
            <td role="cell" />
          </tr>
        </thead>
        <tbody role="rowgroup" className="mobile:block mobile:border-t mobile:border-border">
          {grouped(connections, order, now).map((group) => (
            <Fragment key={group.key}>
              <GroupRow
                group={group}
                now={now}
                open={!hidden.has(group.key)}
                onToggle={() => toggle(group.key)}
              />
              {!hidden.has(group.key) &&
                group.connections.map((connection) => (
                  <ConnectionRow
                    key={connection.id}
                    connection={connection}
                    now={now}
                    onDisconnect={() => close(connection)}
                  />
                ))}
            </Fragment>
          ))}
        </tbody>
      </table>
    </>
  );
}

interface OrderProps {
  order: Order;
  onChange: (order: Order) => void;
}

function Heading({ column, order, onChange }: OrderProps & { column: Column }) {
  const chosen = order.by === column;
  const words = column === "from" || column === "to";
  return (
    <th
      role="columnheader"
      className={`pr-4 pb-2.5 font-normal whitespace-nowrap ${words ? "text-left" : "text-right"}`}
      aria-sort={chosen ? (order.up ? "ascending" : "descending") : "none"}
    >
      <button
        type="button"
        className={`cursor-pointer hover:text-text ${chosen ? "text-text" : "text-text-muted"}`}
        onClick={() => onChange(choose(order, column))}
      >
        {COLUMNS[column]}
        {chosen && <span aria-hidden="true">{order.up ? " ↑" : " ↓"}</span>}
      </button>
    </th>
  );
}

/** Stands in for the headings on a phone. */
function SortBy({ order, onChange }: OrderProps) {
  return (
    <div className="hidden items-center gap-2 mobile:flex">
      <label className="flex min-w-0 grow items-center gap-2 whitespace-nowrap text-text-muted">
        Sort by
        <select
          className="min-h-10 w-full min-w-0 touch:min-h-11 rounded-new-control border border-border bg-surface-2 px-3 text-text"
          value={order.by}
          onChange={(event) => onChange(choose(order, event.target.value as Column))}
        >
          {Object.entries(COLUMNS).map(([column, name]) => (
            <option key={column} value={column}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <Button look="quiet" onClick={() => onChange({ ...order, up: !order.up })}>
        Reverse
      </Button>
    </div>
  );
}

interface GroupRowProps {
  group: Group;
  now: number;
  open: boolean;
  onToggle: () => void;
}

/** The row above the connections of a user, with their totals. It hides and shows them. */
function GroupRow({ group: { user, connections }, now, open, onToggle }: GroupRowProps) {
  const total = (of: "sent" | "received") => connections.reduce((sum, c) => sum + c[of], 0);
  const oldest = Math.max(...connections.map((connection) => age(connection, now)));
  const address = withoutPort(connections[0]!.client);
  const numbers = {
    time: duration(oldest),
    down: bytes(total("received")),
    up: bytes(total("sent")),
    speed: rate(speed(total("received") + total("sent"), oldest)),
  };
  return (
    <tr
      role="row"
      className="border-b border-border text-new-body-bold last:border-b-0 mobile:relative mobile:flex mobile:flex-wrap mobile:gap-x-4 mobile:py-3 mobile:pr-30"
    >
      <td role="cell" colSpan={2} className="py-2.5 pr-4 wrap-anywhere mobile:w-full mobile:p-0">
        {user ?? NO_LOGIN}
        <span className="block text-new-small font-normal text-text-muted mobile:ml-1.5 mobile:inline">
          {counted(connections.length, "connection")}
          {user === null && ` from ${address}`}
        </span>
      </td>
      {Object.entries(numbers).map(([column, number]) => (
        <NumberCell key={column} label={COLUMNS[column as Column]}>
          {number}
        </NumberCell>
      ))}
      <td role="cell" className={BUTTON_CELL}>
        <Button
          look="smallQuiet"
          className="w-full"
          aria-expanded={open}
          aria-label={`${open ? "Hide" : "Show"} the connections of ${user ?? address}`}
          onClick={onToggle}
        >
          {open ? "Hide" : "Show"}
        </Button>
      </td>
    </tr>
  );
}
