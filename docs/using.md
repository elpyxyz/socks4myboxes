# Use the control center

- [What is on each page](#what-is-on-each-page)
- [Change things on a box](#change-things-on-a-box)
- [Run commands on a box](#run-commands-on-a-box)
- [Open it through WireGuard](#open-it-through-wireguard)
- [The machine of a box](#the-machine-of-a-box)
- [Who visited what](#who-visited-what)
- [Logs](#logs)

## What is on each page

| Page | What you see | What you can do |
| --- | --- | --- |
| **Overview** | which boxes need you and why, and for each box how long it has been running, its connections, users and traffic, and [its machine](#the-machine-of-a-box) | add a box, get a new join code, remove a box |
| **One box** | how it and [its machine](#the-machine-of-a-box) are doing, what it lets you do, a console for commands, its users, what you changed, the latest logs of the box, the last 30 days, how it connects | add a user, change a password, remove a user, run a command as root, delete what is stored about a user or the box |
| **Visited sites** | what one user of a box connected to | end an open connection |
| **Connections** | who is connected through which box, for all boxes | |
| **Users** | the users of all boxes, their open connections and traffic | add a user, change a password, remove a user, delete what is stored about a user |
| **Connect a box** | the three steps, and the ways a box can connect | add a box |
| **Logs** | what you and your boxes did, and what went wrong | |
| **Settings** | | change the password, set up the second factor, delete what is stored about all boxes |
| **Site map** | every page, and which calls it makes | |

- **The menu** is the same as in a box's own web UI. Open a box on the overview to get to its page.
- **On a phone,** the menu is at the bottom, and **Connections** leads to the logs. On the page of a box,
  the icons at the bottom lead to its cards, and the menu is above the page.
- **Connections, Users and Visited sites** stay empty until your second factor is on.
- **Buttons that change a box** only show up if [the box allows it](#change-things-on-a-box).
- **The settings of a box** are not here but in its own web UI. That one is purple and this dashboard
  is red, so that you always see where you are.

## Change things on a box

A box takes no orders until you allow them **on the box itself**. The control center cannot do that
for you:

1. Turn on the second factor in **Settings**, if you have not yet.
2. In the box's own web UI, open **Settings**, and under **Control center** set **What it may do**
   to **Make changes**. If that is not there, update the box first: run `./deploy/update.sh` in
   the folder of the proxy.

Without the web UI, set `CONTROL_CENTER_ORDERS=allow` in the box's `.env` and run
`./deploy/run.sh` there.

Within a minute the box's page has **Add user**, **Change password** and **Remove user**, and the visited
sites have **Disconnect**. Those four are all that a box takes. Its settings stay out of reach.

- **It takes a second or two.** The box asks for orders over the connection that it opened, and the
  page waits until the box says what came of it. An order that the box does not ask for within 30
  seconds is dropped, so nothing happens later by surprise.
- **The box has the last word.** It checks every order again, and says why it refuses one.
- **Every order is signed**, for one box and at that moment, so the gate cannot make any up. Boxes
  check that from the version with signed orders on, and then take no others. So update the
  control center first and the boxes after it, and keep their clocks right: 5 minutes apart is
  too much.
- **Passwords are not stored here.** The control center turns a new password into the hash that the
  box keeps, and forgets both.
- **Think about who could use this.** Whoever takes over the whole control center could give
  themselves a login to the proxies on the boxes that allow orders. Leave it off where you do not
  need it. To turn it off again, choose **Only watch** in the same place. If you allowed it in
  `.env` instead, setting `CONTROL_CENTER_ORDERS=refuse` there works too.

## Run commands on a box

**Commands** on a box's page is a console that runs anything as root on its machine: updates,
restarts, a look at a file. This is off until you switch it on **on the box**. Allowing changes, as above, does not switch
it on, and neither does an update.

```mermaid
sequenceDiagram
    actor You
    participant C as Control center
    participant B as Box
    You->>C: Command, and a code from your app
    C->>C: Sign it for this box
    B->>C: Any orders? Through WireGuard only
    C-->>B: The signed command
    B->>B: Check it, write it down, run it as root
    B->>C: How it ended, and what it printed
    C-->>You: Show output
```

1. Turn on the second factor in **Settings**, if you have not yet.
2. Update the box. It has to use [WireGuard](connectivity.md#a-box-moves-to-wireguard), and needs
   Docker and systemd.
3. Copy the command from **What you can do from here** on the box's page, and run it on the box, in the
   folder of the proxy. It names the box and this control center, so that the box takes commands from
   no other.

The page notices within a minute or so. `sudo ./deploy/machine-control.sh off` on the box switches it
off again, and so does a new join code.

Good to know:

- **It takes a code from your app,** also if you just logged in with one. One code is enough for 15
  minutes, for one box and one browser.
- **One command at a time,** for at most 30 minutes. **Stop command** ends it earlier.
- **Whatever a command leaves in the background ends with it.** Start a lasting program with
  `systemctl` or `systemd-run`.
- **Enter runs the command.** Shift and Enter start a new line.
- **You see the output once the command has ended,** and at most the last 64 KB of it. The
  console starts empty each time you open the page. Below it are the latest twenty commands, with
  **Show output** for each.
- **It cannot ask you anything,** so use options such as `apt-get -y`.
- **Do not put passwords in commands.** The command and its output are stored for 30 days, and the
  gate can read both as they pass. **Delete all history of this box** deletes them sooner.
- **Logs** here say that a command was sent, to which box and from which address, but not what it was.
  The box writes the whole command to the log of its machine.

**Whoever takes over the whole control center can run anything as root on every box that has this
on.** The code does not stop them, because the control center is what checks it. So switch it on only
where you need it.

## Open it through WireGuard

1. Install [WireGuard](https://www.wireguard.com/install/) on your laptop or phone and add an
   empty tunnel there. The app makes a key pair and shows the public key. The private key never
   leaves your device.
2. On the server, let the device in:

   ```sh
   docker compose exec api python -m center device add laptop '<its public key>'
   ```

3. Add the lines that it prints to the tunnel, switch it on and open <http://10.77.0.1:8089>.
   There is no HTTPS on the page, because WireGuard encrypts everything on the way.

`python -m center devices` lists your devices, and `python -m center device remove laptop` keeps
one out from then on. In this network, your devices reach only the dashboard.
[Who can reach what](connectivity.md#the-network-at-a-glance) is in the guide.

## The machine of a box

The page of a box and the overview show the operating system of its machine, the architecture, and how
long the machine has been running, next to how long the proxy has. A box says so itself in each
report, also if it sends only totals.

- **Boxes before v0.4.0-alpha** do not send it. Their page says so, until you
  [update](server.md#update) them.
- **"Not known"** is what the box could not find out.
- The logo is that of the system, or of the one it is based on. A penguin is another Linux, and a
  plain computer means that the box does not know its system.

## Who visited what

Boxes also report their users' names and the sites they visit. To get only totals, set
`CONTROL_CENTER_REPORT=totals` on the box. The control center stores the names and sites only while
your second factor is on, and otherwise throws them away on arrival.

- Visited sites are deleted after 30 days, and the daily totals of each user after a year. That
  goes for the copies that an [update](server.md#go-back) keeps, too.
- What you changed from here is kept for a year, and [commands](#run-commands-on-a-box) with their
  output for 30 days.
- **Latest logs received from** a box, on its page, are up to 20 entries of the box's own log. Each
  report replaces them. **User** is whom an entry is about, if anybody. An entry without a message has
  a dark red background. They can name users and sites, so they are stored and shown only while your
  second factor is on, and deleted after 30 days. Looking at them is not noted, unlike looking at
  visited sites. Boxes that send only totals send none.
- You can delete what is stored about one user, one box or all boxes at any time. The box keeps its
  own records. What it reports after that is stored again, but not the older daily totals. Deleting
  one user also deletes the box's latest logs, which come back with its next report.
- The name of a refused login is stored only if the box has a user with that name, because it may
  be a password typed in the wrong field.
- **The database is not encrypted.** Keep it on an encrypted disk, and encrypt backups of it.

If other people use your boxes, tell them what is recorded and for how long. Depending on the
country, the law may require it.

## Logs

**Logs** in the menu shows what the control center noticed, latest first. A text that does not fit
on its line is cut, and **Expand** next to it shows all of it.

| Severity | Events |
| --- | --- |
| Information | logged in or out, password changed, second factor on, visited sites opened, details deleted |
| | box added, joined, restarted, back or removed, new join code, certificate renewed |
| | box has [only WireGuard](connectivity.md#a-box-moves-to-wireguard) from now on |
| | change requested or made on a box, command or stop sent to a box, WireGuard device added or removed, control center started |
| Warning | wrong password, wrong code, second factor off, join code refused, box refused, box silent, change failed, automatic update failed |
| Error | something failed in the server itself, in the containers `api` or `records` |

- **A box is silent** once it has not reported for 3 minutes.
- **A box is refused** if it does come through, but what it sends cannot be used. The entry says why. It
  is there at most once an hour for the same reason.
- **An automatic update failed** if the server could not look for a new release or could not install
  it. The old version goes on running. Updates that you start by hand are not in there.
- **The same again** within 10 minutes is one entry that says how often it happened. Of refused join
  codes, at most one in 5 seconds is counted.
- **No user names, visited sites or passwords** are in there, so the logs also work without a
  second factor. The names of boxes and the addresses that you log in from are.
- **You cannot delete entries here,** so whoever gets into the dashboard cannot hide what they did.
  They go after a year, or when there are more than 1000 of the same event.

The latest logs of a box itself are [on its own page](#who-visited-what). What the other containers
write is not on this page. For that, run `docker compose logs` on the server.
