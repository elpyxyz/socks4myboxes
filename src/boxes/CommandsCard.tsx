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
import { ToCopy } from "../components/ToCopy";
import { clock } from "../format";

interface Props {
  box: Box;
  details: Details;
  now: number;
  /** Asks for the details again. */
  reload: () => Promise<void>;
}

/** Runs commands as root on the machine of a box, if somebody has allowed that there. */
export function CommandsCard({ box, details, now, reload }: Props) {
  const { commands } = details;
  return (
    <Card title="Commands" icon="command">
      {!box.report?.allows_commands ? (
        <SwitchOn box={box} authority={details.authority} />
      ) : box.way !== "wireguard" ? (
        <p className="text-text-muted">
          This box allows commands, but they go through WireGuard only, and it does not use that
          yet.
        </p>
      ) : (
        <Run box={box} details={details} now={now} reload={reload} />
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

/** The fingerprint is in there so that the box need not ask its proxy for it. */
function SwitchOn({ box, authority }: { box: Box; authority: string }) {
  return (
    <>
      <p className="text-text-muted">
        Off. If you switch this on, you can run any command as root on this machine from here. So
        could whoever takes over this control center. To switch it on, update the box, and run this
        in the folder of the proxy. This page notices within a minute or so:
      </p>
      <ToCopy text={`sudo ./deploy/machine-control.sh on box-${box.id} ${authority}`} />
    </>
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
          ? "A command runs. What it printed is here once it has ended, after 30 minutes at the latest."
          : "Runs as root on this machine. You cannot answer questions that it asks. Do not put passwords in it."}
      </p>
      <p className="text-bad empty:hidden" role="alert">
        {error}
      </p>
      <Button type="submit" look="danger" className="self-start phone:self-stretch" busy={busy}>
        {running ? "Stop" : "Run"}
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
      return exit ? ["text-warn", `Ended with status ${exit}`] : ["", "Done"];
    case "waiting":
      return ["", "Waiting for the box"];
    case "running":
      return ["", "Running"];
    case "failed":
      return ["text-warn", error];
    case "missed":
      return ["text-warn", "Not run: the box did not ask for it in time"];
    case "unknown":
      return ["text-warn", "Not known: the box took it, but has not said what came of it"];
  }
}
