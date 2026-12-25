import { isCenter } from "./api";
import { Header } from "./components/Header";
import { BoxesPage } from "./pages/BoxesPage";
import { BoxPage } from "./pages/BoxPage";
import { ConnectionsPage } from "./pages/ConnectionsPage";
import { LogInPage } from "./pages/LogInPage";
import { OverviewPage } from "./pages/OverviewPage";
import { SettingsPage } from "./pages/SettingsPage";
import { SiteMapPage } from "./pages/SiteMapPage";
import { UsersPage } from "./pages/UsersPage";
import { VisitsPage } from "./pages/VisitsPage";
import { placeIn } from "./places";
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

    if (isCenter(state)) {
      const { box: id, user } = placeIn(page);
      const box = state.boxes.find((each) => each.id === id);
      if (!box) return <BoxesPage proxy={proxy} center={state} />;
      // With a key, so that nothing of the last one stays when you go to another.
      if (user === undefined) return <BoxPage key={page} proxy={proxy} center={state} box={box} />;
      return <VisitsPage key={page} proxy={proxy} center={state} box={box} user={user} />;
    }

    if (page === "connections") return <ConnectionsPage proxy={proxy} state={state} />;
    if (page === "users") return <UsersPage proxy={proxy} state={state} />;
    return <OverviewPage proxy={proxy} state={state} />;
  }
  // Before the first answer there is nothing to show but whether one comes.
  if (state === undefined && !proxy.problem) return <Header running={undefined} />;
  return <LogInPage proxy={proxy} />;
}
