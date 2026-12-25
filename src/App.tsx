import { Header } from "./components/Header";
import { LogInPage } from "./pages/LogInPage";
import { OverviewPage } from "./pages/OverviewPage";
import { useProxy } from "./useProxy";

export function App() {
  const proxy = useProxy();
  if (proxy.state) return <OverviewPage proxy={proxy} state={proxy.state} />;
  // Before the first answer there is nothing to show but whether one comes.
  if (proxy.state === undefined && !proxy.problem) return <Header running={undefined} />;
  return <LogInPage proxy={proxy} />;
}
