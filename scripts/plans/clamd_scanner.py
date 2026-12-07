"""Fail-closed ClamAV client for the local Plans worker."""

import argparse
import hashlib
import hmac
import math
import os
import re
import socket
import stat
import struct
import time
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path

if __package__:
    from .scan_worker import MAX_BYTES
else:
    from scan_worker import MAX_BYTES

MAX_SIGNATURE_AGE = timedelta(hours=72)
MAX_CLOCK_SKEW = timedelta(minutes=5)
MAX_REPLY = 1024
CHUNK_SIZE = 64 * 1024
VERSION = re.compile(
    rb"ClamAV ([0-9]+\.[0-9]+\.[0-9]+)/([1-9][0-9]*)/"
    rb"(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) ([A-Za-z]{3}) +([0-9]{1,2}) "
    rb"([0-9]{2}):([0-9]{2}):([0-9]{2}) ([0-9]{4})"
)
MONTHS = dict(zip(b"Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(), range(1, 13)))
FOUND = re.compile(rb"stream: ([A-Za-z0-9_.-]+) FOUND")


@dataclass(frozen=True)
class SignatureVersion:
    engine: str
    daily_version: int
    built_at: datetime


class ClamdProtocolError(ValueError):
    """The local daemon did not provide a definitive, acceptable response."""


def _set_remaining(connection: socket.socket, deadline: float) -> None:
    remaining = deadline - time.monotonic()
    if remaining <= 0:
        raise TimeoutError("ClamAV request deadline elapsed")
    connection.settimeout(remaining)


@contextmanager
def _connect(socket_path: Path, deadline: float):
    endpoint = socket_path.lstat()
    if not stat.S_ISSOCK(endpoint.st_mode) or stat.S_IMODE(endpoint.st_mode) != 0o600:
        raise ClamdProtocolError("ClamAV requires an owner-only Unix socket")
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as connection:
        _set_remaining(connection, deadline)
        connection.connect(os.fspath(socket_path))
        yield connection


def _send(connection: socket.socket, data: bytes, deadline: float) -> None:
    _set_remaining(connection, deadline)
    connection.sendall(data)


def _read_reply(connection: socket.socket, deadline: float) -> bytes:
    reply = bytearray()
    while len(reply) <= MAX_REPLY:
        _set_remaining(connection, deadline)
        chunk = connection.recv(MAX_REPLY + 1 - len(reply))
        if not chunk:
            break
        reply.extend(chunk)
    if len(reply) > MAX_REPLY or not reply.endswith(b"\0") or reply.count(b"\0") != 1:
        raise ClamdProtocolError("Invalid ClamAV response framing")
    return bytes(reply[:-1])


def _read_version(socket_path: Path, deadline: float) -> SignatureVersion:
    with _connect(socket_path, deadline) as connection:
        _send(connection, b"zVERSION\0", deadline)
        response = _read_reply(connection, deadline)
    match = VERSION.fullmatch(response)
    if not match or match[3] not in MONTHS:
        raise ClamdProtocolError("Unknown loaded ClamAV signature version")
    built_at = datetime(
        int(match[8]), MONTHS[match[3]], int(match[4]), int(match[5]),
        int(match[6]), int(match[7]), tzinfo=timezone.utc,
    )
    age = datetime.now(timezone.utc) - built_at
    if not -MAX_CLOCK_SKEW <= age <= MAX_SIGNATURE_AGE:
        raise ClamdProtocolError("ClamAV signature age outside policy")
    return SignatureVersion(match[1].decode("ascii"), int(match[2]), built_at)


def clamd_health(socket_path: Path) -> SignatureVersion | None:
    """Report readiness only when the daemon has a fresh daily database loaded."""
    try:
        return _read_version(socket_path, time.monotonic() + 2)
    except (OSError, ValueError):
        return None


def scan_document(
    path: Path,
    socket_path: Path,
    *,
    timeout_seconds: float = 25.0,
    expected_sha256: str | None = None,
) -> str:
    """Scan a private input file, matching the expected digest across the exact bytes sent."""
    if not math.isfinite(timeout_seconds) or timeout_seconds <= 0:
        return "error"
    if expected_sha256 is not None and not re.fullmatch(r"[a-f0-9]{64}", expected_sha256):
        return "error"

    deadline = time.monotonic() + timeout_seconds
    digest = hashlib.sha256()
    try:
        with open(path, "rb", opener=_open_document) as document:
            source = os.fstat(document.fileno())
            if not stat.S_ISREG(source.st_mode) or not 0 < source.st_size <= MAX_BYTES:
                return "error"
            before = _read_version(socket_path, deadline)
            with _connect(socket_path, deadline) as connection:
                _send(connection, b"zINSTREAM\0", deadline)
                sent = 0
                while chunk := document.read(CHUNK_SIZE):
                    sent += len(chunk)
                    if sent > source.st_size:
                        return "error"
                    digest.update(chunk)
                    _send(connection, struct.pack("!I", len(chunk)) + chunk, deadline)
                if sent != source.st_size or (
                    expected_sha256 is not None
                    and not hmac.compare_digest(digest.hexdigest(), expected_sha256)
                ):
                    return "error"
                _send(connection, struct.pack("!I", 0), deadline)
                reply = _read_reply(connection, deadline)
        if _read_version(socket_path, deadline) != before:
            return "error"
    except TimeoutError:
        return "timeout"
    except (OSError, ValueError):
        return "error"

    if reply == b"stream: OK":
        return "clean"
    match = FOUND.fullmatch(reply)
    if match and not match[1].startswith(b"Heuristics.Limits.Exceeded"):
        return "infected"
    return "error"


def _open_document(path, flags):
    return os.open(path, flags | os.O_NOFOLLOW | os.O_NONBLOCK)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--health", type=Path, required=True)
    version = clamd_health(parser.parse_args().health)
    if version is None:
        parser.exit(1, "ClamAV: no fresh database available on local socket\n")
    print(version.engine, version.daily_version, version.built_at.isoformat())
