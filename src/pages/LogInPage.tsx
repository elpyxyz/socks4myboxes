import { useState, type FormEvent } from "react";
import { logIn, messageOf } from "../api";
import { Button } from "../components/Button";
import { Header } from "../components/Header";
import { Panel } from "../components/Panel";
import { CodeField, TextField } from "../components/TextField";
import type { Proxy } from "../useProxy";

export function LogInPage({ proxy }: { proxy: Proxy }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  /** The control center asks for a code too, if it has a second factor. */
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
        await proxy.check(); // which shows the next page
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
      <Header running={!proxy.problem} />
      <Panel title="Log in">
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
            {proxy.problem || error}
          </p>
          <Button type="submit" busy={busy}>
            Log in
          </Button>
        </form>
      </Panel>
    </>
  );
}
