import { useEffect, useState, type ReactNode, type Ref } from "react";
import type { Command } from "../../types";
import { isActive, outcome, useOutput } from "./commands";

interface Props {
  name: string;
  /** The newest first, as the server sends them. */
  commands: Command[];
  /** To move the keyboard focus to it. */
  ref: Ref<HTMLDivElement>;
  /** Where the next command is typed. */
  children: ReactNode;
}

/** Like a console that opens with the page: it starts empty, or with the command that still runs,
 * and prints what later ones print. The newest is at the bottom, above the prompt. */
export function Console({ name, commands, ref, children }: Props) {
  // Their numbers only go up.
  const [first] = useState(() => commands.find(isActive)?.id ?? (commands[0]?.id ?? 0) + 1);
  const printed = commands.filter(({ id }) => id >= first).reverse();
  return (
    <div
      ref={ref}
      className="flex min-h-44 flex-col phone:min-h-0 overflow-hidden rounded-new-control border border-border bg-bg font-mono text-new-small"
      role="group"
      aria-label="Console"
      tabIndex={-1}
    >
      {printed.length > 0 && (
        // Reversed, so that the browser starts at the bottom and stays there.
        <div
          className="flex max-h-112 flex-col-reverse overflow-y-auto px-4 -outline-offset-2 pt-3"
          role="group"
          aria-label="What was printed"
          tabIndex={0}
        >
          <ul>
            {printed.map((command) => (
              <Printed key={command.id} name={name} command={command} />
            ))}
          </ul>
        </div>
      )}
      {children}
    </div>
  );
}

/** What a console shows in front of a command. Red, as is usual for root. */
export function Prompt({ name }: { name: string }) {
  return (
    <span className="flex flex-none text-accent select-none" aria-hidden>
      <span className="max-w-48 truncate phone:hidden">root@{name}</span>
      <span className="px-[1ch] phone:pl-0">#</span>
    </span>
  );
}

function Printed({ name, command }: { name: string; command: Command }) {
  const { output, problem, show } = useOutput(command.id);
  const [color, more] = outcome(command);
  useEffect(() => {
    if (command.has_output) void show();
  }, [command.has_output, show]);

  return (
    <li className="pb-3">
      <div className="flex">
        <Prompt name={name} />
        <code className="min-w-0 font-mono whitespace-pre-wrap wrap-anywhere">
          {command.command}
        </code>
      </div>
      {output !== undefined && (
        <pre className="font-mono whitespace-pre-wrap wrap-anywhere">{output}</pre>
      )}
      {problem && (
        <p className="text-bad" role="alert">
          {problem}
        </p>
      )}
      <p className={`wrap-anywhere ${color || "text-text-muted"}`}>{more}</p>
    </li>
  );
}
