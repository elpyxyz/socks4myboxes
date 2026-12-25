import { useState } from "react";
import type { Box, Center, Invitation } from "../api";
import {
  AddDialog,
  CodeDialog,
  NewCodeDialog,
  RemoveDialog,
  SshDialog,
  TunnelDialog,
} from "../boxes/BoxDialogs";
import { BoxList } from "../boxes/BoxList";
import { Button } from "../components/Button";
import { Card, Tray } from "../components/Card";
import { Icon } from "../components/Icon";
import { Page } from "../components/Page";
import { useToast } from "../components/useToast";
import type { Proxy } from "../useProxy";

/** Which dialog is open, and for what. */
type Open = { what: "add" } | { what: "new code" | "remove"; box: Box };

type Code = { name: string; invitation: Invitation };

/** The first page of the control center: all boxes. */
export function BoxesPage({ proxy, center }: { proxy: Proxy; center: Center }) {
  const [open, setOpen] = useState<Open>();
  /** The join code to show. It takes the place of the dialog that asked for it. */
  const [code, setCode] = useState<Code>();
  /** The same, while you set up the way in that the box needs first. */
  const [before, setBefore] = useState<Code>();
  const [toast, say] = useToast();
  const onClose = () => setOpen(undefined);

  async function showCode(name: string, invitation: Invitation) {
    setOpen(undefined);
    (invitation.tunnel || invitation.ssh ? setBefore : setCode)({ name, invitation });
    await proxy.check();
  }
  async function removed(name: string) {
    say(`Removed ${name}`);
    await proxy.check();
  }

  return (
    <Page proxy={proxy} page="" toast={toast}>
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
      {before?.invitation.tunnel && (
        <TunnelDialog
          name={before.name}
          tunnel={before.invitation.tunnel}
          onNext={() => setCode(before)}
          onClose={() => setBefore(undefined)}
        />
      )}
      {before?.invitation.ssh && (
        <SshDialog
          name={before.name}
          login={before.invitation.ssh}
          onNext={() => setCode(before)}
          onClose={() => setBefore(undefined)}
        />
      )}
      {code && <CodeDialog {...code} onClose={() => setCode(undefined)} />}
      {open?.what === "remove" && (
        <RemoveDialog box={open.box} onRemoved={removed} onClose={onClose} />
      )}
    </Page>
  );
}
