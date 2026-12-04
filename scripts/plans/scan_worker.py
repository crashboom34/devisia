"""Loopback-only ClamAV qualification worker using Podman on Linux."""

import argparse
import hmac
import os
import re
import subprocess
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

MAX_BYTES = 20 * 1024 * 1024
MAX_ENGINE_SECONDS = 22
SCAN_SLOT = threading.BoundedSemaphore(1)


def scan(path: Path, database: Path, image: str) -> str:
    identity = "--userns=keep-id" if os.geteuid() else "--user=65532:65532"
    command = [
        "podman", "run", "--rm", "--pull=never", "--network=none",
        identity, "--read-only", "--cap-drop=ALL",
        "--security-opt=no-new-privileges", "--pids-limit=32",
        "--memory=1280m", "--memory-swap=1280m", "--cpus=1",
        f"--timeout={MAX_ENGINE_SECONDS}", "--tmpfs=/tmp:rw,noexec,nosuid,nodev,size=128m",
        "-v", f"{database}:/signatures:ro", "-v", f"{path}:/input:ro",
        "--entrypoint=clamscan", image, "--database=/signatures", "--no-summary",
        "--infected", "--max-filesize=20M", "--max-scansize=100M",
        "--max-files=100", "--max-recursion=10", "--alert-exceeds-max=yes",
        "--alert-encrypted=yes", "/input",
    ]
    started = time.monotonic()
    try:
        result = subprocess.run(command, capture_output=True, timeout=MAX_ENGINE_SECONDS + 4)
    except subprocess.TimeoutExpired:
        return "timeout"
    except OSError:
        return "error"
    if result.returncode == 0 and not result.stderr.strip():
        return "clean"
    if result.returncode in (124, 137) and time.monotonic() - started >= MAX_ENGINE_SECONDS:
        return "timeout"
    if result.returncode == 1 and b" FOUND" in result.stdout:
        if b"Heuristics.Limits.Exceeded" in result.stdout:
            return "error"
        return "infected"
    return "error"


class ScanServer(ThreadingHTTPServer):
    daemon_threads = True
    connections = threading.BoundedSemaphore(4)

    def process_request(self, request, address):
        if not self.connections.acquire(blocking=False):
            self.shutdown_request(request)
            return
        super().process_request(request, address)

    def process_request_thread(self, request, address):
        try:
            super().process_request_thread(request, address)
        finally:
            self.connections.release()


def handler(token: str, database: Path, image: str):
    class ScanRequest(BaseHTTPRequestHandler):
        timeout = 5

        def log_message(self, *_):
            pass

        def respond(self, status: int, verdict: str = "error") -> None:
            self.send_response(status)
            self.send_header("Content-Length", "0")
            self.send_header("X-Plan-Scan-Verdict", verdict)
            self.send_header("Cache-Control", "no-store")
            self.end_headers()

        def do_POST(self):
            if self.path != "/scan":
                self.respond(404)
                return
            supplied = self.headers.get("Authorization", "").encode()
            if not hmac.compare_digest(supplied, f"Bearer {token}".encode()):
                self.respond(403)
                return
            lengths = self.headers.get_all("Content-Length", [])
            if (
                len(lengths) != 1 or not re.fullmatch(r"[0-9]{1,8}", lengths[0])
                or self.headers.get("Transfer-Encoding") is not None
                or self.headers.get_content_type() != "application/octet-stream"
            ):
                self.respond(400)
                return
            length = int(lengths[0])
            if not 0 < length <= MAX_BYTES:
                self.respond(413)
                return
            if not SCAN_SLOT.acquire(blocking=False):
                self.respond(503)
                return
            try:
                with tempfile.TemporaryDirectory(prefix="plan-scan-", dir="/dev/shm") as directory:
                    path = Path(directory) / "document"
                    deadline = time.monotonic() + 6
                    with path.open("wb") as target:
                        while length:
                            if time.monotonic() > deadline:
                                self.respond(408, "timeout")
                                return
                            chunk = self.rfile.read1(min(length, 64 * 1024))
                            if not chunk:
                                self.respond(400)
                                return
                            target.write(chunk)
                            length -= len(chunk)
                    path.chmod(0o644)
                    verdict = scan(path, database, image)
                self.respond(200, verdict)
            except TimeoutError:
                self.respond(408, "timeout")
            except OSError:
                self.respond(503)
            finally:
                SCAN_SLOT.release()

    return ScanRequest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=55182)
    parser.add_argument("--database", type=Path, required=True)
    parser.add_argument("--image", required=True, help="Local ClamAV image pinned by SHA-256.")
    args = parser.parse_args()
    token = os.environ.get("PLAN_SCAN_WORKER_TOKEN", "")
    database = args.database.resolve(strict=True)
    if not re.fullmatch(r"(?:[\w./-]+@)?sha256:[a-f0-9]{64}", args.image):
        parser.error("Use a ClamAV image pinned by SHA-256.")
    if len(token) < 32 or not database.is_dir():
        parser.error("PLAN_SCAN_WORKER_TOKEN and a local ClamAV database are required.")
    with ScanServer(("127.0.0.1", args.port), handler(token, database, args.image)) as server:
        server.serve_forever()


if __name__ == "__main__":
    main()
