import type { State } from "../api";
import { Tray } from "../components/Card";
import { Page } from "../components/Page";
import { useToast } from "../components/useToast";
import { AccessCard } from "../settings/AccessCard";
import { ExportCard } from "../settings/ExportCard";
import { LimitsCard } from "../settings/LimitsCard";
import { PasswordCard } from "../settings/PasswordCard";
import { RestartCard } from "../settings/RestartCard";
import { useSettings } from "../settings/useSettings";
import type { Proxy } from "../useProxy";

/** What one box lets programs do, and where it listens. */
export function SettingsPage({ proxy, state }: { proxy: Proxy; state: State }) {
  const { settings, setSettings, load } = useSettings();
  const [toast, say] = useToast();
  const card = settings && { settings, onSettings: setSettings, say };

  return (
    <Page proxy={proxy} page="settings" toast={toast}>
      {card ? (
        <div className="grid grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-2 max-[1024px]:grid-cols-1 phone:gap-10">
          <Tray stacked>
            <AccessCard {...card} />
            <ExportCard />
            <PasswordCard say={say} />
          </Tray>
          <Tray stacked>
            {settings.restart && (
              <RestartCard
                settings={settings}
                hasUsers={state.users.length > 0}
                load={load}
                say={say}
              />
            )}
            <LimitsCard {...card} />
          </Tray>
        </div>
      ) : (
        <p className="text-text-muted">Loading the settings…</p>
      )}
    </Page>
  );
}
