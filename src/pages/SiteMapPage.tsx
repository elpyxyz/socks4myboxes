import type { State } from "../api";
import { Page } from "../components/Page";
import { SITE, type SitePage } from "../sitemap";
import type { Proxy } from "../useProxy";

/** Every page of the dashboard, as in the web UI. */
export function SiteMapPage({ proxy }: { proxy: Proxy; state: State }) {
  return (
    <Page proxy={proxy} page="sitemap">
      <section className="grid gap-4" aria-labelledby="sitemap">
        <h2 id="sitemap" className="text-new-heading">
          Site map
        </h2>
        <p className="text-text-muted">
          Log out is on every page, and calls POST /api/logout. On a phone, the way to the pages is
          the row of tabs at the bottom.
        </p>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(19rem,100%),1fr))] gap-4">
          {SITE.map((page) => (
            <PageCard key={page.name} {...page} />
          ))}
        </div>
      </section>
    </Page>
  );
}

function PageCard({ name, hash, about, holds, calls, planned }: SitePage) {
  return (
    <article className="rounded-new-panel bg-surface-1 p-6">
      <h3 className="flex items-center justify-between gap-3 text-new-large-bold">
        {hash === undefined ? (
          name
        ) : (
          <a className="text-accent hover:underline" href={`#${hash}`}>
            {name}
          </a>
        )}
        {planned && (
          <span className="rounded-full bg-surface-2 px-2.5 text-new-small font-normal text-warn">
            Planned
          </span>
        )}
      </h3>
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
