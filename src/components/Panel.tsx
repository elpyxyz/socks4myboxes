import type { ReactNode } from "react";

/** The card in the middle of the page. */
export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto mt-14 mb-8 grid w-[min(26rem,100%-2.5rem)] gap-5 rounded-new-panel bg-surface-1 p-6 mobile:mt-6">
      <h2 className="text-new-number-phone">{title}</h2>
      {children}
    </main>
  );
}
