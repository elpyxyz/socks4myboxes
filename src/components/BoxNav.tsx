const PAGES = { connections: "Connections", users: "Users" };

/** Where you are, above the pages of one box, and the links between those pages. */
export function BoxNav({ page }: { page: keyof typeof PAGES }) {
  return (
    <div className="-mb-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 mobile:mb-0">
      <nav className="flex gap-2" aria-label="Where you are">
        <a className="text-accent hover:underline" href="#">
          Your boxes
        </a>
        <span className="text-text-muted" aria-hidden="true">
          /
        </span>
        <span>This machine</span>
      </nav>
      <nav className="flex gap-1 rounded-new-control bg-surface-1 p-1" aria-label="This machine">
        {Object.entries(PAGES).map(([name, title]) => (
          <a
            key={name}
            className="flex min-h-9 items-center rounded-[0.625rem] px-3 text-text-muted hover:text-text aria-[current]:bg-surface-2 aria-[current]:text-text mobile:min-h-11"
            href={`#${name}`}
            aria-current={name === page ? "page" : undefined}
          >
            {title}
          </a>
        ))}
      </nav>
    </div>
  );
}
