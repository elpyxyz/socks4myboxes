import { Header } from "./components/Header";
import { ConnectionsPage } from "./pages/ConnectionsPage";
import { LogInPage } from "./pages/LogInPage";
import { OverviewPage } from "./pages/OverviewPage";
import { useHash } from "./useHash";
import { useProxy } from "./useProxy";

export function App() {
  const proxy = useProxy();
  const page = useHash();
  if (proxy.state) {
    const Shown = page === "connections" ? ConnectionsPage : OverviewPage;
    return <Shown proxy={proxy} state={proxy.state} />;
  }
  // Before the first answer there is nothing to show but whether one comes.
  if (proxy.state === undefined && !proxy.problem) return <Header running={undefined} />;
  return <LogInPage proxy={proxy} />;
}
