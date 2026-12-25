import { useState, type FormEvent } from "react";
import { logIn, messageOf } from "../api";
import { Button } from "../components/Button";
import { Header } from "../components/Header";
import { Panel } from "../components/Panel";
import { TextField } from "../components/TextField";
import type { Proxy } from "../useProxy";

export function LogInPage({ proxy }: { proxy: Proxy }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    // Read from the field when needed, so that the password is not kept anywhere else.
    const field = event.currentTarget.elements.namedItem("password") as HTMLInputElement;
    setBusy(true);
    setError("");
    try {
      await logIn(field.value);
      await proxy.check(); // which shows the next page
    } catch (error) {
      setError(messageOf(error));
      field.select();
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
