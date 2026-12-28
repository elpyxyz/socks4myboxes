import type { ReactNode } from "react";

export interface Head {
  /** What there is to know, in one sentence where that is possible. */
  title: string;
  /** What to make of it. */
  about: ReactNode;
  /** Before the title, such as the letters of a user. A phone has no room for it. */
  mark?: ReactNode;
  /** Buttons for the whole page. */
  actions?: ReactNode;
}

/** The top of every page. */
export function PageHead({ title, about, mark, actions }: Head) {
  return (
    <div className="mb-6 flex flex-wrap items-center gap-x-5 gap-y-4 phone:mb-8">
      {mark && <div className="phone:hidden">{mark}</div>}
      <div className="min-w-0 flex-[1_1_18rem]">
        <h1 className="text-new-title text-balance wrap-anywhere whitespace-pre-wrap phone:text-new-title-phone">
          {title}
        </h1>
        <p className="mt-1 max-w-[46rem] text-new-large text-pretty text-text-muted">{about}</p>
      </div>
      {actions && <div className="flex flex-wrap gap-2 phone:w-full phone:*:grow">{actions}</div>}
    </div>
  );
}
