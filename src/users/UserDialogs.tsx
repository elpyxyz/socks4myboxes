import { addUser, changePassword, removeUser } from "../api";
import { Dialog } from "../components/Dialog";
import { TextField } from "../components/TextField";
import { LOGIN_FIELD, PasswordField } from "./PasswordField";

interface Props {
  /** Something was changed; `text` says what. */
  onDone: (text: string) => Promise<void>;
  onClose: () => void;
}

const valueOf = (form: HTMLFormElement, name: string) =>
  (form.elements.namedItem(name) as HTMLInputElement).value;

export function AddDialog({ onDone, onClose }: Props) {
  async function add(form: HTMLFormElement) {
    const name = valueOf(form, "name");
    await addUser(name, valueOf(form, "password"));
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

export function PasswordDialog({ name, onDone, onClose }: Props & { name: string }) {
  async function change(form: HTMLFormElement) {
    await changePassword(name, valueOf(form, "password"));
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
    await removeUser(name);
    await onDone(`Removed ${name}`);
  }
  return (
    <Dialog title={`Remove ${name}?`} action="Remove user" onSubmit={remove} onClose={onClose}>
      <p>Their login stops working and their open connections end now.</p>
      {last && <p>This is the last user. Without one, nobody can use the proxy.</p>}
    </Dialog>
  );
}
