import { Header } from "./components/Header";
import { HomePage } from "./pages/HomePage";
import { LogInPage } from "./pages/LogInPage";
import { useLogin } from "./useLogin";

export function App() {
  const login = useLogin();
  if (login.loggedIn) return <HomePage login={login} />;
  // Before the first answer there is nothing to show but whether one comes.
  if (login.loggedIn === undefined && !login.problem) return <Header running={undefined} />;
  return <LogInPage login={login} />;
}
