import { useState, type FormEvent } from "react";
import { changeOwnPassword, messageOf } from "../api";
import { Button } from "../components/Button";
import { Card } from "../components/Card";
import { TextField } from "../components/TextField";

const NEW = { type: "password", autoComplete: "new-password", required: true };

/** The password of this dashboard, which is also the one of the web UI. */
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
    <Card title="Password" icon="lock">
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
          At least 12 characters. The proxy’s web UI has the same password, so this changes both.
          Other browsers are logged out. If you forget it, set a different UI_PASSWORD in the
          proxy’s .env file.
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
