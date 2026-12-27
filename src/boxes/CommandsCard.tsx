import { useState, type FormEvent } from "react";
import {
  getOutput,
  messageOf,
  runCommand,
  stopCommand,
  type Box,
  type Command,
  type Details,
} from "../api";
import { Button } from "../components/Button";
import { Card } from "../components/Card";
import { valueOf } from "../components/Dialog";
import { Line } from "../components/Line";
import { CodeField } from "../components/TextField";
import { clock } from "../format";
import { mayRunCommands } from "./PermissionsCard";

interface Props {
  box: Box;
  details: Details;
  now: number;
  /** Asks for the details again. */
  reload: () => Promise<void>;
}

/** Runs commands as root on the machine of a box, and shows what came of those before. */
export function CommandsCard({ box, details, now, reload }: Props) {
  const { commands } = details;
  return (
    <Card
      title="Commands"
      icon="command"
      about={`What you type here runs as root on the machine of ${box.name}. Nothing asks whether you are sure.`}
    >
      {mayRunCommands(box, true) ? (
        <Run box={box} details={details} now={now} reload={reload} />
      ) : (
        <p>The box does not run commands from here now. These are the ones that it ran before.</p>
      )}
      {commands.length > 0 && (
        <ul className="divide-y divide-border border-t border-border">
          {commands.map((command) => (
            <Ran key={command.id} command={command} now={now} />
          ))}
        </ul>
      )}
    </Card>
  );
}

function Run({ box, details, now, reload }: Props) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const running = details.commands.some(({ state }) => state === "waiting" || state === "running");
  const locked = details.unlocked_until <= now;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const code = locked ? valueOf(form, "code") : undefined;
    setBusy(true);
    setError("");
    try {
      if (running) await stopCommand(box.id, code);
      else {
        await runCommand(box.id, valueOf(form, "command"), code);
        form.reset();
      }
    } catch (error) {
      setError(messageOf(error));
    } finally {
      await reload();
      setBusy(false);
    }
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={submit}>
      {!running && (
        <label className="grid gap-1.5">
          Command
          <textarea
            className="min-h-24 w-full rounded-new-control border border-border bg-surface-2 p-3 font-mono text-new-small text-text"
            name="command"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            required
          />
        </label>
      )}
      {locked && <CodeField label="Code that your app shows" />}
      <p className="text-new-small text-text-muted">
        {running
          ? "A command is running. What it printed shows up here once it has ended, after 30 minutes at the latest."
          : "You cannot answer questions that a command asks, so use options such as apt-get -y. Do not put passwords in it, as it is stored for 30 days with what it printed."}
      </p>
      <p className="text-bad empty:hidden" role="alert">
        {error}
      </p>
      <Button type="submit" look="danger" className="self-start phone:self-stretch" busy={busy}>
        {running ? "Stop command" : "Run command"}
      </Button>
    </form>
  );
}

function Ran({ command, now }: { command: Command; now: number }) {
  const [shown, setShown] = useState<string>();
  const [problem, setProblem] = useState("");
  const [color, more] = outcome(command);

  async function show() {
    setProblem("");
    try {
      const { output, cut } = await getOutput(command.id);
      setShown(cut ? `[Only the end of it]\n${output}` : output);
    } catch (error) {
      setProblem(messageOf(error));
    }
  }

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
            aria-expanded={shown !== undefined}
            onClick={() => (shown === undefined ? show() : setShown(undefined))}
          >
            {shown === undefined ? "Show output" : "Hide output"}
          </Button>
        )}
      </Line>
      {problem && (
        <li className="py-2.5 text-bad">
          <p role="alert">{problem}</p>
        </li>
      )}
      {shown !== undefined && (
        <li className="py-2.5">
          <pre
            className="max-h-96 overflow-auto rounded-new-control bg-surface-2 p-3 font-mono text-new-small whitespace-pre-wrap wrap-anywhere"
            tabIndex={0}
          >
            {shown}
          </pre>
        </li>
      )}
    </>
  );
}

function outcome({ state, error, exit }: Command): [string, string] {
  switch (state) {
    case "done":
      return exit
        ? ["text-warn", `Ended with status ${exit}, which usually means that something went wrong`]
        : ["", "Done"];
    case "waiting":
      return ["", "Waiting for the box to pick it up"];
    case "running":
      return ["", "Running"];
    case "failed":
      return ["text-warn", error];
    case "missed":
      return ["text-warn", "Not run: the box did not pick it up in time, so it was dropped"];
    case "unknown":
      return [
        "text-warn",
        "Nobody knows whether it worked: the box picked it up, but did not say what came of it",
      ];
  }
}
