# Look after the server

Run these in the folder of the control center. If Docker needs `sudo`, put `sudo` in front.

| To | Run |
| --- | --- |
| update it | `./deploy/install.sh` |
| apply what you changed in `.env` | `./deploy/run.sh` |
| restart all of it | `./deploy/restart.sh` |
| stop it, and keep everything | `./deploy/stop.sh` |
| only build it, without starting anything | `./deploy/build.sh` |
| set a new password, which logs out every browser | `docker compose exec api python -m center password` |
| turn off the second factor after you lost the phone, which logs out every browser | `docker compose exec api python -m center second-factor off` |

`.env.example` explains every setting.

If the codes from your phone are refused, check the time on the phone and on the server. Both have
to be right.

If the start fails with "address already in use", something else on that machine has the port. For
51820 that is often a WireGuard connection of its own. Choose another one in `.env` with
`WIREGUARD_PORT`, `BOXES_SSH_PORT` or `UI_PORT`, then run `./deploy/run.sh`.

## Update

Run `./deploy/install.sh`. It keeps `.env`, the password, the boxes and the rest of the data. If
`git pull` fails, it stops and leaves everything as it was.

**Update the control center first, and the boxes after it, within a few days.** On a box, run
`./deploy/install.sh` in the folder of the proxy.

### From a version of 2026

- **Boxes:** one that was not updated since December 2026 cannot renew its certificate. From 20 days
  after it joined, it reports less often and takes no orders. After 30 days it needs an update and a
  new join code.
- **How to update:** use `install.sh`, not `docker compose up`, which leaves the old container on the
  ports that the new one needs.
- **Commands that you wrote down:** `docker compose exec center` is now `docker compose exec api`, and
  `-f compose.center.yaml` is not needed any more.
- **Settings:** some have new names. The scripts in `deploy/` change them in your `.env` and keep the
  values. Change them yourself in CI jobs and in Compose files of your own.

| Old name | Name now |
| --- | --- |
| `CENTER_HOST` | `CONTROL_CENTER_HOST`, as in the box's `.env` |
| `CENTER_PORT` | `UI_PORT` |
| `CENTER_BOXES_BIND` | `BOXES_BIND` |
| `CENTER_SSH_PORT` | `BOXES_SSH_PORT` |
| `CENTER_WIREGUARD_ADDRESS` | `WIREGUARD_ADDRESS` |
| `CENTER_WIREGUARD_PORT` | `WIREGUARD_PORT` |

## Back up

Everything is in these volumes. Treat backups like passwords, and encrypt them:

| Volume | What is in it | Without it |
| --- | --- | --- |
| `socks4myboxes-center_data` | the boxes, your devices, the password, the secret of the second factor, and who visited what | you start from nothing |
| `socks4myboxes-center_authority` | the key that signs certificates. Whoever has it can pose as the control center or as a box | every box has to join again |
| `socks4myboxes-center_tunnel` | the private key of the WireGuard network | every device and box needs the new public key |
| `socks4myboxes-center_ssh` | the private key of the SSH login | boxes that use SSH need the new public key |

## Run it from CI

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
