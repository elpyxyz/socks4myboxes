import { useState } from "react";
import { addBox, newCode, removeBox, type Box, type Invitation, type Way } from "../api";
import { copyText } from "../clipboard";
import { Button } from "../components/Button";
import { Dialog, valueOf } from "../components/Dialog";
import { Icon } from "../components/Icon";
import { PLAIN, TextField } from "../components/TextField";
import { keepLoggedIn, MAKE_KEY } from "./ssh";
import { FORWARD, PORT, WAYS } from "./ways";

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
    <Dialog title="Add box" action="Get join code" onSubmit={add} onClose={onClose} tall>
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
          172.17.0.1 is the box, as Docker sees it. Without Docker, write 127.0.0.1 there and in the
          settings that follow.
        </p>
      </div>
    );
  if (way === "wireguard")
    return (
      <div className="grid gap-1.5">
        <TextField label="WireGuard public key of the box" name="key" maxLength={1000} {...PLAIN} />
        <p className="text-new-small text-text-muted">
          sudo ./deploy/wireguard.sh on the box shows it. The private key stays there.
        </p>
      </div>
    );
  if (way === "ssh")
    return (
      <div className="grid gap-1.5">
        <TextField label="SSH public key of the box" name="key" maxLength={1000} {...PLAIN} />
        <div className="flex items-center gap-2">
          <p className="flex-1 text-new-small text-text-muted">
            Copy the command that makes it. The private key stays on the box.
          </p>
          <CopyButton text={MAKE_KEY} />
        </div>
      </div>
    );
  return (
    <p className="text-text-muted">
      The box connects to port {PORT} of this server over the internet. Both sides show each other a
      certificate, so strangers get no further.
    </p>
  );
}

/** Whether there is something to set up on the box before it can use the code. */
export const needsSetUp = ({ tunnel, ssh }: Invitation) => !!(tunnel || ssh);

/** Before the code, for a box that joins through WireGuard or SSH. */
export function SetUpDialog({
  name,
  invitation: { tunnel, ssh },
  onNext,
  onClose,
}: Props & { name: string; invitation: Invitation; onNext: () => void }) {
  return (
    <Dialog
      title={tunnel ? `Tunnel for ${name}` : `SSH login for ${name}`}
      action="Next"
      onSubmit={async () => onNext()}
      onClose={onClose}
      tall
    >
      {tunnel && (
        <>
          <p>
            First connect the box to the private network. Run this in the proxy’s folder on the box.
          </p>
          <ToCopy
            text={`sudo ./deploy/wireguard.sh --address ${tunnel.address} --center-address ${tunnel.center_address} --center-key ${tunnel.center_key} --center-endpoint ${tunnel.center_endpoint}`}
          />
          <p className="text-text-muted">
            Only traffic to the control center goes through the tunnel. The box reaches nothing else
            there, and no other box.
          </p>
        </>
      )}
      {ssh && (
        <>
          <p>
            First let the box log in here. Run this on it. It sets up a service that stays
            connected.
          </p>
          <ToCopy text={keepLoggedIn(ssh)} />
          <p className="text-text-muted">
            The box can only report through this login. It cannot run commands or reach anything
            else on this server.
          </p>
          <p className="text-new-small text-text-muted">
            It needs systemd. 172.17.0.1 is the box, as Docker sees it. Without Docker, write
            127.0.0.1 there and in the settings that follow.
          </p>
        </>
      )}
    </Dialog>
  );
}

/** The only time a code is shown. */
export function CodeDialog({
  name,
  invitation: { code, host },
  onClose,
}: Props & { name: string; invitation: Invitation }) {
  const settings = `CONTROL_CENTER_HOST=${host}
CONTROL_CENTER_PORT=${PORT}
CONTROL_CENTER_JOIN_CODE=${code}
`;
  return (
    <Dialog title={`Join code for ${name}`} action="Done" onClose={onClose} tall>
      <p>On the box, put these lines into the proxy’s .env file in place of the ones there.</p>
      <ToCopy text={settings} />
      <p>Then run ./deploy/run.sh there. The box joins and shows up here within a minute.</p>
      <p className="text-text-muted">
        The code works once, for 15 minutes, and is not shown again. If you lose it, or the time
        runs out, get another one with New code.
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
