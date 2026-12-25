import { useEffect, useState, type ReactNode } from "react";
import { getSettings, type Settings, type State } from "../api";
import { ButtonLink } from "../components/Button";
import { Card } from "../components/Card";
import { lastDays } from "../days";
import { bytes, duration } from "../format";

// The columns, in the header and in each box. On a phone every value has its label instead.
const WIDTHS = {
  "Running for": "w-24",
  Connections: "w-24 text-right",
  Users: "w-12 text-right",
  "Today (UTC)": "w-24 text-right",
};
type Label = keyof typeof WIDTHS;

/** The list of proxies, with one row for each. */
export function Boxes({ state, running }: { state: State; running: boolean }) {
  const webUi = useWebUi();
  const today = lastDays(state).at(-1)!;
  const address =
    state.public_address ||
    (state.public_address_failed ? "Public address not found" : "Looking up its address…");

  return (
    <Card title="Your boxes" icon="connect">
      <div>
        <div
          className="flex gap-5 border-b border-border pb-2.5 text-new-small text-text-muted mobile:hidden"
          aria-hidden="true"
        >
          <span className="grow">Box</span>
          {Object.entries(WIDTHS).map(([label, width]) => (
            <span key={label} className={`flex-none ${width}`}>
              {label}
            </span>
          ))}
          <span className="w-24 flex-none" />
        </div>
        <ul>
          <li className="flex items-center gap-5 pt-3.5 mobile:flex-wrap mobile:gap-x-6 mobile:gap-y-3 mobile:pt-0">
            <div className="min-w-0 grow mobile:w-full">
              <h3 className="flex items-center gap-2 text-new-large-bold">
                <span
                  className={`size-2.5 flex-none rounded-full ${running ? "bg-good" : "bg-warn"}`}
                />
                <a className="text-accent hover:underline" href="#connections">
                  This machine
                </a>
                {!running && <span className="sr-only">, not answering</span>}
              </h3>
              <p className="pl-[1.125rem] wrap-anywhere text-text-muted">{address}</p>
            </div>
            <Fact label="Running for">{running ? duration(state.now - state.started) : "–"}</Fact>
            <Fact label="Connections">
              {running ? (
                <a className="text-accent hover:underline" href="#connections">
                  {state.connections.length}
                </a>
              ) : (
                "–"
              )}
            </Fact>
            <Fact label="Users">
              <a className="text-accent hover:underline" href="#users">
                {state.users.length}
              </a>
            </Fact>
            <Fact label="Today (UTC)">{bytes(today.sent + today.received)}</Fact>
            <ButtonLink
              className="w-24 mobile:grow"
              href={webUi}
              // Before its address is known there is nowhere to go.
              aria-disabled={!webUi}
            >
              Manage
            </ButtonLink>
          </li>
        </ul>
      </div>
    </Card>
  );
}

function Fact({ label, children }: { label: Label; children: ReactNode }) {
  return (
    <p className={`flex-none ${WIDTHS[label]} mobile:w-auto mobile:text-left`}>
      <span className="sr-only text-new-small text-text-muted mobile:not-sr-only mobile:block">
        {label}{" "}
      </span>
      {children}
    </p>
  );
}

/** The address of the proxy's own web UI, or undefined until the proxy has told it. */
function useWebUi(): string | undefined {
  const [address, setAddress] = useState<string>();
  useEffect(() => {
    getSettings().then(
      (settings) => setAddress(webUiAddress(settings.docker, location.hostname)),
      () => {}, // the page says already that the proxy is not answering
    );
  }, []);
  return address;
}

/** `here` is the host name this dashboard was opened at. */
export function webUiAddress({ UI_DOMAIN, UI_BIND, UI_PORT }: Settings["docker"], here: string) {
  if (UI_DOMAIN) return `https://${UI_DOMAIN}`;
  // Listening everywhere, or only on this machine, where the dashboard is too.
  const anywhere = /^(0\.0\.0\.0|\[?::1?\]?|127\..*|localhost)$/.test(UI_BIND);
  return `http://${anywhere ? here : UI_BIND}:${UI_PORT}`;
}
