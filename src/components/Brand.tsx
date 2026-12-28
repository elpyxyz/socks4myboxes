interface Props {
  /** Undefined while that is not known yet. */
  running: boolean | undefined;
  /** More about the state, such as "for 2 h". */
  more?: string;
  /** Whether it leaves only the logo on a screen that is neither narrow nor wide. */
  shrinks?: boolean;
}

/** The logo and the name, and below them how the control center is. */
export function Brand({ running, more = "", shrinks = false }: Props) {
  const [color, words] =
    running === undefined
      ? ["bg-text-muted", "Connecting"]
      : running
        ? ["bg-good", "Running"]
        : ["bg-warn", "Not answering"];
  return (
    <div className="flex min-w-0 items-center gap-3 phone:gap-2">
      <img className="size-14 flex-none phone:size-11" src="/icon.svg" alt="" />
      <div className={`min-w-0 ${shrinks ? "sm:max-lg:sr-only" : ""}`}>
        <p className="text-[1.375rem] phone:text-[clamp(0.9375rem,6.2vw-0.3rem,1.375rem)] leading-[1.2] font-bold tracking-[-0.01em]">
          SOCKS4MyBOXES
        </p>
        <p className="text-new-small leading-[1.35] font-semibold text-accent">Control center</p>
        <p className="text-new-small pl-[1em] leading-[1.35] text-text-muted">
          <span
            className={`mr-[0.45em] -ml-[1em] inline-block size-[0.55em] rounded-full ${color}`}
          />
          {/* Without the time, which screen readers would say again and again. */}
          <span role="status">{words}</span>
          {more && ` ${more}`}
        </p>
      </div>
    </div>
  );
}
