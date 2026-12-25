import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { messageOf } from "../api";
import { Button } from "./Button";

interface Props {
  title: string;
  /** What the button that does it says. */
  action: string;
  /** Does it. If this throws, the dialog stays open and says why. Left out if there is
      nothing to decide, only to read: then there is no Cancel either. */
  onSubmit?: (form: HTMLFormElement) => Promise<void>;
  /** The dialog has closed, whether anything was done or not. */
  onClose: () => void;
  /** It cannot be undone. */
  danger?: boolean;
  /** As high as the others of this kind, so that nothing jumps from one to the next. */
  tall?: boolean;
  children: ReactNode;
}

/** What is in a field of the form, or "" if it has no such field. */
export const valueOf = (form: HTMLFormElement, name: string) =>
  (form.elements.namedItem(name) as HTMLInputElement | null)?.value ?? "";

/** A question in front of the page. It is open for as long as it is rendered. */
export function Dialog({ title, action, onSubmit, onClose, danger, tall, children }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!dialog.current!.open) dialog.current!.showModal();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await onSubmit?.(event.currentTarget);
      dialog.current?.close(); // which also gives the focus back
    } catch (error) {
      setError(messageOf(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[min(27rem,100%-2rem)] overflow-auto rounded-new-panel bg-surface-1 p-6 text-text backdrop:bg-bg/80 mobile:mt-4 mobile:p-5"
      aria-labelledby={titleId}
      // Wait for the answer, or nobody would see an error in it.
      onCancel={(event) => busy && event.preventDefault()}
      onClose={onClose}
    >
      <form className={`flex flex-col gap-4 ${tall ? "min-h-[41.125rem]" : ""}`} onSubmit={submit}>
        <h2 id={titleId} className="text-new-heading wrap-anywhere">
          {title}
        </h2>
        {children}
        <p className="text-bad empty:hidden" role="alert">
          {error}
        </p>
        <div className="mt-auto flex justify-end gap-2">
          {onSubmit && (
            <Button
              look="quiet"
              className="mobile:grow"
              busy={busy}
              onClick={() => busy || dialog.current!.close()}
            >
              Cancel
            </Button>
          )}
          <Button
            type="submit"
            look={danger ? "danger" : "accent"}
            className="mobile:grow"
            busy={busy}
          >
            {action}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
