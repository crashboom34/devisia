"""Measure ClamAV on the bundled synthetic Plans corpus in an isolated Linux VM."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import hashlib
import json
import math
import os
from pathlib import Path
import random
import re
import socket
import statistics
import struct
import subprocess
import tempfile
import threading
import time

from clamd_scanner import clamd_health, scan_document
from scan_worker import MAX_BYTES, scan as legacy_scan

FIXTURES = (
    "plan-vectoriel-detaille.pdf", "plan-scanne.pdf", "maison-irreguliere-tce.pdf",
    "deux-niveaux.pdf", "atelier-scan.jpg", "atelier-scan.png",
)
MIB = 1024 * 1024
BASELINE = (
    "podman", "run", "--rm", "--pull=never", "--network=none", "--read-only",
    "--cap-drop=ALL", "--security-opt=no-new-privileges", "--pids-limit=32",
    "--memory=1280m", "--memory-swap=1280m", "--cpus=1",
)


def scanned_page_pdf(path, width, height, seed=20261207):
    pixels = random.Random(seed).randbytes(width * height)
    point_width, point_height = 600, 800
    contents = f"q {point_width} 0 0 {point_height} 0 0 cm /Im0 Do Q\n".encode()
    objects = (
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {point_width} {point_height}] "
        "/Resources << /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>".encode(),
        f"<< /Length {len(contents)} >>\nstream\n".encode() + contents + b"endstream",
        f"<< /Type /XObject /Subtype /Image /Width {width} /Height {height} "
        f"/ColorSpace /DeviceGray /BitsPerComponent 8 /Length {len(pixels)} >>\n"
        "stream\n".encode() + pixels + b"\nendstream",
    )
    with path.open("wb") as pdf:
        pdf.write(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
        offsets = [0]
        for number, content in enumerate(objects, 1):
            offsets.append(pdf.tell())
            pdf.write(f"{number} 0 obj\n".encode() + content + b"\nendobj\n")
        xref = pdf.tell()
        pdf.write(f"xref\n0 {len(offsets)}\n0000000000 65535 f \n".encode())
        for offset in offsets[1:]:
            pdf.write(f"{offset:010d} 00000 n \n".encode())
        pdf.write(f"trailer\n<< /Size {len(offsets)} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode())


def process_cgroup(pid):
    membership = Path(f"/proc/{pid}/cgroup").read_text().splitlines()
    path = next(row[3:] for row in membership if row.startswith("0::"))
    return Path("/sys/fs/cgroup") / path.lstrip("/")


def daemon_pid(socket_path):
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as connection:
        connection.settimeout(2)
        connection.connect(os.fspath(socket_path))
        peer = connection.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, struct.calcsize("3i"))
    return struct.unpack("3i", peer)[0]


def process_resources(pid):
    group = process_cgroup(pid)
    cpu = dict(line.split() for line in (group / "cpu.stat").read_text().splitlines())
    memory = dict(line.split() for line in (group / "memory.events").read_text().splitlines())
    return {
        "memory_peak_bytes": int((group / "memory.peak").read_text()),
        "cpu_seconds": int(cpu["usage_usec"]) / 1e6,
        "cpu_throttled_seconds": int(cpu["throttled_usec"]) / 1e6,
        "oom_kill": int(memory["oom_kill"]),
    }


def observe_legacy(stop, metrics, baseline):
    while not stop.is_set():
        for path in Path("/proc").iterdir():
            if not path.name.isdigit() or path.name in baseline:
                continue
            try:
                if (path / "comm").read_text().strip() != "clamscan":
                    continue
                for key, value in process_resources(path.name).items():
                    metrics[key] = max(metrics.get(key, 0), value)
            except (OSError, ValueError, StopIteration):
                continue
        stop.wait(0.1)


def legacy(args, path):
    baseline = {path.name for path in Path("/proc").iterdir()}
    stop = threading.Event()
    metrics = {}
    monitor = threading.Thread(target=observe_legacy, args=(stop, metrics, baseline), daemon=True)
    monitor.start()
    started = time.monotonic()
    try:
        verdict = legacy_scan(path, args.database, args.image)
    finally:
        stop.set()
        monitor.join()
    return {"verdict": verdict, "seconds": time.monotonic() - started, "sampled_resources": metrics}


def warm(args, path, digest, arrived=None):
    started = time.monotonic()
    verdict = scan_document(path, args.socket, expected_sha256=digest)
    ended = time.monotonic()
    return {
        "verdict": verdict, "seconds": ended - started,
        "pre_submit_wait_seconds": started - arrived if arrived else 0,
        "total_seconds": ended - (arrived or started),
    }


def summarise(records):
    seconds = sorted(record["seconds"] for record in records)
    verdicts = [record["verdict"] for record in records]
    return {
        "samples": len(seconds), "median_seconds": statistics.median(seconds),
        "p95_nearest_rank_seconds": seconds[math.ceil(0.95 * len(seconds)) - 1],
        "clean": verdicts.count("clean"), "timeouts": verdicts.count("timeout"),
    }


def sha256(path):
    with path.open("rb") as document:
        return hashlib.file_digest(document, "sha256").hexdigest()


def qualify(args, work):
    paths = [args.corpus / filename for filename in FIXTURES]
    for label, width, height in (("3mib", 2048, 1536), ("10mib", 4096, 2560), ("near-20mib", 4096, 5116)):
        path = work / f"raster-{label}.pdf"
        scanned_page_pdf(path, width, height)
        paths.append(path)
    if any(not 0 < path.stat().st_size <= MAX_BYTES for path in paths):
        raise RuntimeError("Corpus file is empty or over the implementation limit")
    digests = {path: sha256(path) for path in paths}
    report = {
        "utc": datetime.now(timezone.utc).isoformat(), "image": args.image,
        "inputs": {path.name: {"bytes": path.stat().st_size, "sha256": digests[path]} for path in paths},
    }
    if args.mode == "legacy":
        identity = "--userns=keep-id" if os.geteuid() else "--user=65532:65532"
        launch = []
        for _ in range(3):
            started = time.monotonic()
            try:
                result = subprocess.run([*BASELINE, identity, "--entrypoint=/bin/true", args.image], timeout=30)
                status = "ok" if result.returncode == 0 else f"exit_{result.returncode}"
            except subprocess.TimeoutExpired:
                status = "timeout"
            launch.append({"seconds": time.monotonic() - started, "status": status})
        report["podman_true"] = launch
        args.output.write_text(json.dumps(report, indent=2) + "\n")
        minimal = work / "minimal.txt"
        minimal.write_text("Harmless synthetic timing baseline.\n")
        report["legacy_minimal"] = legacy(args, minimal)
        report["legacy"] = {}
        for path in paths:
            report["legacy"][path.name] = legacy(args, path)
            args.output.write_text(json.dumps(report, indent=2) + "\n")
        report["summary"] = summarise(list(report["legacy"].values()))
        return report

    version = clamd_health(args.socket)
    if version is None:
        raise RuntimeError("No fresh ClamAV database available on local socket")
    pid = daemon_pid(args.socket)
    report["signatures"] = {"engine": version.engine, "daily": version.daily_version, "built_at": version.built_at.isoformat()}
    report["resources_before"] = process_resources(pid)
    small = []
    for seed in range(20):
        path = work / f"small-{seed}.pdf"
        scanned_page_pdf(path, 64, 32, seed=seed)
        small.append(dict(warm(args, path, sha256(path)), fixture=path.name, bytes=path.stat().st_size))
    report["small_pdf"] = {"runs": small, "summary": summarise(small)}
    args.output.write_text(json.dumps(report, indent=2) + "\n")
    report["warm"] = {path.name: warm(args, path, digests[path]) for path in paths}
    args.output.write_text(json.dumps(report, indent=2) + "\n")
    batch = [paths[0], paths[1], paths[2], paths[-3], paths[-2], paths[-1]]
    with ThreadPoolExecutor(max_workers=3) as executor:
        started = time.monotonic()
        futures = [executor.submit(warm, args, path, digests[path], started) for path in batch]
        records = [future.result() for future in futures]
        wall = time.monotonic() - started
    report["concurrent"] = {
        "wall_seconds": wall, "files_per_second": len(batch) / wall,
        "runs": [dict(record, fixture=path.name) for record, path in zip(records, batch)],
        "summary": summarise(records),
    }
    report["resources_after"] = process_resources(pid)
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("legacy", "warm"))
    parser.add_argument("--corpus", type=Path, required=True)
    parser.add_argument("--socket", type=Path)
    parser.add_argument("--database", type=Path)
    parser.add_argument("--image", required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if not re.fullmatch(r"(?:[a-zA-Z0-9._:/-]+@)?sha256:[a-f0-9]{64}", args.image):
        parser.error("The local ClamAV image must be pinned by SHA-256")
    if (args.mode == "legacy" and args.database is None) or (args.mode == "warm" and args.socket is None):
        parser.error("Provide --database for legacy or --socket for warm")
    args.corpus = args.corpus.resolve(strict=True)
    if args.database is not None:
        args.database = args.database.resolve(strict=True)
    with tempfile.TemporaryDirectory(prefix="devizia-av-bench-") as temp:
        report = qualify(args, Path(temp))
    args.output.write_text(json.dumps(report, indent=2) + "\n")


if __name__ == "__main__":
    main()
