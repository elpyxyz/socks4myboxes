"""The certificate authority: it says which box is which, and that this is the server.

It is used for nothing else. Python can use certificates but not make them, so the
``openssl`` command does that. The folder has the authority's key, which can let any box
in, so only the part that boxes connect to can see it (see compose.center.yaml).
"""

import hashlib
import ipaddress
import os
import re
import secrets
import ssl
import subprocess
import tempfile
from pathlib import Path

BOX_DAYS = 30
# The server makes itself a new one every day.
SERVER_DAYS = 30
# Every box has to join again if the authority changes, so it stays for long.
AUTHORITY_DAYS = 20 * 365
OPENSSL_TIMEOUT = 10

_NEW_KEY = ("-nodes", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1")
_BOX = re.compile(r"box-(\d{1,18})-(\d{1,18})")


class AuthorityError(Exception):
    """openssl refused."""


class Authority:
    def __init__(self, folder: str) -> None:
        """Use the authority in this folder, or make one if there is none yet."""
        self._key = Path(folder) / "ca.key"
        self._certificate = Path(folder) / "ca.pem"
        if not self._certificate.exists():
            self._make()
        self.pem = self._certificate.read_text()

    def _make(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            config = Path(folder) / "openssl.cnf"
            config.write_text(
                "[req]\nprompt=no\ndistinguished_name=name\nx509_extensions=ca\n"
                "[name]\nCN=SOCKS4MyBOX control center\n"
                "[ca]\nbasicConstraints=critical,CA:TRUE,pathlen:0\n"
                "keyUsage=critical,keyCertSign\nsubjectKeyIdentifier=hash\n"
            )
            made = _openssl(
                *("req", "-new", "-x509", "-config", str(config), *_NEW_KEY),
                *("-days", str(AUTHORITY_DAYS), "-keyout", str(self._key)),
            )
        self._key.chmod(0o600)
        # Last and at once, as from then on this is the authority.
        new = self._certificate.with_suffix(".new")
        new.write_text(made)
        os.replace(new, self._certificate)

    @property
    def fingerprint(self) -> str:
        """What a join code has, so that the box can tell this control center."""
        return hashlib.sha256(ssl.PEM_cert_to_DER_cert(self.pem)).hexdigest()

    def sign_box(self, request: str, box: int, number: int) -> str:
        """Certify the key in ``request`` as this box's. Slow, so use a thread.

        Whatever else the request says is ignored, such as a name. ``number`` counts the
        certificates of this box.
        """
        return self._sign(request, f"box-{box}-{number}", "clientAuth", BOX_DAYS)

    def tls(self, addresses: list[str]) -> ssl.SSLContext:
        """For a server that boxes find at these addresses. Slow, so use a thread."""
        names = ",".join(f"{_kind(address)}:{address}" for address in addresses)
        with tempfile.TemporaryDirectory() as folder:
            key = Path(folder) / "server.key"
            request = _openssl(
                "req", "-new", "-subj", "/CN=x", *_NEW_KEY, "-keyout", str(key)
            )
            chain = Path(folder) / "server.pem"
            chain.write_text(
                self._sign(
                    request,
                    "server",
                    "serverAuth",
                    SERVER_DAYS,
                    f"subjectAltName={names}",
                )
            )
            context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            context.minimum_version = ssl.TLSVersion.TLSv1_3
            context.load_cert_chain(chain, key)
        context.load_verify_locations(cadata=self.pem)
        # Optional, as a box that joins has none yet. One that is wrong is refused here.
        context.verify_mode = ssl.CERT_OPTIONAL
        return context

    def _sign(
        self, request: str, name: str, usage: str, days: int, more: str = ""
    ) -> str:
        with tempfile.TemporaryDirectory() as folder:
            extensions = Path(folder) / "extensions"
            extensions.write_text(
                "basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\n"
                f"extendedKeyUsage={usage}\nsubjectKeyIdentifier=hash\n"
                f"authorityKeyIdentifier=keyid\n{more}\n"
            )
            asked = Path(folder) / "request.pem"
            asked.write_text(request)
            return _openssl(
                *("x509", "-req", "-in", str(asked), "-sha256", "-days", str(days)),
                *("-CA", str(self._certificate), "-CAkey", str(self._key)),
                *("-set_serial", f"0x{secrets.token_hex(16)}", "-subj", f"/CN={name}"),
                *("-extfile", str(extensions)),
            )


def box_of(certificate: dict | None) -> tuple[int, int] | None:
    """Which box a certificate is for, and its number, once TLS has checked it."""
    for ((kind, value),) in (certificate or {}).get("subject", ()):
        if kind == "commonName" and (match := _BOX.fullmatch(value)):
            return int(match[1]), int(match[2])
    return None


def end_of(certificate: dict) -> float:
    """When it runs out."""
    return ssl.cert_time_to_seconds(certificate["notAfter"])


def _kind(address: str) -> str:
    try:
        ipaddress.ip_address(address)
        return "IP"
    except ValueError:
        # It goes into openssl's settings, so nothing but a name gets through.
        if not re.fullmatch(r"[A-Za-z0-9.-]{1,253}", address):
            raise ValueError(
                f"“{address}” is neither a domain nor an IP address."
            ) from None
        return "DNS"


def _openssl(*arguments: str) -> str:
    try:
        done = subprocess.run(
            ["openssl", *arguments],
            stdin=subprocess.DEVNULL,
            capture_output=True,
            text=True,
            timeout=OPENSSL_TIMEOUT,
        )
    except subprocess.TimeoutExpired:
        raise AuthorityError("openssl did not finish") from None
    if done.returncode:
        reason = done.stderr.strip().partition("\n")[0]
        raise AuthorityError(f"openssl {arguments[0]} failed: {reason}")
    return done.stdout
