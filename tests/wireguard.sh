#!/bin/sh
# Connects a device and a box to the running control center through real WireGuard tunnels,
# and tries what each of them must and must not reach. Needs Docker, and the control center
# started with CONTROL_CENTER_HOST=172.17.0.1, which is this machine for a container.
set -eu
cd "$(dirname "$0")/.."

compose() { docker compose "$@"; }
client=center-test-client
inside() { docker exec -i "$client" "$@"; }
image=$(compose images -q tunnel)
remove_box() {
    compose exec -T api python - <<'END'
from center.__main__ import DATABASE, HOSTS, NETWORK
from center.network import Network
from center.store import Store
store = Store(DATABASE)
for box in store.boxes():
    if box["name"] in ("test box", "test moving box"):
        store.remove_box(box["id"])
Network(HOSTS["wireguard"], HOSTS["https"], NETWORK).save_peers(store.peers())
END
}
clean_up() {
    docker rm -f "$client" >/dev/null 2>&1 || true
    compose exec -T api python -m center device remove "test laptop" || true
    remove_box || true
    rm -rf "$folder"
}
folder=$(mktemp -d)
trap clean_up EXIT
trap 'exit 1' INT TERM
fail() {
    echo "wireguard.sh: $*" >&2
    exit 1
}

# connect ADDRESS: as that peer, with the key made below
connect() {
    inside ip address flush dev wg0
    inside ip address add "$1/32" dev wg0
    inside ip link set wg0 up
    inside ip route replace 10.77.0.0/24 dev wg0
}
# reaches PORT PATH: whether anything answers there
reaches() {
    inside python - "$1" "$2" <<'END'
import ssl, sys, urllib.error, urllib.request
port, path = sys.argv[1:]
scheme = "https" if port == "7443" else "http"
context = ssl._create_unverified_context()  # only whether it answers
try:
    urllib.request.urlopen(f"{scheme}://10.77.0.1:{port}{path}", timeout=4, context=context)
except urllib.error.HTTPError:
    pass
except OSError:
    sys.exit(1)
END
}

# Without the right to change anything there, in case it tries.
said=$(timeout 20 docker run --rm --network host --cap-drop ALL "$image" tunnel 2>&1) &&
    fail "the tunnel starts in the machine's own network"
case $said in
*"machine's own network"*) ;;
*) fail "the tunnel does not say why it stopped: $said" ;;
esac

docker run -d --name "$client" --user root --cap-drop ALL --cap-add NET_ADMIN \
    --entrypoint sleep "$image" 600 >/dev/null
inside ip link add wg0 type wireguard 2>/dev/null || inside wireguard-go wg0
key=$(inside wg genkey)
public=$(echo "$key" | inside wg pubkey)

printed=$(compose exec -T api python -m center device add "test laptop" "$public")
echo "$printed"
value() { echo "$printed" | sed -n "s/^$1 = //p"; }
add_server() {
    inside wg set wg0 peer "$(value PublicKey)" endpoint "$(value Endpoint)" \
        allowed-ips 10.77.0.0/24
}
echo "$key" | inside wg set wg0 private-key /dev/stdin
add_server
address=$(value Address)
connect "${address%/32}"
sleep 2
reaches 8089 / || fail "the device does not reach the dashboard"
! reaches 7443 /v1/ca || fail "the device reaches the gate"
# Nobody can take the address of a box.
connect 10.77.0.200
! reaches 7443 /v1/ca || fail "a device can pose as a box"
connect "${address%/32}"

compose exec -T api python -m center device remove "test laptop"
sleep 2
! reaches 8089 / || fail "a removed device still reaches the dashboard"

# The same key again, now as a box.
compose exec -T api python - "$public" <<'END'
import sys
from center.__main__ import DATABASE, HOSTS, NETWORK
from center.network import Network
from center.store import Store
store = Store(DATABASE)
store.add_box("test box", "wireguard", sys.argv[1], 0)
Network(HOSTS["wireguard"], HOSTS["https"], NETWORK).save_peers(store.peers())
END
host=$(compose exec -T api python - "$public" <<'END'
import sys
from center.__main__ import DATABASE
from center.store import Store
print(Store(DATABASE).peers()[sys.argv[1]])
END
)
# A new box has no session yet. With the old one, WireGuard would first wait for
# answers that cannot come, up to 15 seconds.
inside wg set wg0 peer "$(value PublicKey)" remove
add_server
connect "10.77.0.$host"
sleep 2
reaches 7443 /v1/ca || fail "the box does not reach the gate"
! reaches 8089 / || fail "the box reaches the dashboard"
echo "Devices reach the dashboard only, and boxes the gate only."

# A box that joined over HTTPS asks for a tunnel, with the same key as the one before.
remove_box
moving() { python3 -m tests.moving_box "$folder" "$@"; }
told=$(moving ask "$public")
echo "$told"
told() { echo "$told" | python3 -c 'import json, sys; print(json.load(sys.stdin)[sys.argv[1]])' "$1"; }
test "$(told action)" = wireguard
test "$(told center_key)" = "$(value PublicKey)" || fail "the box gets another key"
test "$(moving report)" = 200 || fail "the box is shut out before it has moved"
inside wg set wg0 peer "$(value PublicKey)" remove
add_server
connect "$(told address)"
sleep 3
# Not docker cp: it keeps the owner, and root in there may not read the files of others.
tar -C "$folder" -c . | inside sh -c 'mkdir /tmp/box && tar -x --no-same-owner -C /tmp/box'
through=$(
    inside python - "$(told center_address)" "$(told center_port)" <<'END'
import json, ssl, sys, urllib.request
tls = ssl.create_default_context(cafile="/tmp/box/ca.pem")
tls.load_cert_chain("/tmp/box/box.pem", "/tmp/box/box.key")
address, port = sys.argv[1:]
report = {
    "version": "0.1.0", "started": 1, "open": 0, "opened": 0, "sent": 0, "received": 0,
    "users": 0, "needs_login": True, "local": False,
}
request = urllib.request.Request(
    f"https://{address}:{port}/v1/report", json.dumps(report).encode(),
    {"Content-Type": "application/json"},
)
print(urllib.request.urlopen(request, timeout=10, context=tls).status)
END
)
test "$through" = 200 || fail "the box cannot report through its new tunnel"
test "$(moving report)" = 403 || fail "the box still gets in without its tunnel"
echo "A box that joined over HTTPS moves to WireGuard, and then has no other way."
