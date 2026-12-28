import type { Center } from "../types";
import { AddButton } from "../boxes/joining/AddButton";
import { BoxList } from "../boxes/BoxList";
import { HowToConnect } from "../boxes/joining/HowToConnect";
import { summaryOf } from "../boxes/status";
import { useBoxDialogs } from "../boxes/joining/useBoxDialogs";
import { Card, Tray } from "../components/page/Card";
import { Meanings } from "../components/text/Meanings";
import { Page } from "../components/page/Page";
import { useToast } from "../components/page/useToast";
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

interface Props {
  server: Server;
  center: Center;
  /** The address is that of a box that is not there. */
  gone: boolean;
}

/** The first page of the control center: all boxes. */
export function BoxesPage({ server, center, gone }: Props) {
  const [toast, say] = useToast();
  const [openDialog, dialog] = useBoxDialogs(server, center, say);
  const addButton = <AddButton onClick={() => openDialog({ what: "add" })} />;
  return (
    <Page
      server={server}
      title="Overview"
      page=""
      head={{
        ...summaryOf(center.boxes, center.now),
        actions: center.boxes.length > 0 && addButton,
      }}
      toast={toast}
    >
      {gone && (
        <p className="mb-6 text-warn">
          The box of this address is not here any more. You may have removed it.
        </p>
      )}
      {center.boxes.length === 0 ? (
        <HowToConnect title="Add your first box" addButton={addButton} />
      ) : (
        <Tray>
          <Card
            title="Your boxes"
            icon="connect"
            about="Every machine that runs your proxy, and how it is doing. Open one to see its users and to change things on it."
          >
            <BoxList
              center={center}
              onNewCode={(box) => openDialog({ what: "new code", box })}
              onRemove={(box) => openDialog({ what: "remove", box })}
            />
          </Card>
          <Card title="What the words mean">
            <Meanings of={WORDS} />
          </Card>
        </Tray>
      )}
      {dialog}
    </Page>
  );
}
