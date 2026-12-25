import type { ReactNode } from "react";

interface Props {
  name: string;
  /** What to show for the name, if not the name. */
  called?: string;
  about: ReactNode;
  /** The buttons. */
  children: ReactNode;
}

export function UserRow({ name, called = name, about, children }: Props) {
  return (
    <li className="flex items-center gap-4 border-t border-border py-[0.9rem] last:pb-0 mobile:flex-wrap mobile:gap-y-2.5">
      <span
        className="grid size-11 flex-none place-items-center rounded-new-control bg-surface-2 font-bold text-accent"
        aria-hidden="true"
      >
        {monogram(name)}
      </span>
      <div className="min-w-0 flex-1">
        <h3 className="text-new-large-bold wrap-anywhere">{called}</h3>
        <p className="text-text-muted">{about}</p>
      </div>
      <div className="flex flex-none flex-wrap gap-2 mobile:w-full">{children}</div>
    </li>
  );
}

/** Two letters that stand for a user, like S4 for this program. */
export function monogram(name: string): string {
  const [first = "", second] = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const [a = "?", b = ""] = first;
  return a.toUpperCase() + (second ? [...second][0]!.toUpperCase() : b.toLowerCase());
}
