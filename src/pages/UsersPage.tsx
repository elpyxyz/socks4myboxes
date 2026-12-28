import type { Box, Center } from "../types";
import { NoBoxes, NoNames } from "../boxes/Missing";
import { usersOf } from "../boxes/status";
import { Tray } from "../components/page/Card";
import { Page } from "../components/page/Page";
import { useToast } from "../components/page/useToast";
import { counted } from "../format";
import { useDetails } from "../useDetails";
import type { Server } from "../useServer";
import { UsersCard } from "../users/UsersCard";

/** The users of all boxes. */
export function UsersPage({ server, center }: { server: Server; center: Center }) {
  const [toast, say] = useToast();
  const { boxes, second_factor } = center;
  const users = usersOf(boxes);
  return (
    <Page
      server={server}
      title="Users"
      page="users"
      head={{
        title: users ? `${counted(users, "user")} can log in` : "There are no users yet",
        about:
          "Each box has users of its own. Give each person or device its own, so that you can tell them apart.",
      }}
      toast={toast}
    >
      <Tray>
        {boxes.length === 0 ? (
          <NoBoxes />
        ) : !second_factor ? (
          <NoNames />
        ) : (
          boxes.map((box) => <UsersOfBox key={box.id} center={center} box={box} say={say} />)
        )}
      </Tray>
    </Page>
  );
}

interface Props {
  center: Center;
  box: Box;
  say: (text: string) => void;
}

function UsersOfBox({ center, box, say }: Props) {
  const loaded = useDetails(box, center.second_factor);
  return (
    <UsersCard title={`Users of ${box.name}`} center={center} box={box} say={say} {...loaded} />
  );
}
