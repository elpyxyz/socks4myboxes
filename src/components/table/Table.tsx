import type { ReactNode } from "react";

// The table of a box's web UI (webui/src/components/Table.tsx there), without the sorting:
// the server sends one page at a time, newest first. Roles are written out because table.css
// changes how tables are laid out, which makes browsers forget that they are tables.

interface TableProps {
  /** The headings. After them comes one more column, for buttons. */
  columns: string[];
  /** The rows, in order. */
  children: ReactNode;
}

export function Table({ columns, children }: TableProps) {
  return (
    <div className="@container">
      <table role="table" className="data-table">
        <thead role="rowgroup">
          <tr role="row">
            {columns.map((name) => (
              <th key={name} role="columnheader">
                {name}
              </th>
            ))}
            <td role="cell" />
          </tr>
        </thead>
        <tbody role="rowgroup">{children}</tbody>
      </table>
    </div>
  );
}

/** `missing` marks a row that lacks what it should say. */
export function Row({ missing, children }: { missing?: boolean; children: ReactNode }) {
  return (
    <tr role="row" className={missing ? "missing" : undefined}>
      {children}
    </tr>
  );
}

interface CellProps {
  /** How it is laid out: "icon", "main" for the name of the row, "line" for a text that
      gets the room that is left, "tools" for a button. */
  kind: "icon" | "main" | "user" | "time" | "line" | "tools";
  children?: ReactNode;
}

export function Cell({ kind, children }: CellProps) {
  return (
    <td role="cell" className={kind}>
      {children}
    </td>
  );
}
