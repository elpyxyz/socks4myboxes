# SOCKS4MyBOXES

**One page for all your SOCKS4MyBOX proxies.** See which of them run, who uses them, and how much
traffic goes through.

![The overview: two of three boxes need you, and each box says how it is doing and what to do about it](docs/overview.png)

## What it is

[SOCKS4MyBOX](https://github.com/elpyxyz/socks4mybox) is a proxy: other programs send their internet
traffic through the machine that it runs on. Each proxy has a web page of its own. With proxies on
several machines, that is a lot of pages to open.

This project puts them on one. You install it on a server of yours, and each proxy reports to it once
a minute.

| Word | What it means here |
| --- | --- |
| **Box** | a machine that runs the proxy, such as one at home or at the office |
| **Control center** | this project: the page that shows all your boxes, and the server behind it |
| **WireGuard** | a private, encrypted network over the internet, which connects the boxes to the control center |

## How it works

```mermaid
flowchart LR
    A["Box at home"] -->|"WireGuard"| C
    B["Box at the office"] -->|"WireGuard"| C
    C["Control center<br>on your server"]
    Y["Your browser"] -->|"WireGuard or SSH"| C
```

The arrows show who opens the connection.

1. **You add a box.** The control center gives you one command, which you run on the box. The box
   makes its own key and gets a certificate. From then on, both sides prove who they are.
2. **The box moves to WireGuard.** It can join over HTTPS, WireGuard or SSH. After that it sets up
   WireGuard by itself if it can, and then uses nothing else.
3. **It reports once a minute:** its users, its connections, its traffic and the sites they visit. You
   can have it send only totals.
4. **You can change things from the page,** if you allowed that on the box: add users, change
   passwords and end connections. There is a separate switch for running commands on the machine. Both
   are off at first.

What keeps this safe:

- **No open port on a box.** It calls the control center, never the other way round, so it also works
  behind a home router.
- **Boxes cannot reach each other.** Every box has a connection to the control center and to nothing
  else. If somebody takes over one box, WireGuard does not lead them to the next.
- **No login page on the internet.** You reach it through WireGuard or SSH, with a second factor if
  you like.

[How the control center and a box connect](docs/connectivity.md) has the details.

## Run it

There are two parts, and each has a repository of its own:

| Part | Where it runs | What it needs |
| --- | --- | --- |
| **Control center**, this repository | once, on one Linux machine | Docker, and a kernel from 5.6 on. No domain |
| **Proxy**, [socks4mybox](https://github.com/elpyxyz/socks4mybox) | on every box. It also works without a control center | Docker |

- **[On separate machines](#on-separate-machines)** is the normal way: the control center on a server,
  and the proxies wherever you need them.
- **[All on one machine](#all-on-one-machine)** is for trying it out.

The control center itself is seven containers that belong together. They talk through files on their
machine, so you cannot spread them over several.

### On separate machines

**1. Install the control center, on the server:**

```sh
git clone https://github.com/elpyxyz/socks4myboxes.git
cd socks4myboxes
sudo ./deploy/setup.sh   # installs Docker, if it is missing, and checks WireGuard
./deploy/install.sh      # asks for the server's address, and shows your password
```

[`setup.sh`](docs/server.md#a-fresh-server) works on Debian, Ubuntu, Fedora, RHEL and systems made
from them. If Docker needs `sudo`, run `sudo ./deploy/install.sh`. **Write the password down:** it is
shown only once. The server also [installs new releases by itself](docs/server.md#update-by-itself),
every night, unless you add `--without-auto-update`.

Then open **UDP port 51820** in your provider's firewall, if it has one. Boxes use it for WireGuard.

**2. Open the page, on your own computer.** Run this there, and leave it running:

```sh
ssh -L 8090:127.0.0.1:8090 you@your-server
```

Then open <http://localhost:8090> and log in. Later you can also
[open it through WireGuard](docs/using.md#open-it-through-wireguard), such as on your phone.

**3. Turn on the second factor,** in **Settings**. Until it is on, the control center does not store
who visited what.

**4. Get the proxy, on each box** that does not have it yet:

```sh
git clone https://github.com/elpyxyz/socks4mybox.git
cd socks4mybox
sudo ./deploy/setup.sh   # installs Docker and WireGuard, if they are missing
```

**5. Add the box.** Choose **Add box** on the page, give it a name, and pick how it joins:

| Way | Pick it if | Open on the server |
| --- | --- | --- |
| **WireGuard** | you can install it on the box. This is the safest way | UDP 51820 |
| **HTTPS** | you want the least to set up on the box | also TCP 7443, [closed until you open it](docs/connectivity.md#https) |
| **SSH** | the box gets out no other way | also TCP 2222 |
| **My own SSH tunnel** | you already keep one running | nothing more |

For WireGuard and SSH, the page first asks for a key, and shows the command that prints it on the box.

**6. Run the command that the page shows, on the box,** in the folder `socks4mybox`. It installs and
starts the proxy, and joins the control center. If Docker needs `sudo` there, put `sudo` in front of
`CONTROL_CENTER_HOST`. The command works once, for 15 minutes.

The box is on the page within a minute or so. If it is not,
[this list](docs/connectivity.md#if-a-box-does-not-show-up) says why. Repeat steps 4 to 6 for each
further box.

### All on one machine

**1. Install the control center** with the address that containers on this machine find it at:

```sh
git clone https://github.com/elpyxyz/socks4myboxes.git
cd socks4myboxes
sudo ./deploy/setup.sh
CONTROL_CENTER_HOST=172.17.0.1 BOXES_BIND=172.17.0.1 ./deploy/install.sh
```

If Docker needs `sudo`, put it in front of `CONTROL_CENTER_HOST`.

**2. Get the proxy** in a folder next to it:

```sh
cd ..
git clone https://github.com/elpyxyz/socks4mybox.git
cd socks4mybox
```

**3. Add the box.** Open <http://localhost:8090>, log in, choose **Add box** and pick **HTTPS**. Run
the command that it shows in the folder `socks4mybox`.

Boxes on other machines cannot join this one, as `172.17.0.1` is only known here. For those, install
the control center as [above](#on-separate-machines).
[More about this setup](docs/connectivity.md#both-on-one-computer) is in the guide.

### What you have then

| Where | What |
| --- | --- |
| `http://localhost:8090` on the control center's machine | the page with all boxes |
| `http://localhost:8088` on a box | the web UI of that proxy, with its settings |
| `127.0.0.1:1080` on a box | the proxy itself, for programs on that box. [Its guide](https://github.com/elpyxyz/socks4mybox/blob/main/docs/docker.md) says how to let in other machines |

## Look after it

Run these on the control center's machine, in the folder `socks4myboxes`. A proxy has scripts with the
same names in its own folder.

**Update it,** and the boxes after it. If the new version does not start, the old one comes back. If it
does not work for you, `rollback.sh` goes back:

```sh
./deploy/update.sh
./deploy/rollback.sh
```

A new installation also [installs new releases by itself](docs/server.md#update-by-itself).

**Stop it, and start it again.** `run.sh` also applies what you changed in `.env`:

```sh
./deploy/stop.sh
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
| [Connect boxes](docs/connectivity.md) | the network, each way in detail, ports and firewalls, Cloudflare, and what to do if a box does not show up |
| [Security](docs/security.md) | what is open, how it is protected, and how to check that |
| [Look after the server](docs/server.md) | updates, backups and CI |
| [Development](docs/development.md) | how the parts fit together, and how to work on them |
| [Plan](docs/plan.md) | why it was built this way |

## License

[MIT](LICENSE)
