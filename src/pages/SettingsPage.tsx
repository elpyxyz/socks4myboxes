import { Tray } from "../components/Card";
import { Page } from "../components/Page";
import { useToast } from "../components/useToast";
import { PasswordCard } from "../settings/PasswordCard";
import type { Proxy } from "../useProxy";

/** The settings of this dashboard. Those of a proxy are in its own web UI. */
export function SettingsPage({ proxy }: { proxy: Proxy }) {
  const [toast, say] = useToast();
  return (
    <Page proxy={proxy} page="settings" toast={toast}>
      <div className="grid max-w-[40rem] gap-5 phone:max-w-none">
        <Tray>
          <PasswordCard say={say} />
        </Tray>
        <p className="text-text-muted">
          What a proxy lets programs do, and where it listens, is set in its own web UI. Manage on
          the{" "}
          <a className="text-accent hover:underline" href="#">
            overview
          </a>{" "}
          opens it.
        </p>
      </div>
    </Page>
  );
}
