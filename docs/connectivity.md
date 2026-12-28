# How the control center and a box connect

A **box** is a machine that runs the SOCKS4MyBOX proxy. The **control center** is the website that
shows all your boxes.

**The box always calls the control center, never the other way round.** So a box needs no open port
and can be behind a home router. Everything goes to one port of the control center, **7443**, and
both sides prove who they are with a certificate.

- [The network at a glance](#the-network-at-a-glance)
- [Inside the control center](#inside-the-control-center)
- [What happens, step by step](#what-happens-step-by-step)
- [The four ways to join](#the-four-ways-to-join), and [how a box moves to WireGuard](#a-box-moves-to-wireguard)
- [Cloudflare](#cloudflare-in-front-of-port-7443)
- [Ports and firewalls](#ports-and-firewalls)
- [If a box does not show up](#if-a-box-does-not-show-up)

## The network at a glance

A box can join over HTTPS, WireGuard or SSH. After that, every box that can uses **only WireGuard**.
The network is a **star, not a full mesh**: the control center is in the middle, and nobody gets
through it to anybody else.

```mermaid
flowchart LR
    A["Box at home<br>10.77.0.16"] -->|"port 7443"| C
    B["Box at the office<br>10.77.0.17"] -->|"port 7443"| C
    C["Control center<br>10.77.0.1"]
    Y["Your laptop<br>10.77.0.2"] -->|"port 8089, the page"| C
```

| From | To | Allowed? |
| --- | --- | --- |
| a box | the control center, where boxes report | yes |
| a box | the page, another box or your devices | no |
| your laptop or phone | the page | yes |
| your laptop or phone | a box, or the port where boxes report | no |
| the control center | a box or your devices | no, it only answers |
| anybody in this network | the server itself | no, the network ends in a container |

- **Changes and commands need no way back.** The box asks for them over the connection that it opened.
- **There is room for 239 boxes and 14 devices.** The control center gives out the addresses. If
  `10.77.0.*` is in use at your place, change `WIREGUARD_ADDRESS` before you add the first one.
- **To let in your laptop or phone,** see [Open it through WireGuard](using.md#open-it-through-wireguard).

## Inside the control center

```mermaid
flowchart LR
    subgraph box [Box]
        P["proxy<br>and its agent"]
    end
    subgraph server [Control center]
        G["gate<br>port 7443"]
        R["records"]
        K["authority<br>signs certificates and orders"]
        D[("database")]
        A["api"]
        C["center<br>the page"]
    end
    Y["Your browser"]

    P -->|"HTTPS inside WireGuard, or<br>the way that it joined"| G
    G -->|"a few fixed questions"| R
    R --> D
    R --> K
    A --> D
    A --> K
    C --> A
    Y -->|"WireGuard or SSH"| C
```

The arrows show who opens the connection. The box and your browser never use the same door:

- The **agent** is the part of the proxy that talks to the control center. It is off until you give
  it an address and a join code.
- The **gate** is all that a box can reach: no login page, no API, no other box.
- The gate cannot see the database. It passes reports on to **records**, which has no network, checks
  them again and stores them.
- The key that signs certificates is in **authority**, which does nothing else and has no network. The
  records ask it to sign, once they have checked the join code or the box, and the API asks it when
  it signs an order. The gate cannot ask it.
- When you click **Disconnect**, the API signs an order and leaves it in the database. The box asks
  for it at the gate, and the gate asks the records. The box checks the signature, so the gate can
  only pass orders on.

## What happens, step by step

```mermaid
sequenceDiagram
    actor You
    participant C as Control center
    participant B as Box

    You->>C: Add box
    C-->>You: One command with a join code
    You->>B: Run the command

    Note over C,B: Joining, once
    B->>C: Who are you?
    C-->>B: My authority's certificate
    B->>B: Compare it with the join code, then make a private key
    B->>C: A request for a certificate, and proof of having the code
    C-->>B: A certificate for this box only, for 30 days

    Note over C,B: From now on, both show their certificate
    loop Every minute
        B->>C: Report
    end
    opt Only if the box allows changes
        B->>C: Any orders?
        C-->>B: Remove user bob, signed
        B->>B: Check the signature
        B->>C: Report, and what came of the order
    end
    B->>C: After 20 days: a new certificate, please, signed with the old key

    Note over C,B: If the box joined another way than WireGuard, and can set it up
    B->>C: My WireGuard key, signed
    C-->>B: Your place in the network, signed
    B->>C: Report through the tunnel
    C->>C: From now on only through the tunnel
```

| Step | Good to know |
| --- | --- |
| **Join code** | Works once, for 15 minutes. It holds the fingerprint of the control center and a secret. If the fingerprint does not match, the box stops. It never sends the secret, only a proof of having it, which is good for its own key and no other. |
| **Private key** | Is made on the box and never leaves it. |
| **Report** | Totals, users, open connections and visited sites, or [only totals](using.md#who-visited-what). Never passwords. |
| **Orders** | The box asks, and the control center holds the answer back for up to 25 seconds, until there is an order. So a click takes a second or two, although nobody ever calls the box. [Off until you allow it on the box](using.md#change-things-on-a-box). |
| **Outage** | The proxy goes on working. The box tries again after about 2 minutes, then 4, then 8, and from then on every 15. It sends what it missed, up to the latest 10,000 events. |
| **WireGuard** | A box that joined another way [moves to it](#a-box-moves-to-wireguard) by itself, and then has no other way. |
| **Removing a box** | Ends its access at once, although its certificate is still valid. |

### If somebody takes over the gate

Apart from WireGuard and the SSH login for boxes, the gate is the only part that you can open to the
internet. So it has as little as possible:

| They could not | They still could |
| --- | --- |
| read the hash of your password or the second factor's secret, or change them | read what boxes report from then on, and send false reports, which can also replace the daily totals of the last year |
| read visited sites that are stored already | shut boxes out, also by saying that one has moved to WireGuard |
| get certificates in the name of boxes that prove who they are, or copy the key that signs them | pose as the control center, for up to 2 days after you got rid of them |
| see the names and keys of your devices, or the names that you gave your boxes, or put a key into the WireGuard network | take the orders that wait for a box, such as the hash of a new password for the proxy. They can hold one back, or hand it over up to 5 minutes later, and say that it was carried out. They can also read [commands](using.md#run-commands-on-a-box) and their output as they pass, and make up output |
| get past your login | try up to 100 passwords a minute at the login page, and so keep you out of it meanwhile. The second factor still stands in their way |
| use the database in any other way, or give orders or commands to boxes that check signatures | give orders to boxes from before that, if they [allow orders](using.md#change-things-on-a-box), such as adding a user. Update those |

To get rid of them:

1. Run `docker compose stop gate`. The proxies go on working.
2. Wait 2 days. Until then they could pose as the control center and read reports, if they sit
   between a box and your server. If you cannot wait, make a new key as below.
3. Update to a version without the flaw that let them in: `./deploy/update.sh`. That also starts
   the gate again.
4. If a box cannot get in any more, choose **New join code** and let it join again. Do that for every box
   if the gate was from before boxes proved who they are (December 2026). It ends all certificates
   that were made in their names.
5. Check the users of every box that allowed orders. One that you removed could still be there, and on
   a box from before signed orders they could have added some.

Until the end of 2026 the gate had the key itself. If port 7443 was open to the internet then, and
you want to be sure, make a new one. All boxes then have to join again with a new code:

```sh
./deploy/stop.sh
docker volume rm socks4myboxes-center_authority
./deploy/run.sh
```

### If somebody floods the gate

It takes 200 connections at once. Strangers get at most 20 of them from one address, and about 20
seconds each. Boxes do not count once they have shown their certificate, so many can share an address.
Each box gets at most 3, so one that was taken over cannot keep out the others.
But somebody at the same address as a box, such as a user of its proxy, can take those 20 and keep
that box out for as long. Somebody with many addresses can still delay reports. The proxies go on
working, and the boxes send later what they could not. A firewall that lets in only the addresses of
your boxes stops that too. [Cloudflare](#cloudflare-in-front-of-port-7443) can help in some ways, and
get in the way in others.

The gate has to see where a connection comes from. For what comes over IPv6, the SSH login or a
tunnel of yours, it cannot tell, so there is no limit per address.

## The four ways to join

You choose one when you add a box. After joining, a box that can
[moves to WireGuard](#a-box-moves-to-wireguard). The way only changes the road. The certificates and
what is sent stay the same, so even a broken tunnel does not let anybody in.

| Way | The road | Open on the control center | The box calls |
| --- | --- | --- | --- |
| **HTTPS** | straight over the internet | TCP 7443 | your server's name or address |
| **WireGuard** | a private network | UDP 51820 | `10.77.0.1` |
| **SSH** | an SSH login that can only reach the gate | TCP 2222 | `172.17.0.1` |
| **My own SSH tunnel** | a tunnel you already keep running | only the SSH that you have | `172.17.0.1` |

**Which one?** Take **WireGuard** if you can install it on the box: strangers get no answer, and
port 7443 stays closed. Take **HTTPS** if you want nothing more on the box, and **SSH** if the box
gets out no other way.

**Why `172.17.0.1`?** The proxy runs in a container, where `127.0.0.1` is the container itself.
`172.17.0.1` is the usual address of the machine around it, as containers see it. That is where the
box's end of the SSH tunnel waits. A proxy that runs without Docker calls `127.0.0.1` there instead.

The port is 7443 each time. The command from **Add box** sets it on the box, as
`CONTROL_CENTER_PORT=7443`. If you write the box's `.env` yourself, do not leave it out: the box
would try 443.

For WireGuard and SSH, **Add box** first asks for the box's public key, and has the command that shows
it. If you run the proxy without Docker, its own
[guide](https://github.com/elpyxyz/socks4mybox/blob/main/docs/control-center.md#connect-a-box) says how
it joins.

### A box moves to WireGuard

However a box joined, WireGuard becomes its only way as soon as that works:

1. After joining, the box makes a WireGuard key and sends the public one. The control center gives it
   a place in the network. Both messages are signed, so the gate can change neither.
2. The box sets up its tunnel and reports through it.
3. With the first report that arrives from the box's own place in the network, everything else is
   closed to it: over any other way it gets status 403. Its page says **WireGuard**, and the logs say
   **Only WireGuard**.

Until step 3 nothing changes. So a box that cannot do this stays on the way it joined: an older
version, one without Docker, as setting up WireGuard takes root, or one behind a firewall that drops
UDP. Boxes that you added
with WireGuard have no other way either, from their first report on.

**What has to be open:** UDP 51820, as for any WireGuard box, and `CONTROL_CENTER_HOST` has to be
set. Once all your boxes show **WireGuard**, you can close the other ports until you add the next box
that needs one: 7443 with `BOXES_BIND=127.0.0.1` in `.env` and `./deploy/run.sh`, and 2222 in your
provider's firewall.

**If the tunnel of a box breaks for good,** choose **New join code** and run its command on the box. That
works over the way that you added the box with, so open that again first if you closed it. The box may
then use that way until it moves again. You also need this if:

- the address, the WireGuard port or the WireGuard key of the control center changed,
- the box went back to a version that cannot do this,
- or you [went back](server.md#go-back) to a database from before the box moved.

### HTTPS

```mermaid
flowchart LR
    P["Box: agent"] -->|"internet, TCP 7443"| G["Control center: gate"]
```

Port 7443 is closed at first. To open it, set `BOXES_BIND=0.0.0.0` in the `.env` of the
control center and run `./deploy/run.sh`. If your provider has a firewall, open TCP port 7443 there
too.

### WireGuard

```mermaid
flowchart LR
    P["Box: agent"] --> W["Box: WireGuard<br>10.77.0.16 or higher"]
    W -->|"internet, UDP 51820"| T["Control center: tunnel<br>10.77.0.1"]
    T -->|"TCP 7443"| G["gate"]
```

The proxy itself never gets the right to change a network. Where the box's end is depends on how the
box came to WireGuard:

| | It moved there by itself | You added it with **WireGuard** |
| --- | --- | --- |
| The box's end | a container of its own, `tunnel` | the machine, set up by `deploy/wireguard.sh` |
| If the control center tries to connect to the box | nothing listens in that container, and it passes nothing on | a firewall rule on the box drops it |
| Look at it, on the box | `docker compose exec tunnel wg show`, in the folder of the proxy | `sudo wg show` |

On the control center's end, firewall rules allow only what
[the table at the top](#the-network-at-a-glance) says.

### SSH

```mermaid
flowchart LR
    P["Box: agent"] -->|"172.17.0.1:7443"| S["Box: ssh service"]
    S -->|"internet, TCP 2222"| T["Control center: ssh"]
    T -->|"TCP 7443"| G["gate"]
```

This is not the SSH that you manage the server with. The login has no shell, no commands and no
passwords, and leads to the gate and nowhere else. A systemd service on the box, `socks4mybox-ssh`,
keeps it open. Nothing answers on port 2222 until you add the first box that uses SSH. Removing such
a box interrupts the others that use SSH for a few seconds.

### My own SSH tunnel

If the box already keeps an SSH connection to the server open, add this to its `ssh` command:

```sh
-L 172.17.0.1:7443:127.0.0.1:7443
```

The first address is on the box, the second one on the server. You keep the tunnel running yourself.

If the box has ufw on, both SSH ways need [one rule there](#on-a-box-with-ufw).

### Both on one computer

To try it out, with the proxy and the control center in Docker on the same machine:

```mermaid
flowchart LR
    P["Container of the proxy"] -->|"172.17.0.1:7443"| G["Container of the control center: gate"]
```

```sh
sudo CONTROL_CENTER_HOST=172.17.0.1 BOXES_BIND=172.17.0.1 ./deploy/install.sh
```

Then add the box with **HTTPS**. Never use `network_mode: host`: the firewall rules of the
WireGuard part would then apply to your computer, and cut off its containers.

## Cloudflare in front of port 7443

**In short:** do not turn on Cloudflare's normal proxy (the orange cloud) for the control center, as
the boxes then stop connecting. For a closed port, WireGuard does the same without another company
in between.

The normal proxy ends the encryption at Cloudflare, so neither side sees the other's certificate:

```mermaid
flowchart LR
    B1["Box"] -->|"encrypted"| O["Orange cloud<br>opens it, and shows<br>its own certificate"] -.->|"no certificate<br>of the box"| G1["gate"]
    B2["Box"] -->|"encrypted all the way"| T["Tunnel or Spectrum<br>only passes it on"] --> G2["gate"]
```

| | Works? | Pros | Cons |
| --- | --- | --- | --- |
| **Normal proxy**, orange cloud | **no** | | The box refuses Cloudflare's certificate, and the gate never sees the box's. It also [does not take port 7443](https://developers.cloudflare.com/fundamentals/reference/network-ports/) |
| **DNS only**, grey cloud | yes | A name for your server | No protection: the name leads straight to your server's address |
| **[Tunnel](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/non-http/cloudflared-authentication/arbitrary-tcp/)**, for TCP | should, not tested | Port 7443 stays closed, your server's address can stay hidden, and Cloudflare Access can turn strangers away | `cloudflared` has to run on the server and on every box. Each box needs a [service token](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/), as nobody is there to log in. Without an Access rule, strangers get through |
| **[Spectrum](https://developers.cloudflare.com/spectrum/)**, with TLS termination off | should, not tested | Cloudflare takes floods, your server's address can stay hidden, and boxes need nothing more | Port 7443 straight to your server takes the [Enterprise plan](https://developers.cloudflare.com/spectrum/protocols-per-plan/). Anyone can still reach the gate |

Three things hold for all that pass connections through Cloudflare:

- **The gate does not see who is calling.** With Spectrum it sees Cloudflare's addresses, so the
  [limit of 20 connections](#if-somebody-floods-the-gate) counts strangers behind the same one
  together, and they can keep your boxes out. With a tunnel there is no limit at all. The page of a
  box shows Cloudflare's address or none.
- **Moving to WireGuard goes around Cloudflare.** For that, boxes call `CONTROL_CENTER_HOST` on UDP
  51820. If that is your server's own address, they learn it, and from then on go straight there. If it
  leads to Cloudflare, WireGuard does not get through, and the boxes stay on the way they joined.
- **Cloudflare sees when and how much each box reports,** though not what, and your boxes cannot
  report while it is down.

**Close the way around it.** Port 7443 must not be open to everyone as well. With a tunnel, leave
`BOXES_BIND` at `127.0.0.1`. With Spectrum, let only
[Cloudflare's addresses](https://www.cloudflare.com/ips/) in at your provider's firewall.

What to take instead:

| You want | Take |
| --- | --- |
| no open port that answers strangers | [WireGuard](#wireguard). Nothing to add |
| HTTPS, and your boxes have fixed addresses | [HTTPS](#https), with only those addresses let in at your provider's firewall |
| HTTPS, and their addresses change | HTTPS open to everyone, which the certificates are made for, or WireGuard |

## Ports and firewalls

**On a box, nothing has to be open.** It only calls out, and ufw lets that through unless you
changed it.

**On the server of the control center,** these ports are in use:

| Port | For | Who can reach it | Setting in `.env` |
| --- | --- | --- | --- |
| 22, TCP | your own SSH login. Not part of the control center | what you set in ufw | |
| 51820, UDP | WireGuard, for boxes and your own devices | everyone, but strangers get no answer | `WIREGUARD_PORT` |
| 2222, TCP | the SSH login for boxes | everyone, but nothing answers until a box uses it | `BOXES_SSH_PORT` |
| 7443, TCP | the gate | only the server itself | `BOXES_BIND`: `0.0.0.0` is everyone |
| 8090, TCP | the page | only the server itself, always | `UI_PORT` |

### A rented server with ufw

**ufw does not protect the ports of Docker.** Docker takes that traffic before ufw sees it. So
`ufw deny 7443` closes nothing, and `ufw allow 7443` opens nothing:

```mermaid
flowchart LR
    I["Internet"] --> F["Your provider's firewall"]
    F -->|"22"| U["ufw"] --> S["Your SSH login"]
    F -->|"51820, 2222, 7443"| D["Docker, with the<br>addresses in .env"] --> C["Control center"]
```

1. **Use ufw for everything else.** Allow your own SSH login first, or you lock yourself out. If it
   is not on port 22, put its port here:

   ```sh
   sudo ufw allow 22/tcp
   sudo ufw enable
   ```

2. **Let `.env` decide about port 7443.** Leave `BOXES_BIND` at `127.0.0.1` unless a box
   comes over HTTPS.
3. **Close the rest in your provider's firewall,** if it has one. It comes before the server, so
   Docker cannot get past it. Open only what you use:

   | You use | Open there |
   | --- | --- |
   | always | TCP 22, or the port of your own SSH login |
   | always, as boxes move to WireGuard | UDP 51820 |
   | boxes that join over SSH, or stay on it | TCP 2222 |
   | boxes that join over HTTPS, or stay on it | TCP 7443 |

4. **Check it from another computer.** Both of these should fail, the first one unless you opened it
   for boxes that use HTTPS:

   ```sh
   nc -vz -w 5 your-server 7443
   nc -vz -w 5 your-server 8090
   ```

Once all boxes have moved to WireGuard, UDP 51820 and your own SSH are all that has to be open.

### On a box with ufw

HTTPS and WireGuard need no rule. The SSH ways do, for joining, because the box's end of the tunnel is not in
Docker, so there ufw stops the proxy on its way to it. Run this on the box:

```sh
sudo ufw allow proto tcp from 172.16.0.0/12 to 172.17.0.1 port 7443
```

It lets only the containers on the box in. `172.16.0.0/12` is where Docker usually takes their
addresses from.

## If a box does not show up

Ask the box first, in the folder of the proxy:

```sh
docker compose logs proxy | grep "control center"
```

`joined` and then `reporting to …` means that all is well. If the box has moved, the line ends with
`through WireGuard`. Otherwise:

| What it says | What is wrong | What to do |
| --- | --- | --- |
| nothing at all | the box has no address to call | run the whole command from **Add box** again, in the folder of the proxy |
| `waiting for a join code` | it has the address, but no code | the same |
| `Connect call failed ('127.0.0.1', 7443)` | the box is calling its own container | on one computer, [use `172.17.0.1`](#both-on-one-computer). On two, set `CONTROL_CENTER_HOST` on the control center to its public name or address, and run `./deploy/run.sh`. Then choose **New join code** |
| `Connect call failed` with another address | nothing answers there, or the port is not 7443 | for HTTPS, [open port 7443](#https). For SSH, look at `systemctl status socks4mybox-ssh` on the box |
| `no answer in time` | a firewall drops it, or the tunnel is down | check [the firewalls](#ports-and-firewalls), also ufw on the box for SSH. For WireGuard, [look at the box's end](#wireguard): it should show a `latest handshake` |
| `WireGuard does not work, so not using it yet: …` | the box reports the way it joined, but could not move. It tries again every hour | open UDP 51820, set `CONTROL_CENTER_HOST`, and [update the control center](server.md#update). To try at once, run `docker compose restart proxy` on the box |
| `it hung up, …`, after the box moved | the tunnel is down, or the certificate is not accepted | `docker compose logs tunnel` on the box says if the control center does not answer. Then check UDP 51820, or [choose **New join code**](#a-box-moves-to-wireguard) |
| `refused /v1/join with status 403` | the code is wrong, used or older than 15 minutes | **New join code** |
| `that is not a join code` | part of it is missing, or the box is too old for it | copy it again, or update the box with `./deploy/update.sh` |
| `refused /v1/renew with status 400` | one of the two is too old | update the control center first, then the box. [Do not wait too long](server.md#update) |
| `this join code is from an older control center` | the box is newer than the control center | update the control center, then **New join code** |
| `this is not the control center the join code is from` | the code is from another control center, or somebody is in between | check the address, then **New join code** |
| `its certificate is not right` | the box uses a name or address that the certificate does not have | set `CONTROL_CENTER_HOST` to what the box calls, and run `./deploy/run.sh` |
| `refused /v1/report with status 403` | the box was removed, or it has [moved to WireGuard](#a-box-moves-to-wireguard) and calls another way | if it is still on the overview, **New join code**. Otherwise add it again |
| `certificate has expired` | the box was off for more than 30 days | **New join code** |

Then ask the control center, in its folder:

| Command | What you should see |
| --- | --- |
| `docker compose ps` | seven containers, all `healthy` |
| `docker compose port center 7443` | where the gate listens. `127.0.0.1` is right for WireGuard and SSH, but not for HTTPS |
| `docker compose logs records` | `box 1 joined`, or `refused a join code`. `refused box 1: …` says why a box that has joined is turned away |
| `docker compose logs gate` | `boxes can join`. `refused a certificate from …` is a box, or a stranger, whose certificate is too old or from elsewhere. A few `refused a connection from …` are normal on the internet |
| `docker compose exec tunnel wg show` | for WireGuard, a `latest handshake` for the box |
| `docker compose logs ssh` | for SSH, `Accepted publickey` |

Warnings that others can cause again and again are written once an hour, with how often it happened
since. The times are in UTC.

You can also test the road without a join code. Run this on the box, with the address that it calls:

```sh
curl -k https://10.77.0.1:7443/v1/ca
```

If it prints a certificate, the road is fine and the problem is the code or the certificate. `-k`
is all right for this test only, as nothing secret is sent.

## More

- [What a report holds and every request](https://github.com/elpyxyz/socks4mybox/blob/main/docs/control-center.md),
  in the guide of the proxy
- [Which ports are open, how it is protected](security.md), and how to check that
- [Why it was built this way](plan.md#how-boxes-connect-back), in the plan
