import { useState, type ReactNode } from "react";
import type { Box, Center, Invitation } from "../../types";
import type { Server } from "../../useServer";
import { AddDialog, JoinDialog, NewCodeDialog, RemoveDialog } from "./BoxDialogs";

/** Which dialog is open, and for what. */
type Open = { what: "add" } | { what: "new code" | "remove"; box: Box };

/** What opens a dialog about a box, and the one that is open now. `say` shows a short message. */
export function useBoxDialogs(
  server: Server,
  center: Center,
  say: (text: string) => void,
): [(open: Open) => void, ReactNode] {
  const [open, setOpen] = useState<Open>();
  /** The box that is to join. This takes the place of the dialog that asked for it. */
  const [joining, setJoining] = useState<{ name: string; invitation: Invitation }>();
  const onClose = () => setOpen(undefined);

  async function showCode(name: string, invitation: Invitation) {
    await server.check(); // so that the list has the new code, which is not used yet
    setOpen(undefined);
    setJoining({ name, invitation });
  }
  async function removed(name: string) {
    say(`Removed ${name}`);
    await server.check();
  }

  const dialog = (
    <>
      {open?.what === "add" && <AddDialog onCode={showCode} onClose={onClose} />}
      {open?.what === "new code" && (
        <NewCodeDialog box={open.box} onCode={showCode} onClose={onClose} />
      )}
      {joining && (
        <JoinDialog
          {...joining}
          joined={center.boxes.some(
            ({ name, code_expires }) => name === joining.name && code_expires === 0,
          )}
          onClose={() => setJoining(undefined)}
        />
      )}
      {open?.what === "remove" && (
        <RemoveDialog box={open.box} onRemoved={removed} onClose={onClose} />
      )}
    </>
  );
  return [setOpen, dialog];
}
