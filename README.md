# SOCKS4MyBOXES control center

See all your [SOCKS4MyBOX](https://github.com/elpyxyz/socks4mybox) proxies on one page: which
ones run, who uses them, and how much traffic goes through. Each machine with a proxy is a
**box**. The boxes report to the **control center**, which runs on a server of yours.

![The overview with two boxes, each with its running time, connections, users and traffic](docs/overview.png)

The control center watches your boxes. On boxes that allow it, you can also
[change users and end connections](#change-things-on-a-box) from here.

- [Quick start](#quick-start)
- [What is on each page](#what-is-on-each-page)
- [Change things on a box](#change-things-on-a-box)
- [Connectivity and security](#connectivity-and-security)
- [Look after it](#look-after-it)
- [Develop](#develop)

## Quick start

You need a Linux server with Docker, and a kernel from 5.6 on, which has WireGuard. The control
center needs no domain and no proxy on that server.

**1. Start it on the server.**

```sh
git clone https://github.com/elpyxyz/socks4myboxes.git
cd socks4myboxes
./deploy/install.sh
```

It asks for the server's name or public address and for the password that you will log in with,
and starts everything. If Docker needs `sudo` on the server, put `sudo` in front.

**2. Open it from your own computer.** The page is not open to the internet, so go through SSH
the first time. Run this on your computer, not on the server:

```sh
ssh -L 8090:127.0.0.1:8090 you@your-server
```

Leave that running, open <http://localhost:8090> and log in. You are in the right place if it is
red and says **SOCKS4MyBOXES**, with **Control center** under it. The purple page that says
SOCKS4MyBOX is the web UI of one box. Later you can use [WireGuard](#open-it-through-wireguard)
instead of SSH, on a phone too.

**3. Add a box.** Choose **Add box** at the top right of the first page, give the box a name and
pick [how it connects](#how-a-box-connects). The page then shows one command to run on the box, in
the folder of the proxy, and says when the box has joined. The command works once, for 15 minutes.
It also gets the newest version of the proxy, or installs it if the box has none yet. If Docker
needs `sudo` on the box, put `sudo` in front of `CONTROL_CENTER_HOST`.

**4. Turn on the second factor** in **Settings**. From then on, logging in also takes a code from
an app on your phone. Until it is on, the control center does not store who visited what.

**To try it on one computer,** with a box in Docker on the same machine, install it with an address
that containers can reach. `127.0.0.1` is no use to a box, as that is its own container.

```sh
CONTROL_CENTER_HOST=172.17.0.1 BOXES_BIND=172.17.0.1 ./deploy/install.sh
```

Then add the box with **HTTPS**. Do not use `network_mode: host`.

## What is on each page

| Page | What you see | What you can do |
| --- | --- | --- |
| **Overview** | every box: whether it reports, for how long it has been running, its connections, users and traffic | add a box, get a new join code, remove a box |
| **One box** | how it connects, its users, what you changed, the last 30 days | add a user, change a password, remove a user, delete what is stored about a user or the box |
| **Visited sites** | what one user of a box connected to | end an open connection |
| **Settings** | | change the password, set up the second factor, delete what is stored about all boxes |
| **Site map** | every page, and which calls it makes | |

Click a box on the overview to get to its page. Its settings are not here but in its own web UI.
Buttons that change a box only show up if [the box allows it](#change-things-on-a-box).
This dashboard is red and a box's web UI is purple, so that you always see where you are.

Behind it are seven containers, each with only the rights that it needs:

| Container | What it does | What it can reach |
| --- | --- | --- |
| `center` | the control center as you open it: serves the page, and passes your clicks on to `api` | the socket of `api` |
| `api` | what is behind the page: the login, the list of boxes and the database | the database and the socket of `authority`, but no network at all |
| `gate` | where boxes join and report | the socket of `records` |
| `records` | stores what boxes report, and answers the few questions that the gate may ask | the database and the socket of `authority`, but no network at all |
| `authority` | signs certificates for boxes, the gate and your orders, with the key that lets boxes in | that key, but no network at all |
| `tunnel` | the WireGuard network | the settings of its own network |
| `ssh` | the SSH login for boxes | the gate |

## Change things on a box

A box takes no orders until you allow them **on the box itself**. The control center cannot do that
for you:

1. Turn on the second factor in **Settings**, if you have not yet.
2. In the box's own web UI, open **Settings**, and under **Control center** set **What it may do**
   to **Make changes**. If that is not there, update the box first: run `git pull` and
   `./deploy/run.sh` in the folder of the proxy.

Without the web UI, set `CONTROL_CENTER_ORDERS=allow` in the box's `.env` and run
`./deploy/run.sh` there.

Within a minute the box's page has **Add user**, **Change password** and **Remove**, and the visited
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
- **Think about who could use this.** Whoever takes over the whole control center could give themselves a
  login to the proxies on the boxes that allow orders. Leave it off where you do not need it. To
  turn it off again, choose **Only watch** in the same place. If you allowed it in `.env` instead,
  setting `CONTROL_CENTER_ORDERS=refuse` there works too.

## Connectivity and security

### What is open

| Port | For | Who can reach it |
| --- | --- | --- |
| 8090, TCP | the dashboard | only the server itself, so you, through SSH |
| 7443, TCP | boxes that join and report | only the server itself, until you set `BOXES_BIND=0.0.0.0` |
| 51820, UDP | WireGuard, for your devices and boxes | everyone, but it does not answer strangers |
| 2222, TCP | the SSH login for boxes | everyone, but nothing answers until you add a box that uses SSH |

**Docker opens its ports past firewalls such as ufw.** What decides is `.env` and the firewall of
your provider. Open UDP port 51820 there, and TCP port 2222 or 7443 only if a box needs it.
[Ports and firewalls](docs/connectivity.md#ports-and-firewalls) has the steps for a server with ufw.

If the start fails with "address already in use", something else on that machine has the port. For
51820 that is often a WireGuard connection of its own. Choose another one in `.env` with
`WIREGUARD_PORT`, `BOXES_SSH_PORT` or `UI_PORT`, then run `./deploy/run.sh`.

### How a box connects

A box always calls the control center, never the other way round. So a box needs no open port,
and can be behind a home router. Whichever way you pick, the reports go to port 7443 over TLS 1.3,
and both sides show each other a certificate. [How the control center and a box
connect](docs/connectivity.md) explains it with diagrams, and says what to do if a box does not
show up.

| Way | Pick it if | On the server |
| --- | --- | --- |
| **HTTPS** | you want the least to set up | set `BOXES_BIND=0.0.0.0` in `.env`, run `./deploy/run.sh`, and open TCP port 7443 |
| **WireGuard** | you want port 7443 closed to the internet | nothing more |
| **SSH** | the box can only get out over SSH | open TCP port 2222 |
| **My own SSH tunnel** | you already keep one running from the box | nothing more |

For WireGuard and SSH, **Add box** first asks for a public key, and has the command that shows it on
the box. If you run the proxy without Docker, its own
[guide](https://github.com/elpyxyz/socks4mybox/blob/main/docs/control-center.md) says how it joins.

### Open it through WireGuard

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
one out from then on. In this network, your devices reach the dashboard and boxes reach port 7443.
Nobody reaches anything else, neither each other nor the server itself.

### Check it yourself

Run these on the server, in the folder of the control center, unless it says otherwise.

| What to check | Where or how | What you should see |
| --- | --- | --- |
| Everything runs | `docker compose ps` | seven containers, all `healthy` |
| What is open | `sudo ss -tulpn \| grep docker` | `127.0.0.1` in front of 8090, and of 7443 unless you opened it |
| The dashboard is closed to the internet | on another machine: `curl -m 5 http://your-server:8090` | no connection |
| A box gets through | click the box on the overview | **Connected**, and a last report less than a minute or so ago |
| The way it comes | **Connection** on the same page | the way you picked, and the address you expect |
| Its certificate | **Connection**, too | a date in the future. The box renews it in time |
| It is the right box | **Connection** shows its key. On the box, for SSH: `sudo ssh-keygen -lf /etc/socks4mybox/ssh.key.pub`, for WireGuard: `sudo wg show` | the same key |
| It is the right control center | `docker compose exec authority openssl x509 -in /authority/ca.pem -noout -fingerprint -sha256` | the long part in the middle of the join code, apart from the colons and capitals |
| Nobody reports without a certificate | `curl -k https://127.0.0.1:7443/v1/report -d '{}'` | `Join first.` |
| Who is in the WireGuard network | `docker compose exec tunnel wg show` | a `latest handshake` for each one that is switched on |
| Who tried to log in | `docker compose logs api` | `wrong password from` and an address |
| Which boxes joined or were refused | `docker compose logs records` | `box 1 joined`, or `refused a join code` |
| Who logged in over SSH | `docker compose logs ssh` | `Accepted publickey`, with the key that the box's page shows |
| Who looked at visited sites | **Stored details** on the box's page | the last five times |
| What was changed from here | **Changes made from here** on the box's page | the last ten changes, and what came of each |
| The same, as the box saw it | on the box: `docker compose logs proxy \| grep "control center"` | a line for each change |

If a box does not show up, look at its own log first: `docker compose logs proxy` in the folder of
the proxy says `control center: joined`, or
[what is wrong](docs/connectivity.md#if-a-box-does-not-show-up).

### How it is protected

- **Your login** takes a password, and with the second factor a code that works once. After 10
  wrong passwords an address has to wait a minute. After 5 wrong codes everybody has to wait 15
  minutes.
- **Join codes** work once, for 15 minutes. A box proves that it has one
  without sending it. A code also has the fingerprint of the control center, so a box cannot be led
  to another one.
- **Certificates** of boxes last 30 days. Boxes renew them by themselves, which takes the old key.
  A box that was off for longer needs a new join code. Removing a box ends its access at once.
- **Strangers** can hold at most 20 connections to the gate from one address. [What that does not
  stop](docs/connectivity.md#if-somebody-floods-the-gate) is in the guide.
- **Containers** run without the rights they do not need, on a file system that they cannot write
  to. Only `authority` has the key that lets boxes in, and `api`, `records` and `authority` have no network.
- **The gate** is the only part that you can open to the internet, so it cannot see the database
  and that key: not your password's hash, the second factor or the visited sites. [What somebody who takes it
  over could still do](docs/connectivity.md#if-somebody-takes-over-the-gate) is in the guide.

### Who visited what

Boxes also report their users' names and the sites they visit. To get only totals, set
`CONTROL_CENTER_REPORT=totals` on the box. The control center stores the names and sites only while
your second factor is on, and otherwise throws them away on arrival.

- Visited sites are deleted after 30 days, and the daily totals of each user after a year.
- What you changed from here is kept for a year.
- You can delete what is stored about one user, one box or all boxes at any time. The box keeps its
  own records. What it reports after that is stored again, but not the older daily totals.
- The name of a refused login is stored only if the box has a user with that name, because it may
  be a password typed in the wrong field.
- **The database is not encrypted.** Keep it on an encrypted disk, and encrypt backups of it.

If other people use your boxes, tell them what is recorded and for how long. Depending on the
country, the law may require it.

## Look after it

| To | Run |
| --- | --- |
| update it | `./deploy/install.sh` |
| apply what you changed in `.env` | `./deploy/run.sh` |
| restart all of it | `./deploy/restart.sh` |
| stop it, and keep everything | `./deploy/stop.sh` |
| only build it, without starting anything | `./deploy/build.sh` |
| set a new password, which logs out every browser | `docker compose exec api python -m center password` |
| turn off the second factor after you lost the phone, which logs out every browser | `docker compose exec api python -m center second-factor off` |

**Update the boxes after the control center, within a few days.** One from before boxes prove who
they are (December 2026) cannot renew its certificate until you do. From 20 days after it joined, it
then reports less often and takes no orders, and after 30 days it needs an update and a new join
code.

An update keeps `.env`, the password, the boxes and the rest of the data. If `git pull` fails,
`install.sh` stops and leaves everything as it was. If you started the control center with
`docker compose` before, just run `install.sh` in the same folder. It also takes the old name of
the Compose file, `compose.center.yaml`, out of your `.env`. Commands with
`-f compose.center.yaml` work without that part now.

The page was a service called `dashboard` once, and is `center` now. What was `center` is `api`.
Update with `install.sh` and not with `docker compose up`, which leaves the old container on the
ports that the new one needs. In commands that you wrote down, `docker compose exec center` is now
`docker compose exec api`.

The settings in `.env` have the same kind of names as those of SOCKS4MyBOX now. The scripts in
`deploy/` change the old names in your `.env` and keep the values. They still take the old ones from
the environment, but change them in your CI jobs, and in Compose files of your own. Nothing changes
on the boxes.

| Old name | Name now |
| --- | --- |
| `CENTER_HOST` | `CONTROL_CENTER_HOST`, as in the box's `.env` |
| `CENTER_PORT` | `UI_PORT` |
| `CENTER_BOXES_BIND` | `BOXES_BIND` |
| `CENTER_SSH_PORT` | `BOXES_SSH_PORT` |
| `CENTER_WIREGUARD_ADDRESS` | `WIREGUARD_ADDRESS` |
| `CENTER_WIREGUARD_PORT` | `WIREGUARD_PORT` |

In a CI job or another script, `install.sh` asks nothing, and ends with a status other than 0 if
something fails. Give it the settings in the environment, by their names in `.env.example`:

```sh
CONTROL_CENTER_HOST=control.example.com ./deploy/install.sh --without-pull
```

- `--without-pull` installs the version that the job checked out, not a newer one.
- The settings go into `.env` and replace what is there. Empty ones are ignored.
- Many CI systems empty the folder before each job, and `.env` goes with it. Then give every
  setting that is not at its default each time.
- The password is not a setting. Set it once on the server, with the command in the table.
- Let only one job at a time install on the same server.

If the codes from your phone are refused, check the time on the phone and on the server. Both have
to be right.

Everything is in these volumes. Back them up, and treat the backups like passwords:

| Volume | What is in it | Without it |
| --- | --- | --- |
| `socks4myboxes-center_data` | the boxes, your devices, the password, the secret of the second factor, and who visited what | you start from nothing |
| `socks4myboxes-center_authority` | the key that signs certificates. Whoever has it can pose as the control center or as a box | every box has to join again |
| `socks4myboxes-center_tunnel` | the private key of the WireGuard network | every device and box needs the new public key |
| `socks4myboxes-center_ssh` | the private key of the SSH login | boxes that use SSH need the new public key |

`.env.example` explains every setting.

## Develop

Needs Node 26 and a control center that runs on this machine, whose port 8090 answers the API
calls.

```sh
npm ci
npm run dev      # the page, updated as you type
npm test         # the tests
npm run build    # checks the types, then builds into dist/

python3 -m unittest      # the tests of the control center's server, with Python and openssl
sh tests/wireguard.sh    # real tunnels to a running control center; see the top of the file
sh tests/ssh.sh          # the same for the SSH login
```

Where things are:

| | |
| --- | --- |
| `center/` | the control center's server: login, database, join codes, the gate where boxes join and report, the WireGuard network and the SSH login |
| `deploy/` | the scripts that install, start and stop it |
| `src/api.ts` | the calls to the control center, and what it answers |
| `src/useServer.ts` | asks it every second, and keeps the latest answer |
| `src/App.tsx` | picks the page, by the login and the part of the address after `#` |
| `src/pages/` | the pages |
| `src/sitemap.ts` | the list of pages and what is on them, which the site map page shows |
| `src/boxes/` | the list of boxes, how each connects, and the dialogs |
| `src/users/` | a user of a box, and the dialogs that change one |
| `src/settings/` | the control center's own settings: its password and the second factor |
| `src/components/` | parts that pages share, such as the button |
| `src/cloth.ts` | draws the knitted chart, as the web UI of a box does |

Colors, text sizes and corners in `src/theme.css` have the names they have in Subframe, so
code exported from there fits in. The colors differ on purpose: the dashboard is red and a box's
own web UI is purple, so that you see which one you are in. Buttons for what cannot be undone are a darker red.

## Packages

Only React is in what the browser gets. The others are for building and testing. Versions
are exact, `npm ci` checks them against `package-lock.json`, no package may run its own code
while it is installed, and versions younger than a week are left out (see `.npmrc`). The
tests on GitHub fail if one that the browser gets has a known serious flaw.

## License

[MIT](LICENSE)
