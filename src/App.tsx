import { Header } from "./components/Header";
import { BoxesPage } from "./pages/BoxesPage";
import { ConnectionsPage } from "./pages/ConnectionsPage";
import { LogInPage } from "./pages/LogInPage";
import { OverviewPage } from "./pages/OverviewPage";
import { SettingsPage } from "./pages/SettingsPage";
import { SiteMapPage } from "./pages/SiteMapPage";
import { UsersPage } from "./pages/UsersPage";
import { useHash } from "./useHash";
import { useProxy } from "./useProxy";

/** The pages of the dashboard of one proxy, after the login, by the part of the address after "#". */
const PAGES = new Map([
  ["connections", ConnectionsPage],
  ["users", UsersPage],
  ["settings", SettingsPage],
  ["sitemap", SiteMapPage],
]);

/** Those of the control center. */
const CENTER_PAGES = new Map([
  ["settings", SettingsPage],
  ["sitemap", SiteMapPage],
]);

export function App() {
  const proxy = useProxy();
  const page = useHash();
  if (proxy.state && "boxes" in proxy.state) {
    const Shown = CENTER_PAGES.get(page);
    return Shown ? <Shown proxy={proxy} /> : <BoxesPage proxy={proxy} center={proxy.state} />;
  }
  if (proxy.state) {
    const Shown = PAGES.get(page) ?? OverviewPage;
    return <Shown proxy={proxy} state={proxy.state} />;
  }
  // Before the first answer there is nothing to show but whether one comes.
  if (proxy.state === undefined && !proxy.problem) return <Header running={undefined} />;
  return <LogInPage proxy={proxy} />;
}
