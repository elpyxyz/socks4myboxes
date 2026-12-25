import type { LiveSettings } from "../api";
import { Card } from "../components/Card";
import { LiveForm, type CardProps } from "./LiveForm";
import { CODE, ChoiceSetting, FieldSetting } from "./Setting";
import { useDraft, type Fields } from "./useDraft";

const toFields = (settings: LiveSettings): Fields => ({
  anonymous: settings.anonymous,
  private_network: settings.private_network,
  block_networks: settings.block_networks.join("\n"),
  udp_address: settings.udp_address,
});

const fromFields = (fields: Fields) =>
  ({
    ...fields,
    block_networks: fields.block_networks!.split(/[\s,]+/).filter(Boolean),
  }) as Partial<LiveSettings>;

/** Who can use the proxy, and what they can reach through it. */
export function AccessCard({ settings, ...rest }: CardProps) {
  const { local, defaults } = settings;
  const draft = useDraft(toFields(settings.settings));
  const opens = draft.fields.anonymous === "anyone" && settings.settings.anonymous !== "anyone";
  const warning = local
    ? "Only this machine can reach the proxy now. If you open it to others later, they need no login either."
    : "Other machines can reach the proxy, so anyone who finds it can use your internet connection. What they do looks like it comes from you.";

  return (
    <Card title="Access" icon="shield">
      <p className="text-text-muted">
        Applies as soon as you save, to connections opened from then on.
      </p>
      <LiveForm
        draft={draft}
        defaults={toFields(defaults)}
        values={fromFields(draft.fields)}
        warning={opens ? warning : ""}
        {...rest}
      >
        <ChoiceSetting
          title="Use without a login"
          about={`Users can always log in as well.${local ? "" : " Other machines can reach the proxy now, so “this machine only” lets nobody in without a login."}`}
          name="anonymous"
          draft={draft}
          choices={{
            local: "On this machine only",
            anyone: "From any machine",
            never: "Never, always log in",
          }}
        />
        <ChoiceSetting
          title="Your own network"
          about="Whether programs can also reach this machine, your router and other computers on its network."
          name="private_network"
          draft={draft}
          choices={{ block: "Blocked, internet only", allow: "Allowed" }}
        />
        <FieldSetting
          title="Blocked addresses"
          about="Programs never reach these, one address or network per line. If this machine or your router has a public IP address, add it here."
          name="block_networks"
          draft={draft}
          lines={3}
        />
        <FieldSetting
          title="Address for UDP"
          about="The IP address programs reach this machine at. Change it only if TCP works from another machine but UDP does not."
          name="udp_address"
          draft={draft}
          {...CODE}
        />
      </LiveForm>
    </Card>
  );
}
