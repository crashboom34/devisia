"""Offline process fixture for the Windows scanner supervisor tests."""

import argparse
from datetime import datetime, timezone
from pathlib import Path
import subprocess
import sys
import time

sys.dont_write_bytecode = True


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("executable", type=Path)
    parser.add_argument("config", type=Path)
    parser.add_argument("--endpoint")
    parser.add_argument("--log", type=Path)
    parser.add_argument("--ready", type=Path)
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
    if not (args.log and args.ready and args.stop):
        parser.error("The broker fixture requires readiness, stop and log paths")
    runtime = args.ready.parent
    crash_once = runtime / "worker.crash-once"
    if crash_once.exists():
        crash_once.unlink()
        return 2
    args.ready.write_text("ready", encoding="ascii")
    with args.log.open("a", encoding="ascii", buffering=1) as log:
        print(datetime.now(timezone.utc).isoformat(timespec="seconds"), "worker_started", file=log)
        if args.once:
            print("idle")
            return 0
        while not args.stop.exists():
            crash_running = runtime / "worker.crash-running"
            if crash_running.exists():
                crash_running.unlink()
                return 2
            time.sleep(0.1)
        print(datetime.now(timezone.utc).isoformat(timespec="seconds"), "worker_stopped", file=log)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
