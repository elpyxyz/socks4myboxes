import { Connecting } from "./components/page/Panel";
import { BoxesPage } from "./pages/BoxesPage";
import { BoxPage } from "./pages/BoxPage";
import { ConnectionsPage } from "./pages/ConnectionsPage";
import { ConnectPage } from "./pages/ConnectPage";
import { LogInPage } from "./pages/LogInPage";
import { LogsPage } from "./pages/LogsPage";
import { SettingsPage } from "./pages/SettingsPage";
import { SiteMapPage } from "./pages/SiteMapPage";
import { UsersPage } from "./pages/UsersPage";
import { VisitsPage } from "./pages/VisitsPage";
import { placeIn } from "./places";
import { useHash } from "./useHash";
import { useServer } from "./useServer";

export function App() {
  const server = useServer();
  const { state: center } = server;
  // The part of the address after "#".
  const page = useHash();
  if (!center) {
    // Before the first answer there is nothing to show but whether one comes.
    if (center === undefined && !server.problem) return <Connecting />;
    return <LogInPage server={server} />;
  }

  if (page === "connections") return <ConnectionsPage server={server} center={center} />;
  if (page === "users") return <UsersPage server={server} center={center} />;
  if (page === "connect") return <ConnectPage server={server} center={center} />;
  if (page === "logs") return <LogsPage server={server} center={center} />;
  if (page === "settings") return <SettingsPage server={server} center={center} />;
  if (page === "sitemap") return <SiteMapPage server={server} />;
  const { box: id, user } = placeIn(page);
  const box = center.boxes.find((each) => each.id === id);
  if (!box) return <BoxesPage server={server} center={center} gone={id !== undefined} />;
  // With a key, so that nothing of the last one stays when you go to another.
  if (user === undefined) return <BoxPage key={page} server={server} center={center} box={box} />;
  return <VisitsPage key={page} server={server} center={center} box={box} user={user} />;
}
