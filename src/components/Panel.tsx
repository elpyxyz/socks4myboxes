import type { ReactNode } from "react";

/** The card in the middle of the page. */
export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto mt-[clamp(1.5rem,9vh,5rem)] mb-8 grid w-[min(26rem,100%-2*var(--edge))] gap-5 rounded-new-panel bg-surface-1 p-6 phone:bg-transparent phone:p-0 [&_button]:min-h-12 [&_input]:min-h-12">
      <h2 className="text-[1.75rem] leading-tight font-bold">{title}</h2>
      {children}
    </main>
  );
}
