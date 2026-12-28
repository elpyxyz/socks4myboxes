import { Tray } from "../components/page/Card";
import { Page } from "../components/page/Page";
import { SITE, type SitePage } from "../sitemap";
import type { Server } from "../useServer";

/** Every page of the dashboard, as in the web UI of a box. */
export function SiteMapPage({ server }: { server: Server }) {
  return (
    <Page
      server={server}
      title="Site map"
      page="sitemap"
      head={{
        title: "Site map",
        about:
          "Every page, what is on it, and what it asks the server for. The menu with Log out is on each, and Log out calls POST /api/logout.",
      }}
    >
      <Tray>
        <section
          className="grid grid-cols-[repeat(auto-fit,minmax(min(17rem,100%),1fr))] gap-10 sm:gap-2"
          aria-label="Site map"
        >
          {SITE.map((page) => (
            <PageCard key={page.name} {...page} />
          ))}
        </section>
      </Tray>
    </Page>
  );
}

function PageCard({ name, hash, about, holds, calls }: SitePage) {
  return (
    <article className="rounded-new-panel bg-surface-1 p-6 phone:rounded-none phone:bg-transparent phone:p-0">
      <h2 className="text-new-large-bold">
        {hash === undefined ? (
          name
        ) : (
          <a className="text-accent hover:underline" href={`#${hash}`}>
            {name}
          </a>
        )}
      </h2>
      <p className="mt-1 mb-3 text-text-muted">{about}</p>
      <ul className="border-t border-border pt-1">
        {holds.map((item) => (
          <li key={item} className="pt-2">
            {item}
          </li>
        ))}
      </ul>
      {calls.length > 0 && (
        <ul className="mt-3 border-t border-border pt-1 text-text-muted" aria-label="Calls">
          {calls.map((call) => (
            <li key={call} className="pt-1.5">
              <code className="text-new-small wrap-anywhere">{call}</code>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}
