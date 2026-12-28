import type { ReactNode } from "react";
import { Monogram } from "../components/Monogram";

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
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2.5 border-t border-border py-[0.9rem] last:pb-0">
      <Monogram name={name} />
      <div className="min-w-0 flex-[1_1_16rem] phone:basis-40">
        <h3 className="text-new-large-bold wrap-anywhere">{called}</h3>
        <p className="text-text-muted">{about}</p>
      </div>
      <div className="flex flex-wrap gap-2">{children}</div>
    </li>
  );
}
