import { isCenter } from "../api";
import { DeleteAllCard } from "../boxes/DeleteDetails";
import { Tray } from "../components/Card";
import { Page } from "../components/Page";
import { useToast } from "../components/useToast";
import { PasswordCard } from "../settings/PasswordCard";
import { SecondFactorCard } from "../settings/SecondFactorCard";
import type { Proxy } from "../useProxy";

/** The settings of this dashboard. Those of a proxy are in its own web UI. */
export function SettingsPage({ proxy }: { proxy: Proxy }) {
  const [toast, say] = useToast();
  const center = isCenter(proxy.state) ? proxy.state : undefined;
  return (
    <Page proxy={proxy} page="settings" toast={toast}>
      <div className="grid max-w-[40rem] gap-5 phone:max-w-none">
        <Tray>
          <PasswordCard
            say={say}
            note={
              center
                ? "If you forget it, set another one on the server, as the README says."
                : "The proxy’s web UI has the same password, so this changes both. If you forget it, set a different UI_PASSWORD in the proxy’s .env file."
            }
          />
        </Tray>
        {center && (
          <Tray>
            <SecondFactorCard
              on={center.second_factor}
              onDone={async (text) => {
                say(text);
                await proxy.check();
              }}
            />
          </Tray>
        )}
        {center && (
          <Tray>
            <DeleteAllCard say={say} />
          </Tray>
        )}
        {!center && (
          <p className="text-text-muted">
            What a proxy lets programs do, and where it listens, is set in its own web UI. Manage on
            the{" "}
            <a className="text-accent hover:underline" href="#">
              overview
            </a>{" "}
            opens it.
          </p>
        )}
      </div>
    </Page>
  );
}
