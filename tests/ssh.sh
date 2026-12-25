#!/bin/sh
# Logs a box in to the running control center over SSH, and tries what it must and must not
# be able to do. Needs Docker, and the control center started with CENTER_HOST=172.17.0.1,
# which is this machine for a container, and without a box that uses SSH.
set -eu
cd "$(dirname "$0")/.."

compose() { docker compose -f compose.center.yaml "$@"; }
client=center-test-ssh
port=${CENTER_SSH_PORT:-2222}
inside() { docker exec -i "$client" "$@"; }
# center ACTION [KEY]: as the page does it
center() {
    compose exec -T center python - "$@" <<'END'
import sys
from center.__main__ import DATABASE, HOSTS, NETWORK
from center.ssh import Ssh
from center.store import Store
store = Store(DATABASE)
if sys.argv[1] == "add":
    store.add_box("test ssh box", "ssh", sys.argv[2], 0, "test ssh", 0)
else:
    for box in store.boxes():
        if box["name"] == "test ssh box":
            store.remove_box(box["id"])
Ssh(HOSTS["https"], 0, NETWORK).save_keys(store.ssh_keys())
END
}
clean_up() {
    docker rm -f "$client" >/dev/null 2>&1 || true
    center remove || true
}
trap clean_up EXIT
trap 'exit 1' INT TERM
fail() {
    echo "ssh.sh: $*" >&2
    exit 1
}
# login ARGUMENTS: as the box, with its key
login() {
    inside timeout 10 ssh -F none -i /tmp/key -p "$port" -o IdentitiesOnly=yes -o BatchMode=yes \
        -o StrictHostKeyChecking=yes -o HostKeyAlias=center -o UserKnownHostsFile=/tmp/known "$@"
}
# answers HOST:PORT REQUEST WORD: whether the answer that comes through the login has the word
answers() {
    printf '%b' "$2" | login -W "$1" boxes@172.17.0.1 2>/dev/null | grep -aq "$3"
}
HTTP='GET / HTTP/1.0\r\n\r\n'

docker run -d --name "$client" --entrypoint sleep "$(compose images -q ssh)" 600 >/dev/null
inside ssh-keygen -q -t ed25519 -N "" -C "" -f /tmp/key
inside ssh-keygen -q -t ed25519 -N "" -C "" -f /tmp/other
echo "center $(compose exec -T center cat /network/ssh_host.pub)" | inside sh -c 'cat >/tmp/known'

! inside timeout 5 ssh-keyscan -p "$port" 172.17.0.1 2>/dev/null | grep -q . ||
    fail "it answers although no box needs it"
center add "$(inside cat /tmp/key.pub)"
sleep 3

inside python - "$port" <<'END' || fail "the box does not reach the gate"
import ssl, subprocess, sys, time, urllib.request
command = (
    "ssh -NT -F none -i /tmp/key -o BatchMode=yes -o StrictHostKeyChecking=yes "
    "-o HostKeyAlias=center -o UserKnownHostsFile=/tmp/known -o ExitOnForwardFailure=yes "
    f"-L 127.0.0.1:7443:127.0.0.1:7443 -p {sys.argv[1]} boxes@172.17.0.1"
)
subprocess.Popen(command.split())
time.sleep(2)
context = ssl._create_unverified_context()  # only whether it answers
answer = urllib.request.urlopen("https://127.0.0.1:7443/v1/ca", timeout=5, context=context)
assert b"BEGIN CERTIFICATE" in answer.read()
END
inside python -c 'import socket; socket.create_connection(("127.0.0.1", 7443), 3)' ||
    fail "the connection did not last"

! answers 127.0.0.1:8089 "$HTTP" HTTP || fail "the box reaches the dashboard"
! answers 127.0.0.1:2222 "" SSH || fail "the box reaches sshd from the inside"
! answers 172.17.0.1:22 "" SSH || fail "the box reaches the server"
! login boxes@172.17.0.1 echo hello 2>/dev/null | grep -q hello || fail "it runs commands"
! login -tt boxes@172.17.0.1 </dev/null 2>/dev/null | grep -q . || fail "there is a shell"
refused() { login "$@" 2>&1 | grep -q "$expected"; }
expected="remote port forwarding failed"
refused -NT -o ExitOnForwardFailure=yes -R 9000:127.0.0.1:1 boxes@172.17.0.1 ||
    fail "the box can open a port on the server"
expected="Permission denied (publickey)"
inside timeout 10 ssh -F none -i /tmp/other -p "$port" -o IdentitiesOnly=yes -o BatchMode=yes \
    -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -N boxes@172.17.0.1 2>&1 |
    grep -q "$expected" || fail "an unknown key is not refused"
refused -N root@172.17.0.1 || fail "root is not refused"
# Docker gives everyone who comes over IPv6 one private address, as this container has.
inside sh -c 'for try in 1 2 3 4 5 6 7 8 9 10; do ssh -F none -i /tmp/other -p "$0" \
    -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=no \
    -o UserKnownHostsFile=/dev/null -N boxes@172.17.0.1 2>/dev/null; done; true' "$port"
expected="remote port forwarding failed" # so it has logged in
refused -NT -o ExitOnForwardFailure=yes -R 9000:127.0.0.1:1 boxes@172.17.0.1 ||
    fail "strangers who fail to log in lock out the box"
inside sh -c 'echo "center $(cut -d" " -f1,2 /tmp/other.pub)" >/tmp/known'
expected="Host key verification failed"
refused -N boxes@172.17.0.1 || fail "a server with another key is not refused"

center remove
sleep 4
! inside python -c 'import socket, ssl
raw = socket.create_connection(("127.0.0.1", 7443), 3)
ssl._create_unverified_context().wrap_socket(raw)' 2>/dev/null ||
    fail "a removed box is still connected"
echo "Boxes reach the gate over SSH, and nothing else."
