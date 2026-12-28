import type { ReactNode } from "react";
import { Brand } from "./Brand";
import { Sheet, Tray } from "./Card";

interface Props {
  /** See Brand. */
  running: boolean | undefined;
  title: string;
  children: ReactNode;
}

/** A page without the menu: one card in the middle, below the logo. */
export function Panel({ running, title, children }: Props) {
  return (
    <Middle>
      <Brand running={running} />
      <Tray grows={false}>
        <Sheet name={title}>
          <h1 className="text-[1.75rem] leading-tight font-bold">{title}</h1>
          {children}
        </Sheet>
      </Tray>
    </Middle>
  );
}

/** Before there is anything to show. */
export function Connecting() {
  return (
    <Middle>
      <Brand running={undefined} />
    </Middle>
  );
}

function Middle({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-[min(28rem,100%-2*var(--edge))] flex-col justify-center gap-6 pt-6 pb-[12vh] [&_button]:min-h-12 [&_input]:min-h-12">
      {children}
    </main>
  );
}
