import { useState } from "react";
import { deleteDetails } from "../api";
import { Button } from "../components/Button";
import { Card } from "../components/Card";
import { Dialog } from "../components/Dialog";

interface Props {
  /** Of one user of a box, of all users of a box, or of all boxes if empty. */
  whose: { box?: number; user?: string };
  /** The same in words, such as "alice". */
  name: string;
  onDeleted: () => Promise<void> | void;
  onClose: () => void;
}

export function DeleteDialog({ whose, name, onDeleted, onClose }: Props) {
  return (
    <Dialog
      title={`Delete details of ${name}?`}
      action="Delete details"
      danger
      onSubmit={async () => {
        await deleteDetails(whose);
        await onDeleted();
      }}
      onClose={onClose}
    >
      <p>
        This deletes the names, visited sites and daily totals stored here, and all of the box logs
        shown here, as they can name anybody. You cannot get them back.
      </p>
      <p className="text-text-muted">
        A box keeps its own records, and what it reports from now on is stored again. That includes
        its latest logs.
      </p>
    </Dialog>
  );
}

/** For the settings page. */
export function DeleteAllCard({ say }: { say: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Card title="Stored details" icon="activity">
      <Rules />
      <Button look="danger" className="self-start phone:self-stretch" onClick={() => setOpen(true)}>
        Delete details of all boxes
      </Button>
      {open && (
        <DeleteDialog
          whose={{}}
          name="all boxes"
          onDeleted={() => say("Deleted the details of all boxes")}
          onClose={() => setOpen(false)}
        />
      )}
    </Card>
  );
}

export function Rules() {
  return (
    <>
      <p>
        Visited sites and logs of boxes are deleted after 30 days, and the daily totals of each user
        after a year.
      </p>
      <p className="text-text-muted">
        New ones are only stored while your second factor is on. Removing a box deletes them too.
      </p>
    </>
  );
}
