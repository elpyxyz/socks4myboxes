# Plan for the control center

One website to see and manage all your proxies. **Decided:** React, TypeScript, Vite and
Tailwind, in its own repository. Boxes join over HTTPS, WireGuard or
[SSH](#boxes-that-connect-over-ssh), with a key and mutual TLS from the start, and then
[connect back](#how-boxes-connect-back) only through WireGuard if they can.
The control center runs on a small rented server. Your browser reaches the dashboard only
through WireGuard, or SSH for the first time, so the login page is not open to the internet.
**Built as proposed:** the [security rules](#security-rules) and how
[user names and visited sites](#user-names-and-visited-sites) are handled.

## How it fits together

```mermaid
flowchart LR
    B2[Your browser] -->|WireGuard, login| C

    subgraph server [A rented server]
        C[Control center<br>page, API, gate, database]
    end

    A1[Proxy + agent, home] -->|HTTPS in WireGuard, outgoing only| C
    A2[Proxy + agent, office] -->|HTTPS in WireGuard, outgoing only| C
    A3[Proxy + agent, where WireGuard<br>is not possible] -->|HTTPS, also in SSH, outgoing only| C
```

The **agent** is a small part of each proxy that reports to the control center. The control
center never connects to a box, so boxes need no open port and work behind a home router. It is a
star, not a full mesh: [boxes cannot reach each other](connectivity.md#the-network-at-a-glance).

## Steps

| | Step | Result |
| --- | --- | --- |
| 1 | Login page | done |
| 2 | Overview, designed in Subframe first | done |
| 3 | Connections and users of a single proxy | done, and removed again: a box's own web UI shows them, and the control center shows all boxes |
| 4 | Control center server: own login, database, list of boxes, which join and report over HTTPS with keys and mutual TLS | done |
| 5 | Agent in the proxy: join, report totals, renew the certificate | done, in socks4mybox |
| 6 | WireGuard network on the rented server, for your browser and for boxes | done, in this repository, and so is the SSH login for boxes that cannot use it |
| 7 | User names and visited sites in the reports | done, as described below, but only while the second factor for the login is on |
| 8 | Changes from the control center: end a connection, add and remove users, change a password | done, on boxes that allow it, under the security rules below |

Seeing comes before changing, so that the riskiest part is last. All eight steps are built. Since
then, the port for boxes has lost its access to the database and to the key that signs certificates,
orders are signed, and boxes prove who they are when they join and renew. See [Inside the control
center](#inside-the-control-center). Boxes move to WireGuard by themselves after joining, and can run
[commands](#commands-on-the-machine) if you switch that on. The dashboard shows the machine of each
box, and has the same menu as a box's own web UI.

## How boxes connect back

A box reports once a minute. It always opens the connection. The control center never connects to a
box, and changes something on one only if [the box allows it](#changes-from-the-control-center). The
[guide in socks4mybox](https://github.com/elpyxyz/socks4mybox/blob/main/docs/control-center.md)
describes the protocol.

```mermaid
sequenceDiagram
    actor You
    participant C as Control center
    participant A as Agent on a box
    You->>C: Add a box
    C-->>You: One command with a join code, works once, for 15 minutes
    You->>A: Run the command on the box
    A->>C: Which certificate authority are you?
    C-->>A: Its certificate, which the agent checks against the code
    A->>A: Make a private key, which never leaves the box
    A->>C: A request for a certificate, and proof of having the code
    C-->>A: A certificate for this box only, for 30 days
    opt If it joined another way than WireGuard, and can set it up
        A->>C: My WireGuard key, signed
        C-->>A: Your place in the network, signed
    end
    loop Every minute, over mutual TLS, from here on only through WireGuard if that works
        A->>C: Report
    end
    A->>C: After 20 days: renew, with a new key, signed with the old one
```

Every box has its own key and certificate from the start. You choose only how it joins. After that,
a box that can sets up WireGuard, and [has no other way](connectivity.md#a-box-moves-to-wireguard)
from its first report through it:

| Way | Strength | Cost |
| --- | --- | --- |
| **HTTPS** | nothing more to install on the box | one more public port on the rented server, which answers strangers |
| **SSH, or a tunnel you already have** | works where WireGuard cannot be installed | one more public port on the rented server, which answers strangers once a box uses SSH; your own tunnel needs none |
| **WireGuard** | one WireGuard port is open, only on the rented server, and it does not answer strangers; boxes open no port | one more thing to install and run on every box |

The port for boxes, 7443, handles only joining, reports, renewal and orders that a box fetches, and
the dashboard is not on it. It is closed to the internet until you open it. A stranger who reaches
it gets no further without a join code or a box's certificate. Removing a box ends its access at
once.

On a box, WireGuard runs in a container of its own, or on the machine if you added the box with
WireGuard. So the proxy's container needs no right to change a network.

On the rented server it is the other way round. WireGuard ends in a container, which shares
its network with the dashboard and the port for boxes but not with the server. Rules in there
let your devices reach only the dashboard and boxes only their port. Boxes cannot reach each
other, and the control center cannot open connections to them. So whoever gets a box's key
gets no further than the certificate check. You still manage the server itself through its own
SSH.

Your browser opens the dashboard at `http://10.77.0.1:8089`. WireGuard encrypts everything
from your device to the control center, so there is no certificate of our own that your
browser would have to trust.

Cloudflare's normal proxy cannot be put in front of the port for boxes, as it ends the encryption
and with it both certificate checks. The guide has the
[pros and cons of each way with Cloudflare](connectivity.md#cloudflare-in-front-of-port-7443).

### Inside the control center

The port for boxes belongs to the **gate**. Apart from the WireGuard port and the SSH login for
boxes, it is the only part that you can open to the internet. So it has as little as possible.

```mermaid
flowchart LR
    B[Boxes] -->|7443| G[gate]
    Y[Your browser] --> C[center<br>the page]
    G --> R[records]
    C --> A[api<br>the login]
    R --> D[(database)]
    A --> D
    R --> K[authority<br>the signing key]
    A --> K
```

- **gate** passes on what boxes send. It sees neither the database nor the key that signs
  certificates.
- **records** checks everything again and stores it. It has no network.
- **authority** has the key and does nothing but sign. It has no network either, and the gate cannot
  ask it.
- **api** has the login and signs the orders for boxes. **center** is the page that you open.

Whoever takes over the gate cannot read your password's hash, the second factor or stored visited
sites, and cannot make up orders or certificates for up-to-date boxes. They could still read new
reports, send false ones, shut boxes out, and hold back orders that wait for a box. The
[guide](connectivity.md#if-somebody-takes-over-the-gate) has the full list and how to recover.

Strangers can hold at most 20 of the gate's 200 connections from one address. Somebody with many
addresses could still delay reports. The proxies go on working, and the boxes send later what they
could not.

### Boxes that connect over SSH

SSH is a further way in. Only the path changes: the join code, the box's own key and mutual
TLS stay the same.

**Decided:** the box opens the connection. It logs in to the rented server over SSH, and its
agent reaches the control center through that login. The box opens no port, so this fits those
that cannot use WireGuard but can connect out. You enter the box's SSH public key when you add
it.

The cost is one more open port on the rented server, for SSH. Unlike WireGuard's, it answers
strangers, so it is locked down:

- **Keys only.** Passwords are switched off. Every box has its own SSH key, and removing the
  box removes the key.
- **A login that can do one thing.** It has no shell and no commands. It reaches only the
  address the agents use, not the dashboard or anything else on the server.
- **A known server.** The server's SSH fingerprint comes with the join code. If it changes,
  the box stops connecting. The proxy's users can never use this connection.
- **Apart from your own SSH.** Boxes use a separate SSH service, not the one you manage the server
  with.
- **Off until needed.** Nothing answers on the port until you add the first SSH box.

It runs in a container without any rights on the server, and as a user that can log in nobody
but itself. On the box a systemd service keeps the connection open. `tests/ssh.sh` checks with a
real login that the agents' address works, and that the dashboard, the server itself, opening a
port there, a command, a shell, an unknown key, another user and a changed server key do not.

**Using a tunnel you already have.** The agent only needs an address that leads to the control
center, so an existing SSH tunnel can carry it. Your box already opens a tunnel to the rented
server, so there it is one more `-L` option on the box's ssh command. You keep running the
tunnel yourself, and the control center does not manage it.

The proxy runs in Docker, where `127.0.0.1` is the container and not the box. So the option is
`-L 172.17.0.1:7443:127.0.0.1:7443`, with the address the box has towards Docker, and the
control center's certificate names it. Mutual TLS runs inside the tunnel, so the tunnel itself
does not have to be trusted. This was tried with the real proxy and OpenSSH, on one test
machine.

## Security rules

Whoever takes over the control center must not be able to take over the boxes, except those where
you switched on [commands](#commands-on-the-machine):

1. **Fixed actions only.** The control center can ask only for a set list of actions with
   checked values. Commands are the one exception, with a switch of their own on each box.
2. **The box has the last word.** It takes no orders until that is allowed on the box itself.
   Its settings are not on the list, so the control center cannot open the proxy to other
   machines or to the private network.
3. **HTTPS always** for boxes, also inside a tunnel. A box trusts only the control center's own
   certificate authority, whose fingerprint is in the join code.
4. **The tunnel is for agents and your browser only.** The proxy blocks private addresses by
   default, so its users cannot reach the control center through the tunnel. A box that you
   added with WireGuard loses this protection if it allows the private network. One that moved to
   WireGuard by itself does not, as its tunnel is in a container that only the agent's reports go
   through.
5. **Only hashes of join codes are stored** in the control center. A box's private key never
   leaves the box. The key that signs certificates is in a container of its own, which does
   nothing but sign.
6. **A second factor to log in,** because the dashboard would show who visited what. It is a
   code from an app on your phone (TOTP), which you set up in **Settings**. The control center
   should store no names or sites until it is on.
7. **A log on both sides** of who changed what, and when.
8. **Off by default.** No agent runs until a join code is entered, and a box can leave without
   asking.

## Changes from the control center

**Decided:** you can control a box from the dashboard. How it works was our proposal:

- **Four actions:** end a connection, add a user, change a password, remove a user. The proxy's
  settings stay in its own web UI.
- **Off by default.** The settings page of the box's web UI allows it, or
  `CONTROL_CENTER_ORDERS=allow` in its `.env`. It also needs the second factor for the login.
- **The box fetches its orders.** It asks over the connection that it opens itself, and the
  control center holds back the answer until there is an order. So no port opens on the box, and
  an order arrives within a second or so.
- **Each order runs once or never.** It is handed out a single time, and dropped if the box does
  not ask within 30 seconds.
- **Every order is signed** by the API, for one box and at that moment. So the gate, which can be
  open to the internet, can pass orders on but not make them up.
- **No passwords in the control center.** It hashes a new one at once, in the form that the box
  stores, and deletes the hash once the box has it.
- **Logs.** The box's page shows the last changes and what came of them, and the box writes the
  same to its own log. The [logs](using.md#logs) of the control center list the changes too, without
  the names of users.

**What stays a risk:** whoever takes over the control center with its API, and not only the gate,
could add a user for themselves on the boxes that allow orders, and use their proxies.

## Commands on the machine

**Decided:** you can control the whole machine of a box, although whoever takes over the control
center then owns every box that allows it. How it works was our proposal:

- **Off by default, with a switch of its own.** Somebody has to run a script as root on the box.
  Allowing changes to the proxy does not switch it on, and neither does an update.
- **Like orders, but through WireGuard only.** The box fetches a signed command and runs it once or
  never. The control center never connects to a box.
- **A fresh code** from the app, good for one box and 15 minutes.
- **No live terminal.** One command at a time, for at most 30 minutes, and the output at the end.
- **Kept for 30 days,** because commands and output can hold secrets. Logs do not show them.

[Run commands on a box](using.md#run-commands-on-a-box) says how to use it.

## User names and visited sites

The agent sends everything its web UI shows, except passwords and keys. So the control center
holds the browsing history of everyone who uses a box. How long it is kept is decided. The rest
of this was the proposal for handling it, and is built this way:

- **What is stored.** User names, ended connections, failed requests and refused logins, each
  with the site's name and port, the user's own address, the time and the traffic. The box's
  settings are not kept, as nothing shows them yet. Open connections are shown but not kept as
  history. The proxy does not see the pages inside an HTTPS site.
- **The latest logs of a box.** Up to 20 entries of its own log, which can name users and sites.
  Each report replaces them, and the same rules hold: only with the second factor on, for at most
  30 days, and gone when you delete details.
- **The machine of a box.** Its operating system, its architecture and when it started. This says
  nothing about any user, so it is kept with the second factor off and from boxes that send only
  totals, too.
- **How a box connects.** Its page shows the way it comes, the address it last reported from, its key
  and until when its certificate is valid. This is kept with the second factor off, too.
- **How long. Decided:** single entries for 30 days. Older ones are deleted automatically
  every day. Daily totals per user, without sites, for a year, as each box
  already does.
- **Passwords typed as names.** Someone may type a password in place of their name. Since
  [socks4mybox#45](https://github.com/elpyxyz/socks4mybox/pull/45), a box
  sends the name of a refused login only if one of its users has it. The control center checks
  this again and otherwise stores "unknown name", because older boxes still send it.
- **Where.** In the control center's database, readable only by its own system user, and not by the
  gate. None of it goes into the logs, neither those on the **Logs** page nor those of the
  containers. It is not encrypted by itself, so the disk and backups should be. That is up to you on
  the server.
- **Who sees it.** Only you, after logging in through WireGuard. Overviews show totals.
  Visited sites are on a page of their own, for one user at a time, and every look at it is
  logged.
- **Deleting.** You can delete the details of one user, one box or all boxes at any time. That
  covers single entries, user names and daily totals per user. Removing a box deletes its
  details. The box still has its own records, but its older daily totals are not taken in again.
- **Off per box.** Each box has its own setting for what it sends.
  With "totals", no user names, addresses or sites leave the box. The default is to send
  everything.
- **After a switch to totals.** Details the control center already has stay there. The box's
  page then says so and offers to delete them. It does not delete them by itself, because a
  box that was taken over could otherwise erase its own traces. What you leave is deleted when
  its time is up.
- **Not trusted.** A box that was taken over can send anything, so every value is checked and
  shown only as text. The control center cuts long text and stops storing entries of a box that
  has a million, so that one box takes up little more than 1 GB.

If other people use your boxes, tell them what is recorded and for how long. Depending on the
country, the law may require it.

## Open questions

- Will only you log in to the control center, or others too, with fewer rights? So far only
  you can.
