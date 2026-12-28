import type { ReactNode } from "react";
import { Card, Tray } from "../../components/page/Card";
import { Meanings } from "../../components/text/Meanings";
import { WAYS } from "../ways";

const STEPS = [
  {
    title: "Choose a name and how the box connects",
    about:
      "Any name that helps you recognize the machine. If you are not sure how it should connect, take HTTPS.",
  },
  {
    title: "Copy the command that you get",
    about:
      "It works once, for 15 minutes, and is shown only then. If it runs out, you can get a new one.",
  },
  {
    title: "Run it on the machine",
    about:
      "If the proxy is missing there, you also get the command that installs it. The box shows up here by itself once it has joined.",
  },
];

/** The steps to add a box, and the ways it can connect. */
export function HowToConnect({ title, addButton }: { title: string; addButton: ReactNode }) {
  return (
    <Tray>
      <Card
        title={title}
        icon="connect"
        about="You need a Linux machine on which you can use sudo. The proxy need not be on it yet."
      >
        <ol>
          {STEPS.map(({ title, about }, index) => (
            <li key={title} className="flex gap-6 border-t border-border py-4 last:pb-0">
              <span className="w-4 flex-none text-new-heading text-accent" aria-hidden="true">
                {index + 1}
              </span>
              <div>
                <h3 className="text-new-large-bold">{title}</h3>
                <p className="text-text-muted">{about}</p>
              </div>
            </li>
          ))}
        </ol>
        <div className="grid justify-start phone:justify-stretch">{addButton}</div>
      </Card>
      <Card
        title="How a box can connect"
        icon="lock"
        about="All four are encrypted, and with each the box and the control center check each other’s certificate. After joining, a box moves to WireGuard by itself if it can."
      >
        <Meanings of={Object.values(WAYS).map(({ title, meaning }) => [title, meaning])} />
      </Card>
    </Tray>
  );
}
