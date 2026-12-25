import { useId, useState, type FormEvent, type InputHTMLAttributes, type ReactNode } from "react";
import { cancelRestart, messageOf, restart, type DockerSettings, type Settings } from "../api";
import { copyText } from "../clipboard";
import { Button } from "../components/Button";
import { Card } from "../components/Card";
import { Dialog } from "../components/Dialog";
import { Icon } from "../components/Icon";
import { consequences, newWebUi } from "./consequences";
import { CODE, FIELD } from "./Setting";
import { useDraft, type Draft } from "./useDraft";

const COMMAND = "./deploy/apply-settings.sh";

interface Props {
  settings: Settings;
  hasUsers: boolean;
  /** Get the settings again. */
  load: () => Promise<void>;
  say: (text: string) => void;
}

/** What only Docker can change, by starting the proxy again. */
export function RestartCard(props: Props) {
  return (
    <Card title="Addresses and memory" icon="ports">
      <p className="text-text-muted">
        These need a restart, which ends all connections and logs you out. It takes a few seconds.
        If the proxy does not start with them, the old ones come back.
      </p>
      {props.settings.restart?.request ? <Waiting {...props} /> : <RestartForm {...props} />}
    </Card>
  );
}

function RestartForm({ settings, hasUsers, load }: Props) {
  const draft = useDraft({ ...settings.docker });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const values = draft.fields as unknown as DockerSettings;
  const effects = consequences(values, settings, hasUsers, location.hostname);
  const action = draft.changed ? "Save and restart" : "Restart";

  async function start() {
    await restart(values);
    await load(); // which shows that it is on its way
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError("");
    if (effects.length) return setAsking(true);
    setBusy(true);
    try {
      await start();
    } catch (error) {
      setError(messageOf(error));
    } finally {
      setBusy(false);
    }
  }

  const address = { list: "hosts", required: true, ...CODE };
  const port = { inputMode: "numeric" as const, required: true, ...CODE };
  return (
    <>
      <form onSubmit={submit}>
        <datalist id="hosts">
          <option value="127.0.0.1">This machine only</option>
          <option value="0.0.0.0">All machines that can reach it</option>
        </datalist>
        <Group title="Proxy">
          <Field
            label="Address"
            name="SOCKS_BIND"
            note="127.0.0.1 is this machine only, 0.0.0.0 lets others in."
            draft={draft}
            {...address}
          />
          <Field label="Port" name="SOCKS_PORT" draft={draft} {...port} />
          <Field
            label="UDP ports"
            name="UDP_PORTS"
            note="One for each program using UDP."
            draft={draft}
            required
            {...CODE}
          />
          <Field
            label="Memory in MB"
            name="PROXY_MEMORY"
            note="512 is enough for 750 connections, 1024 for 1710."
            draft={draft}
            type="number"
            min={256}
            max={4096}
            required
          />
        </Group>
        <Group title="Web UI">
          <Field label="Address" name="UI_BIND" draft={draft} {...address} />
          <Field label="Port" name="UI_PORT" draft={draft} {...port} />
          <Field
            label="Domain"
            name="UI_DOMAIN"
            note="Opens the web UI to everyone at https:// and this domain. Its DNS must point to this machine, and ports 80 and 443 must be open."
            draft={draft}
            className="col-span-full"
            placeholder="none"
            maxLength={254}
            inputMode="url"
            {...CODE}
          />
        </Group>
        <p className="pb-4 wrap-anywhere text-bad empty:hidden" role="alert">
          {error || settings.restart?.error}
        </p>
        <div className="flex justify-end border-t border-border pt-5">
          <Button type="submit" className="phone:grow" busy={busy}>
            {action}
          </Button>
        </div>
      </form>
      {asking && (
        <Dialog
          title="Restart with these changes?"
          action="Save and restart"
          onSubmit={start}
          onClose={() => setAsking(false)}
        >
          {effects.map((effect) => (
            <p key={effect} className="wrap-anywhere">
              {effect}
            </p>
          ))}
        </Dialog>
      )}
    </>
  );
}

/** What is happening to the restart that was asked for. */
function Waiting({ settings, load, say }: Props) {
  const [busy, setBusy] = useState(false);
  const { request, watched } = settings.restart!;
  const byItself = watched || request!.applying;
  const moved = newWebUi(
    { ...settings.docker, ...request!.values },
    settings.docker,
    location.hostname,
  );

  async function cancel() {
    if (busy) return;
    setBusy(true);
    try {
      await cancelRestart();
      say("Cancelled the restart");
      await load();
    } catch (error) {
      say(messageOf(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid justify-items-start gap-4">
      <p role="status" className="wrap-anywhere">
        {byItself ? "Restarting. " : "Waiting to restart. "}
        Log in again when it is done.
        {moved && ` The web UI is at ${moved} then.`}
        {!byItself &&
          " To start it, run this on the proxy’s machine, in the folder with compose.yaml:"}
      </p>
      {!byItself && (
        <>
          <div className="flex w-full items-center justify-between gap-3 rounded-new-control bg-bg py-2 pr-2 pl-4">
            <code className="wrap-anywhere">{COMMAND}</code>
            <Button
              look="smallQuiet"
              aria-label="Copy the command"
              onClick={async () => say((await copyText(COMMAND)) ? "Copied" : "Not copied")}
            >
              <Icon name="copy" className="size-4" />
              Copy
            </Button>
          </div>
          <Button look="quiet" busy={busy} onClick={cancel}>
            Cancel the restart
          </Button>
        </>
      )}
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="min-w-0 border-t border-border py-5">
      <legend className="float-left mb-4 w-full text-new-body-bold">{title}</legend>
      <div className="clear-both grid grid-cols-[repeat(auto-fit,minmax(min(11rem,100%),1fr))] gap-4">
        {children}
      </div>
    </fieldset>
  );
}

interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  name: string;
  note?: string;
  draft: Draft;
}

function Field({ label, name, note, draft, className = "", ...rest }: FieldProps) {
  const id = useId();
  return (
    <div className={`grid content-start gap-1.5 ${className}`}>
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        className={FIELD}
        name={name}
        value={draft.fields[name] ?? ""}
        onChange={(event) => draft.set(name, event.target.value)}
        aria-describedby={note && `${id}-note`}
        {...rest}
      />
      {note && (
        <p id={`${id}-note`} className="text-text-muted">
          {note}
        </p>
      )}
    </div>
  );
}
