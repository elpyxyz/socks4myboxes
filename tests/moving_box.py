"""Moves a box that joined over HTTPS to WireGuard, for wireguard.sh.

python3 -m tests.moving_box FOLDER ask KEY    join, and print how to set up the tunnel
python3 -m tests.moving_box FOLDER report     print the status of a report over HTTPS

It needs the running control center. The files of the box stay in the folder.
"""

import json
import ssl
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

from tests.test_gate import REPORT, Box, prove

GATE = "https://127.0.0.1:7443"
NAME = "test moving box"
# In the container of the API, as when you add a box on the page.
ADD = f"""
import time
from center.__main__ import DATABASE
from center.boxes import hash_secret, secret_for
from center.store import Store
store = Store(DATABASE)
box = store.add_box("{NAME}", "https", "", time.time())
secret = secret_for(box)
store.replace_code(box, hash_secret(secret), time.time() + 60)
print(box, secret)
"""


def ask(path: str, data: dict, authority: Path, box: Path | None = None) -> dict:
    tls = ssl.create_default_context(cafile=str(authority))
    if box:
        tls.load_cert_chain(box, box.with_suffix(".key"))
    request = urllib.request.Request(
        f"{GATE}/v1/{path}",
        json.dumps(data).encode(),
        {"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(request, timeout=10, context=tls) as answer:
        return json.load(answer)


def move(folder: Path, key: str) -> None:
    api = ["docker", "compose", "exec", "-T", "api", "python", "-c", ADD]
    added = subprocess.run(api, capture_output=True, text=True, check=True)
    number, secret = added.stdout.split()
    authority = folder / "ca.pem"
    anybody = ssl._create_unverified_context()  # a box compares it with the join code
    with urllib.request.urlopen(f"{GATE}/v1/ca", context=anybody) as answer:
        authority.write_bytes(answer.read())
    box = Box(folder, "box")
    proof = prove(secret, box.request)
    joining = {"box": f"box-{number}", "request": box.request, "proof": proof}
    box.keep(ask("join", joining, authority)["certificate"])
    asking = box.renewal(json.dumps({"wireguard_key": key, "time": time.time()}))
    signed = ask("wireguard", asking, authority, folder / "box.pem")["signed"]
    print(
        subprocess.run(
            ["openssl", "cms", "-verify", "-inform", "PEM", "-purpose", "smimesign",
             "-no-CApath", "-no-CAstore", "-CAfile", str(authority)],
            input=signed, stdout=subprocess.PIPE, text=True, check=True,
        ).stdout
    )  # fmt: skip


def report(folder: Path) -> None:
    try:
        ask("report", REPORT, folder / "ca.pem", folder / "box.pem")
        print(200)
    except urllib.error.HTTPError as error:
        print(error.code)


if __name__ == "__main__":
    match sys.argv[1:]:
        case [folder, "ask", key]:
            move(Path(folder), key)
        case [folder, "report"]:
            report(Path(folder))
        case _:
            sys.exit(__doc__)
