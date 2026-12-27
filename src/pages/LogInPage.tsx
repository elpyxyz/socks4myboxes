import { useState, type FormEvent } from "react";
import { logIn, messageOf } from "../api";
import { Button } from "../components/Button";
import { Header } from "../components/Header";
import { Panel } from "../components/Panel";
import { CodeField, TextField } from "../components/TextField";
import type { Server } from "../useServer";
import { useTitle } from "../useTitle";

export function LogInPage({ server }: { server: Server }) {
  useTitle("Log in");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  /** It asks for a code too, if there is a second factor. */
  const [needsCode, setNeedsCode] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    // Read from the fields when needed, so that the password is not kept anywhere else.
    const fields = event.currentTarget.elements;
    const password = fields.namedItem("password") as HTMLInputElement;
    const code = fields.namedItem("code") as HTMLInputElement | null;
    setBusy(true);
    setError("");
    try {
      if (await logIn(password.value, code?.value))
        await server.check(); // which shows the next page
      else setNeedsCode(true);
    } catch (error) {
      setError(messageOf(error));
      (code ?? password).select();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Header running={!server.problem} />
      <Panel title="Log in">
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
          <p className="text-bad empty:hidden" role="alert">
            {server.problem || error}
          </p>
          <Button type="submit" busy={busy}>
            Log in
          </Button>
          <p className="text-new-small text-text-muted">
            You got the password when you installed the control center. If you no longer have it,
            you can set another one on the server, as the README says.
          </p>
        </form>
      </Panel>
    </>
  );
}
