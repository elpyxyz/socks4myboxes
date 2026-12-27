import { Component, type ReactNode } from "react";
import { Button } from "./Button";
import { Header } from "./Header";
import { Panel } from "./Panel";

/** Like try and except around the whole page: without it, an answer that the page cannot show
 * leaves the screen empty. React offers this only for classes. It also writes the error to the
 * browser's console. */
export class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <>
        <Header running={undefined} />
        <Panel title="This page cannot be shown">
          <p>
            The server gave an answer that this page does not understand. If the control center was
            updated a moment ago, loading the page again helps.
          </p>
          <Button onClick={() => location.reload()}>Load again</Button>
          <Button
            look="quiet"
            onClick={() => {
              location.hash = "";
              location.reload();
            }}
          >
            Go to the overview
          </Button>
        </Panel>
      </>
    );
  }
}
