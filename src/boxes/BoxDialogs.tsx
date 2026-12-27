import { useState } from "react";
import { addBox, newCode, removeBox, type Box, type Invitation, type Way } from "../api";
import { copyText } from "../clipboard";
import { Button } from "../components/Button";
import { Dialog, valueOf } from "../components/Dialog";
import { Icon } from "../components/Icon";
import { PLAIN, TextField } from "../components/TextField";
import { joinCommand } from "./join";
import { MAKE_KEY } from "./ssh";
import { FORWARD, PORT, WAYS } from "./ways";

/** For a box that has no proxy yet. Also installs Docker and WireGuard, if they are missing. */
const GET_PROXY =
  "git clone https://github.com/elpyxyz/socks4mybox && cd socks4mybox && sudo ./deploy/setup.sh";
/** Run on the box. Makes its key, or shows the one it has. */
const WIREGUARD_KEY = "sudo ./deploy/wireguard.sh";

interface Props {
  onClose: () => void;
}
interface WithCode extends Props {
  /** Shows the code, in place of this dialog. */
  onCode: (name: string, invitation: Invitation) => Promise<void>;
}

export function AddDialog({ onCode, onClose }: WithCode) {
  const [way, setWay] = useState<Way>("https");

  async function add(form: HTMLFormElement) {
    const name = valueOf(form, "name").trim();
    await onCode(name, await addBox(name, way, valueOf(form, "key")));
  }

  return (
    <Dialog title="Add box" action="Next" onSubmit={add} onClose={onClose} tall>
      <TextField label="Name" name="name" maxLength={40} {...PLAIN} />
      <fieldset className="grid auto-rows-fr gap-2">
        <legend className="mb-1.5">How it connects</legend>
        {(Object.keys(WAYS) as Way[]).map((each) => (
          <label
            key={each}
            className="flex cursor-pointer gap-3 rounded-new-control border border-border bg-surface-2 p-3 has-checked:border-accent"
          >
            <input
              className="size-5 flex-none accent-accent"
              type="radio"
              name="way"
              aria-label={WAYS[each].title}
              checked={way === each}
              onChange={() => setWay(each)}
            />
            <span>
              {WAYS[each].title}
              <span className="block text-new-small text-text-muted">{WAYS[each].about}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <Needs way={way} />
    </Dialog>
  );
}

/** What you have to give or to do for the way you chose. */
function Needs({ way }: { way: Way }) {
  if (way === "tunnel")
    return (
      <div className="grid gap-1.5">
        <p>Add this to the ssh command on the box</p>
        <div className="flex flex-wrap gap-2">
          <code className="flex min-h-10 min-w-60 flex-1 items-center rounded-new-control bg-surface-2 px-3 font-sans text-new-small touch:min-h-11">
            {FORWARD}
          </code>
          <CopyButton text={FORWARD} />
        </div>
        <p className="text-new-small text-text-muted">
          172.17.0.1 is the box, as the proxy sees it from its container.
        </p>
      </div>
    );
  if (way === "wireguard")
    return <KeyField label="WireGuard public key of the box" command={WIREGUARD_KEY} />;
  if (way === "ssh") return <KeyField label="SSH public key of the box" command={MAKE_KEY} />;
  return (
    <p className="text-text-muted">
      The box connects to port {PORT} of this server over the internet. Both sides show each other a
      certificate, so strangers get no further.
    </p>
  );
}

/** A key that the box makes, with the command for that. */
function KeyField({ label, command }: { label: string; command: string }) {
  return (
    <div className="grid gap-1.5">
      <TextField label={label} name="key" maxLength={1000} {...PLAIN} />
      <div className="flex items-center gap-2">
        <p className="flex-1 text-new-small text-text-muted">
          Copy the command that shows it, and run it on the box. The private key stays there.
        </p>
        <CopyButton text={command} />
      </div>
    </div>
  );
}

/** The only time a code is shown, in the command that uses it. */
export function JoinDialog({
  name,
  invitation,
  joined,
  onClose,
}: Props & { name: string; invitation: Invitation; joined: boolean }) {
  return (
    <Dialog title={`Connect ${name}`} action="Done" onClose={onClose} tall>
      <p>Run this on the box, in the folder of the proxy. It also updates the proxy.</p>
      <ToCopy text={joinCommand(invitation)} />
      <p className="flex items-center gap-2" role="status">
        <span className={`size-2.5 flex-none rounded-full ${joined ? "bg-good" : "bg-warn"}`} />
        {joined ? `${name} has joined.` : `Waiting for ${name} to join.`}
      </p>
      <p className="text-new-small text-text-muted">
        No proxy on it yet? Run this first, and then the command above:
        <code className="mt-1 block font-sans text-text wrap-anywhere">{GET_PROXY}</code>
      </p>
      <p className="text-new-small text-text-muted">
        The command works once, for 15 minutes, and is not shown again. New code gives you another.
      </p>
    </Dialog>
  );
}

export function NewCodeDialog({ box, onCode, onClose }: WithCode & { box: Box }) {
  return (
    <Dialog
      title={`New join code for ${box.name}?`}
      action="Get new code"
      onSubmit={async () => onCode(box.name, await newCode(box.id))}
      onClose={onClose}
    >
      <p>
        The code you got before stops working.
        {box.joined && " Once the box joins with the new one, its old key stops working too."}
      </p>
    </Dialog>
  );
}

export function RemoveDialog({
  box,
  onRemoved,
  onClose,
}: Props & { box: Box; onRemoved: (name: string) => Promise<void> }) {
  async function remove() {
    await removeBox(box.id);
    await onRemoved(box.name);
  }
  return (
    <Dialog
      title={`Remove ${box.name}?`}
      action="Remove box"
      danger
      onSubmit={remove}
      onClose={onClose}
    >
      <p>
        It can no longer report, and its join code stops working. The proxy on it keeps running, and
        you can add it again. The names and visited sites stored of it are deleted.
      </p>
    </Dialog>
  );
}

function ToCopy({ text }: { text: string }) {
  return (
    <div className="grid justify-items-end gap-3 rounded-new-control bg-surface-2 p-4">
      <pre className="max-h-52 w-full overflow-y-auto font-sans whitespace-pre-wrap wrap-anywhere">
        {text}
      </pre>
      <CopyButton text={text} />
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState("");
  return (
    <Button
      look="smallQuiet"
      onClick={async () => setCopied((await copyText(text)) ? "Copied" : "Not copied")}
    >
      <Icon name="copy" className="size-4" />
      <span aria-live="polite">{copied || "Copy"}</span>
    </Button>
  );
}
