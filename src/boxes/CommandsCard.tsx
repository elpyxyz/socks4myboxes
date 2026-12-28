import { useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { messageOf, runCommand, stopCommand, type Box, type Details } from "../api";
import { Button } from "../components/Button";
import { Card } from "../components/Card";
import { valueOf } from "../components/Dialog";
import { CODE, PLAIN } from "../components/TextField";
import { CARDS } from "./cards";
import { CommandHistory } from "./CommandHistory";
import { isActive } from "./commands";
import { Console, Prompt } from "./Console";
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
      {...CARDS.commands}
      about={`What you type here runs as root on the machine of ${box.name}. Nothing asks whether you are sure.`}
    >
      {mayRunCommands(box, true) ? (
        <Run box={box} details={details} now={now} reload={reload} />
      ) : (
        <p>The box does not run commands from here now. These are the ones that it ran before.</p>
      )}
      {commands.length > 0 && <CommandHistory commands={commands} now={now} />}
    </Card>
  );
}

const ROW = "flex px-4 py-2 first:pt-3 focus-within:bg-surface-1";
const INPUT = "min-w-0 grow bg-transparent text-text caret-accent outline-none";

function Run({ box, details, now, reload }: Props) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const screen = useRef<HTMLDivElement>(null);
  const running = details.commands.some(isActive);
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
        // The prompt goes away while a command runs. Not to the button, where a second Enter would
        // stop the command.
        if (document.activeElement?.matches("textarea, input")) screen.current?.focus();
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
      <Console name={box.name} commands={details.commands} ref={screen}>
        {!running && (
          <label className={ROW}>
            <Prompt name={box.name} />
            <textarea
              className={`${INPUT} field-sizing-content max-h-60 resize-none`}
              name="command"
              aria-label="Command"
              rows={1}
              onKeyDown={runOnEnter}
              {...PLAIN}
            />
          </label>
        )}
        {locked && (
          <label className={`${ROW} gap-2 phone:flex-col`}>
            Code that your app shows:
            <input className={INPUT} {...CODE} />
          </label>
        )}
      </Console>
      <p className="text-new-small text-text-muted">
        {running
          ? "A command is running. What it printed shows up here once it has ended, after 30 minutes at the latest."
          : "Enter runs the command, Shift and Enter start a new line. You cannot answer questions that a command asks, so use options such as apt-get -y. Do not put passwords in it, as it is stored for 30 days with what it printed."}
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

function runOnEnter(event: KeyboardEvent<HTMLTextAreaElement>) {
  // While composing, such as in Japanese, Enter only picks a word.
  if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
  event.preventDefault();
  event.currentTarget.form?.requestSubmit();
}
