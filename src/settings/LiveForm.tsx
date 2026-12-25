import { useState, type FormEvent, type ReactNode } from "react";
import { messageOf, saveSettings, type LiveSettings, type Settings } from "../api";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import type { Draft, Fields } from "./useDraft";

/** What the cards of this page need to know. */
export interface CardProps {
  settings: Settings;
  /** The proxy has answered with new settings. */
  onSettings: (settings: Settings) => void;
  /** Show a short message. */
  say: (text: string) => void;
}

interface Props extends Pick<CardProps, "onSettings" | "say"> {
  draft: Draft;
  defaults: Fields;
  /** What is in the fields, as the proxy wants it. */
  values: Partial<LiveSettings>;
  /** Ask with this before saving, or "" to save at once. */
  warning?: string;
  children: ReactNode;
}

/** A form for settings that apply as soon as they are saved. */
export function LiveForm(props: Props) {
  const { draft, defaults, values, warning = "", onSettings, say, children } = props;
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);

  async function save() {
    onSettings(await saveSettings(values));
    draft.fill();
    say("Saved the settings");
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError("");
    if (warning) return setAsking(true);
    setBusy(true);
    try {
      await save();
    } catch (error) {
      setError(messageOf(error));
    } finally {
      setBusy(false);
    }
  }

  function useDefaults() {
    const same = Object.entries(defaults).every(([name, value]) => draft.fields[name] === value);
    draft.fill(defaults);
    setError("");
    say(same ? "These are the defaults already." : "Filled in the defaults. Save to use them.");
  }

  return (
    <>
      <form className="@container flex grow flex-col" onSubmit={submit}>
        {children}
        <p className="pb-4 wrap-anywhere text-bad empty:hidden" role="alert">
          {error}
        </p>
        <div className="mt-auto flex justify-end gap-2 border-t border-border pt-5">
          <Button look="quiet" className="phone:grow" onClick={useDefaults}>
            Defaults
          </Button>
          <Button type="submit" className="phone:grow" busy={busy}>
            Save
          </Button>
        </div>
      </form>
      {asking && (
        <Dialog
          title="Let anyone in without a login?"
          action="Let anyone in"
          onSubmit={save}
          onClose={() => setAsking(false)}
        >
          <p>{warning}</p>
        </Dialog>
      )}
    </>
  );
}
