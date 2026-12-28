import type { ReactNode } from "react";

interface Props {
  /** Undefined while that is not known yet. */
  running: boolean | undefined;
  /** More about the state, such as "for 2 h". */
  more?: string;
  /** Whether the buttons get a row of their own on a phone, as there are many. */
  tall?: boolean;
  /** Buttons at the right-hand end. */
  children?: ReactNode;
}

export function Header({ running, more = "", tall = false, children }: Props) {
  const [color, words] =
    running === undefined
      ? ["bg-text-muted", "Connecting"]
      : running
        ? ["bg-good", "Running"]
        : ["bg-warn", "Not answering"];
  return (
    <header
      className={`flex items-center gap-[clamp(0.75rem,2vw,1.25rem)] px-(--edge) pt-[clamp(1rem,3vw,2.5rem)] pb-[clamp(1rem,2.5vw,2rem)] ${tall ? "phone:grid phone:grid-cols-[auto_1fr] phone:*:last:col-span-2" : ""}`}
    >
      <img className="w-[clamp(3rem,14vw,4.5rem)] flex-none" src="/icon.svg" alt="" />
      <div className="min-w-0 grow">
        <h1 className="text-new-title text-[clamp(0.875rem,8vw-0.75rem,2.25rem)] leading-[1.15] min-[640px]:max-[768px]:text-[1.375rem]">
          SOCKS4MyBOXES
        </h1>
        <p className="text-new-body-bold text-[clamp(1rem,2.5vw,1.25rem)] leading-[1.35] text-accent">
          Control center
        </p>
        <p className="text-[clamp(1rem,2.5vw,1.125rem)] leading-[1.35] text-text-muted">
          <span className={`mr-[0.45em] inline-block size-[0.55em] rounded-full ${color}`} />
          {/* Without the time, which screen readers would say again and again. */}
          <span role="status">{words}</span>
          {more && ` ${more}`}
        </p>
      </div>
      {children}
    </header>
  );
}
