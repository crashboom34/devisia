"""Foreground, outbound-only Plans scanner for an isolated private Beta."""

import argparse
import getpass
import hashlib
import http.client
import json
import os
import re
import signal
import ssl
import stat
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import warnings
from collections import deque
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path

from clamd_scanner import clamd_health, scan_document
from scan_worker import MAX_BYTES

FUNCTION = "/functions/v1/process-plan-scan-job"
STORAGE = "/storage/v1/object/sign/project-plans/"
PRODUCTION = "fwuwzoxanrmsobwfnbxe.supabase.co"
CREDENTIAL = re.compile(r"[A-Za-z0-9_-]{43,128}")
UUID = re.compile(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}", re.I)
OBJECT = re.compile(r"[a-zA-Z0-9_-]+(?:/[a-zA-Z0-9_-]+)*(?:\.[a-zA-Z0-9]+)?")
TERMINAL_JOBS = {"clean", "infected", "rejected"}
MIN_POLL_DELAY = 20
MAX_POLL_DELAY = 120
ERROR_LOG_SIZE = 16384
RETRYABLE_FINISH_CODES = {502, 503, 504, 546}
INTERRUPTED_RESPONSE = (ConnectionError, TimeoutError, http.client.IncompleteRead, ssl.SSLEOFError)


def broker_endpoint(endpoint: str) -> urllib.parse.SplitResult:
    url = urllib.parse.urlsplit(endpoint)
    target = url.hostname or ""
    hosted = (
        url.scheme == "https"
        and url.netloc == target
        and re.fullmatch(r"[a-z0-9]+\.supabase\.co", target)
        and (
            target != PRODUCTION
            # Production needs an explicit release decision with its exact reference.
            or os.environ.get("PLAN_MEASUREMENTS_PRODUCTION_RELEASE") == PRODUCTION.split(".")[0]
        )
    )
    laboratory = url.scheme == "http" and target == "127.0.0.1" and url.netloc == f"127.0.0.1:{url.port}"
    if not (hosted or laboratory) or url.path != FUNCTION or url.query or url.fragment:
        raise ValueError("Invalid isolated broker endpoint")
    return url


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class QueueClient:
    def __init__(self, endpoint: str, token: str):
        url = broker_endpoint(endpoint)
        if not CREDENTIAL.fullmatch(token):
            raise ValueError("A dedicated queue credential is required")
        self.endpoint = endpoint
        self.origin = (url.scheme, url.netloc)
        self.token = token
        self.opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())

    def command(self, command: dict) -> dict:
        request = urllib.request.Request(
            self.endpoint,
            data=json.dumps(command).encode(),
            headers={
                "Authorization": f"Bearer {self.token}",
                "Content-Type": "application/json",
                "Accept": "application/json",
                "Accept-Encoding": "identity",
            },
        )
        with self.opener.open(request, timeout=15) as result:
            response = result.read(8193)
        if len(response) > 8192:
            raise ValueError("Unexpected broker response size")
        decoded = json.loads(response)
        if not isinstance(decoded, dict):
            raise ValueError("Unexpected broker response")
        return decoded

    def download(self, source: str, expected_bytes: int, destination: Path) -> str:
        url = urllib.parse.urlsplit(source)
        object_name = url.path.removeprefix(STORAGE)
        query = urllib.parse.parse_qs(url.query, strict_parsing=True, max_num_fields=1)
        if (
            (url.scheme, url.netloc) != self.origin or not url.path.startswith(STORAGE)
            or not OBJECT.fullmatch(object_name) or url.fragment
            or set(query) != {"token"} or len(query["token"][0]) > 4096
        ):
            raise ValueError("Unexpected download location")
        request = urllib.request.Request(source, headers={"Accept-Encoding": "identity"})
        fingerprint = hashlib.sha256()
        deadline = time.monotonic() + 35
        received = 0
        with self.opener.open(request, timeout=10) as response, destination.open("xb") as local:
            declared = response.headers.get("Content-Length")
            encoding = response.headers.get("Content-Encoding", "identity")
            if encoding != "identity" or (declared is not None and declared != str(expected_bytes)):
                raise ValueError("Unexpected file representation")
            while time.monotonic() < deadline:
                data = response.read1(min(65536, expected_bytes - received + 1))
                if not data:
                    if received == expected_bytes:
                        return fingerprint.hexdigest()
                    break
                received += len(data)
                if received > expected_bytes:
                    break
                fingerprint.update(data)
                local.write(data)
        raise ValueError("File size does not match admission")


def finish_job(client: QueueClient, command: dict) -> dict:
    """Replay the same lease receipt once if the broker outcome is ambiguous."""
    try:
        return client.command(command)
    except urllib.error.HTTPError as error:
        if error.code not in RETRYABLE_FINISH_CODES:
            raise
        error.close()
    except urllib.error.URLError as error:
        if not isinstance(error.reason, INTERRUPTED_RESPONSE):
            raise
    except INTERRUPTED_RESPONSE:
        pass
    return client.command(command)


def process_one(client: QueueClient, socket_path: Path, work_root: Path | None = None) -> str:
    if clamd_health(socket_path) is None:
        return "scanner_unavailable"
    result = client.command({"action": "claim"})
    job = result["job"]
    if job is None:
        return "idle"
    job_id = job["jobId"]
    lease = job["leaseToken"]
    expected = job["fileSizeBytes"]
    url = job["downloadUrl"]
    if (not isinstance(job_id, str) or not UUID.fullmatch(job_id)
        or not isinstance(lease, str) or not UUID.fullmatch(lease)
        or type(expected) is not int or not 1 <= expected <= MAX_BYTES or not isinstance(url, str)):
        raise ValueError("Invalid reservation")

    sha256 = None
    with tempfile.TemporaryDirectory(prefix="devizia-scan-", dir=work_root) as workdir:
        path = Path(workdir) / "document"
        try:
            sha256 = client.download(url, expected, path)
            verdict = scan_document(path, socket_path, expected_sha256=sha256)
        except (OSError, ValueError):
            verdict = "error"
    command = {"action": "finish", "jobId": job_id, "leaseToken": lease}
    if verdict in ("clean", "infected") and sha256:
        command.update(verdict=verdict, sha256=sha256)
    else:
        command.update(verdict="retry", reason="SCAN_TIMEOUT" if verdict == "timeout" else "SCAN_UNAVAILABLE")
    receipt = finish_job(client, command)
    status = receipt.get("status")
    if status not in {"clean", "infected", "rejected", "retry", "failed"}:
        raise ValueError("Invalid receipt")
    return status


def private_worker_root(*, create: bool = False) -> Path:
    uid = os.geteuid()
    root = Path("/dev/shm") / f"devizia-scan-worker-{uid}"
    if create:
        root.mkdir(mode=0o700, exist_ok=True)
    root_stat = root.lstat()
    if not stat.S_ISDIR(root_stat.st_mode) or root_stat.st_uid != uid or stat.S_IMODE(root_stat.st_mode) != 0o700:
        raise ValueError("Invalid private temporary directory")
    return root


@contextmanager
def temporary_scan_storage():
    """Keep inputs in Linux shared memory, reclaiming files after a worker crash."""
    import fcntl

    uid = os.geteuid()
    root = private_worker_root(create=True)
    descriptor = os.open(root / "worker.lock", os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
    with os.fdopen(descriptor, "r+b") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        for folder in root.glob("devizia-scan-*"):
            metadata = folder.lstat()
            if not stat.S_ISDIR(metadata.st_mode) or metadata.st_uid != uid or stat.S_IMODE(metadata.st_mode) != 0o700:
                continue
            contents = list(folder.iterdir())
            if len(contents) == 1 and contents[0].name == "document":
                previous = contents[0].lstat()
                if stat.S_ISREG(previous.st_mode) and previous.st_uid == uid:
                    contents[0].unlink()
                    contents = []
            if not contents:
                folder.rmdir()
        yield root


def worker_running() -> bool:
    import fcntl

    try:
        descriptor = os.open(private_worker_root() / "worker.lock", os.O_RDONLY | os.O_NOFOLLOW)
    except FileNotFoundError:
        return False
    with os.fdopen(descriptor, "rb") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return True
    return False


def recent_worker_errors() -> list[str]:
    try:
        descriptor = os.open(private_worker_root() / "errors.log", os.O_RDONLY | os.O_NOFOLLOW)
        with os.fdopen(descriptor, encoding="ascii") as log:
            return list(deque(log, maxlen=20))
    except FileNotFoundError:
        return []


def record_worker_error(work_root: Path, code: str) -> None:
    path = work_root / "errors.log"
    descriptor = os.open(path, os.O_CREAT | os.O_WRONLY | os.O_APPEND | os.O_NOFOLLOW, 0o600)
    with os.fdopen(descriptor, "a", encoding="ascii") as log:
        if os.fstat(log.fileno()).st_size >= ERROR_LOG_SIZE:
            log.truncate(0)
        log.write(f"{datetime.now(timezone.utc).isoformat(timespec='seconds')} {code}\n")


def queue_status(client: QueueClient, socket_path: Path, work_root: Path) -> str:
    try:
        return process_one(client, socket_path, work_root)
    except urllib.error.HTTPError as error:
        error.close()
        if error.code == 401:
            return "broker_refused"
        if error.code == 429:
            return "broker_rate_limited"
        return "broker_unavailable"
    except (OSError, ValueError, TypeError, KeyError, http.client.IncompleteRead):
        return "broker_unavailable"


def run_queue(client: QueueClient, socket_path: Path, work_root: Path, *, once: bool) -> int:
    delay = MIN_POLL_DELAY
    previous = None
    while True:
        status = queue_status(client, socket_path, work_root)
        if status != "idle" or once:
            print(status, flush=True)
        if status not in TERMINAL_JOBS and status != "idle" and status != previous:
            try:
                record_worker_error(work_root, status)
            except OSError:
                print("local_error_log_unavailable", flush=True)
        if status == "broker_refused" or once:
            return 0 if status in TERMINAL_JOBS or status == "idle" else 2
        previous = status
        if status in TERMINAL_JOBS:
            delay = MIN_POLL_DELAY
            time.sleep(2)
        else:
            time.sleep(delay)
            delay = min(delay * 2, MAX_POLL_DELAY)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--socket", type=Path)
    parser.add_argument("--endpoint", default=os.environ.get("PLAN_SCAN_QUEUE_ENDPOINT"))
    parser.add_argument("--prompt-token", action="store_true", help="read the machine credential from a masked terminal")
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--health", action="store_true")
    modes.add_argument("--once", action="store_true")
    modes.add_argument("--status", action="store_true", help="check the current user's local queue worker lock")
    modes.add_argument("--errors", action="store_true", help="show recent error codes for the current user's worker")
    args = parser.parse_args()
    if args.status or args.errors:
        try:
            if args.status:
                print("worker_running" if worker_running() else "worker_stopped")
            elif errors := recent_worker_errors():
                print("".join(errors), end="")
            else:
                print("worker_no_recent_errors")
            return 0
        except (AttributeError, ImportError, OSError, ValueError):
            print("local_temporary_storage_unavailable")
            return 2
    if not args.socket:
        parser.error("Provide the local clamd --socket")
    if args.health:
        return 0 if clamd_health(args.socket) else 2
    if not args.endpoint:
        parser.error("Provide --endpoint or PLAN_SCAN_QUEUE_ENDPOINT")
    try:
        broker_endpoint(args.endpoint)
    except ValueError:
        parser.error("Invalid isolated broker endpoint")
    if hasattr(signal, "SIGHUP"):
        signal.signal(signal.SIGHUP, signal.default_int_handler)
    try:
        with temporary_scan_storage() as work_root:
            if args.prompt_token:
                if not clamd_health(args.socket):
                    print("scanner_unavailable")
                    record_worker_error(work_root, "scanner_unavailable")
                    return 2
                if not sys.stdin.isatty():
                    parser.error("A terminal is required for the masked queue credential prompt")
                try:
                    with warnings.catch_warnings():
                        warnings.simplefilter("error", getpass.GetPassWarning)
                        token = getpass.getpass("Secret machine Devizia : ")
                except EOFError:
                    parser.error("Machine credential entry closed")
                except getpass.GetPassWarning:
                    parser.error("A terminal with masked input is required")
            else:
                token = os.environ.get("PLAN_SCAN_QUEUE_TOKEN", "")
            try:
                client = QueueClient(args.endpoint, token)
            except ValueError:
                parser.error("A dedicated queue credential is required")
            return run_queue(client, args.socket, work_root, once=args.once)
    except KeyboardInterrupt:
        return 0
    except BlockingIOError:
        print("worker_already_running")
        return 2
    except (AttributeError, ImportError, OSError, ValueError):
        print("local_temporary_storage_unavailable")
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
