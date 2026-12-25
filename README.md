# SOCKS4MyBOX control center

A dashboard for [SOCKS4MyBOX](https://github.com/elpyxyz/socks4mybox) proxies, written in
React and TypeScript. It will manage all of them from one place. So far it shows what the
proxy on the same machine is doing, closes its connections, manages its users and changes
its settings. Its Manage button opens the proxy's own web UI, which also helps to connect a
program. See the [plan](docs/plan.md).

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

Where things are:

| | |
| --- | --- |
| `src/api.ts` | the calls to the proxy, and what it answers |
| `src/useProxy.ts` | asks the proxy every second, and keeps the latest answer |
| `src/App.tsx` | picks the page, by the login and the part of the address after `#` |
| `src/pages/` | the pages |
| `src/sitemap.ts` | the list of pages and what is on them, which the site map page shows |
| `src/overview/` | the four cards of the overview |
| `src/connections/` | the table of open connections |
| `src/users/` | the list of users, and the dialogs that change it |
| `src/settings/` | the cards of the settings page, one file for each |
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
