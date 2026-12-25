# SOCKS4MyBOX control center

A dashboard for [SOCKS4MyBOX](https://github.com/elpyxyz/socks4mybox) proxies, written in
React and TypeScript. It will manage all of them from one place. So far it has the login
page, and works with the proxy on the same machine. See the [plan](docs/plan.md).

## Start

Install SOCKS4MyBOX with Docker first, then:

```sh
docker compose up -d --build
```

Open <http://localhost:8089> and log in with the web UI's password. Only this machine can
open it. For another port, set `DASHBOARD_PORT`.

To stop it, run `docker compose down`. The proxy keeps running.

## Develop

Needs Node 26 and a running proxy, whose web UI at port 8088 answers the API calls.

```sh
npm ci
npm run dev      # the page, updated as you type
npm test         # the tests
npm run build    # checks the types, then builds into dist/
```

Colors, text sizes and corners in `src/theme.css` have the names they have in Subframe, so
code exported from there fits in.

## Packages

Only React is in what the browser gets. The others are for building and testing. Versions
are exact, `npm ci` checks them against `package-lock.json`, no package may run its own code
while it is installed, and versions younger than a week are left out (see `.npmrc`). The
tests on GitHub fail if one that the browser gets has a known serious flaw.

## License

[MIT](LICENSE)
