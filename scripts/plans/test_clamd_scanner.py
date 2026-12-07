"""Protocol and fail-closed regression tests for the document scanner."""

import hashlib
import os
import socket
import struct
import tempfile
import threading
import time
import unittest
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path

from clamd_scanner import clamd_health, scan_document
from scan_worker import MAX_BYTES

PAYLOAD = b"Synthetic fixture for the local scanner.\n" * 4000


def signature_version(offset_hours=0, version=28201):
    built_at = datetime.now(timezone.utc) + timedelta(hours=offset_hours)
    return f"ClamAV 1.5.5/{version}/{built_at.strftime('%a %b %d %H:%M:%S %Y')}".encode() + b"\0"


def read_exact(connection, length):
    data = bytearray()
    while len(data) < length:
        chunk = connection.recv(length - len(data))
        if not chunk:
            raise EOFError
        data.extend(chunk)
    return bytes(data)


@unittest.skipUnless(os.name == "posix", "requires the Linux worker socket and file permissions")
class ClamdScannerTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.directory = Path(temp.name)
        self.document = self.directory / "document"
        self.document.write_bytes(PAYLOAD)
        self.socket_path = self.directory / "clamd.sock"

    @contextmanager
    def daemon(self, reply=b"stream: OK\0", version=None, after=None, delay=0, mode=0o600):
        observed = {"versions": 0, "payload": b"", "chunks": []}
        version = signature_version() if version is None else version
        with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as listener:
            listener.bind(os.fspath(self.socket_path))
            self.socket_path.chmod(mode)
            listener.listen(4)
            listener.settimeout(0.1)
            stop = threading.Event()

            def serve():
                while not stop.is_set():
                    try:
                        connection, _ = listener.accept()
                    except TimeoutError:
                        continue
                    with connection:
                        connection.settimeout(1)
                        try:
                            command = bytearray()
                            while not command.endswith(b"\0"):
                                command.extend(read_exact(connection, 1))
                            if command == b"zVERSION\0":
                                response = after if observed["versions"] and after else version
                                observed["versions"] += 1
                                connection.sendall(response)
                            elif command == b"zINSTREAM\0":
                                while length := struct.unpack("!I", read_exact(connection, 4))[0]:
                                    observed["chunks"].append(length)
                                    observed["payload"] += read_exact(connection, length)
                                time.sleep(delay)
                                connection.sendall(reply)
                        except (OSError, EOFError):
                            continue

            thread = threading.Thread(target=serve)
            thread.start()
            try:
                yield observed
            finally:
                stop.set()
                thread.join()
        self.socket_path.unlink()

    def scan(self, **options):
        return scan_document(self.document, self.socket_path, **options)

    def test_exact_bytes_and_bounded_chunks(self):
        with self.daemon() as observed:
            self.assertEqual(self.scan(expected_sha256=hashlib.sha256(PAYLOAD).hexdigest()), "clean")
            self.assertEqual(observed["payload"], PAYLOAD)
            self.assertEqual(observed["versions"], 2)
            self.assertLessEqual(max(observed["chunks"]), 64 * 1024)

    def test_detected_witness(self):
        with self.daemon(reply=b"stream: Synthetic.Witness FOUND\0"):
            self.assertEqual(self.scan(), "infected")

    def test_engine_errors_resource_limits_and_ambiguous_frames(self):
        for reply in (
            b"stream: disk full ERROR\0", b"stream: Heuristics.Limits.Exceeded.MaxFileSize FOUND\0",
            b"stream: OK", b"stream: OK\0stream: second reply ERROR\0", b"x" * 1100,
        ):
            with self.subTest(reply=reply[:70]), self.daemon(reply=reply):
                self.assertEqual(self.scan(), "error")

    def test_socket_unavailable_and_insecure_mode(self):
        self.assertEqual(self.scan(), "error")
        with self.daemon(mode=0o666) as observed:
            self.assertEqual(self.scan(), "error")
            self.assertEqual(observed["versions"], 0)

    def test_stale_future_or_unknown_signature_version(self):
        for version in (signature_version(-73), signature_version(2), b"ClamAV 1.5.5\0"):
            with self.subTest(version=version), self.daemon(version=version) as observed:
                self.assertIsNone(clamd_health(self.socket_path))
                self.assertEqual(self.scan(), "error")
                self.assertFalse(observed["chunks"])

    def test_signature_reload_during_scan(self):
        with self.daemon(after=signature_version(version=28202)):
            self.assertEqual(self.scan(), "error")

    def test_timeout(self):
        with self.daemon(delay=0.15):
            self.assertEqual(self.scan(timeout_seconds=0.05), "timeout")

    def test_substituted_bytes_do_not_use_clean_reply(self):
        with self.daemon():
            self.assertEqual(self.scan(expected_sha256="0" * 64), "error")

    def test_invalid_length_and_nonregular_input_never_reach_daemon(self):
        with self.daemon() as observed:
            self.document.write_bytes(b"")
            self.assertEqual(self.scan(), "error")
            with self.document.open("wb") as target:
                target.truncate(MAX_BYTES + 1)
            self.assertEqual(self.scan(), "error")
            self.document.unlink()
            os.mkfifo(self.document)
            self.assertEqual(self.scan(), "error")
            self.document.unlink()
            self.document.symlink_to(self.socket_path)
            self.assertEqual(self.scan(), "error")
            self.assertEqual(observed["versions"], 0)
