import { useState, type FormEvent } from "react";
import { changeOwnPassword, messageOf } from "../api";
import { Button } from "../components/Button";
import { Card } from "../components/Card";
import { TextField } from "../components/TextField";

const NEW = { type: "password", autoComplete: "new-password", required: true };

/** The password of the control center. */
export function PasswordCard({ say }: { say: (text: string) => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    // Read from the fields when needed, so that no password is kept anywhere else.
    const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
    if (field("new").value !== field("again").value) {
      setError("The two new passwords are not the same.");
      field("again").select();
      return;
    }
    setBusy(true);
    setError("");
    try {
      await changeOwnPassword(field("current").value, field("new").value);
      form.reset();
      say("Changed the password");
    } catch (error) {
      setError(messageOf(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card
      title="Password"
      icon="lock"
      about="What you log in to this control center with. The users of your boxes have passwords of their own."
    >
      <form className="grid gap-4" onSubmit={submit}>
        <TextField
          label="Current password"
          name="current"
          type="password"
          autoComplete="current-password"
          required
        />
        <TextField label="New password" name="new" minLength={12} maxLength={1000} {...NEW} />
        <TextField label="New password again" name="again" {...NEW} />
        <p className="text-text-muted">
          Take at least 12 characters. All other browsers that are logged in now are logged out. If
          you ever forget it, you can set another one on the server, as the README says.
        </p>
        <p className="text-bad empty:hidden" role="alert">
          {error}
        </p>
        <Button type="submit" className="justify-self-start phone:justify-self-stretch" busy={busy}>
          Change password
        </Button>
      </form>
    </Card>
  );
}
