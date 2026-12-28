interface Props {
  name: string;
  /** Its size and corners. */
  className?: string;
}

/** Two letters that stand for a user or a box. */
export function Monogram({ name, className = "size-11 rounded-new-control" }: Props) {
  return (
    <span
      className={`grid flex-none place-items-center bg-surface-2 font-bold text-accent ${className}`}
      aria-hidden="true"
    >
      {monogram(name)}
    </span>
  );
}

/** Like S4 for this program. */
export function monogram(name: string): string {
  const [first = "", second] = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const [a = "?", b = ""] = first;
  return a.toUpperCase() + (second ? [...second][0]!.toUpperCase() : b.toLowerCase());
}
