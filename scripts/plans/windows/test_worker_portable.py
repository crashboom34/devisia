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

    def test_stop_file_exits_without_polling(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            stop = root / "stop"
            stop.write_text("stop", encoding="ascii")
            args = type("Args", (), {
                "log": root / "worker.log",
                "ready": root / "ready",
                "stop": stop,
                "once": False,
                "executable": Path("clamdscan"),
                "config": Path("clamd.conf"),
            })()
            client = Client()
            self.assertEqual(worker.consume(args, client), 0)
            self.assertEqual(client.commands, [])
            self.assertIn("worker_stopped", args.log.read_text(encoding="ascii"))


if __name__ == "__main__":
    unittest.main()
