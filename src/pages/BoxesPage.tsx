import { useState } from "react";
import type { Box, Center, Invitation } from "../api";
import { AddDialog, JoinDialog, NewCodeDialog, RemoveDialog } from "../boxes/BoxDialogs";
import { BoxList } from "../boxes/BoxList";
import { Button } from "../components/Button";
import { Card, Tray } from "../components/Card";
import { Icon } from "../components/Icon";
import { Page } from "../components/Page";
import { useToast } from "../components/useToast";
import type { Server } from "../useServer";

/** Which dialog is open, and for what. */
type Open = { what: "add" } | { what: "new code" | "remove"; box: Box };

interface Props {
  server: Server;
  center: Center;
  /** The address is that of a box that is not there. */
  gone: boolean;
}

/** The first page of the control center: all boxes. */
export function BoxesPage({ server, center, gone }: Props) {
  const [open, setOpen] = useState<Open>();
  /** The box that is to join. This takes the place of the dialog that asked for it. */
  const [joining, setJoining] = useState<{ name: string; invitation: Invitation }>();
  const [toast, say] = useToast();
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

  return (
    <Page server={server} title="Overview" page="" toast={toast}>
      {gone && <p className="text-warn">The box of this address is not here any more.</p>}
      <Tray>
        <Card
          title="Your boxes"
          icon="connect"
          action={
            <Button onClick={() => setOpen({ what: "add" })}>
              <Icon name="add" />
              Add box
            </Button>
          }
        >
          <BoxList
            center={center}
            onNewCode={(box) => setOpen({ what: "new code", box })}
            onRemove={(box) => setOpen({ what: "remove", box })}
          />
        </Card>
      </Tray>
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
    </Page>
  );
}
