import { useId, useState, type ReactNode } from "react";
import type { Connection } from "../api";
import { Button } from "../components/Button";
import { NO_LOGIN, bytes, clock, duration, rate, withoutPort } from "../format";
import { age, speed } from "./order";

/** Such as "example.org:443". */
export function targetOf({ host, port, udp }: Connection): string {
  const address = `${host.includes(":") ? `[${host}]` : host}:${port}`;
  return udp ? `UDP ${host && address}`.trim() : address;
}

interface Props {
  connection: Connection;
  now: number;
  onDisconnect: () => Promise<void>;
}

/** An open connection. Its details, with the Disconnect button, are a second row below. */
export function ConnectionRow({ connection, now, onDisconnect }: Props) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const details = useId();
  const { client, user, host, ip, port, udp, sent, received, started } = connection;
  const seconds = age(connection, now);
  const target = targetOf(connection);

  async function disconnect() {
    if (busy) return;
    setBusy(true);
    await onDisconnect();
    setBusy(false); // it is still here if that failed
  }

  return (
    <>
      <tr
        role="row"
        className={`last:border-b-0 mobile:relative mobile:flex mobile:flex-wrap mobile:gap-x-4 mobile:py-3 mobile:pr-30 mobile:pl-[1.1rem] ${open ? "" : "border-b border-border"}`}
      >
        <td
          role="cell"
          className="min-w-36 py-2.5 pr-4 pl-[1.1rem] wrap-anywhere mobile:w-full mobile:p-0 mobile:text-new-body-bold"
        >
          {withoutPort(client)}
          <Below>{user ?? NO_LOGIN}</Below>
        </td>
        <td
          role="cell"
          className="w-2/5 py-2.5 pr-4 wrap-anywhere mobile:w-full mobile:p-0 mobile:text-text-muted"
        >
          <PhoneLabel>To</PhoneLabel>
          {host || "Nothing yet"}
          {ip !== host && <Below>{ip}</Below>}
        </td>
        <NumberCell label="Connection time">{duration(seconds)}</NumberCell>
        <NumberCell label="Down">{bytes(received)}</NumberCell>
        <NumberCell label="Up">{bytes(sent)}</NumberCell>
        <NumberCell label="Avg. speed">{rate(speed(received + sent, seconds))}</NumberCell>
        <td role="cell" className={BUTTON_CELL}>
          <Button
            look="small"
            className="w-full"
            aria-expanded={open}
            aria-controls={open ? details : undefined}
            aria-label={`Details of ${target}`}
            onClick={() => setOpen(!open)}
          >
            Details
          </Button>
        </td>
      </tr>
      {open && (
        <tr role="row" id={details} className="border-b border-border last:border-b-0 mobile:block">
          <td role="cell" colSpan={7} className="pb-3 mobile:block">
            <div className="grid justify-items-start gap-4 rounded-new-control bg-bg p-4">
              <dl className="grid w-full grid-cols-3 gap-x-6 gap-y-3 mobile:grid-cols-1">
                <Detail name="Program’s address">{client}</Detail>
                <Detail name="User">{user ?? NO_LOGIN}</Detail>
                <Detail name="Opened">{clock(started, now)}</Detail>
                <Detail name="Port and protocol">
                  {port ? `${port}, ${udp ? "UDP" : "TCP"}` : "UDP"}
                </Detail>
                <Detail name="Avg. speed down">{rate(speed(received, seconds))}</Detail>
                <Detail name="Avg. speed up">{rate(speed(sent, seconds))}</Detail>
              </dl>
              <Button
                look="smallDanger"
                busy={busy}
                aria-label={`Disconnect ${target}`}
                onClick={disconnect}
              >
                Disconnect
              </Button>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

const Below = ({ children }: { children: ReactNode }) => (
  <span className="block text-new-small font-normal text-text-muted mobile:ml-1.5 mobile:inline">
    {children}
  </span>
);

/** Stands in for the heading of the column on a phone. */
const PhoneLabel = ({ children }: { children: string }) => (
  <span className="hidden mobile:inline">{children} </span>
);

/** The button of a row. On a phone it stands beside the lines. */
export const BUTTON_CELL =
  "w-24 mobile:absolute mobile:top-1/2 mobile:right-0 mobile:-translate-y-1/2";

export function NumberCell({ label, children }: { label: string; children: string }) {
  return (
    <td
      role="cell"
      className="pr-4 text-right whitespace-nowrap mobile:p-0 mobile:text-left mobile:text-text-muted"
    >
      <PhoneLabel>{label}</PhoneLabel>
      {children}
    </td>
  );
}

function Detail({ name, children }: { name: string; children: string }) {
  return (
    <div>
      <dt className="text-new-small text-text-muted">{name}</dt>
      <dd className="wrap-anywhere">{children}</dd>
    </div>
  );
}
