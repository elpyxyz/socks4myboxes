import { useState } from "react";
import { deleteDetails } from "../api";
import { Button } from "../components/form/Button";
import { Card } from "../components/page/Card";
import { Dialog } from "../components/form/Dialog";
import { Meanings } from "../components/text/Meanings";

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
      title={`Delete the history of ${name}?`}
      action="Delete history"
      danger
      onSubmit={async () => {
        await deleteDetails(whose);
        await onDeleted();
      }}
      onClose={onClose}
    >
      {whose.user === undefined ? (
        <p>
          This deletes the names, visited sites and daily totals of all users that are stored here,
          the logs of the boxes, and the commands that you ran with what they printed. You cannot
          get them back.
        </p>
      ) : (
        <p>
          This deletes the visited sites and daily totals stored here of {name}, and all of the box
          logs shown here, as they can name anybody. You cannot get them back.
        </p>
      )}
      <p className="text-text-muted">
        Nobody loses their login. A box keeps its own records, and what it reports from now on is
        stored here again. That includes its latest logs.
      </p>
    </Dialog>
  );
}

/** For the settings page. */
export function DeleteAllCard({ say }: { say: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Card
      title="What is stored about your boxes"
      icon="activity"
      about="This control center keeps a history of what boxes report, and deletes it by itself after a while."
    >
      <Stored />
      <Button look="danger" className="self-start phone:self-stretch" onClick={() => setOpen(true)}>
        Delete all history of all boxes
      </Button>
      {open && (
        <DeleteDialog
          whose={{}}
          name="all boxes"
          onDeleted={() => say("Deleted the history of all boxes")}
          onClose={() => setOpen(false)}
        />
      )}
    </Card>
  );
}

/** What is kept for how long. The times are in center/details.py and commands.py. */
export function Stored() {
  return (
    <>
      <Meanings
        className="grid-cols-1"
        of={[
          [
            "For 30 days",
            "The sites that each user visited, the latest logs of the box, and the commands that you ran with what they printed.",
          ],
          [
            "For a year",
            "How much each user sent and received per day, without the sites, and what you changed from here.",
          ],
        ]}
      />
      <p className="text-text-muted">
        New history is only stored while your second factor is on. Removing a box deletes its
        history too.
      </p>
    </>
  );
}
