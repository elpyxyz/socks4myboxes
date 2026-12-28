import type { Center } from "../types";
import { DeleteAllCard } from "../boxes/DeleteDetails";
import { Beside, Column, Tray } from "../components/page/Card";
import { Page } from "../components/page/Page";
import { useToast } from "../components/page/useToast";
import { PasswordCard } from "../settings/PasswordCard";
import { SecondFactorCard } from "../settings/SecondFactorCard";
import type { Server } from "../useServer";

/** The settings of the control center. Those of a box are in its own web UI. */
export function SettingsPage({ server, center }: { server: Server; center: Center }) {
  const [toast, say] = useToast();
  return (
    <Page
      server={server}
      title="Settings"
      page="settings"
      head={{
        title: "Settings",
        about:
          "How you log in to this control center, and what it keeps. The settings of a box are not here, but in its own web UI.",
      }}
      toast={toast}
    >
      <Tray>
        <Beside>
          <Column>
            <PasswordCard say={say} />
          </Column>
          <Column>
            <SecondFactorCard
              on={center.second_factor}
              onDone={async (text) => {
                say(text);
                await server.check();
              }}
            />
            <DeleteAllCard say={say} />
          </Column>
        </Beside>
      </Tray>
    </Page>
  );
}
