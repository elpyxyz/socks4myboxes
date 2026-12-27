import type { Center } from "../api";
import { DeleteAllCard } from "../boxes/DeleteDetails";
import { Tray } from "../components/Card";
import { Page } from "../components/Page";
import { useToast } from "../components/useToast";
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
      lead={{
        title: "Settings",
        about:
          "How you log in to this control center, and what it keeps. The settings of a box are not here, but in its own web UI.",
      }}
      toast={toast}
    >
      <div className="grid max-w-[40rem] gap-5 phone:max-w-none">
        <Tray>
          <PasswordCard say={say} />
        </Tray>
        <Tray>
          <SecondFactorCard
            on={center.second_factor}
            onDone={async (text) => {
              say(text);
              await server.check();
            }}
          />
        </Tray>
        <Tray>
          <DeleteAllCard say={say} />
        </Tray>
      </div>
    </Page>
  );
}
