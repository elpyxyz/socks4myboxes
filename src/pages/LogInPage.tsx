import { useState, type FormEvent } from "react";
import { logIn } from "../api";
import { Button } from "../components/form/Button";
import { ErrorLine } from "../components/text/ErrorLine";
import { Panel } from "../components/page/Panel";
import { CodeField, TextField } from "../components/form/TextField";
import { useBusy } from "../useBusy";
import type { Server } from "../useServer";
import { useTitle } from "../useTitle";

export function LogInPage({ server }: { server: Server }) {
  useTitle("Log in");
  const { busy, error, run } = useBusy();
  /** It asks for a code too, if there is a second factor. */
  const [needsCode, setNeedsCode] = useState(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Read from the fields when needed, so that the password is not kept anywhere else.
    const fields = event.currentTarget.elements;
    const password = fields.namedItem("password") as HTMLInputElement;
    const code = fields.namedItem("code") as HTMLInputElement | null;
    void run(async () => {
      try {
        if (await logIn(password.value, code?.value))
          await server.check(); // which shows the next page
        else setNeedsCode(true);
      } catch (error) {
        (code ?? password).select();
        throw error;
      }
    });
  }

  return (
    <Panel running={!server.problem} title="Log in">
      <p className="text-text-muted">
        From here you watch and manage your boxes, the machines that run your SOCKS4MyBOX proxy.
      </p>
      <form className="grid gap-5" onSubmit={submit}>
        <TextField
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          autoFocus
        />
        {needsCode && (
          <div className="grid gap-1.5">
            <CodeField label="Code" autoFocus />
            <p className="text-new-small text-text-muted">
              The 6 digits that the app on your phone shows now.
            </p>
          </div>
        )}
        <ErrorLine text={server.problem || error} />
        <Button type="submit" busy={busy}>
          Log in
        </Button>
        <p className="text-new-small text-text-muted">
          You got the password when you installed the control center. If you no longer have it, you
          can set another one on the server, as the README says.
        </p>
      </form>
    </Panel>
  );
}
