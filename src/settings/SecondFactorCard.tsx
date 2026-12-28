import { useState } from "react";
import { offerSecondFactor, turnOffSecondFactor, turnOnSecondFactor } from "../api";
import type { Offer } from "../types";
import { Button } from "../components/form/Button";
import { Card } from "../components/page/Card";
import { Dialog, valueOf } from "../components/form/Dialog";
import { CodeField, TextField } from "../components/form/TextField";

interface Props {
  on: boolean;
  /** Says what was done, and asks the server for how things are now. */
  onDone: (text: string) => Promise<void>;
}

/** Whether logging in to the control center also takes a code from your phone. */
export function SecondFactorCard({ on, onDone }: Props) {
  const [open, setOpen] = useState<"set up" | "turn off">();
  /** What to scan. It takes the place of the dialog that asked for the password. */
  const [offer, setOffer] = useState<Offer>();
  const onClose = () => setOpen(undefined);

  return (
    <Card
      title="Second factor"
      icon="lock"
      about="A code from an app on your phone, which logging in takes besides the password. So a stolen password is not enough."
    >
      <p>
        {on
          ? "On. This also lets the control center store who visited what, and change things on boxes that allow it."
          : "Off. The password alone is enough to log in. User names and visited sites are not stored, and you cannot change anything on your boxes from here."}
      </p>
      <p className="text-text-muted">
        {on
          ? "If you lose the phone, you can turn this off on the server, as the README says."
          : "To set it up, you need an app for login codes on your phone, such as Aegis, Google Authenticator or 1Password."}
      </p>
      <Button
        className="self-start phone:self-stretch"
        onClick={() => setOpen(on ? "turn off" : "set up")}
      >
        {on ? "Turn off second factor" : "Set up second factor"}
      </Button>

      {open === "turn off" && (
        <Dialog
          title="Turn off the second factor?"
          action="Turn off"
          onSubmit={async (form) => {
            await turnOffSecondFactor(valueOf(form, "code"));
            await onDone("Turned off the second factor");
          }}
          onClose={onClose}
        >
          <p>
            After that the password alone is enough to log in. New user names and visited sites are
            no longer stored, and you cannot change anything on your boxes from here.
          </p>
          <CodeField label="Code that the app shows" />
        </Dialog>
      )}
      {open === "set up" && (
        <Dialog
          title="Set up the second factor"
          action="Next"
          onSubmit={async (form) => setOffer(await offerSecondFactor(valueOf(form, "password")))}
          onClose={onClose}
        >
          <TextField
            label="Your password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
          />
        </Dialog>
      )}
      {offer && (
        <Dialog
          title="Set up the second factor"
          action="Turn on"
          onSubmit={async (form) => {
            await turnOnSecondFactor(valueOf(form, "code"));
            await onDone("Turned on the second factor");
          }}
          onClose={() => setOffer(undefined)}
          tall
        >
          <p>
            Scan this with an app for login codes on your phone, such as Aegis, Google Authenticator
            or 1Password.
          </p>
          <QrCode rows={offer.qr} />
          <div>
            <p className="text-new-small text-text-muted">No camera? Enter this key in the app.</p>
            <p>{offer.secret.match(/.{1,4}/g)!.join(" ")}</p>
          </div>
          <CodeField label="Code that the app shows" />
        </Dialog>
      )}
    </Card>
  );
}

/** Always dark on light, or not every phone can read it. */
function QrCode({ rows }: { rows: string[] }) {
  const dark = rows.flatMap((row, y) =>
    [...row].map((square, x) => (square === "1" ? `M${x} ${y}h1v1h-1z` : "")),
  );
  return (
    <svg
      className="size-56 self-center rounded-new-control bg-[#fff] p-4"
      viewBox={`0 0 ${rows.length} ${rows.length}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label="QR code with the key below"
    >
      <path fill="#000" d={dark.join("")} />
    </svg>
  );
}
