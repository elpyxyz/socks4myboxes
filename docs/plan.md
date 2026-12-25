# Plan for the control center

One website to see and manage all your proxies. **Decided:** React, TypeScript, Vite and
Tailwind, in its own repository. Clients connect back
[through WireGuard](#how-clients-connect-back), with a key per client and then mutual TLS on
top. The control center runs on a small rented server, the only machine with a port open to
the public: the one of WireGuard. Your browser reaches the dashboard only through WireGuard
too, so no web page is open to the internet and no public domain is needed. **Proposed, not
decided:** the details of that, and the [security rules](#security-rules).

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
    B2[Your browser] -->|WireGuard, HTTPS, login| C

    subgraph later [Later: a rented server]
        C[Control center<br>dashboard + API + database]
    end

    A1[Proxy + agent, home] -->|WireGuard, outgoing only| C
    A2[Proxy + agent, office] -->|WireGuard, outgoing only| C
    A3[Proxy + agent, elsewhere] -->|WireGuard, outgoing only| C
```

The **agent** is a small part of each proxy that reports to the control center and fetches
changes from it. Over WireGuard, the control center never connects to a client, so clients
need no open port and work behind a home router. [Clients reachable only over
SSH](#clients-reachable-only-over-ssh) are different.

## Steps

| | Step | Result |
| --- | --- | --- |
| 1 | Login page on the proxy's existing API | done |
| 2 | Overview, designed in Subframe first | done, for one client: this proxy |
| 3 | Pages for one client: connections and users | done; the proxy's own settings stay in its web UI |
| 4 | Control center server: own login, database, list of clients, WireGuard network | runs on its own, with no client yet |
| 5 | Agent in the proxy: join through WireGuard or SSH, get a key, report, leave | you see every client, and can change nothing |
| 6 | A certificate per client (mutual TLS) | a stolen key alone lets nobody in |
| 7 | Changes from the control center | you manage every client |

Seeing comes before changing, so that the risky part is last and rests on tested parts.

## How clients connect back

```mermaid
sequenceDiagram
    actor You
    participant C as Control center
    participant A as Agent on a client
    You->>C: Add a client, with its WireGuard public key
    C-->>You: Join code, works once, for 15 minutes
    You->>A: Set up the tunnel to the rented server, and enter the code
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
| **1. A private network** (WireGuard) | one port is open, only on the rented server, and it does not answer strangers; clients open no port | one more thing to install and run on every client, and rent for the server |
| **2. A secret key per client** | needs no more packages; easy to run and to revoke | the key itself is sent, though only inside the tunnel and HTTPS |
| **3. A certificate per client** (mutual TLS) | the private key never leaves the client | certificates to issue, renew and revoke; the agent needs a package or `openssl` |

WireGuard runs on the machine, not in the proxy's container, so the container needs no more
rights than it has now.

### Clients reachable only over SSH

When you add a client, you choose WireGuard or SSH. Only the path changes: the join code, the
key per client, mutual TLS and the agent stay the same. Which side opens the SSH connection
is still open:

| | The control center opens it (recommended) | The client opens it |
| --- | --- | --- |
| How it works | the server logs in to the client and gives it one local port that leads back to the control center; the agent uses that port | the client logs in to the rented server and reaches the control center through that connection |
| Fits when | SSH is the only way in to the client, and the rented server can reach its SSH port | the client cannot use WireGuard but can connect out |
| Open ports | the SSH port the client already has; nothing new on the server | an SSH port on the rented server, next to WireGuard |
| If the server is broken into | the attacker also has a restricted login on each SSH client | the attacker has no SSH login on the clients |

The first way is an exception to the rule that the control center never connects to a client,
so it is locked down:

- **One key per client.** You can remove it on the client at any time.
- **A login that can do one thing.** It has its own user on the client, without a shell or
  commands. It can open only the one local port, and only from the rented server's address.
- **A known client.** You confirm its SSH fingerprint when you add it. If the fingerprint
  changes, the control center stops connecting.
- **Closed to proxy users.** The proxy always blocks that local port, as it does the
  WireGuard addresses.

The login was tried on a test server with OpenSSH 9.6: the one port worked, while a shell,
other ports, public addresses and a changed fingerprint were refused. Not tried yet: allowing
only the rented server's address, and the proxy in Docker, where the agent needs a way to a
port on the machine itself.

## Security rules

Whoever takes over the control center could reach every client. These limit that:

1. **A fixed list of actions.** The agent knows a few, such as "add user", and checks every
   value. There is no way to send a command or a script.
2. **The client has the last word.** Opening the proxy to other machines, or letting it
   into the private network, has to be allowed on the client itself first.
3. **HTTPS always,** also inside the tunnel. The agent accepts only the control center's own
   certificate, whose fingerprint comes with the join code.
4. **The tunnel is for agents and your browser only.** Clients cannot reach each other through it. Each proxy
   always blocks the tunnel's addresses (`BLOCK_NETWORKS`), so the programs using it cannot
   reach the control center, even where the private network is allowed.
5. **Keys are stored as hashes** in the control center, so a stolen database lets nobody
   pose as a client. Removing a client ends its access at once.
6. **A second factor to log in,** besides being in the tunnel.
7. **A log on both sides** of who changed what, and when.
8. **Off by default.** A proxy has no agent running until you enter a join code, and can
   leave without asking the control center.

## Open questions

- Which side opens the connection to a client that is reachable only over SSH?
- Will only you log in to the control center, or others too, with fewer rights? Step 4 assumes
  that only you do at first.
- How does your browser come to trust the control center's own certificate? Without a public
  domain, no public authority vouches for it.
