import { useState } from "react";
import { getExport, messageOf, type Export } from "../api";
import { Button } from "../components/Button";
import { Card } from "../components/Card";
import { Icon } from "../components/Icon";

const EXPORTS: { what: Export; title: string; about: string }[] = [
  {
    what: "database",
    title: "Database",
    about:
      "A backup in one SQLite file: users with scrambled passwords, settings, activity and traffic. The web UI’s password is left out.",
  },
  {
    what: "activity",
    title: "Recent activity",
    about: "The latest 100 connections, failures and logins, as a CSV table.",
  },
  {
    what: "traffic",
    title: "Traffic",
    about: "By day and user for up to one year, as a CSV table.",
  },
];

/** Files with what the proxy has saved. */
export function ExportCard() {
  const [busy, setBusy] = useState<Export>();
  const [error, setError] = useState("");

  async function download(what: Export) {
    if (busy) return;
    setBusy(what);
    setError("");
    try {
      saveFile(await getExport(what), what);
    } catch (error) {
      setError(messageOf(error));
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <Card title="Export" icon="export">
      <ul>
        {EXPORTS.map(({ what, title, about }) => (
          <li
            key={what}
            className="flex items-center gap-4 border-t border-border py-4 first:border-t-0 first:pt-0 last:pb-0"
          >
            <div className="min-w-0 grow">
              <h3 className="text-new-body-bold">{title}</h3>
              <p className="text-text-muted">{about}</p>
            </div>
            <Button
              look="smallQuiet"
              busy={busy === what}
              aria-label={`Export: ${title}`}
              onClick={() => download(what)}
            >
              <Icon name="export" className="size-4" />
              Export
            </Button>
          </li>
        ))}
      </ul>
      <p className="text-bad empty:hidden" role="alert">
        {error}
      </p>
    </Card>
  );
}

function saveFile(file: Blob, what: Export) {
  const day = new Date().toLocaleDateString("sv"); // as in 2026-12-24
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = `socks4mybox-${what}-${day}.${what === "database" ? "db" : "csv"}`;
  link.click();
  // Not at once, as some browsers only start reading it later.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}
