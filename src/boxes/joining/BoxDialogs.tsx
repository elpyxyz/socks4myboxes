import { useState } from "react";
import { addBox, newCode, removeBox } from "../../api";
import type { Box, Invitation, Way } from "../../types";
import { Dialog, valueOf } from "../../components/form/Dialog";
import { PLAIN, TextField } from "../../components/form/TextField";
import { CopyButton, ToCopy } from "../../components/text/ToCopy";
import { joinCommand } from "./join";
import { MAKE_KEY } from "./ssh";
import { FORWARD, PORT, WAYS } from "../ways";

/** For a box that has no proxy yet. */
const GET_PROXY = "git clone https://github.com/elpyxyz/socks4mybox && cd socks4mybox";
/** Run on the box. Installs WireGuard if it is missing, and shows the box's key. */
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
      <p>
        Run this on the machine itself, in the folder of the proxy. It updates the proxy and lets
        the box join.
      </p>
      <ToCopy text={joinCommand(invitation)} />
      <p className="flex items-center gap-2" role="status">
        <span className={`size-2.5 flex-none rounded-full ${joined ? "bg-good" : "bg-warn"}`} />
        {joined
          ? `${name} has joined. Its first report comes within a minute or so.`
          : `Waiting for ${name} to join. This changes by itself.`}
      </p>
      <p className="text-new-small text-text-muted">
        No proxy on it yet? Run this first, and then the command above:
        <code className="mt-1 block font-sans text-text wrap-anywhere">{GET_PROXY}</code>
      </p>
      <p className="text-new-small text-text-muted">
        If Docker is missing there or needs sudo, put sudo in front of CONTROL_CENTER_HOST. That
        installs Docker too.
      </p>
      <p className="text-new-small text-text-muted">
        The command works once, for 15 minutes, and is not shown again. If you need another, choose
        New join code on the overview.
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
        You get a new command to run on the box. The one you got before stops working.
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
        It can no longer report here, and its join code stops working. The history stored of it is
        deleted, and you cannot get that back.
      </p>
      <p className="text-text-muted">
        The proxy on it keeps running, and its users can still use it. You can add the box again.
      </p>
    </Dialog>
  );
}
