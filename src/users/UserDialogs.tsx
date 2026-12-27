import { Dialog, valueOf } from "../components/Dialog";
import { TextField } from "../components/TextField";
import { LOGIN_FIELD, PasswordField } from "./PasswordField";

/** What has the box do it. */
export interface UserActions {
  add: (name: string, password: string) => Promise<void>;
  change: (name: string, password: string) => Promise<void>;
  remove: (name: string) => Promise<void>;
}

interface Props {
  actions: UserActions;
  /** Something was changed; `text` says what. */
  onDone: (text: string) => Promise<void>;
  onClose: () => void;
}

export function AddDialog({ actions, onDone, onClose }: Props) {
  async function add(form: HTMLFormElement) {
    const name = valueOf(form, "name");
    await actions.add(name, valueOf(form, "password"));
    await onDone(`Added ${name}`);
  }
  return (
    <Dialog title="Add user" action="Add user" onSubmit={add} onClose={onClose}>
      <TextField label="Username" name="name" {...LOGIN_FIELD} />
      <PasswordField />
      <p className="text-text-muted">
        Each person or device that uses the proxy can have a user of its own. Copy the password
        before you save, as it is not shown again.
      </p>
    </Dialog>
  );
}

export function PasswordDialog({ actions, name, onDone, onClose }: Props & { name: string }) {
  async function change(form: HTMLFormElement) {
    await actions.change(name, valueOf(form, "password"));
    await onDone(`Changed the password of ${name}`);
  }
  return (
    <Dialog
      title={`Change password of ${name}`}
      action="Change password"
      onSubmit={change}
      onClose={onClose}
    >
      <PasswordField />
      <p className="text-text-muted">
        Copy the password before you save, as it is not shown again. The old one stops working, and
        this user’s open connections end.
      </p>
    </Dialog>
  );
}

export function RemoveDialog({
  actions,
  name,
  last,
  onDone,
  onClose,
}: Props & {
  name: string;
  /** Nobody can use the proxy without this user. */
  last: boolean;
}) {
  async function remove() {
    await actions.remove(name);
    await onDone(`Removed ${name}`);
  }
  return (
    <Dialog
      title={`Remove ${name}?`}
      action="Remove user"
      danger
      onSubmit={remove}
      onClose={onClose}
    >
      <p>
        They can no longer log in to the proxy, and their open connections end now. What is stored
        about them here stays until you delete their history or its time is up.
      </p>
      {last && <p>This is the last user. Without one, nobody can use the proxy.</p>}
    </Dialog>
  );
}
