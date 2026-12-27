# Security

The control center knows [who visited what](using.md#who-visited-what) on your boxes, so protect it
accordingly. Three rules go a long way: turn on the second factor, leave port 7443 closed unless a
box needs it, and install updates.

## What is open

| Port | For | Who can reach it |
| --- | --- | --- |
| 8090, TCP | the dashboard | only the server itself, so you, through SSH |
| 7443, TCP | boxes that join and report | only the server itself, until you set `BOXES_BIND=0.0.0.0` |
| 51820, UDP | WireGuard, for your devices and boxes | everyone, but it does not answer strangers |
| 2222, TCP | the SSH login for boxes | everyone, but nothing answers until you add a box that uses SSH |

**Docker opens its ports past firewalls such as ufw.** What decides is `.env` and the firewall of
your provider. Open UDP port 51820 there, and TCP port 2222 or 7443 only while a box needs it to join, or cannot
move to WireGuard.
[Ports and firewalls](connectivity.md#ports-and-firewalls) has the steps for a server with ufw.

## How it is protected

- **Your login** takes a password, and with the second factor a code that works once. After 10
  wrong passwords an address has to wait a minute. After 5 wrong codes everybody has to wait 15
  minutes.
- **Join codes** work once, for 15 minutes. A box proves that it has one without sending it. A code
  also has the fingerprint of the control center, so a box cannot be led to another one.
- **Certificates** of boxes last 30 days. Boxes renew them by themselves, which takes the old key.
  A box that was off for longer needs a new join code. Removing a box ends its access at once.
- **Strangers** can hold at most 20 connections to the gate from one address. [What that does not
  stop](connectivity.md#if-somebody-floods-the-gate) is in the guide.
- **WireGuard** becomes the only way of a box once it has reported through it, however it joined.
  [How a box moves](connectivity.md#a-box-moves-to-wireguard) is in the guide.
- **Boxes cannot reach each other,** or your devices, and the control center cannot connect to them.
  [Who can reach what](connectivity.md#the-network-at-a-glance) is in the guide.
- **Containers** run without the rights they do not need, on a file system that they cannot write
  to. Only `authority` has the key that lets boxes in. It has no network, and neither do `api` and
  `records`.
- **Orders** to a box are signed, and [off until the box allows them](using.md#change-things-on-a-box).
- **Commands** that a box runs as root are signed in the same way, go through WireGuard only, and take
  a fresh code. They are [off until you switch them on on the box](using.md#run-commands-on-a-box).
  **Whoever takes over the whole control center can run anything on the boxes that have this on.**
- **The gate** is where boxes join and report. Apart from WireGuard and the SSH login for boxes, it is
  the only part that you can open to the internet. So it cannot see the database or that key: not
  your password's hash, the second factor or the visited sites. [What somebody who takes it over
  could still do](connectivity.md#if-somebody-takes-over-the-gate) is in the guide.
- **Logs** say who logged in, what was changed and what went wrong. They name no users or sites, and
  [nobody can delete them](using.md#logs) from the dashboard.
- **The database is not encrypted.** Keep it on an encrypted disk, and encrypt backups of it.

## Automatic updates

On in new installations made with `install.sh`, unless you [leave them out or switch them
off](server.md#update-by-itself). With them, **whoever can publish a release in the
GitHub repository controls this server** the night after, because the new version runs here with
access to Docker. The server checks that the release is on the main branch and that its tests passed,
but somebody who took over the GitHub account could arrange both. So use a second factor there, and
let nobody push to the main branch without a pull request. The same goes for updates by hand, only
that you could look first.

## Check it yourself

Run these on the server, in the folder of the control center, unless it says otherwise.

| What to check | Where or how | What you should see |
| --- | --- | --- |
| Everything runs | `docker compose ps` | seven containers, all `healthy` |
| What is open | `sudo ss -tulpn \| grep docker` | `127.0.0.1` in front of 8090, and of 7443 unless you opened it |
| The dashboard is closed to the internet | on another machine: `curl -m 5 http://your-server:8090` | no connection |
| A box gets through | click the box on the overview | **is working**, and a last report less than a minute or so ago |
| The way it comes | **How it connects**, at the end of the same page | **WireGuard**, or the way you picked if the box [has not moved](connectivity.md#a-box-moves-to-wireguard) |
| Its certificate | the same place | a date in the future. The box renews it in time |
| It is the right box | the same place shows its key. On the box, for SSH: `sudo ssh-keygen -lf /etc/socks4mybox/ssh.key.pub`, for WireGuard: [`wg show`, in one of two places](connectivity.md#wireguard) | the same key |
| It is the right control center | `docker compose exec authority openssl x509 -in /authority/ca.pem -noout -fingerprint -sha256` | the long part in the middle of the join code, apart from the colons and capitals |
| Nobody reports without a certificate | `curl -k https://127.0.0.1:7443/v1/report -d '{}'` | `Join first.` |
| Who is in the WireGuard network | `docker compose exec tunnel wg show` | a `latest handshake` for each one that is switched on |
| Who tried to log in | [**Logs**](using.md#logs), or `docker compose logs api` | **Wrong password** or **Wrong code**, and an address |
| Which boxes joined or were refused | **Logs**, or `docker compose logs records` | **Box joined**, **Join code refused** or **Box refused** |
| Who logged in over SSH | `docker compose logs ssh` | `Accepted publickey`, with the key that the box's page shows |
| Who looked at visited sites | **What is stored** on the box's page | the last five times |
| What was changed from here | **What you changed from here** on the box's page | the last ten changes, and what came of each |
| Which commands a box ran, and what they printed | **Commands** on the box's page | the last twenty |
| Who sent them | **Logs** | **Command sent**, and an address |
| A change, as the box saw it | on the box: `docker compose logs proxy \| grep "control center"` | a line for each change |

If a box does not show up, look at its own log first: `docker compose logs proxy` in the folder of
the proxy says `control center: joined`, or
[what is wrong](connectivity.md#if-a-box-does-not-show-up).
