import base64
import hashlib
import json
import os
import stat
import tempfile
import types
import unittest
from pathlib import Path
from unittest import mock

from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.serialization import (
    BestAvailableEncryption,
    Encoding,
    PrivateFormat,
    PublicFormat,
)

from scripts.backup.recovery_envelope import (
    RecoveryEnvelopeError,
    _load_dpapi_key,
    create_recovery_identity,
    decrypt_backup_archives,
    recovery_recipient_fingerprint,
    wrap_backup_key,
)


PROJECT = "example-project-ref"
PASSPHRASE = b"correct horse battery staple"


def write_backup(directory: Path, key: bytes) -> dict[str, bytes]:
    plaintext = {
        "database.dump": b"PGDMP\x01synthetic database archive",
        "roles.sql": b"CREATE ROLE example;\n",
    }
    files = {}
    for label, content in plaintext.items():
        nonce = os.urandom(12)
        encrypted = nonce + AESGCM(key).encrypt(
            nonce, content, f"{PROJECT}/{label}".encode()
        )
        (directory / f"{label}.aesgcm").write_bytes(encrypted)
        files[label] = {
            "encrypted_bytes": len(encrypted),
            "sha256": hashlib.sha256(encrypted).hexdigest(),
        }

    receipt = {
        "project": PROJECT,
        "utc": "20261130T000000Z",
        "format": "pg_dump custom; pg_dumpall roles-only, no role passwords",
        "files": files,
    }
    (directory / "receipt.json").write_text(
        json.dumps(receipt, indent=2), encoding="utf-8"
    )
    (directory / "key.dpapi").write_bytes(b"opaque-dpapi-fixture")
    return plaintext


class RecoveryEnvelopeTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.backup = self.root / "backup"
        self.backup.mkdir()
        self.key = AESGCM.generate_key(bit_length=256)
        self.plaintext = write_backup(self.backup, self.key)
        self.private_path = self.root / "offline" / "recovery-private.pem"
        self.public_path = self.root / "recipient.pem"
        self.envelope_path = self.backup / "recovery-envelope.json"

    def tearDown(self) -> None:
        self.temp.cleanup()

    def create_identity(self) -> None:
        create_recovery_identity(
            self.private_path,
            self.public_path,
            PASSPHRASE,
        )
        self.fingerprint = recovery_recipient_fingerprint(self.public_path)

    def test_identity_is_3072_bit_encrypted_pkcs8_and_private(self) -> None:
        self.create_identity()

        private_pem = self.private_path.read_bytes()
        public_pem = self.public_path.read_bytes()
        self.assertIn(b"BEGIN ENCRYPTED PRIVATE KEY", private_pem)
        self.assertIn(b"BEGIN PUBLIC KEY", public_pem)
        self.assertNotIn(b"-----BEGIN PRIVATE KEY-----", private_pem)
        if os.name != "nt":
            self.assertEqual(stat.S_IMODE(self.private_path.stat().st_mode), 0o600)

    def test_round_trip_preserves_originals_and_binds_receipt_and_archives(self) -> None:
        self.create_identity()
        original_hashes = {
            path.name: hashlib.sha256(path.read_bytes()).hexdigest()
            for path in self.backup.iterdir()
        }

        summary = wrap_backup_key(
            self.backup,
            self.public_path,
            self.envelope_path,
            key_loader=lambda _: self.key,
            expected_recipient_fingerprint=self.fingerprint,
        )
        recovered = decrypt_backup_archives(
            self.backup,
            self.envelope_path,
            self.private_path,
            PASSPHRASE,
        )

        self.assertEqual(recovered, self.plaintext)
        self.assertEqual(summary["archive_labels"], sorted(self.plaintext))
        self.assertEqual(
            original_hashes,
            {
                path.name: hashlib.sha256(path.read_bytes()).hexdigest()
                for path in self.backup.iterdir()
                if path.name != self.envelope_path.name
            },
        )

        manifest = json.loads(self.envelope_path.read_text(encoding="utf-8"))
        encoded_key = base64.b64encode(self.key).decode("ascii")
        self.assertNotIn(encoded_key, self.envelope_path.read_text(encoding="utf-8"))
        self.assertEqual(manifest["format"], "devisia-recovery-envelope/v1")
        self.assertEqual(manifest["key_wrap"], "RSA-OAEP-SHA256")
        self.assertEqual(
            manifest["binding"]["receipt_sha256"],
            hashlib.sha256((self.backup / "receipt.json").read_bytes()).hexdigest(),
        )

    def test_modified_archive_is_rejected_before_key_loading(self) -> None:
        self.create_identity()
        loaded = False

        def loader(_: Path) -> bytes:
            nonlocal loaded
            loaded = True
            return self.key

        archive = self.backup / "database.dump.aesgcm"
        archive.write_bytes(archive.read_bytes() + b"tamper")

        with self.assertRaisesRegex(RecoveryEnvelopeError, "archive digest"):
            wrap_backup_key(
                self.backup,
                self.public_path,
                self.envelope_path,
                key_loader=loader,
                expected_recipient_fingerprint=self.fingerprint,
            )
        self.assertFalse(loaded)
        self.assertFalse(self.envelope_path.exists())

    def test_archive_changed_during_wrap_is_rejected_by_digest(self) -> None:
        self.create_identity()

        def mutating_loader(_: Path) -> bytes:
            archive = self.backup / "database.dump.aesgcm"
            archive.write_bytes(archive.read_bytes() + b"changed-after-receipt-check")
            return self.key

        with self.assertRaisesRegex(RecoveryEnvelopeError, "archive digest"):
            wrap_backup_key(
                self.backup,
                self.public_path,
                self.envelope_path,
                key_loader=mutating_loader,
                expected_recipient_fingerprint=self.fingerprint,
            )
        self.assertFalse(self.envelope_path.exists())

    def test_modified_receipt_or_binding_is_rejected(self) -> None:
        self.create_identity()
        wrap_backup_key(
            self.backup,
            self.public_path,
            self.envelope_path,
            key_loader=lambda _: self.key,
            expected_recipient_fingerprint=self.fingerprint,
        )
        manifest = json.loads(self.envelope_path.read_text(encoding="utf-8"))
        manifest["binding"]["backup_utc"] = "20990101T000000Z"
        self.envelope_path.write_text(json.dumps(manifest), encoding="utf-8")

        with self.assertRaisesRegex(RecoveryEnvelopeError, "binding"):
            decrypt_backup_archives(
                self.backup,
                self.envelope_path,
                self.private_path,
                PASSPHRASE,
            )

    def test_wrong_identity_and_passphrase_are_rejected_without_plaintext(self) -> None:
        self.create_identity()
        wrap_backup_key(
            self.backup,
            self.public_path,
            self.envelope_path,
            key_loader=lambda _: self.key,
            expected_recipient_fingerprint=self.fingerprint,
        )

        with self.assertRaisesRegex(RecoveryEnvelopeError, "could not be opened"):
            decrypt_backup_archives(
                self.backup,
                self.envelope_path,
                self.private_path,
                b"this passphrase is wrong",
            )

        other_private = self.root / "other-private.pem"
        other_public = self.root / "other-public.pem"
        create_recovery_identity(other_private, other_public, PASSPHRASE)
        with self.assertRaisesRegex(RecoveryEnvelopeError, "does not match"):
            decrypt_backup_archives(
                self.backup,
                self.envelope_path,
                other_private,
                PASSPHRASE,
            )

    def test_weak_recipient_and_overwrites_are_rejected(self) -> None:
        weak = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        self.public_path.write_bytes(
            weak.public_key().public_bytes(Encoding.PEM, PublicFormat.SubjectPublicKeyInfo)
        )
        with self.assertRaisesRegex(RecoveryEnvelopeError, "3072"):
            wrap_backup_key(
                self.backup,
                self.public_path,
                self.envelope_path,
                key_loader=lambda _: self.key,
                expected_recipient_fingerprint="sha256:" + "0" * 64,
            )

        strong = rsa.generate_private_key(public_exponent=65537, key_size=3072)
        self.private_path.parent.mkdir()
        self.private_path.write_bytes(
            strong.private_bytes(
                Encoding.PEM,
                PrivateFormat.PKCS8,
                BestAvailableEncryption(PASSPHRASE),
            )
        )
        self.public_path.write_bytes(
            strong.public_key().public_bytes(
                Encoding.PEM, PublicFormat.SubjectPublicKeyInfo
            )
        )
        self.envelope_path.write_text("existing", encoding="utf-8")
        with self.assertRaisesRegex(FileExistsError, "recovery-envelope"):
            wrap_backup_key(
                self.backup,
                self.public_path,
                self.envelope_path,
                key_loader=lambda _: self.key,
                expected_recipient_fingerprint="sha256:" + "0" * 64,
            )

    def test_recipient_fingerprint_pin_is_checked_before_dpapi(self) -> None:
        self.create_identity()
        loaded = False

        def loader(_: Path) -> bytes:
            nonlocal loaded
            loaded = True
            return self.key

        with self.assertRaisesRegex(RecoveryEnvelopeError, "recipient fingerprint"):
            wrap_backup_key(
                self.backup,
                self.public_path,
                self.envelope_path,
                key_loader=loader,
                expected_recipient_fingerprint="sha256:" + "0" * 64,
            )
        self.assertFalse(loaded)

    def test_dpapi_provider_error_is_sanitized(self) -> None:
        dpapi_path = self.root / "key.dpapi"
        dpapi_path.write_bytes(b"opaque")

        def fail(*_: object) -> bytes:
            raise RuntimeError("provider detail must not escape")

        provider = types.SimpleNamespace(CryptUnprotectData=fail)
        with (
            mock.patch("scripts.backup.recovery_envelope.sys.platform", "win32"),
            mock.patch.dict("sys.modules", {"win32crypt": provider}),
            self.assertRaisesRegex(RecoveryEnvelopeError, "DPAPI key could not be opened"),
        ):
            _load_dpapi_key(dpapi_path)


if __name__ == "__main__":
    unittest.main()
