import type { ReactNode } from "react";
import type { Box, Report } from "../../types";
import { Card } from "../../components/page/Card";
import { ToCopy } from "../../components/text/ToCopy";
import { CARDS } from "./cards";

interface Props {
  box: Box;
  report: Report;
  secondFactor: boolean;
  /** The fingerprint of this control center, for the command that lets it run others.
      Undefined until it is here. */
  authority: string | undefined;
}

/** What the box lets you do from here, and how to change that. */
export function PermissionsCard({ box, report, secondFactor, authority }: Props) {
  const { allows_orders, allows_commands } = report;
  return (
    <Card
      title="What you can do from here"
      {...CARDS.permissions}
      about="The box decides this, not the control center. You can only change it on the box itself."
    >
      <ul>
        <Permission title="See how the box is doing" allowed>
          <p>
            Its users, its traffic and the sites they visited. Every box that has joined reports,
            and some send only totals.
          </p>
        </Permission>
        <Permission
          title="Change users and end connections"
          allowed={secondFactor && !!allows_orders}
        >
          {!allows_orders ? (
            <p>
              To allow this, open the box&rsquo;s own web UI, go to Settings and choose “Make
              changes”. Older versions need an update first.
            </p>
          ) : secondFactor ? (
            <p>
              To stop this, open the box&rsquo;s own web UI, go to Settings and choose “Only watch”.
            </p>
          ) : (
            <SecondFactorFirst />
          )}
        </Permission>
        <Permission
          title="Run any command on the machine, as root"
          allowed={mayRunCommands(box, secondFactor)}
        >
          <p>
            Good for updates and restarts. The risk: whoever takes over this control center{" "}
            {allows_commands ? "can" : "could"} then do anything on this machine.
          </p>
          {!allows_commands ? (
            <>
              <p>
                If you want it, update the box, and run this on it, in the folder of the proxy. This
                page notices within a minute or so.
              </p>
              {/* With the fingerprint, so that the box need not ask its proxy for it. */}
              {authority && (
                <ToCopy text={`sudo ./deploy/machine-control.sh on box-${box.id} ${authority}`} />
              )}
            </>
          ) : !secondFactor ? (
            <SecondFactorFirst />
          ) : box.way !== "wireguard" ? (
            <p>
              The box allows this, but commands go through WireGuard only, and it does not use that
              yet.
            </p>
          ) : (
            <p>
              To stop this, run{" "}
              <code className="font-mono text-new-small">sudo ./deploy/machine-control.sh off</code>{" "}
              on the box, in the folder of the proxy.
            </p>
          )}
        </Permission>
      </ul>
    </Card>
  );
}

/** Whether the box runs commands from here. They go through WireGuard only. */
export const mayRunCommands = ({ way, report }: Box, secondFactor: boolean) =>
  secondFactor && !!report?.allows_commands && way === "wireguard";

interface PermissionProps {
  title: string;
  allowed: boolean;
  children: ReactNode;
}

function Permission({ title, allowed, children }: PermissionProps) {
  return (
    <li className="flex gap-6 border-t border-border py-4 last:pb-0 phone:flex-col phone:gap-1">
      <p
        className={`w-28 flex-none text-new-body-bold ${allowed ? "text-good" : "text-text-muted"}`}
      >
        {allowed ? "Allowed" : "Not allowed"}
      </p>
      <div className="grid min-w-0 flex-1 gap-1.5 text-text-muted">
        <h3 className="text-new-body-bold text-text">{title}</h3>
        {children}
      </div>
    </li>
  );
}

function SecondFactorFirst() {
  return (
    <p>
      The box allows this, but it also takes a second factor. Turn that on in{" "}
      <a className="text-accent hover:underline" href="#settings">
        Settings
      </a>
      .
    </p>
  );
}
