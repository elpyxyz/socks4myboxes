import type { ReactNode } from "react";

interface Props {
  /** Each word, and what it means. */
  of: [word: string, meaning: ReactNode][];
  /** The columns, if not two. */
  className?: string;
}

/** Explains a few words, side by side. */
export function Meanings({ of, className = "grid-cols-2 phone:grid-cols-1" }: Props) {
  return (
    <dl className={`grid gap-x-12 gap-y-4 ${className}`}>
      {of.map(([word, meaning]) => (
        <div key={word}>
          <dt className="text-new-body-bold">{word}</dt>
          <dd className="text-text-muted">{meaning}</dd>
        </div>
      ))}
    </dl>
  );
}
