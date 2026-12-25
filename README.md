# SOCKS4MyBOX control center

A dashboard for [SOCKS4MyBOX](https://github.com/elpyxyz/socks4mybox) proxies, written in
React and TypeScript. It will manage all of them from one place. See the
[plan](docs/plan.md). So far there are two ways to run it:

- **Next to a proxy,** it shows what that proxy is doing, closes its connections and manages
  its users. The proxy's settings stay in its own web UI, which the Manage button opens.
- **As the control center,** on a server of its own, it lists your boxes and shows what each
  one reports: whether it runs, its connections, users and traffic. It cannot change anything
  on a box.

## Start it next to a proxy

Install SOCKS4MyBOX with Docker first, then:

```sh
docker compose up -d --build
```

Open <http://localhost:8089> and log in with the web UI's password. Only this machine can
open it. For another port, set `DASHBOARD_PORT`.

To stop it, run `docker compose down`. The proxy keeps running.

## Start the control center

It needs Docker and no proxy, and a Linux kernel from 5.6 on, which has WireGuard. Put the
server's name or address, as the internet knows it, into a file called `.env` next to
`compose.center.yaml`:

```sh
CENTER_HOST=control.example.com
```

Then:

```sh
docker compose -f compose.center.yaml up -d --build
docker compose -f compose.center.yaml exec center python -m center password
```

The second command asks for the password to log in with. There is none before that, so
nobody can log in. Run it again if you forget the password. That logs out every browser.

### Ask for a code from your phone too

In **Settings**, set up the **second factor**. Scan the QR code with an app for login codes,
such as Aegis, Google Authenticator or 1Password. From then on, logging in takes the password
and the 6 digits that the app shows. Each code works once. After 5 wrong ones nobody can try
another for 15 minutes.

The phone and the server both need the right time. If you lose the phone, turn it off on the
server, which also logs out every browser:

```sh
docker compose -f compose.center.yaml exec center python -m center second-factor off
```

### Open it from your own machine

The page is not open to the internet. You reach it through WireGuard:

1. Install [WireGuard](https://www.wireguard.com/install/) on your laptop or phone and add
   an empty tunnel there. The app makes a key pair and shows the public key. The private key
   never leaves your device.
2. Let the device in, on the server:

   ```sh
   docker compose -f compose.center.yaml exec center \
       python -m center device add laptop '<its public key>'
   ```

3. Add the lines it prints to the tunnel, switch the tunnel on and open
   <http://10.77.0.1:8089>. There is no HTTPS on the page, because WireGuard encrypts
   everything between your device and the control center.

`python -m center devices` lists the devices, and `python -m center device remove laptop`
keeps one out from then on.

Without WireGuard, go through SSH and open <http://localhost:8090>. `CENTER_PORT` sets
another port on the server.

```sh
ssh -L 8090:127.0.0.1:8090 you@your-server
```

### Ports

| Port | For | Open to |
| --- | --- | --- |
| 51820, UDP | WireGuard: your devices, and boxes that use it | everyone, but it does not answer strangers |
| 2222, TCP | the SSH login for boxes that use it, not the one you manage the server with | everyone, but it answers nobody until you add such a box |
| 7443, TCP | boxes that join and report | this server only, until you set `CENTER_BOXES_BIND` |
| 8090, TCP | the dashboard | this server only |

Docker opens ports past firewalls such as ufw. If your provider has a firewall of its own,
open UDP port 51820 there, and TCP port 2222 if a box uses SSH. `CENTER_SSH_PORT` sets another
port for SSH. Choose it before you add such a box, because the box keeps using the old one.

In the WireGuard network your devices reach the dashboard and boxes reach port 7443. Nobody
reaches anything else, neither each other nor the server itself.

### Stop it

`docker compose -f compose.center.yaml down` stops it and keeps everything, in these volumes:

- `socks4myboxes-center_data` has the boxes, your devices, the password, the secret of the
  second factor, and who visited what. It is not encrypted, so keep it on an encrypted disk and
  encrypt backups of it.
- `socks4myboxes-center_tunnel` has the private key of the WireGuard network. Without it, every
  device and box needs the new public key.
- `socks4myboxes-center_ssh` has the private key of the SSH login. Without it, boxes that use SSH
  stop connecting until they get the new public key.
- `socks4myboxes-center_authority` has the key that signs the boxes' certificates. Whoever has
  it can pose as the control center or as a box, and without it every box has to join again.

### Let boxes join

Choose **Add box** on the page. It shows three lines for the `.env` file of the
[proxy on the box](https://github.com/elpyxyz/socks4mybox/blob/main/docs/control-center.md).
A box always opens the connection itself, to port 7443 of the control center, and both sides
show each other a certificate. The dashboard is not on that port. There are four ways to it:

- **HTTPS.** The port has to be open to the internet, which it is not until you say so. Add
  `CENTER_BOXES_BIND=0.0.0.0` to `.env`, then run the `up` command again. If your provider
  has a firewall of its own, open TCP port 7443 there too.
- **WireGuard.** The port stays closed. The dialog asks for the box's public key and then
  shows the command that connects the box. If the network's addresses, 10.77.0.*, are in use
  at your place, set `CENTER_WIREGUARD_ADDRESS`, such as to `10.99.0.1`, before you add
  anything.
- **SSH.** The port stays closed. The dialog gives you a command that makes a key on the box,
  asks for the public one, and then shows the commands that set up a systemd service there. The
  service keeps the box logged in to the control center's SSH port. That login leads to port
  7443 and nowhere else: it has no shell, no commands and no passwords. Removing such a box
  interrupts the others that use SSH for a few seconds.
- **My own SSH tunnel.** The port stays closed. The dialog shows the `-L` option for the ssh
  command that you already run on the box.

A box's certificate lasts 30 days, and the box renews it by itself. One that was off for
longer needs a new join code. Removing a box ends its access at once.

### Who visited what

Boxes also report their users' names and the sites they visit, unless
`CONTROL_CENTER_REPORT=totals` is set on the box. The control center stores that only while the
second factor in **Settings** is on, and otherwise throws it away on arrival. Click a box to see
its users, and **Visited sites** for what one of them connected to.

- Single entries are deleted after 30 days, and the daily totals of each user after a year.
- You can delete the details of one user, one box or all boxes at any time. The box keeps its own
  records. What it reports after that is stored again, but not the older daily totals.
- Every time you open the visited sites of a user, the control center writes that down. The
  page of the box shows the last five times.
- The name of a refused login is stored only if the box has a user with that name, because it may
  be a password typed in the wrong field.

If other people use your boxes, tell them what is recorded and for how long. Depending on the
country, the law may require it.

## Develop

Needs Node 26 and a running proxy, whose web UI at port 8088 answers the API calls.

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
| `src/api.ts` | the calls to the proxy or the control center, and what they answer |
| `src/useProxy.ts` | asks one of them every second, and keeps the latest answer |
| `src/App.tsx` | picks the page, by the login and the part of the address after `#` |
| `src/pages/` | the pages |
| `src/sitemap.ts` | the lists of pages and what is on them, which the site map page shows |
| `src/overview/` | the four cards of the overview |
| `src/boxes/` | the control center's list of boxes, and its dialogs |
| `src/connections/` | the table of open connections |
| `src/users/` | the list of users, and the dialogs that change it |
| `src/settings/` | the dashboard's own settings: its password and the second factor |
| `src/components/` | parts that pages share, such as the button |
| `src/cloth.ts` | draws the knitted charts, as the web UI does |

Colors, text sizes and corners in `src/theme.css` have the names they have in Subframe, so
code exported from there fits in.

## Packages

Only React is in what the browser gets. The others are for building and testing. Versions
are exact, `npm ci` checks them against `package-lock.json`, no package may run its own code
while it is installed, and versions younger than a week are left out (see `.npmrc`). The
tests on GitHub fail if one that the browser gets has a known serious flaw.

## License

[MIT](LICENSE)
