# SOCKS4MyBOXES

**One page for all your [SOCKS4MyBOX](https://github.com/elpyxyz/socks4mybox) proxies.** See which of
them run, who uses them, and how much traffic goes through.

![The overview: three boxes, each with how it connects, its running time, connections, users and traffic](docs/overview.png)

## How it works

Each machine with a proxy is a **box**. The boxes report to the **control center**, which runs on a
server of yours.

```mermaid
flowchart LR
    A["Box at home"] -->|"reports"| C
    B["Box at the office"] -->|"reports"| C
    C["Control center<br>on your server"]
    Y["Your browser"] -->|"WireGuard or SSH"| C
```

- **No open port on a box.** It calls the control center, never the other way round.
- **Certificates on both sides.** Boxes and the control center prove who they are, over TLS 1.3.
- **No login page on the internet.** You reach it through WireGuard or SSH, with a second factor if
  you like.
- **Changes only where you allow them.** You can add users, change passwords and end connections on
  boxes that permit it. The others can only be watched.

## Quick start

You need a Linux server with a kernel from 5.6 on. You do not need a domain.

### 1. Install it on the server

```sh
git clone https://github.com/elpyxyz/socks4myboxes.git
cd socks4myboxes
sudo ./deploy/setup.sh   # installs Docker, if it is missing, and checks WireGuard
./deploy/install.sh
```

[`setup.sh`](docs/server.md#a-fresh-server) works on Debian, Ubuntu, Fedora, RHEL and systems made
from them. `install.sh` asks for the server's address, and for a password to log in with. If Docker
needs `sudo`, run `sudo ./deploy/install.sh`.

### 2. Open it on your computer

Run this on your own computer, and leave it running:

```sh
ssh -L 8090:127.0.0.1:8090 you@your-server
```

Then open <http://localhost:8090> and log in.

### 3. Turn on the second factor

You find it in **Settings**. Until it is on, the control center does not store who visited what.

### 4. Add a box

1. Choose **Add box**, give it a name, and pick how it connects:

   | Way | Pick it if | Open on the server |
   | --- | --- | --- |
   | **WireGuard** | you can install it on the box. This is the safest way | UDP 51820 |
   | **HTTPS** | you want nothing more on the box | TCP 7443, [closed until you open it](docs/connectivity.md#https) |
   | **SSH** | the box gets out no other way | TCP 2222 |
   | **My own SSH tunnel** | you already keep one running | nothing more |

   Whatever you pick, a box that can [moves to WireGuard](docs/connectivity.md#a-box-moves-to-wireguard)
   after it has joined, and then uses nothing else. So keep UDP 51820 open.

2. Run the command that it shows on the box, in the folder of the proxy. If the box has no proxy yet,
   run the other command first, which gets the proxy and installs Docker and WireGuard. If Docker
   needs `sudo` there, put `sudo` in front of `CONTROL_CENTER_HOST`.

The command works once, for 15 minutes. If the box does not show up,
[this list](docs/connectivity.md#if-a-box-does-not-show-up) says why.

**Just trying it out?** You can run [both on one computer](docs/connectivity.md#both-on-one-computer).

## Look after it

Run these on the server, in the folder `socks4myboxes`.

**Update it,** and the boxes after it. If the new version does not start, the old one comes back:

```sh
./deploy/update.sh
```

It can also [install new releases by itself](docs/server.md#update-by-itself).

**Apply a change in `.env`:**

```sh
./deploy/run.sh
```

**Set a new password:**

```sh
docker compose exec api python -m center password
```

**Turn off the second factor,** if you lost the phone:

```sh
docker compose exec api python -m center second-factor off
```

## Guides

| Guide | What is in it |
| --- | --- |
| [Use it](docs/using.md) | the pages, changing things on a box, opening it on your phone, and what is stored about people |
| [Connect boxes](docs/connectivity.md) | each way in detail, ports and firewalls, Cloudflare, and what to do if a box does not show up |
| [Security](docs/security.md) | what is open, how it is protected, and how to check that |
| [Look after the server](docs/server.md) | updates, backups and CI |
| [Development](docs/development.md) | how the parts fit together, and how to work on them |
| [Plan](docs/plan.md) | why it was built this way |

## License

[MIT](LICENSE)
