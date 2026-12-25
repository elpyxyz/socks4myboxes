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

It needs Docker and no proxy:

```sh
docker compose -f compose.center.yaml up -d --build
docker compose -f compose.center.yaml exec center python -m center password
```

The second command asks for the password to log in with. There is none before that, so
nobody can log in. Run it again if you forget the password. That logs out every browser.

Only the server itself can open the page. From your own machine, go through SSH, then open <http://localhost:8090>:

```sh
ssh -L 8090:127.0.0.1:8090 you@your-server
```

For another port on the server, set `CENTER_PORT`.

`docker compose -f compose.center.yaml down` stops it and keeps everything. The boxes and
the password are in the volume `socks4myboxes-center_data`. The key that signs the boxes'
certificates is in `socks4myboxes-center_authority`. Whoever has that key can pose as the
control center or as a box, and without it every box has to join again.

### Let boxes join

Choose **Add box** on the page. It shows three lines for the `.env` file of the
[proxy on the box](https://github.com/elpyxyz/socks4mybox/blob/main/docs/control-center.md).
A box always opens the connection itself, to port 7443 of the control center, and both sides
show each other a certificate. The dashboard is not on that port. There are three ways to it:

- **HTTPS.** The port has to be open to the internet, which it is not until you say so. Put
  this into a file called `.env` next to `compose.center.yaml`, with the server's name or
  address, then run the `up` command again:

  ```sh
  CENTER_HOST=control.example.com
  CENTER_BOXES_BIND=0.0.0.0
  ```

  Docker opens the port past firewalls such as ufw. If your provider has a firewall of its
  own, open TCP port 7443 there too.
- **My own SSH tunnel.** The port stays closed. The dialog shows the `-L` option for the ssh
  command that you already run on the box.
- **WireGuard.** The network is not part of this yet. If you set one up yourself, put this
  server's address in it into `.env`, both as `CENTER_WIREGUARD_ADDRESS` and as
  `CENTER_BOXES_BIND`. This has not been tried yet.

A box's certificate lasts 30 days, and the box renews it by itself. One that was off for
longer needs a new join code. Removing a box ends its access at once.

Of each report, only the totals are kept. Names of users and of the sites they visit are
thrown away on arrival.

## Develop

Needs Node 26 and a running proxy, whose web UI at port 8088 answers the API calls.

```sh
npm ci
npm run dev      # the page, updated as you type
npm test         # the tests
npm run build    # checks the types, then builds into dist/

python3 -m unittest    # the tests of the control center's server, which needs Python and openssl
```

Where things are:

| | |
| --- | --- |
| `center/` | the control center's server: login, database, join codes, and the gate where boxes join and report |
| `src/api.ts` | the calls to the proxy or the control center, and what they answer |
| `src/useProxy.ts` | asks one of them every second, and keeps the latest answer |
| `src/App.tsx` | picks the page, by the login and the part of the address after `#` |
| `src/pages/` | the pages |
| `src/sitemap.ts` | the lists of pages and what is on them, which the site map page shows |
| `src/overview/` | the four cards of the overview |
| `src/boxes/` | the control center's list of boxes, and its dialogs |
| `src/connections/` | the table of open connections |
| `src/users/` | the list of users, and the dialogs that change it |
| `src/settings/` | the dashboard's own settings: its password |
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
