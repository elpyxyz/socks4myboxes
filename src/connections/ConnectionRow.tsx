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
        className={`mobile:flex mobile:flex-wrap mobile:items-center mobile:gap-x-6 mobile:gap-y-2 mobile:py-3 ${open ? "" : "border-b border-border"}`}
      >
        <td role="cell" className="min-w-36 py-2.5 pr-4 wrap-anywhere mobile:w-full mobile:p-0">
          <PhoneLabel>From</PhoneLabel>
          {withoutPort(client)}
          <Below>{user ?? NO_LOGIN}</Below>
        </td>
        <td role="cell" className="w-2/5 py-2.5 pr-4 wrap-anywhere mobile:w-full mobile:p-0">
          <PhoneLabel>To</PhoneLabel>
          {host || "Nothing yet"}
          {ip !== host && <Below>{ip}</Below>}
        </td>
        <Number label="Time">{duration(seconds)}</Number>
        <Number label="Down">{bytes(received)}</Number>
        <Number label="Up">{bytes(sent)}</Number>
        <Number label="Avg. speed">{rate(speed(received + sent, seconds))}</Number>
        <td role="cell" className="w-24">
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
        <tr role="row" id={details} className="border-b border-border mobile:block">
          <td role="cell" colSpan={7} className="pb-3 mobile:block">
            <div className="grid justify-items-start gap-4 rounded-new-control bg-bg p-4">
              <dl className="grid w-full grid-cols-5 gap-4 mobile:grid-cols-2">
                <Detail name="Program’s address">{client}</Detail>
                <Detail name="Opened">{clock(started, now)}</Detail>
                <Detail name="Port and protocol">
                  {port ? `${port}, ${udp ? "UDP" : "TCP"}` : "UDP"}
                </Detail>
                <Detail name="Avg. speed down">{rate(speed(received, seconds))}</Detail>
                <Detail name="Avg. speed up">{rate(speed(sent, seconds))}</Detail>
              </dl>
              <Button
                look="small"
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
  <span className="block text-new-small text-text-muted">{children}</span>
);

/** Stands in for the heading of the column on a phone. */
const PhoneLabel = ({ children }: { children: string }) => (
  <span className="hidden text-new-small text-text-muted mobile:block">{children}</span>
);

function Number({ label, children }: { label: string; children: string }) {
  return (
    <td role="cell" className="pr-4 text-right whitespace-nowrap mobile:p-0 mobile:text-left">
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
