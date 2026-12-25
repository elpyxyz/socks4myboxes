import type { LiveSettings } from "../api";
import { Card } from "../components/Card";
import { LiveForm, type CardProps } from "./LiveForm";
import { FieldSetting } from "./Setting";
import { useDraft, type Fields } from "./useDraft";

const toFields = (settings: LiveSettings): Fields => ({
  connections_per_user: String(settings.connections_per_user),
  connections_in_total: String(settings.connections_in_total),
  wrong_passwords: String(settings.wrong_passwords),
});

/** How much programs can do at once. */
export function LimitsCard({ settings, ...rest }: CardProps) {
  const draft = useDraft(toFields(settings.settings));
  const { connections_per_user, connections_in_total, wrong_passwords } = draft.fields;
  const connections = { type: "number", min: 1, max: settings.most_connections, required: true };
  return (
    <Card title="Limits" icon="total">
      <LiveForm
        draft={draft}
        defaults={toFields(settings.defaults)}
        values={{
          connections_per_user: Number(connections_per_user),
          connections_in_total: Number(connections_in_total),
          wrong_passwords: Number(wrong_passwords),
        }}
        {...rest}
      >
        <FieldSetting
          title="Connections per user"
          about="How many one user can have open at once."
          name="connections_per_user"
          draft={draft}
          {...connections}
        />
        <FieldSetting
          title="Connections in total"
          about={`For all users together. ${settings.most_connections} is the most the proxy has memory for.`}
          name="connections_in_total"
          draft={draft}
          {...connections}
        />
        <FieldSetting
          title="Wrong passwords a minute"
          about="After this many from one address, it has to wait, in the proxy, the web UI and here. Long passwords may be tried ten times as often."
          name="wrong_passwords"
          draft={draft}
          type="number"
          min={3}
          max={100}
          required
        />
      </LiveForm>
    </Card>
  );
}
