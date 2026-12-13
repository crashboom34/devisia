"""Bounded Windows worker for the Devisia document scan queue."""

import argparse
from contextlib import contextmanager
from datetime import datetime, timezone
import hashlib
import hmac
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
from urllib.error import HTTPError

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
MODULES = HERE / "worker-modules"
if not MODULES.is_dir():
    MODULES = HERE.parent
sys.path.insert(0, str(MODULES))

from clamd_scanner import MAX_SIGNATURE_AGE, MAX_CLOCK_SKEW, MONTHS, VERSION
from scan_queue_worker import (
    MAX_BYTES,
    MAX_POLL_DELAY,
    MIN_POLL_DELAY,
    TERMINAL_JOBS,
    UUID,
    QueueClient,
    finish_job,
)


class MemoryDestination(io.BytesIO):
    @contextmanager
    def open(self, mode):
        if mode != "xb" or self.tell() != 0:
            raise ValueError("Unexpected payload destination")
        yield self


def invoke(executable, config, *args, data=b""):
    return subprocess.run(
        [executable, f"--config-file={config}", *args],
        input=data,
        capture_output=True,
        check=False,
        timeout=25,
        creationflags=subprocess.CREATE_NO_WINDOW,
    )


def current_signature(executable, config):
    result = invoke(executable, config, "--version")
    match = VERSION.fullmatch(result.stdout.strip())
    if result.returncode or not match or match[3] not in MONTHS:
        raise ValueError("No ClamAV database loaded")
    built_at = datetime(
        int(match[8]), MONTHS[match[3]], int(match[4]), int(match[5]),
        int(match[6]), int(match[7]), tzinfo=timezone.utc,
    )
    age = datetime.now(timezone.utc) - built_at
    if not -MAX_CLOCK_SKEW <= age <= MAX_SIGNATURE_AGE:
        raise ValueError("ClamAV database outside freshness window")
    return match[1].decode("ascii"), int(match[2]), built_at.isoformat()


def process_once(executable, config, versions, client):
    # claim is also the server-side heartbeat. It only occurs after the local
    # signature check above, including when the queue is empty.
    claimed = client.command({"action": "claim"})["job"]
    if claimed is None:
        return "idle"
    job, lease = claimed["jobId"], claimed["leaseToken"]
    size, url = claimed["fileSizeBytes"], claimed["downloadUrl"]
    if not (
        isinstance(job, str) and UUID.fullmatch(job)
        and isinstance(lease, str) and UUID.fullmatch(lease)
        and type(size) is int and 1 <= size <= MAX_BYTES
        and isinstance(url, str)
    ):
        raise ValueError("Invalid reservation")
    receipt = {"action": "finish", "jobId": job, "leaseToken": lease}
    try:
        with MemoryDestination() as target:
            expected = client.download(url, size, target)
            contents = target.getvalue()
        if not hmac.compare_digest(hashlib.sha256(contents).hexdigest(), expected):
            raise ValueError("Local digest mismatch")
        completed = invoke(executable, config, "--stream", "--no-summary", "-", data=contents)
        if current_signature(executable, config) != versions:
            raise ValueError("Signatures changed during scan")
        reply = completed.stdout.strip()
        if completed.returncode == 0 and reply.endswith(b": OK"):
            receipt.update(verdict="clean", sha256=expected)
        elif (
            completed.returncode == 1
            and re.search(rb": [A-Za-z0-9_.-]+ FOUND$", reply)
            and b"Heuristics.Limits.Exceeded" not in reply
        ):
            receipt.update(verdict="infected", sha256=expected)
        else:
            raise ValueError("ClamAV returned no decision")
    except subprocess.TimeoutExpired:
        receipt.update(verdict="retry", reason="SCAN_TIMEOUT")
    except (OSError, ValueError):
        receipt.update(verdict="retry", reason="SCAN_UNAVAILABLE")
    return finish_job(client, receipt)["status"]


def queue_status(executable, config, client):
    try:
        versions = current_signature(executable, config)
    except (OSError, ValueError, subprocess.TimeoutExpired):
        return "scanner_unavailable"
    try:
        return process_once(executable, config, versions, client)
    except HTTPError as error:
        error.close()
        if error.code == 401:
            return "broker_refused"
        if error.code == 429:
            return "broker_rate_limited"
        return "broker_unavailable"
    except (OSError, ValueError, TypeError, KeyError):
        return "broker_unavailable"


def write_worker_state(path, state, status):
    value = {
        "schema": 1,
        "state": state,
        "status": status,
        "observedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }
    temporary = path.with_name(f"{path.name}.{os.getpid()}.tmp")
    temporary.write_text(
        json.dumps(value, separators=(",", ":")), encoding="ascii"
    )
    try:
        for attempt in range(20):
            try:
                os.replace(temporary, path)
                return
            except PermissionError:
                if attempt == 19:
                    raise
                time.sleep(0.01)
    finally:
        try:
            temporary.unlink(missing_ok=True)
        except OSError:
            pass


def read_worker_state(path):
    return json.loads(path.read_text(encoding="ascii"))


def consume(args, client):
    delay = MIN_POLL_DELAY
    previous = None
    with args.log.open("a", encoding="ascii", buffering=1) as log:
        def record(status):
            now = datetime.now(timezone.utc).isoformat(timespec="seconds")
            print(now, status, file=log, flush=True)

        write_worker_state(args.state, "starting", "not_polled")
        record("worker_started")
        while not args.stop.exists():
            status = queue_status(args.executable, args.config, client)
            allowed = TERMINAL_JOBS | {
                "idle", "scanner_unavailable", "broker_refused",
                "broker_rate_limited", "broker_unavailable", "retry", "failed",
            }
            if status not in allowed:
                status = "broker_unavailable"
            healthy = status == "idle" or status in TERMINAL_JOBS
            write_worker_state(
                args.state, "ready" if healthy else "degraded", status
            )
            if status in TERMINAL_JOBS or status != previous:
                record(status)
            if args.once or status == "broker_refused":
                if args.once:
                    print(status)
                return 0 if status in TERMINAL_JOBS or status == "idle" else 2
            previous = status
            if status in TERMINAL_JOBS:
                delay, wait = MIN_POLL_DELAY, 2
            else:
                wait = delay
                delay = min(delay * 2, MAX_POLL_DELAY)
            deadline = time.monotonic() + wait
            while time.monotonic() < deadline and not args.stop.exists():
                time.sleep(min(1, max(0, deadline - time.monotonic())))
        write_worker_state(args.state, "stopped", "stop_requested")
        record("worker_stopped")
        return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("executable", type=Path)
    parser.add_argument("config", type=Path)
    parser.add_argument("--endpoint")
    parser.add_argument("--log", type=Path)
    parser.add_argument("--state", type=Path)
    parser.add_argument("--stop", type=Path)
    parser.add_argument("--once", action="store_true")
    args = parser.parse_args()
    try:
        if not args.endpoint:
            print(*current_signature(args.executable, args.config))
            return 0
        if not (args.state and args.stop and args.log):
            parser.error("The broker worker requires readiness, stop and log paths")
        client = QueueClient(args.endpoint, sys.stdin.readline().rstrip("\r\n"))
        return consume(args, client)
    except (OSError, ValueError, subprocess.TimeoutExpired):
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
