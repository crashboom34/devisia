import hashlib
import http.client
import io
import os
import sys
import tempfile
import threading
import unittest
import urllib.error
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts" / "plans"))
from scan_queue_worker import (
    QueueClient, process_one, recent_worker_errors, record_worker_error,
    run_queue, temporary_scan_storage, worker_running,
)

ORIGIN = "http://127.0.0.1:54321"
ENDPOINT = ORIGIN + "/functions/v1/process-plan-scan-job"
CONTENT = b"synthetic plan bytes"
OBJECT = ORIGIN + "/storage/v1/object/sign/project-plans/org/project/version?token=fixture"
JOB_ID = "00000000-0000-4000-8000-000000000001"
LEASE = "00000000-0000-4000-8000-000000000002"


class ScanQueueWorkerTest(unittest.TestCase):
    def setUp(self):
        self.worker = QueueClient(ENDPOINT, "t" * 43)
        self.job = {
            "jobId": JOB_ID, "leaseToken": LEASE, "fileSizeBytes": len(CONTENT),
            "downloadUrl": OBJECT,
        }

    def test_requires_exact_isolated_broker_and_dedicated_token(self):
        for endpoint in (
            "https://fwuwzoxanrmsobwfnbxe.supabase.co/functions/v1/process-plan-scan-job",
            ENDPOINT + "?project=other",
            ENDPOINT.replace("127.0.0.1", "localhost"),
        ):
            with self.assertRaises(ValueError):
                QueueClient(endpoint, "t" * 43)
        with self.assertRaises(ValueError):
            QueueClient(ENDPOINT, "short")

    def test_production_broker_needs_the_exact_release_confirmation(self):
        production = "https://fwuwzoxanrmsobwfnbxe.supabase.co/functions/v1/process-plan-scan-job"
        for value in ("", "true", "vibvekzkhadsiabfvhkp"):
            with patch.dict(os.environ, {"PLAN_MEASUREMENTS_PRODUCTION_RELEASE": value}):
                with self.assertRaises(ValueError):
                    QueueClient(production, "t" * 43)
        with patch.dict(os.environ, {"PLAN_MEASUREMENTS_PRODUCTION_RELEASE": "fwuwzoxanrmsobwfnbxe"}):
            QueueClient(production, "t" * 43)

    def test_download_rejects_cross_origin_and_other_bucket_before_network(self):
        with patch.object(self.worker.opener, "open") as network:
            for url in (
                OBJECT.replace("127.0.0.1", "other.invalid"),
                OBJECT.replace("project-plans", "other-bucket"),
                OBJECT.replace("org/project", "org/%2e%2e"),
            ):
                with self.assertRaises(ValueError):
                    self.worker.download(url, len(CONTENT), Path("never-opened"))
            network.assert_not_called()

    def test_signed_download_sends_no_broker_credential_and_refuses_redirects(self):
        requests = []

        class Fixture(BaseHTTPRequestHandler):
            def do_GET(self):
                requests.append(self.headers.get("Authorization"))
                if self.path.endswith("token=redirect"):
                    self.send_response(302)
                    self.send_header("Location", "/another-object")
                    self.end_headers()
                    return
                self.send_response(200)
                self.send_header("Content-Length", str(len(CONTENT)))
                self.end_headers()
                self.wfile.write(CONTENT)

            def log_message(self, *_):
                pass

        with ThreadingHTTPServer(("127.0.0.1", 0), Fixture) as storage:
            thread = threading.Thread(target=storage.serve_forever)
            thread.start()
            try:
                origin = f"http://127.0.0.1:{storage.server_port}"
                client = QueueClient(ENDPOINT.replace(ORIGIN, origin), "t" * 43)
                fixture = OBJECT.replace(ORIGIN, origin)
                with tempfile.TemporaryDirectory() as tmp:
                    path = Path(tmp) / "download"
                    digest = client.download(fixture, len(CONTENT), path)
                    self.assertEqual(path.read_bytes(), CONTENT)
                    self.assertEqual(digest, hashlib.sha256(CONTENT).hexdigest())
                    with self.assertRaises(urllib.error.HTTPError) as redirect:
                        client.download(fixture.replace("token=fixture", "token=redirect"), len(CONTENT), Path(tmp) / "second")
                    redirect.exception.close()
                self.assertEqual(requests, [None, None])
            finally:
                storage.shutdown()
                thread.join()

    @patch("scan_queue_worker.clamd_health", return_value=None)
    def test_does_not_claim_when_the_signature_health_check_fails(self, _health):
        self.worker.command = Mock()
        self.assertEqual(process_one(self.worker, Path("clamd.sock")), "scanner_unavailable")
        self.worker.command.assert_not_called()

    @patch("scan_queue_worker.clamd_health", return_value=object())
    @patch("scan_queue_worker.scan_document")
    def test_success_uses_the_same_bytes_and_deletes_them_before_reporting(self, scan, _health):
        sha = hashlib.sha256(CONTENT).hexdigest()
        scanned_path = []

        def download(url, size, path):
            self.assertEqual((url, size), (OBJECT, len(CONTENT)))
            path.write_bytes(CONTENT)
            return sha

        def antivirus(path, socket, *, expected_sha256):
            scanned_path.append(path)
            self.assertEqual(path.read_bytes(), CONTENT)
            self.assertEqual(expected_sha256, sha)
            self.assertEqual(socket, Path("clamd.sock"))
            return "clean"

        def broker(command):
            if command == {"action": "claim"}:
                return {"job": self.job}
            self.assertEqual(command, {
                "action": "finish", "jobId": JOB_ID, "leaseToken": LEASE,
                "verdict": "clean", "sha256": sha,
            })
            self.assertFalse(scanned_path[0].exists())
            return {"status": "clean"}

        self.worker.download = download
        self.worker.command = broker
        scan.side_effect = antivirus
        self.assertEqual(process_one(self.worker, Path("clamd.sock")), "clean")

    @patch("scan_queue_worker.clamd_health", return_value=object())
    @patch("scan_queue_worker.scan_document", return_value="timeout")
    def test_timeout_remains_retry_without_digest(self, _scan, _health):
        self.worker.command = Mock(side_effect=[{"job": self.job}, {"status": "retry"}])
        self.worker.download = Mock(return_value=hashlib.sha256(CONTENT).hexdigest())
        self.assertEqual(process_one(self.worker, Path("clamd.sock")), "retry")
        self.worker.command.assert_called_with({
            "action": "finish", "jobId": JOB_ID, "leaseToken": LEASE,
            "verdict": "retry", "reason": "SCAN_TIMEOUT",
        })

    @patch("scan_queue_worker.clamd_health", return_value=object())
    @patch("scan_queue_worker.scan_document", return_value="clean")
    def test_ambiguous_finish_replays_identical_receipt_without_rescanning(self, scan, _health):
        digest = hashlib.sha256(CONTENT).hexdigest()
        failures = [
            urllib.error.HTTPError(ENDPOINT, code, "unavailable", None, io.BytesIO())
            for code in (502, 503, 504, 546)
        ] + [
            urllib.error.URLError(TimeoutError()),
            ConnectionResetError(),
            http.client.IncompleteRead(b""),
        ]
        for failure in failures:
            with self.subTest(failure=failure):
                scan.reset_mock()
                self.worker.command = Mock(side_effect=[{"job": self.job}, failure, {"status": "clean"}])
                self.worker.download = Mock(return_value=digest)
                self.assertEqual(process_one(self.worker, Path("clamd.sock")), "clean")
                scan.assert_called_once()
                self.worker.download.assert_called_once()
                claim, finish, repeated = (call.args[0] for call in self.worker.command.call_args_list)
                self.assertEqual(claim, {"action": "claim"})
                self.assertEqual(finish, {
                    "action": "finish", "jobId": JOB_ID, "leaseToken": LEASE,
                    "verdict": "clean", "sha256": digest,
                })
                self.assertIs(repeated, finish)

    @patch("scan_queue_worker.clamd_health", return_value=object())
    @patch("scan_queue_worker.scan_document", return_value="clean")
    def test_finish_refusal_or_repeated_network_failure_is_not_replayed(self, _scan, _health):
        self.worker.download = Mock(return_value=hashlib.sha256(CONTENT).hexdigest())
        for code in (401, 403, 409):
            with self.subTest(code=code):
                error = urllib.error.HTTPError(ENDPOINT, code, "refused", None, io.BytesIO())
                self.worker.command = Mock(side_effect=[{"job": self.job}, error])
                with self.assertRaises(urllib.error.HTTPError) as refusal:
                    process_one(self.worker, Path("clamd.sock"))
                refusal.exception.close()
                self.assertEqual(self.worker.command.call_count, 2)
        self.worker.command = Mock(side_effect=[{"job": self.job}, TimeoutError(), TimeoutError()])
        with self.assertRaises(TimeoutError):
            process_one(self.worker, Path("clamd.sock"))
        self.assertEqual(self.worker.command.call_count, 3)

    @patch("scan_queue_worker.clamd_health", return_value=object())
    def test_ambiguous_claim_is_never_replayed(self, _health):
        self.worker.command = Mock(side_effect=TimeoutError())
        with self.assertRaises(TimeoutError):
            process_one(self.worker, Path("clamd.sock"))
        self.worker.command.assert_called_once_with({"action": "claim"})

    @patch("builtins.print")
    @patch("scan_queue_worker.time.sleep")
    @patch("scan_queue_worker.process_one")
    def test_idle_polling_reaches_the_cap_and_a_terminal_job_resets_it(self, process, sleep, output):
        process.side_effect = [
            "idle", "idle", "idle", "idle", "idle", "clean", "idle",
            urllib.error.HTTPError(ENDPOINT, 401, "unauthorized", None, io.BytesIO()),
        ]
        root = Path("worker")
        with patch("scan_queue_worker.record_worker_error") as record:
            self.assertEqual(run_queue(self.worker, Path("clamd.sock"), root, once=False), 2)
            record.assert_called_once_with(root, "broker_refused")
        self.assertEqual([call.args[0] for call in sleep.call_args_list], [20, 40, 80, 120, 120, 2, 20])
        self.assertEqual([call.args[0] for call in output.call_args_list], ["clean", "broker_refused"])

    @patch("builtins.print")
    @patch("scan_queue_worker.time.sleep")
    @patch("scan_queue_worker.process_one")
    def test_once_returns_rate_limit_as_an_error_without_waiting(self, process, sleep, output):
        process.side_effect = urllib.error.HTTPError(ENDPOINT, 429, "rate limited", None, io.BytesIO())
        root = Path("worker")
        with patch("scan_queue_worker.record_worker_error") as record:
            self.assertEqual(run_queue(self.worker, Path("clamd.sock"), root, once=True), 2)
            record.assert_called_once_with(root, "broker_rate_limited")
        output.assert_called_once_with("broker_rate_limited", flush=True)
        sleep.assert_not_called()

    @unittest.skipUnless(sys.platform.startswith("linux"), "requires Linux file locks")
    def test_worker_reclaims_its_crash_leftovers_and_refuses_a_second_instance(self):
        with tempfile.TemporaryDirectory() as temporary:
            memory = Path(temporary)
            root = memory / f"devizia-scan-worker-{os.geteuid()}"
            root.mkdir(mode=0o700)
            crash_directory = root / "devizia-scan-fixture"
            crash_directory.mkdir(mode=0o700)
            (crash_directory / "document").write_bytes(CONTENT)
            (root / "unrelated-fixture").write_bytes(CONTENT)
            with patch("scan_queue_worker.Path", return_value=memory):
                self.assertFalse(worker_running())
                with temporary_scan_storage() as active:
                    self.assertEqual(active, root)
                    self.assertTrue(worker_running())
                    record_worker_error(active, "broker_unavailable")
                    self.assertFalse(crash_directory.exists())
                    self.assertTrue((root / "unrelated-fixture").exists())
                    with self.assertRaises(BlockingIOError):
                        with temporary_scan_storage():
                            self.fail("A second worker acquired an active lock")
                self.assertFalse(worker_running())
                self.assertEqual((root / "errors.log").stat().st_mode & 0o777, 0o600)
                self.assertEqual(len(recent_worker_errors()), 1)
                self.assertTrue(recent_worker_errors()[0].endswith(" broker_unavailable\n"))


if __name__ == "__main__":
    unittest.main()
