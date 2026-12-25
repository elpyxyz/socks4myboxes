import { useState } from "react";
import type { State } from "../api";
import { Button } from "../components/Button";
import { Card, Tray } from "../components/Card";
import { Icon } from "../components/Icon";
import { Page } from "../components/Page";
import { useToast } from "../components/useToast";
import type { Proxy } from "../useProxy";
import { AddDialog, PasswordDialog, RemoveDialog } from "../users/UserDialogs";
import { UserList } from "../users/UserList";

/** Which dialog is open, and for whom. */
type Open = { what: "add" } | { what: "password" | "remove"; name: string };

/** Who may use one box. */
export function UsersPage({ proxy, state }: { proxy: Proxy; state: State }) {
  const [open, setOpen] = useState<Open>();
  const [toast, say] = useToast();

  const dialog = {
    onClose: () => setOpen(undefined),
    onDone: async (text: string) => {
      say(text);
      await proxy.check();
    },
  };

  return (
    <Page proxy={proxy} page="users" toast={toast}>
      <Tray>
        <Card
          title="Users"
          icon="users"
          action={
            <Button onClick={() => setOpen({ what: "add" })}>
              <Icon name="add" />
              Add user
            </Button>
          }
        >
          <UserList
            state={state}
            onChange={(name) => setOpen({ what: "password", name })}
            onRemove={(name) => setOpen({ what: "remove", name })}
          />
        </Card>
      </Tray>
      {open?.what === "add" && <AddDialog {...dialog} />}
      {open?.what === "password" && <PasswordDialog name={open.name} {...dialog} />}
      {open?.what === "remove" && (
        <RemoveDialog
          name={open.name}
          last={state.needs_login && state.users.length <= 1}
          {...dialog}
        />
      )}
    </Page>
  );
}
