"""Keys and certificates, as far as more than one part of the control center needs them.

Python can use certificates but not make them, so the ``openssl`` command does that.
"""

import asyncio
import hashlib
import re
import ssl
import subprocess
import tempfile
from collections.abc import Awaitable, Callable
from pathlib import Path

OPENSSL_TIMEOUT = 10

NEW_KEY = ("-nodes", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1")
_BOX = re.compile(r"box-(\d{1,18})-(\d{1,18})")
_REQUEST = re.compile(
    r"-----BEGIN CERTIFICATE REQUEST-----\n[A-Za-z0-9+/=\n]+"
    r"-----END CERTIFICATE REQUEST-----\n?"
)


class OpensslError(Exception):
    """openssl refused."""


def check_request(request: str) -> str:
    """Return it, or raise ValueError if it is not even in the form of a request."""
    if not _REQUEST.fullmatch(request):
        raise ValueError("“request” must be a certificate request.")
    return request


def new_key(path: Path) -> str:
    """Write a private key to this file, and return the request to certify it."""
    return openssl("req", "-new", "-subj", "/CN=x", *NEW_KEY, "-keyout", str(path))


async def server_tls(
    authority: str, certify: Callable[[str], Awaitable[str]]
) -> ssl.SSLContext:
    """For the server that boxes connect to, with a new key. ``authority`` is the
    certificate that theirs have to be from, and ``certify`` gets one for the server."""
    with tempfile.TemporaryDirectory() as folder:
        key, chain = Path(folder) / "server.key", Path(folder) / "server.pem"
        request = await asyncio.to_thread(new_key, key)
        chain.write_text(await certify(request))
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.minimum_version = ssl.TLSVersion.TLSv1_3
        context.load_cert_chain(chain, key)
    context.load_verify_locations(cadata=authority)
    # Optional, as a box that joins has none yet. One that is wrong is refused here.
    context.verify_mode = ssl.CERT_OPTIONAL
    return context


def signed_by(message: str, authority: Path, purpose: str) -> tuple[str, str]:
    """Return who signed this, by the name in the certificate, and what it says.

    Raises OpensslError unless the certificate is from the authority and for this purpose.
    """
    with tempfile.TemporaryDirectory() as folder:
        signer = Path(folder) / "signer.pem"
        said = openssl(
            *("cms", "-verify", "-inform", "PEM", "-binary", "-purpose", purpose),
            # And from no other, such as those that the system trusts.
            *("-CAfile", str(authority), "-no-CApath", "-no-CAstore"),
            *("-signer", str(signer)),
            given=message,
        )
        if signer.read_text().count("-----BEGIN CERTIFICATE-----") != 1:
            raise OpensslError("not signed by exactly one")
        subject = openssl(
            *("x509", "-noout", "-subject", "-nameopt", "RFC2253", "-in", str(signer))
        )
    return subject.strip().removeprefix("subject=").removeprefix("CN="), said


def fingerprint(authority: str) -> str:
    """What a join code has, so that the box can tell this control center."""
    return hashlib.sha256(ssl.PEM_cert_to_DER_cert(authority)).hexdigest()


def box_of(certificate: dict | None) -> tuple[int, int] | None:
    """Which box a certificate is for, and its number, once TLS has checked it."""
    for ((kind, value),) in (certificate or {}).get("subject", ()):
        if kind == "commonName" and (match := _BOX.fullmatch(value)):
            return int(match[1]), int(match[2])
    return None


def end_of(certificate: dict) -> int:
    """When it runs out."""
    return ssl.cert_time_to_seconds(certificate["notAfter"])


def openssl(*arguments: str, given: str = "") -> str:
    try:
        done = subprocess.run(
            ["openssl", *arguments],
            input=given,
            capture_output=True,
            text=True,
            timeout=OPENSSL_TIMEOUT,
        )
    except subprocess.TimeoutExpired:
        raise OpensslError("openssl did not finish") from None
    if done.returncode:
        reason = done.stderr.strip().partition("\n")[0]
        raise OpensslError(f"openssl {arguments[0]} failed: {reason}")
    return done.stdout
