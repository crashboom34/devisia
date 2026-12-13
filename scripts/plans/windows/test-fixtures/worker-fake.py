"""Offline process fixture for the Windows scanner supervisor tests."""

import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import subprocess
import sys
import time

sys.dont_write_bytecode = True


def write_state(path: Path, state: str, status: str) -> None:
    temporary = path.with_name(path.name + f".{os.getpid()}.tmp")
    temporary.write_text(json.dumps({
        "schema": 1,
        "state": state,
        "status": status,
        "observedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }, separators=(",", ":")), encoding="ascii")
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


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("executable", type=Path)
    parser.add_argument("config", type=Path)
    parser.add_argument("--endpoint")
    parser.add_argument("--log", type=Path)
    parser.add_argument("--state", type=Path)
    parser.add_argument("--stop", type=Path)
    parser.add_argument("--once", action="store_true")
    args = parser.parse_args()
    if not args.endpoint:
        result = subprocess.run(
            [args.executable, f"--config-file={args.config}", "--version"],
            capture_output=True,
            check=False,
            timeout=5,
        )
        if result.returncode == 0:
            sys.stdout.buffer.write(result.stdout)
        return result.returncode
    if not (args.log and args.state and args.stop):
        parser.error("The broker fixture requires readiness, stop and log paths")
    runtime = args.state.parent
    crash_once = runtime / "worker.crash-once"
    if crash_once.exists():
        crash_once.unlink()
        return 2
    write_state(args.state, "ready", "idle")
    with args.log.open("a", encoding="ascii", buffering=1) as log:
        print(datetime.now(timezone.utc).isoformat(timespec="seconds"), "worker_started", file=log)
        if args.once:
            print("idle")
            return 0
        while not args.stop.exists():
            poll_status = runtime / "worker.poll-status"
            status = (
                poll_status.read_text(encoding="ascii").strip()
                if poll_status.exists() else "idle"
            )
            if not (runtime / "worker.freeze-state").exists():
                write_state(
                    args.state,
                    "ready" if status == "idle" else "degraded",
                    status,
                )
            crash_running = runtime / "worker.crash-running"
            if crash_running.exists():
                crash_running.unlink()
                return 2
            time.sleep(0.1)
        print(datetime.now(timezone.utc).isoformat(timespec="seconds"), "worker_stopped", file=log)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
