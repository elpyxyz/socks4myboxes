# SOCKS4MyBOXES

The control center for your [SOCKS4MyBOX](https://github.com/elpyxyz/socks4mybox) proxies. It shows
on one page which of them run, who uses them, and how much traffic goes through. Each machine with a
proxy is a **box**.

```mermaid
flowchart LR
    A["Box at home"] -->|"reports"| C
    B["Box at the office"] -->|"reports"| C
    C["Control center<br>on your server"]
    Y["Your browser"] -->|"WireGuard or SSH"| C
```

- **Boxes need no open port.** They call the control center, never the other way round, over HTTPS,
  WireGuard or SSH.
- **Both sides prove who they are,** with certificates of their own and TLS 1.3.
- **The login page is not open to the internet.** You reach it through WireGuard or SSH, and can
  turn on a second factor.
- **Boxes that allow it** let you add and remove users, change their passwords and end connections
  from here. Others can only be watched.

## Quick start

You need a Linux server with Docker, and a kernel from 5.6 on, which has WireGuard. A domain is not
needed.

**1. Start it on the server.** It asks for the server's address and for a password. If Docker needs
`sudo`, put `sudo` in front of the last line.

```sh
git clone https://github.com/elpyxyz/socks4myboxes.git
cd socks4myboxes
./deploy/install.sh
```

**2. Open it on your own computer.** Leave this running there, and log in at
<http://localhost:8090>:

```sh
ssh -L 8090:127.0.0.1:8090 you@your-server
```

**3. Turn on the second factor** in **Settings**. Until then, the control center does not store who
visited what.

**4. Add a box.** Choose **Add box**, and pick how it connects:

| Way | Pick it if | On the server |
| --- | --- | --- |
| **WireGuard** | you can install it on the box. The safest way, as strangers get no answer | open UDP port 51820 |
| **HTTPS** | you want nothing more on the box | set `BOXES_BIND=0.0.0.0` in `.env`, run `./deploy/run.sh`, and open TCP port 7443 |
| **SSH** | the box can only get out over SSH | open TCP port 2222 |
| **My own SSH tunnel** | you already keep one running from the box | nothing more |

You then get one command to run on the box, in the folder of the proxy. It works once, for 15
minutes, and installs the proxy if the box has none yet. If Docker needs `sudo` there, put `sudo` in
front of `CONTROL_CENTER_HOST`.

To try it all on one computer, see [Both on one computer](docs/connectivity.md#both-on-one-computer).

## Look after it

| To | Run on the server |
| --- | --- |
| update it, and after it the boxes | `./deploy/install.sh` |
| apply what you changed in `.env` | `./deploy/run.sh` |
| set a new password | `docker compose exec api python -m center password` |
| turn off the second factor, if you lost the phone | `docker compose exec api python -m center second-factor off` |

## Guides

- [Use it](docs/using.md): the pages, changing things on a box, opening it on your phone, and what is
  stored about people
- [How it connects to a box](docs/connectivity.md): the ways in detail, ports and firewalls,
  Cloudflare, and what to do if a box does not show up
- [Security](docs/security.md): what is open, how it is protected, and how to check that
- [Look after the server](docs/server.md): updates, backups and CI
- [Development](docs/development.md): how the parts fit together, and how to work on them. The
  [plan](docs/plan.md) says why it was built this way.

## License

[MIT](LICENSE)
