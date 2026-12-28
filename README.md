# SOCKS4MyBOXES

**One page for all your SOCKS4MyBOX proxies.** See which of them run, who uses them, and how much
traffic goes through.

![The overview: two of three boxes need you, and each box says how it is doing and what to do about it](docs/overview.png)

[SOCKS4MyBOX](https://github.com/elpyxyz/socks4mybox) is a proxy: other programs send their internet
traffic through the machine that it runs on. This project is the **control center** for it. You install
it once, on a server of yours, and each machine with a proxy, a **box**, reports to it every minute.

```mermaid
flowchart LR
    A["Box at home"] -->|"WireGuard"| C
    B["Box at the office"] -->|"WireGuard"| C
    C["Control center<br>on your server"]
    Y["Your browser"] -->|"WireGuard or SSH"| C
```

- **Boxes need no open port.** They call the control center, so they also work behind a home router.
- **The login page is not on the internet.** You reach it through SSH or WireGuard.
- **You can change things from the page,** such as adding a user, if you allow that on the box.

This is an alpha version: it works and is tested, but settings and formats may still change.

## Install

**On the server,** a Linux machine with a kernel from 5.6 on:

```sh
git clone https://github.com/elpyxyz/socks4myboxes.git
cd socks4myboxes
sudo ./deploy/setup.sh   # installs Docker, if it is missing
./deploy/install.sh      # asks for the server's address, and shows your password once
```

If Docker needs `sudo`, run `sudo ./deploy/install.sh`. If your provider has a firewall, open **UDP port
51820** there.

**On your own computer,** run this and leave it running. Then open <http://localhost:8090> and log in:

```sh
ssh -L 8090:127.0.0.1:8090 you@your-server
```

Turn on the second factor in **Settings**. Until it is on, you see no user names and visited sites.

To try it without a server, install it and a proxy [on one computer](docs/connectivity.md#both-on-one-computer).

## Add a box

**1. On the box,** get the proxy, if it is not there yet:

```sh
git clone https://github.com/elpyxyz/socks4mybox.git
cd socks4mybox
sudo ./deploy/setup.sh   # installs Docker and WireGuard, if they are missing
```

**2. On the page,** choose **Add box** and then **WireGuard**, or
[another way](docs/connectivity.md#the-four-ways-to-join) if the box cannot use that.

**3. On the box,** run the command that the page shows, in the folder `socks4mybox`. If Docker needs `sudo`
there, put `sudo` in front of `CONTROL_CENTER_HOST`.

The box is on the page within a minute or so. If not, see
[why](docs/connectivity.md#if-a-box-does-not-show-up).

## Look after it

Run these on the server, in the folder `socks4myboxes`:

| To | Run |
| --- | --- |
| update it. Do that before you update the boxes | `./deploy/update.sh` |
| go back to the version before | `./deploy/rollback.sh` |
| stop it, and start it again | `./deploy/stop.sh` and `./deploy/run.sh` |
| set a new password | `docker compose exec api python -m center password` |

It also installs new releases by itself, every night. To
[switch that off](docs/server.md#update-by-itself), run `sudo ./deploy/auto-update.sh off`.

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
