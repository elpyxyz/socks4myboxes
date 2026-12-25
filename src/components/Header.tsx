import type { ReactNode } from "react";

interface Props {
  /** Undefined while that is not known yet. */
  running: boolean | undefined;
  /** Buttons at the right-hand end. */
  children?: ReactNode;
}

export function Header({ running, children }: Props) {
  const [color, words] =
    running === undefined
      ? ["bg-text-muted", "Connecting"]
      : running
        ? ["bg-good", "Running"]
        : ["bg-warn", "Not answering"];
  return (
    <header className="flex items-center gap-5 px-[4vw] pt-9 pb-6 mobile:gap-3 mobile:px-5 mobile:pt-5 mobile:pb-4">
      <img className="size-12 flex-none max-[359px]:hidden" src="/icon.svg" alt="" />
      <div className="min-w-0 grow">
        <h1 className="text-new-title mobile:text-new-title-phone">SOCKS4MyBOX</h1>
        <p className="flex items-center gap-2 text-new-large text-text-muted" role="status">
          <span className={`size-2.5 flex-none rounded-full ${color}`} />
          {words}
        </p>
      </div>
      {children}
    </header>
  );
}
