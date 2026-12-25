/** One of the drawings in public/icons.svg. */
export type IconName =
  | "activity"
  | "add"
  | "connect"
  | "copy"
  | "dashboard"
  | "days"
  | "export"
  | "leave"
  | "lock"
  | "now"
  | "ports"
  | "settings"
  | "shield"
  | "total"
  | "users";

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
