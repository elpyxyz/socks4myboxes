import { useState } from "react";

/** What is in the fields of a form, by their names. Fields only hold text. */
export type Fields = Record<string, string>;

export interface Draft {
  /** What the fields show: what is saved, and over it what was typed. */
  fields: Fields;
  set: (name: string, value: string) => void;
  /** Put this into the fields; without it, go back to what is saved. */
  fill: (fields?: Fields) => void;
  changed: boolean;
}

/** Keeps what was typed until it is saved, also if other settings change meanwhile. */
export function useDraft(saved: Fields): Draft {
  const [typed, setTyped] = useState<Fields>({});
  return {
    fields: { ...saved, ...typed },
    set: (name, value) => setTyped((before) => ({ ...before, [name]: value })),
    fill: (fields = {}) => setTyped(fields),
    changed: Object.entries(typed).some(([name, value]) => value !== saved[name]),
  };
}
