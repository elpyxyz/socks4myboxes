import type { State } from "../api";
import { Button } from "../components/Button";
import { bytes, counted } from "../format";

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
        <li
          key={name}
          className="flex items-center gap-4 border-t border-border py-[0.9rem] last:pb-0 mobile:flex-wrap mobile:gap-y-2.5"
        >
          <span
            className="grid size-11 flex-none place-items-center rounded-new-control bg-surface-2 font-bold text-accent"
            aria-hidden="true"
          >
            {monogram(name)}
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="text-new-large-bold wrap-anywhere">{name}</h3>
            <p className="text-text-muted">{usageOf(name, state)}</p>
          </div>
          <div className="flex flex-none gap-2 mobile:w-full">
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
          </div>
        </li>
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

/** Two letters that stand for a user, like S4 for this program. */
export function monogram(name: string): string {
  const [first = "", second] = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const [a = "?", b = ""] = first;
  return a.toUpperCase() + (second ? [...second][0]!.toUpperCase() : b.toLowerCase());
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
