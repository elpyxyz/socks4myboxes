# Look after the server

Run these in the folder of the control center. If Docker needs `sudo`, put `sudo` in front.

| To | Run |
| --- | --- |
| [install it](#install), also on a fresh server | `sudo ./deploy/install.sh` |
| update it | `./deploy/update.sh` |
| have it [update itself](#update-by-itself), or not | `sudo ./deploy/auto-update.sh on`, or `off` |
| go back to the version before the last update | `./deploy/rollback.sh` |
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

## A fresh server

The first time, `sudo ./deploy/install.sh` also installs what is missing: `git`, `curl` and Docker with
Compose. Then it checks whether the server can do WireGuard. The control center runs that in a
container, so the server itself needs no WireGuard tools. Updates change nothing else on the server.

- It works on **Debian, Ubuntu, Fedora, RHEL** and systems made from them.
- Docker comes from Docker's own packages, and only if their key is the one written in the script.
- **A Docker that is there already stays as it is.** If it is too old or has no Compose, the script
  says so and changes nothing.
- It gives no user the right to use Docker, because that is as good as root.
- It changes no firewall. Your provider's has to let in
  [UDP 51820](connectivity.md#ports-and-firewalls), or no box gets through with WireGuard.

## Install

```sh
sudo ./deploy/install.sh
```

If your user may use Docker already, leave out `sudo`. In a terminal, this asks for the server's address, makes a random password and shows it once. The
control center keeps only a hash of it, and it is not in `.env`. Change it in **Settings**. To choose
the first one yourself, put `UI_PASSWORD=...` between `sudo` and the command, with at least 12 characters. It
never replaces a password that is set.

A new installation also [updates itself](#update-by-itself). That takes root: without `sudo`, the
script asks for it once in a terminal; elsewhere, its last lines show the command. The proxy,
[SOCKS4MyBOX](https://github.com/elpyxyz/socks4mybox), has the same scripts, which work the same way.

## Update

```sh
./deploy/update.sh
```

This gets the newest version, if there is one, and builds it while the old one keeps running. Then it
copies the database and starts the new version. If nothing is new, it builds and starts what is here. It
keeps `.env`, the password, the boxes and the rest of the data. You have to log in again, and the boxes
connect again by themselves.

| If this fails | Then |
| --- | --- |
| getting or building the new version, or copying the database | the old one keeps running, without a restart |
| the start of the new version | the old one is built and started again |

Either way it ends with a status other than 0 if it fails. If you changed a file that the update changes
too, put your changes aside with `git stash` and run it again.

To get a release instead of the newest version, name it: `./deploy/update.sh v0.5.0-alpha`. It cannot be
older than what is installed. `install.sh` updates too, but cannot go back.

**In v0.3.0-alpha and before, `update.sh` itself can fail,** for example with "the images that are running
are gone". Then get the new script first:

```sh
git fetch origin
git checkout main
git pull && ./deploy/update.sh
```

**Update the control center first, and the boxes after it, within a few days.** On a box, run
`./deploy/update.sh` in the folder of the proxy.

### Update by itself

Every night after 3:00, this server looks for a new release, an hour before the boxes do.
`install.sh` switches this on for new installations, from v0.2.0-alpha on. To switch it on for an older
one, or off:

```sh
sudo ./deploy/auto-update.sh on
sudo ./deploy/auto-update.sh off
```

It needs `git`, `curl`, systemd and a git checkout from GitHub without commits of your own. If
something is missing, `install.sh` works all the same and its last lines say what to do. To never
have it, install with `./deploy/install.sh --without-auto-update`.

A folder that is at a release, as after `git checkout v0.5.0-alpha`, gets newer releases too: it follows
`main` again from then on. One that is at v0.4.0-alpha or before needs `./deploy/update.sh` once by hand
for that. To stay at a version, switch automatic updates off.

```mermaid
flowchart TD
    M["Merge into main"] --> T["GitHub runs all tests"]
    T --> R["A new release is published"]
    R -.->|"the server asks, every night"| N{"New here, and<br>all tests passed?"}
    N -->|no| K["Nothing changes"]
    N -->|yes| U["update.sh builds it, copies<br>the database, and starts it"]
    U --> S{"Does it start?"}
    S -->|yes| D["Done"]
    S -->|no| B["The old version comes back,<br>and this release is not tried again"]
```

If something goes wrong, [**Logs**](using.md#logs) on the dashboard has **Update failed**. Nobody gets a
message about it.

- **Only releases count:** tags such as `v0.2.0` or `v0.2.0-alpha`, on the main branch. What is merged
  but not released waits.
- **After `rollback.sh`** it leaves out the release that you went back from, and installs the next one.
- **Nothing connects to this server,** and GitHub has no key to it.
  [Security](security.md#automatic-updates) says whom you trust instead.
- **To look now:** `./deploy/auto-update.sh now`. Without systemd, run that from cron.
- **To see what it did,** or why it failed: `journalctl -u socks4myboxes-update`.

### Go back

If the new version starts but does not work for you:

```sh
./deploy/rollback.sh
```

It goes back one update, not more, and only one made with `update.sh`. It builds the old version again,
which needs the internet.

The boxes and the rest of the data stay as they are now, with one exception: if the update changed the
format of the database, the old version cannot read it. The script then brings back the copy from
before the update and tells you so. After that:

- **Boxes and devices that you removed since the update can get in again,** so remove them again.
- Those that you added since have to be added again.
- Boxes that [moved to WireGuard](connectivity.md#a-box-moves-to-wireguard) since need a **New join code**.
- The password and the second factor are those from before the update.
- What was reported since is only in `/data/undone-update.db` in the container `api`.

Both copies, `before-update.db` and `undone-update.db`, are in the same volume as the database, and hold
the same private data. Each stays until the next one replaces it. Details that you delete in the
dashboard, or that are too old, are deleted from both as well.

### From a version of 2026

- **Boxes:** one that was not updated since December 2026 cannot renew its certificate. From 20 days
  after it joined, it reports less often and takes no orders. After 30 days it needs an update and a
  new join code.
- **How to update:** use the scripts, not `docker compose up`, which leaves the old container on the
  ports that the new one needs.
- **Commands that you wrote down:** `docker compose exec center` is now `docker compose exec api`, and
  `-f compose.center.yaml` is not needed any more.
- **Settings:** some have new names. The scripts in `deploy/` change them in your `.env` and keep the
  values. Change them yourself in CI jobs and in Compose files of your own. Docker Compose alone
  ignores the old names.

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
- `UI_PASSWORD` sets the first password. Without it there is none, and nobody can log in until you
  set one on the server, with the command in the table. It does not go into `.env` or the log.
- As root, a job that installs a version from the main branch also switches on
  [automatic updates](#update-by-itself). Add `--without-auto-update` if it should not.
- Let only one job at a time install on the same server.
