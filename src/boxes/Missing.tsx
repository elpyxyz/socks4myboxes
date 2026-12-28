import { ButtonLink } from "../components/form/Button";
import { Sheet } from "../components/page/Card";

// Why a page about all boxes has nothing to show, and where to change that.

export function NoBoxes() {
  return (
    <Sheet>
      <p>You have no boxes yet. Connect the first one, and this page fills by itself.</p>
      <ButtonLink look="accent" className="self-start phone:self-stretch" href="#connect">
        Connect a box
      </ButtonLink>
    </Sheet>
  );
}

export function NoNames() {
  return (
    <Sheet>
      <p>
        User names and visited sites are private, so they are not stored or shown while your second
        factor is off. Turn it on in Settings, and they show up here with the next reports.
      </p>
      <ButtonLink className="self-start phone:self-stretch" href="#settings">
        Open Settings
      </ButtonLink>
    </Sheet>
  );
}
