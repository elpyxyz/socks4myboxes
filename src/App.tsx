import { isCenter } from "./api";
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

export function App() {
  const proxy = useProxy();
  const { state } = proxy;
  // The part of the address after "#".
  const page = useHash();
  if (state) {
    // A proxy and the control center both have these two.
    if (page === "settings") return <SettingsPage proxy={proxy} />;
    if (page === "sitemap") return <SiteMapPage proxy={proxy} />;

    if (isCenter(state)) return <BoxesPage proxy={proxy} center={state} />;

    if (page === "connections") return <ConnectionsPage proxy={proxy} state={state} />;
    if (page === "users") return <UsersPage proxy={proxy} state={state} />;
    return <OverviewPage proxy={proxy} state={state} />;
  }
  // Before the first answer there is nothing to show but whether one comes.
  if (state === undefined && !proxy.problem) return <Header running={undefined} />;
  return <LogInPage proxy={proxy} />;
}
