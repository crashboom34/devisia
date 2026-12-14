"""Local, network-free regression tests for the portable Windows worker."""

from datetime import datetime, timezone
import importlib.util
import io
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch


MODULE_PATH = Path(__file__).with_name("worker-portable.py")
SPEC = importlib.util.spec_from_file_location("worker_portable", MODULE_PATH)
worker = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(worker)


class Client:
    def __init__(self, job=None, payload=b"document"):
        self.job = job
        self.payload = payload
        self.commands = []

    def command(self, value):
        self.commands.append(value)
        return {"job": self.job}

    def download(self, _url, _size, target):
        import hashlib
        with target.open("xb") as stream:
            stream.write(self.payload)
        return hashlib.sha256(self.payload).hexdigest()


class PortableWorkerTests(unittest.TestCase):
    def test_atomic_state_retries_a_transient_windows_reader_race(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "worker-state.json"
            replace = worker.os.replace
            attempts = []

            def transient(source, destination):
                attempts.append(True)
                if len(attempts) == 1:
                    raise PermissionError("reader race")
                replace(source, destination)

            with patch.object(worker.os, "replace", side_effect=transient), \
                 patch.object(worker.time, "sleep"):
                worker.write_worker_state(path, "ready", "idle")
            self.assertEqual(len(attempts), 2)
            self.assertEqual(worker.read_worker_state(path)["status"], "idle")

    def test_empty_claim_is_a_heartbeat_after_signature_check(self):
        client = Client()
        signature = ("ClamAV", 1, datetime.now(timezone.utc).isoformat())
        self.assertEqual(worker.process_once("clamdscan", "clamd.conf", signature, client), "idle")
        self.assertEqual(client.commands, [{"action": "claim"}])

    def test_unavailable_signatures_never_claim(self):
        client = Client()
        with patch.object(worker, "current_signature", side_effect=ValueError("stale")):
            self.assertEqual(worker.queue_status("clamdscan", "clamd.conf", client), "scanner_unavailable")
        self.assertEqual(client.commands, [])

    def test_clean_receipt_uses_local_digest_and_rechecks_signatures(self):
        job = {
            "jobId": "00000000-0000-4000-8000-000000000001",
            "leaseToken": "00000000-0000-4000-8000-000000000002",
            "fileSizeBytes": 8,
            "downloadUrl": "https://isolated.invalid/document",
        }
        client = Client(job, b"document")
        signature = ("ClamAV", 1, datetime.now(timezone.utc).isoformat())
        completed = subprocess.CompletedProcess([], 0, stdout=b"stream: OK\n", stderr=b"")
        with patch.object(worker, "invoke", return_value=completed), \
             patch.object(worker, "current_signature", return_value=signature), \
             patch.object(worker, "finish_job", return_value={"status": "clean"}) as finish:
            self.assertEqual(worker.process_once("clamdscan", "clamd.conf", signature, client), "clean")
        receipt = finish.call_args.args[1]
        self.assertEqual(receipt["verdict"], "clean")
        self.assertEqual(len(receipt["sha256"]), 64)

    def test_unhealthy_first_poll_is_degraded_and_never_ready(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            args = type("Args", (), {
                "log": root / "worker.log",
                "state": root / "worker-state.json",
                "stop": root / "stop",
                "once": True,
                "executable": Path("clamdscan"),
                "config": Path("clamd.conf"),
            })()
            def unavailable(*_unused):
                initial = worker.read_worker_state(args.state)
                self.assertEqual(initial["state"], "starting")
                self.assertEqual(initial["status"], "not_polled")
                return "broker_unavailable"

            with patch.object(worker, "queue_status", side_effect=unavailable):
                self.assertEqual(worker.consume(args, Client()), 2)
            state = worker.read_worker_state(args.state)
            self.assertEqual(state["state"], "degraded")
            self.assertEqual(state["status"], "broker_unavailable")
            self.assertEqual(
                set(state), {"schema", "state", "status", "observedAt"}
            )

    def test_degraded_poll_recovers_without_restarting_worker(self):
        for degraded_status in (
            "broker_unavailable", "broker_rate_limited", "scanner_unavailable"
        ):
            with self.subTest(status=degraded_status), tempfile.TemporaryDirectory() as folder:
                root = Path(folder)
                args = type("Args", (), {
                    "log": root / "worker.log",
                    "state": root / "worker-state.json",
                    "stop": root / "stop",
                    "once": False,
                    "executable": Path("clamdscan"),
                    "config": Path("clamd.conf"),
                })()
                states = []
                polls = []

                def poll(*_unused):
                    polls.append(True)
                    if len(polls) > 1:
                        args.stop.write_text("stop", encoding="ascii")
                        return "idle"
                    return degraded_status

                def capture(path, state, status):
                    states.append((state, status))
                    return original_write(path, state, status)

                original_write = worker.write_worker_state
                with patch.object(worker, "queue_status", side_effect=poll), \
                     patch.object(worker, "write_worker_state", side_effect=capture), \
                     patch.object(worker, "MIN_POLL_DELAY", 0), \
                     patch.object(worker, "MAX_POLL_DELAY", 0):
                    self.assertEqual(worker.consume(args, Client()), 0)
                self.assertIn(("degraded", degraded_status), states)
                self.assertIn(("ready", "idle"), states)
                log = args.log.read_text(encoding="ascii")
                self.assertIn(degraded_status, log)
                self.assertIn("idle", log)

    def test_stop_file_exits_without_polling(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            stop = root / "stop"
            stop.write_text("stop", encoding="ascii")
            args = type("Args", (), {
                "log": root / "worker.log",
                "state": root / "worker-state.json",
                "stop": stop,
                "once": False,
                "executable": Path("clamdscan"),
                "config": Path("clamd.conf"),
            })()
            client = Client()
            self.assertEqual(worker.consume(args, client), 0)
            self.assertEqual(client.commands, [])
            self.assertIn("worker_stopped", args.log.read_text(encoding="ascii"))
            self.assertEqual(worker.read_worker_state(args.state)["state"], "stopped")


if __name__ == "__main__":
    unittest.main()
