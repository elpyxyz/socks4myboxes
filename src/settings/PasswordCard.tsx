import type { FormEvent } from "react";
import { changeOwnPassword } from "../api";
import { Button } from "../components/form/Button";
import { Card } from "../components/page/Card";
import { ErrorLine } from "../components/text/ErrorLine";
import { TextField } from "../components/form/TextField";
import { useBusy } from "../useBusy";

const NEW = { type: "password", autoComplete: "new-password", required: true };

/** The password of the control center. */
export function PasswordCard({ say }: { say: (text: string) => void }) {
  const { busy, error, run } = useBusy();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    // Read from the fields when needed, so that no password is kept anywhere else.
    const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
    void run(async () => {
      if (field("new").value !== field("again").value) {
        field("again").select();
        throw new Error("The two new passwords are not the same.");
      }
      await changeOwnPassword(field("current").value, field("new").value);
      form.reset();
      say("Changed the password");
    });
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
        <ErrorLine text={error} />
        <Button type="submit" className="justify-self-start phone:justify-self-stretch" busy={busy}>
          Change password
        </Button>
      </form>
    </Card>
  );
}
