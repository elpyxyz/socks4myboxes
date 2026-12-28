import type { Command } from "../../types";
import { Button } from "../../components/form/Button";
import { Line } from "../../components/text/Line";
import { clock } from "../../format";
import { outcome, useOutput } from "./commands";

/** The latest commands that a box ran, and what each printed if you ask for it. */
export function CommandHistory({ commands, now }: { commands: Command[]; now: number }) {
  return (
    <div className="grid gap-2">
      <h3 className="text-new-large-bold">History of commands</h3>
      <ul
        className="divide-y divide-border border-t border-border"
        aria-label="History of commands"
      >
        {commands.map((command) => (
          <Ran key={command.id} command={command} now={now} />
        ))}
      </ul>
    </div>
  );
}

function Ran({ command, now }: { command: Command; now: number }) {
  const { output, problem, show, hide } = useOutput(command.id);
  const [color, more] = outcome(command);

  return (
    <>
      <Line
        color={color}
        what={<code className="font-mono text-new-small">{command.command}</code>}
        more={more}
        when={clock(command.time, now)}
      >
        {command.has_output && (
          <Button
            look="smallQuiet"
            aria-expanded={output !== undefined}
            onClick={output === undefined ? show : hide}
          >
            {output === undefined ? "Show output" : "Hide output"}
          </Button>
        )}
      </Line>
      {problem && (
        <li className="py-2.5 text-bad">
          <p role="alert">{problem}</p>
        </li>
      )}
      {output !== undefined && (
        <li className="py-2.5">
          <pre
            className="max-h-96 overflow-auto rounded-new-control bg-surface-2 p-3 font-mono text-new-small whitespace-pre-wrap wrap-anywhere"
            tabIndex={0}
          >
            {output}
          </pre>
        </li>
      )}
    </>
  );
}
