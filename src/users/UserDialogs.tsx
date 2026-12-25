import { addUser, changePassword, removeUser } from "../api";
import { Dialog, valueOf } from "../components/Dialog";
import { TextField } from "../components/TextField";
import { LOGIN_FIELD, PasswordField } from "./PasswordField";

/** Who carries it out. By default that is the proxy on this machine. */
export interface UserActions {
  add: (name: string, password: string) => Promise<void>;
  change: (name: string, password: string) => Promise<void>;
  remove: (name: string) => Promise<void>;
}
const HERE: UserActions = { add: addUser, change: changePassword, remove: removeUser };

interface Props {
  actions?: UserActions;
  /** Something was changed; `text` says what. */
  onDone: (text: string) => Promise<void>;
  onClose: () => void;
}

export function AddDialog({ actions = HERE, onDone, onClose }: Props) {
  async function add(form: HTMLFormElement) {
    const name = valueOf(form, "name");
    await actions.add(name, valueOf(form, "password"));
    await onDone(`Added ${name}`);
  }
  return (
    <Dialog title="Add user" action="Add user" onSubmit={add} onClose={onClose}>
      <TextField label="Username" name="name" {...LOGIN_FIELD} />
      <PasswordField />
      <p className="text-text-muted">Copy the password before you save. It is not shown again.</p>
    </Dialog>
  );
}

export function PasswordDialog({
  actions = HERE,
  name,
  onDone,
  onClose,
}: Props & { name: string }) {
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
        Copy the password before you save. This user’s open connections end.
      </p>
    </Dialog>
  );
}

export function RemoveDialog({
  actions = HERE,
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
      <p>Their login stops working and their open connections end now.</p>
      {last && <p>This is the last user. Without one, nobody can use the proxy.</p>}
    </Dialog>
  );
}
