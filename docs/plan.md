# Plan for the control center

One website to see and manage all your proxies. **Decided:** React, TypeScript, Vite and
Tailwind, in its own repository. Clients connect back
[through WireGuard](#how-clients-connect-back), with a key per client and then mutual TLS on
top, and no machine opens a port to the public. **Proposed, not decided:** the details of
that, and the [security rules](#security-rules).

## From one proxy to many

```mermaid
flowchart LR
    B1[Your browser] --> D1

    subgraph now [Now: one machine]
        D1[Dashboard] -->|private socket| P1[Proxy]
    end
```

```mermaid
flowchart LR
    B2[Your browser] -->|HTTPS, login| C

    subgraph later [Later: a server]
        C[Control center<br>dashboard + API + database]
    end

    A1[Proxy + agent, home] -->|WireGuard, outgoing only| C
    A2[Proxy + agent, office] -->|WireGuard, outgoing only| C
    A3[Proxy + agent, rented server] -->|WireGuard, outgoing only| C
```

The **agent** is a small part of each proxy that reports to the control center and fetches
changes from it. The control center never connects to a client, so clients need no open port
and work behind a home router.

## Steps

| | Step | Result |
| --- | --- | --- |
| 1 | Login page on the proxy's existing API | done |
| 2 | Overview, designed in Subframe first | done, for one client: this proxy |
| 3 | Pages for one client: connections, users, settings | done; the old web UI still has the help for connecting a program |
| 4 | Control center server: own login, database, list of clients, WireGuard network | runs on its own, with no client yet |
| 5 | Agent in the proxy: join through WireGuard, get a key, report, leave | you see every client, and can change nothing |
| 6 | A certificate per client (mutual TLS) | a stolen key alone lets nobody in |
| 7 | Changes from the control center | you manage every client |

Seeing comes before changing, so that the risky part is last and rests on tested parts.

## How clients connect back

```mermaid
sequenceDiagram
    actor You
    participant C as Control center
    participant A as Agent on a client
    You->>C: Add a client
    C-->>You: Join code, works once, for 15 minutes
    You->>A: Connect it to the WireGuard network, and enter the code
    A->>C: Join with the code, over HTTPS inside the tunnel
    C-->>A: A secret key for this client only
    loop While it is connected
        A->>C: Status. Any changes for me?
        C-->>A: For example: add user alice
        A->>A: Is that allowed here? Then do it and log it
        A->>C: Done, or refused
    end
```

A client proves who it is in three layers. Each one still holds if the one before it fails.
They are added in this order:

| | Good | Bad |
| --- | --- | --- |
| **1. A private network** (WireGuard) | no port is open to the public on any machine, the control center included | one more thing to install and run on every client; an outside service, such as Tailscale, to connect the machines |
| **2. A secret key per client** | needs no more packages; easy to run and to revoke | the key itself is sent, though only inside the tunnel and HTTPS |
| **3. A certificate per client** (mutual TLS) | the private key never leaves the client | certificates to issue, renew and revoke; the agent needs a package or `openssl` |

WireGuard runs on the machine, not in the proxy's container, so the container needs no more
rights than it has now.

## Security rules

Whoever takes over the control center could reach every client. These limit that:

1. **A fixed list of actions.** The agent knows a few, such as "add user", and checks every
   value. There is no way to send a command or a script.
2. **The client has the last word.** Opening the proxy to other machines, or letting it
   into the private network, has to be allowed on the client itself first.
3. **HTTPS always,** also inside the tunnel. The agent accepts only the control center's own
   certificate, whose fingerprint comes with the join code.
4. **The tunnel is for agents only.** Clients cannot reach each other through it. Each proxy
   always blocks the tunnel's addresses (`BLOCK_NETWORKS`), so the programs using it cannot
   reach the control center, even where the private network is allowed.
5. **Keys are stored as hashes** in the control center, so a stolen database lets nobody
   pose as a client. Removing a client ends its access at once.
6. **A second factor to log in** once the control center is on the internet.
7. **A log on both sides** of who changed what, and when.
8. **Off by default.** A proxy has no agent running until you enter a join code, and can
   leave without asking the control center.

## Open questions

- How do the machines find each other without an open port? Tailscale does it, but is run by
  an outside company that manages which machines are in the network. The key and the
  certificate on top mean that being in the network is not enough to get in. Otherwise: plain
  WireGuard, with its port open only on a rented server.
- Where will the control center run: at home or on a rented server? If its page is open only
  through WireGuard too, it needs no public domain.
- Will only you log in to it, or others too, with fewer rights?
