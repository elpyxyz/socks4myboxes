import type { Center } from "../api";
import { AddButton } from "../boxes/AddButton";
import { HowToConnect } from "../boxes/HowToConnect";
import { useBoxDialogs } from "../boxes/useBoxDialogs";
import { Page } from "../components/Page";
import { useToast } from "../components/useToast";
import type { Server } from "../useServer";

/** How another box gets here. */
export function ConnectPage({ server, center }: { server: Server; center: Center }) {
  const [toast, say] = useToast();
  const [openDialog, dialog] = useBoxDialogs(server, center, say);
  return (
    <Page
      server={server}
      title="Connect a box"
      page="connect"
      head={{
        title: "Connect a box",
        about:
          "A box is a machine that runs the SOCKS4MyBOX proxy. Once it is connected, you see here how it is doing.",
      }}
      toast={toast}
    >
      <HowToConnect
        title="Add a box in three steps"
        addButton={<AddButton onClick={() => openDialog({ what: "add" })} />}
      />
      {dialog}
    </Page>
  );
}
