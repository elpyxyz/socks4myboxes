# Development

## How the parts fit together

There are seven containers, each with only the rights that it needs:

```mermaid
flowchart LR
    P["Boxes"] -->|"HTTPS, 7443"| G
    P -->|"UDP 51820"| T
    P -->|"TCP 2222"| H
    Y["Your browser"] -->|"SSH, 8090"| C
    Y -->|"UDP 51820"| T

    subgraph net ["share one network"]
        H["ssh"] --> G["gate"]
        T["tunnel"] --> G
        T --> C["center<br>the page"]
    end
    subgraph none ["no network, only sockets"]
        R["records"]
        A["api"]
        K["authority<br>the signing key"]
    end
    G --> R
    C --> A
    R --> K
    A --> K
    R --> D[("database")]
    A --> D
```

| Container | What it does | What it can reach |
| --- | --- | --- |
| `center` | the control center as you open it: serves the page, and passes your clicks on to `api` | the socket of `api` |
| `api` | what is behind the page: the login, the list of boxes and the database | the database and the socket of `authority`, but no network at all |
| `gate` | where boxes join and report | the socket of `records` |
| `records` | stores what boxes report, and answers the few questions that the gate may ask | the database and the socket of `authority`, but no network at all |
| `authority` | signs certificates for boxes, the gate and your orders, with the key that lets boxes in | that key, but no network at all |
| `tunnel` | the WireGuard network | the settings of its own network |
| `ssh` | the SSH login for boxes | the gate |

## Work on it

Needs Node 26 and a control center that runs on this machine, whose port 8090 answers the API
calls.

```sh
npm ci
npm run dev      # the page, updated as you type
npm test         # the tests
npm run build    # checks the types, then builds into dist/

./tests/setup.sh debian:13  # deploy/setup.sh on a fresh system, in a container
./tests/update.sh        # updates and rolls back real installations, next to one that is there
python3 -m unittest      # the tests of the control center's server, with Python and openssl
sh tests/wireguard.sh    # real tunnels to a running control center, also of a box that moves there
sh tests/ssh.sh          # the same for the SSH login
```

**To release a version,** wait until the tests on the main branch have passed, and publish a release
on GitHub with a new tag such as `v0.2.0`. Servers with [automatic
updates](server.md#update-by-itself) install it in the next night. Never move a tag that is out: they
would stop updating.

**The scripts in `deploy/`** are the same here and in
[SOCKS4MyBOX](https://github.com/elpyxyz/socks4mybox), except `project.sh`, which has all that differs.
Change the others in both repositories; GitHub's checks warn if they are not the same.

Where things are:

| | |
| --- | --- |
| `center/` | the server, with one file for each container, such as `gate.py`, `records.py` and `authority.py` |
| `center/api.py` | the calls that the page makes: which path does what, and what the pages show |
| `center/control.py` | what you have a box do from the page: who may, signing it, and leaving it for the box |
| `center/joining.py` | adding and removing boxes, their join codes, and letting them in |
| `center/login.py` | who may use the dashboard: the password, the second factor and the logins |
| `center/store.py`, `center/database.py` | the boxes, devices and settings in the database, and its tables. Logs, orders and details have files of their own |
| `center/orders.py`, `center/commands.py` | what a box can be told to do: changes to its users, and commands that it runs as root |
| `center/copies.py` | deletes details from the copies of the database that updates keep |
| `center/logs.py` | the logs that the dashboard shows: what goes in, and what must not |
| `center/sparing.py` | warnings that others can cause as often as they like, which a container writes once an hour |
| `deploy/` | the scripts that install, update, start and stop it |
| `src/api.ts`, `src/types.ts` | the calls to the control center, and what it answers |
| `src/orders.ts` | has a box do something, and waits for what comes of it |
| `src/useServer.ts` | asks it every second, and keeps the latest answer |
| `src/useDetails.ts` | asks for the users and the rest of one box, again after each report |
| `src/usePages.ts` | loads a long list page by page, for the logs and the visited sites |
| `src/useBusy.ts` | for a button that asks the server for something: that it is busy, and why it failed |
| `src/useHash.ts`, `src/scrolling.ts` | the address of the page, and where you were on it when you go back |
| `src/App.tsx` | picks the page, by the login and the part of the address after `#` |
| `src/pages/` | the pages |
| `src/sitemap.ts` | the list of pages and what is on them, which the site map page shows |
| `src/boxes/` | the list of boxes, and what pages share about them |
| `src/boxes/cards/` | the cards on the page of a box |
| `src/boxes/commands/` | the card that runs commands on a box, with its console and history |
| `src/boxes/joining/` | the dialogs that add and remove a box, and what to run on it |
| `src/boxes/status.ts` | says in words how a box is doing, and all of them together |
| `src/boxes/cards/cards.ts` | the icon of each of those cards, which on a phone is also its tab at the bottom |
| `src/users/` | a user of a box, and the dialogs that change one |
| `src/settings/` | the control center's own settings: its password and the second factor |
| `src/components/` | parts that pages share, in folders by what they are for |
| `src/components/page/` | what is around every page: the menu, the sentence at the top, the cards and how they lie beside each other. `Boundary.tsx` is what you see if the page cannot show an answer, instead of nothing |
| `src/components/form/` | buttons, fields and dialogs |
| `src/components/table/` | the table, from the web UI of a box, with its `table.css`, the logs in it, and the way to older pages |
| `src/components/text/` | small pieces of text: a fact, an event, a command to copy. `Problem.tsx` says that something is loading or why it did not come, `ErrorLine.tsx` why something that you asked for did not happen |
| `src/components/chart/` | the knitted chart, as in the web UI of a box |
| `src/components/icons/`, `public/systems.svg` | the icons, and the logos of operating systems, from [simple-icons](https://simpleicons.org), and which one belongs to a box |
| `src/tests/` | the tests of the pages, by topic. `fakeCenter.ts` stands in for the server, with what is in `samples.ts` |

Colors, text sizes and corners in `src/theme.css` have the names they have in Subframe, so code
exported from there fits in. The colors differ on purpose: the dashboard is red and a box's own web
UI is purple, so that you see which one you are in. Buttons for what cannot be undone are a darker
red.

## Packages

Only React is in what the browser gets. The others are for building and testing. Versions
are exact, `npm ci` checks them against `package-lock.json`, no package may run its own code
while it is installed, and versions younger than a week are left out (see `.npmrc`). The
tests on GitHub fail if one that the browser gets has a known serious flaw.
