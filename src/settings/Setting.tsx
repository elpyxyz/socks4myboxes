import { useId, type InputHTMLAttributes, type ReactNode } from "react";
import type { Draft } from "./useDraft";

export const FIELD =
  "min-h-10 touch:min-h-11 w-full rounded-new-control border border-border bg-surface-2 px-3 text-new-body text-text";

/** For what is not a word, so that a phone does not "correct" it. */
export const CODE = { autoComplete: "off", autoCapitalize: "none", spellCheck: false };

const ROW =
  "grid grid-cols-[minmax(0,1fr)_minmax(10rem,40%)] items-start gap-x-6 gap-y-3 border-t border-border py-4 @max-[25rem]:grid-cols-1";

interface Props {
  title: string;
  about: ReactNode;
  name: string;
  draft: Draft;
}

/** A setting with a field for one line, or for several with `lines`. */
export function FieldSetting({
  title,
  about,
  name,
  draft,
  lines,
  ...rest
}: Props & { lines?: number } & Omit<InputHTMLAttributes<HTMLInputElement>, "name" | "title">) {
  const id = useId();
  const field = {
    id,
    name,
    value: draft.fields[name],
    onChange: (event: { target: { value: string } }) => draft.set(name, event.target.value),
    "aria-describedby": `${id}-about`,
  };
  return (
    <div className={ROW}>
      <div>
        <h3 className="text-new-body-bold">
          <label htmlFor={id}>{title}</label>
        </h3>
        <p id={`${id}-about`} className="text-text-muted">
          {about}
        </p>
      </div>
      {lines ? (
        <textarea className={`${FIELD} block resize-y py-2`} rows={lines} {...CODE} {...field} />
      ) : (
        <input className={FIELD} {...rest} {...field} />
      )}
    </div>
  );
}

/** A setting with a few things to choose from: the words for each, by its value. */
export function ChoiceSetting({
  title,
  about,
  name,
  draft,
  choices,
}: Props & { choices: Record<string, string> }) {
  const id = useId();
  return (
    <div className={ROW} role="radiogroup" aria-labelledby={id} aria-describedby={`${id}-about`}>
      <div>
        <h3 id={id} className="text-new-body-bold">
          {title}
        </h3>
        <p id={`${id}-about`} className="text-text-muted">
          {about}
        </p>
      </div>
      <div>
        {Object.entries(choices).map(([value, words]) => (
          <label
            key={value}
            className="flex min-h-8 cursor-pointer items-center gap-3 touch:min-h-11"
          >
            <input
              className="size-5 flex-none accent-accent"
              type="radio"
              name={name}
              value={value}
              checked={draft.fields[name] === value}
              onChange={() => draft.set(name, value)}
            />
            {words}
          </label>
        ))}
      </div>
    </div>
  );
}
