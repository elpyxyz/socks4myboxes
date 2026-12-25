import { useState } from "react";
import { addBox, newCode, removeBox, type Box, type Way } from "../api";
import { copyText } from "../clipboard";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import { Icon } from "../components/Icon";
import { TextField } from "../components/TextField";

const WAYS: { way: Way; title: string; about: string }[] = [
  { way: "wireguard", title: "WireGuard", about: "The usual way." },
  { way: "ssh", title: "SSH", about: "If WireGuard is not possible." },
  { way: "tunnel", title: "My own SSH tunnel", about: "One you already keep running." },
];
/** For a tunnel of yours: where the control center will wait for boxes. */
const FORWARD = "-L 127.0.0.1:7443:127.0.0.1:7443";
const PLAIN = { autoComplete: "off", autoCapitalize: "none", spellCheck: false, required: true };

interface Props {
  onClose: () => void;
}
interface WithCode extends Props {
  /** Shows the code, in place of this dialog. */
  onCode: (name: string, code: string) => Promise<void>;
}

/** What is in a field, or "" if the way that is chosen has no such field. */
const valueOf = (form: HTMLFormElement, name: string) =>
  (form.elements.namedItem(name) as HTMLInputElement | null)?.value ?? "";

export function AddDialog({ onCode, onClose }: WithCode) {
  const [way, setWay] = useState<Way>("wireguard");

  async function add(form: HTMLFormElement) {
    const name = valueOf(form, "name").trim();
    await onCode(name, await addBox(name, way, valueOf(form, "key")));
  }

  return (
    <Dialog title="Add box" action="Get join code" onSubmit={add} onClose={onClose} tall>
      <TextField label="Name" name="name" maxLength={40} {...PLAIN} />
      <fieldset className="grid auto-rows-fr gap-2">
        <legend className="mb-1.5">How it connects</legend>
        {WAYS.map(({ way: each, title, about }) => (
          <label
            key={each}
            className="flex cursor-pointer gap-3 rounded-new-control border border-border bg-surface-2 p-3 has-checked:border-accent"
          >
            <input
              className="size-5 flex-none accent-accent"
              type="radio"
              name="way"
              aria-label={title}
              checked={way === each}
              onChange={() => setWay(each)}
            />
            <span>
              {title}
              <span className="block text-new-small text-text-muted">{about}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {/* The key makes a new field, so that no key of the other kind is left in it. */}
      <Needs key={way} way={way} />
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
          The box then finds the control center at 127.0.0.1:7443, through your tunnel.
        </p>
      </div>
    );
  const [label, about] =
    way === "wireguard"
      ? [
          "WireGuard public key of the box",
          "Paste only the public key. The private key stays on the box and is never sent anywhere.",
        ]
      : [
          "SSH public key of the box",
          "An Ed25519 key, made for this box only. Paste the line from its .pub file.",
        ];
  return (
    <div className="grid gap-1.5">
      <TextField label={label} name="key" maxLength={1000} {...PLAIN} />
      <p className="text-new-small text-text-muted">{about}</p>
    </div>
  );
}

/** The only time a code is shown. */
export function CodeDialog({ name, code, onClose }: Props & { name: string; code: string }) {
  return (
    <Dialog
      title={`Join code for ${name}`}
      action="Done"
      onSubmit={async () => {}}
      onClose={onClose}
      tall
      noCancel
    >
      <p>Enter this code on the box. It works once, for 15 minutes.</p>
      <div className="flex items-center gap-3 rounded-new-control bg-surface-2 p-4">
        <code className="min-w-0 flex-1 font-sans text-new-large-bold">{code}</code>
        <CopyButton text={code} />
      </div>
      <p className="text-text-muted">
        It is not shown again. If you lose it, or the time runs out, get another one with New code.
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
      <p>The code you got before stops working.</p>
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
    <Dialog title={`Remove ${box.name}?`} action="Remove box" onSubmit={remove} onClose={onClose}>
      <p>
        Its join code stops working now. The proxy on it keeps running, and you can add it again.
      </p>
    </Dialog>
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
