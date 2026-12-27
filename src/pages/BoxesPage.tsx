import { useState } from "react";
import type { Box, Center, Invitation } from "../api";
import { AddDialog, JoinDialog, NewCodeDialog, RemoveDialog } from "../boxes/BoxDialogs";
import { BoxList } from "../boxes/BoxList";
import { FirstVisit } from "../boxes/FirstVisit";
import { summaryOf } from "../boxes/status";
import { Button } from "../components/Button";
import { Card, Tray } from "../components/Card";
import { Icon } from "../components/Icon";
import { Meanings } from "../components/Meanings";
import { Page } from "../components/Page";
import { useToast } from "../components/useToast";
import type { Server } from "../useServer";

const WORDS: [string, string][] = [
  ["Box", "A machine that runs the SOCKS4MyBOX proxy. Your devices go online through it."],
  [
    "Report",
    "What a box sends here every minute about how it is doing. The box always calls the control center, never the other way round.",
  ],
  [
    "User",
    "A name and a password for the proxy on one box. You can make one for each person or each device.",
  ],
  [
    "Connection",
    "One line from a device, through the box, to one site. Opening a single web page often makes several.",
  ],
];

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

  const addButton = (
    <Button onClick={() => setOpen({ what: "add" })}>
      <Icon name="add" />
      Add box
    </Button>
  );
  return (
    <Page
      server={server}
      title="Overview"
      page=""
      lead={summaryOf(center.boxes, center.now)}
      toast={toast}
    >
      {gone && (
        <p className="text-warn">
          The box of this address is not here any more. You may have removed it.
        </p>
      )}
      {center.boxes.length === 0 ? (
        <FirstVisit addButton={addButton} />
      ) : (
        <>
          <Tray>
            <Card
              title="Your boxes"
              icon="connect"
              about="Every machine that runs your proxy, and how it is doing. Open one to see its users and to change things on it."
              action={addButton}
            >
              <BoxList
                center={center}
                onNewCode={(box) => setOpen({ what: "new code", box })}
                onRemove={(box) => setOpen({ what: "remove", box })}
              />
            </Card>
          </Tray>
          <Tray>
            <Card title="What the words mean">
              <Meanings of={WORDS} />
            </Card>
          </Tray>
        </>
      )}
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
