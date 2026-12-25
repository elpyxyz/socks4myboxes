import type { State } from "../api";
import { Button } from "../components/Button";
import { bytes, counted } from "../format";
import { UserRow } from "./UserRow";

interface Props {
  state: State;
  onChange: (name: string) => void;
  onRemove: (name: string) => void;
}

export function UserList({ state, onChange, onRemove }: Props) {
  if (state.users.length === 0) return <p className="text-text-muted">{withoutUsers(state)}</p>;
  return (
    <ul>
      {state.users.map((name) => (
        <UserRow key={name} name={name} about={usageOf(name, state)}>
          <Button
            look="small"
            aria-label={`Change password of ${name}`}
            onClick={() => onChange(name)}
          >
            Change password
          </Button>
          <Button look="smallDanger" aria-label={`Remove ${name}`} onClick={() => onRemove(name)}>
            Remove
          </Button>
        </UserRow>
      ))}
    </ul>
  );
}

function withoutUsers({ needs_login, local }: State): string {
  if (needs_login) return "Nobody can use the proxy yet. Add a user to let the first program in.";
  const programs = local
    ? "Programs on the proxy’s machine"
    : "All programs that can reach the proxy";
  return `${programs} can use it without a login. Add a user to give a program one of its own.`;
}

/** What a user has open now, and what they used before. */
function usageOf(name: string, { connections, usage }: State): string {
  const open = connections.filter(({ user }) => user === name);
  const live = open.reduce((sum, { sent, received }) => sum + sent + received, 0);
  const now = open.length
    ? `${counted(open.length, "connection")} open, ${bytes(live)} so far`
    : "Not connected";
  // A user can be called "constructor", which every object has.
  const past = Object.hasOwn(usage, name) ? usage[name] : undefined;
  return past ? `${now}, ${bytes(past.sent + past.received)} in the last year` : now;
}
