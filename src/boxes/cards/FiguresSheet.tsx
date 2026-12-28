import type { ReactNode } from "react";
import type { Report } from "../../types";
import { Sheet } from "../../components/page/Card";
import { SystemIcon } from "../../components/icons/SystemIcon";
import { counted } from "../../format";
import { FIGURES, SYSTEM_FACTS } from "../status";

interface Props {
  /** Of the box. */
  name: string;
  report: Report;
  /** Until when what has been running is known to run. */
  now: number;
}

/** What a box reports about its proxy, and about the machine that it runs on. */
export function FiguresSheet({ name, report, now }: Props) {
  const { system } = report;
  return (
    <Sheet>
      <dl className="grid grid-cols-4 gap-x-6 gap-y-4 mobile:grid-cols-2">
        {FIGURES.map(({ title, value, noun, about }) => {
          const figure = value(report, now);
          return (
            <Figure key={title} about={about}>
              {typeof figure === "number" && noun ? counted(figure, noun) : figure}
            </Figure>
          );
        })}
        {system &&
          SYSTEM_FACTS.map(({ title, value, about, logo }) => (
            <div key={title} className={logo ? "col-span-2 flex items-center gap-3" : ""}>
              {logo && <SystemIcon id={system.os_id} like={system.os_like} className="size-10" />}
              <Figure about={about}>{value(system, now) ?? "Not known"}</Figure>
            </div>
          ))}
      </dl>
      {!system && (
        <p className="text-text-muted">
          {name} does not say what machine it runs on. Update the proxy on it, and its system, its
          architecture and how long the machine has been running show up here.
        </p>
      )}
    </Sheet>
  );
}

function Figure({ about, children }: { about: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-new-heading wrap-anywhere">{children}</dt>
      <dd className="text-new-small text-text-muted">{about}</dd>
    </div>
  );
}
