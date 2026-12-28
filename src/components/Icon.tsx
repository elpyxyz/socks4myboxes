/** One of the drawings in public/icons.svg. */
export type IconName =
  | "activity"
  | "add"
  | "command"
  | "connect"
  | "copy"
  | "dashboard"
  | "days"
  | "error"
  | "info"
  | "leave"
  | "lock"
  | "logs"
  | "now"
  | "settings"
  | "stored"
  | "total"
  | "users"
  | "warning";

export function Icon({ name, className = "size-5" }: { name: IconName; className?: string }) {
  return (
    <svg
      className={`flex-none fill-none stroke-current stroke-[2.4] ${className}`}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <use href={`/icons.svg#${name}`} />
    </svg>
  );
}
