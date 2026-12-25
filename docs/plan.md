# Plan for the control center

One website to see and manage all your proxies. **Decided:** React, TypeScript, Vite and
Tailwind, in its own repository. **Proposed, not decided:** everything under
[How clients connect back](#how-clients-connect-back).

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

    A1[Proxy + agent, home] -->|HTTPS, outgoing only| C
    A2[Proxy + agent, office] -->|HTTPS, outgoing only| C
    A3[Proxy + agent, rented server] -->|HTTPS, outgoing only| C
```

The **agent** is a small part of each proxy that reports to the control center and fetches
changes from it. The control center never connects to a client, so clients need no open port
and work behind a home router.

## Steps

| | Step | Result |
| --- | --- | --- |
| 1 | Login page on the proxy's existing API | done |
| 2 | Overview, designed in Subframe first | one client: this proxy |
| 3 | Pages for one client: connections, users, settings | replaces the old web UI on this machine |
| 4 | Control center server: own login, database, list of clients | runs on its own, with no client yet |
| 5 | Agent in the proxy: join, report, leave | you see every client, and can change nothing |
| 6 | Changes from the control center | you manage every client |

Seeing comes before changing, so that the risky part is last and rests on tested parts.

## How clients connect back

```mermaid
sequenceDiagram
    actor You
    participant C as Control center
    participant A as Agent on a client
    You->>C: Add a client
    C-->>You: Join code, works once, for 15 minutes
    You->>A: Enter the address and the code
    A->>C: Join with the code, over HTTPS
    C-->>A: A secret key for this client only
    loop While it is connected
        A->>C: Status. Any changes for me?
        C-->>A: For example: add user alice
        A->>A: Is that allowed here? Then do it and log it
        A->>C: Done, or refused
    end
```

There are three ways for a client to prove who it is:

| | Good | Bad |
| --- | --- | --- |
| **A. A secret key per client** (proposed) | needs no more packages; easy to run and to revoke | the key itself is sent, inside HTTPS, so HTTPS must be right |
| **B. A certificate per client** (mutual TLS) | the private key never leaves the client; strangers cannot even reach the API | certificates to issue, renew and revoke; the agent needs a package or `openssl` |
| **C. A private network** (WireGuard or similar) | nothing is open to the internet | one more thing to install and run on every client |

A is enough to start with. The agent would talk to the control center in the same way with
B, so moving there later changes how it logs in and little else.

## Security rules

Whoever takes over the control center could reach every client. These limit that:

1. **A fixed list of actions.** The agent knows a few, such as "add user", and checks every
   value. There is no way to send a command or a script.
2. **The client has the last word.** Opening the proxy to other machines, or letting it
   into the private network, has to be allowed on the client itself first.
3. **HTTPS always.** The agent refuses a control center without a valid certificate.
4. **Keys are stored as hashes** in the control center, so a stolen database lets nobody
   pose as a client. Removing a client ends its access at once.
5. **A second factor to log in** once the control center is on the internet.
6. **A log on both sides** of who changed what, and when.
7. **Off by default.** A proxy has no agent running until you enter a join code, and can
   leave without asking the control center.

## Open questions

- Which of A, B and C?
- Where will the control center run: at home or on a rented server, and at which domain?
- Will only you log in to it, or others too, with fewer rights?
