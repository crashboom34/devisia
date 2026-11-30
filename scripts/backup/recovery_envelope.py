"""Create and verify a portable recovery envelope for a Devisia backup.

The existing encrypted archives and their DPAPI envelope remain unchanged.  A
second copy of the same 256-bit data-encryption key is wrapped for an offline
RSA recovery identity.  The private identity is never needed on the backup
host and the data-encryption key is never written in clear text.
"""

from __future__ import annotations

import argparse
import base64
import getpass
import hashlib
import json
import os
import re
import secrets
import sys
from collections.abc import Callable, Mapping
from pathlib import Path
from typing import Any

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from cryptography.hazmat.primitives.ciphers.aead import AESGCM


FORMAT = "devisia-recovery-envelope/v1"
KEY_WRAP = "RSA-OAEP-SHA256"
EXPECTED_LABELS = ("database.dump", "roles.sql")
LABEL_PREFIX = b"Devisia recovery envelope v1\x00"
SHA256_PATTERN = re.compile(r"^[0-9a-f]{64}$")
PROJECT_PATTERN = re.compile(r"^[a-z0-9-]{6,80}$")
UTC_PATTERN = re.compile(r"^\d{8}T\d{6}Z$")


class RecoveryEnvelopeError(ValueError):
    """The recovery package failed a security or integrity check."""


def _sha256(content: bytes) -> str:
    return hashlib.sha256(content).hexdigest()


def _canonical_json(value: Mapping[str, Any]) -> bytes:
    return json.dumps(
        value,
        ensure_ascii=True,
        sort_keys=True,
        separators=(",", ":"),
    ).encode("ascii")


def _exclusive_write(path: Path, content: bytes, mode: int) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    try:
        descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, mode)
    except FileExistsError as error:
        raise FileExistsError(f"refusing to overwrite {path.name}") from error
    try:
        with os.fdopen(descriptor, "wb") as output:
            output.write(content)
            output.flush()
            os.fsync(output.fileno())
        os.chmod(path, mode)
    except BaseException:
        path.unlink(missing_ok=True)
        raise


def _load_rsa_public_key(path: Path) -> rsa.RSAPublicKey:
    try:
        key = serialization.load_pem_public_key(path.read_bytes())
    except (OSError, ValueError) as error:
        raise RecoveryEnvelopeError("invalid recovery public key") from error
    if not isinstance(key, rsa.RSAPublicKey):
        raise RecoveryEnvelopeError("recovery recipient must be an RSA public key")
    if key.key_size < 3072:
        raise RecoveryEnvelopeError("recovery RSA key must contain at least 3072 bits")
    if key.public_numbers().e != 65537:
        raise RecoveryEnvelopeError("recovery RSA public exponent must be 65537")
    return key


def _public_key_der(key: rsa.RSAPublicKey) -> bytes:
    return key.public_bytes(
        serialization.Encoding.DER,
        serialization.PublicFormat.SubjectPublicKeyInfo,
    )


def _recipient_fingerprint(key: rsa.RSAPublicKey) -> str:
    return f"sha256:{_sha256(_public_key_der(key))}"


def recovery_recipient_fingerprint(path: Path) -> str:
    """Return the independently transferable fingerprint for a public key."""

    return _recipient_fingerprint(_load_rsa_public_key(Path(path)))


def create_recovery_identity(
    private_path: Path,
    public_path: Path,
    passphrase: bytes,
    *,
    key_size: int = 3072,
) -> dict[str, str]:
    """Create a password-encrypted PKCS#8 identity and its public recipient."""

    private_path = Path(private_path)
    public_path = Path(public_path)
    if private_path.resolve() == public_path.resolve():
        raise RecoveryEnvelopeError("private and public identity paths must differ")
    if private_path.exists() or public_path.exists():
        existing = private_path if private_path.exists() else public_path
        raise FileExistsError(f"refusing to overwrite {existing.name}")
    if len(passphrase) < 16:
        raise RecoveryEnvelopeError("recovery passphrase must contain at least 16 bytes")
    if key_size < 3072:
        raise RecoveryEnvelopeError("recovery RSA key must contain at least 3072 bits")

    private_key = rsa.generate_private_key(public_exponent=65537, key_size=key_size)
    private_pem = private_key.private_bytes(
        serialization.Encoding.PEM,
        serialization.PrivateFormat.PKCS8,
        serialization.BestAvailableEncryption(passphrase),
    )
    public_pem = private_key.public_key().public_bytes(
        serialization.Encoding.PEM,
        serialization.PublicFormat.SubjectPublicKeyInfo,
    )
    _exclusive_write(private_path, private_pem, 0o600)
    try:
        _exclusive_write(public_path, public_pem, 0o644)
    except BaseException:
        private_path.unlink(missing_ok=True)
        raise
    return {"recipient_fingerprint": _recipient_fingerprint(private_key.public_key())}


def _load_receipt_and_binding(backup_dir: Path) -> tuple[dict[str, Any], dict[str, Any]]:
    receipt_path = backup_dir / "receipt.json"
    try:
        receipt_content = receipt_path.read_bytes()
        receipt = json.loads(receipt_content)
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as error:
        raise RecoveryEnvelopeError("receipt.json is missing or invalid") from error
    if not isinstance(receipt, dict):
        raise RecoveryEnvelopeError("receipt.json must contain an object")

    project = receipt.get("project")
    backup_utc = receipt.get("utc")
    receipt_files = receipt.get("files")
    if not isinstance(project, str) or not PROJECT_PATTERN.fullmatch(project):
        raise RecoveryEnvelopeError("receipt project is invalid")
    if not isinstance(backup_utc, str) or not UTC_PATTERN.fullmatch(backup_utc):
        raise RecoveryEnvelopeError("receipt UTC value is invalid")
    if not isinstance(receipt_files, dict) or set(receipt_files) != set(EXPECTED_LABELS):
        raise RecoveryEnvelopeError("receipt must identify exactly the expected archives")

    archives: dict[str, dict[str, Any]] = {}
    for label in EXPECTED_LABELS:
        entry = receipt_files.get(label)
        if not isinstance(entry, dict):
            raise RecoveryEnvelopeError(f"receipt entry for {label} is invalid")
        expected_digest = entry.get("sha256")
        expected_size = entry.get("encrypted_bytes")
        if not isinstance(expected_digest, str) or not SHA256_PATTERN.fullmatch(
            expected_digest
        ):
            raise RecoveryEnvelopeError(f"receipt digest for {label} is invalid")
        if not isinstance(expected_size, int) or expected_size < 29:
            raise RecoveryEnvelopeError(f"receipt size for {label} is invalid")

        filename = f"{label}.aesgcm"
        try:
            content = (backup_dir / filename).read_bytes()
        except OSError as error:
            raise RecoveryEnvelopeError(f"encrypted archive {filename} is missing") from error
        if len(content) != expected_size or _sha256(content) != expected_digest:
            raise RecoveryEnvelopeError(f"archive digest or size mismatch for {label}")
        archives[label] = {
            "filename": filename,
            "encrypted_bytes": len(content),
            "sha256": expected_digest,
            "aad": f"{project}/{label}",
        }

    binding = {
        "project": project,
        "backup_utc": backup_utc,
        "receipt_filename": "receipt.json",
        "receipt_sha256": _sha256(receipt_content),
        "archives": archives,
    }
    return receipt, binding


def _binding_digest(binding: Mapping[str, Any]) -> bytes:
    return hashlib.sha256(_canonical_json(binding)).digest()


def _oaep_label(binding: Mapping[str, Any]) -> bytes:
    return LABEL_PREFIX + _binding_digest(binding)


def _decrypt_archives_with_key(
    backup_dir: Path,
    binding: Mapping[str, Any],
    key: bytes,
) -> dict[str, bytes]:
    if len(key) != 32:
        raise RecoveryEnvelopeError("recovered data-encryption key is not 256 bits")
    plaintext: dict[str, bytes] = {}
    for label in EXPECTED_LABELS:
        archive = binding["archives"][label]
        encrypted = (backup_dir / archive["filename"]).read_bytes()
        if (
            len(encrypted) != archive["encrypted_bytes"]
            or _sha256(encrypted) != archive["sha256"]
        ):
            raise RecoveryEnvelopeError(
                f"archive digest or size mismatch for {label}"
            )
        try:
            plaintext[label] = AESGCM(key).decrypt(
                encrypted[:12],
                encrypted[12:],
                archive["aad"].encode("utf-8"),
            )
        except (InvalidTag, ValueError) as error:
            raise RecoveryEnvelopeError(
                f"authenticated archive decryption failed for {label}"
            ) from error
    if not plaintext["database.dump"].startswith(b"PGDMP"):
        raise RecoveryEnvelopeError("database archive is not pg_dump custom format")
    return plaintext


def wrap_backup_key(
    backup_dir: Path,
    recipient_path: Path,
    envelope_path: Path,
    *,
    key_loader: Callable[[Path], bytes],
    expected_recipient_fingerprint: str,
) -> dict[str, Any]:
    """Add a portable key envelope without modifying the backup artifacts."""

    backup_dir = Path(backup_dir).resolve()
    envelope_path = Path(envelope_path)
    if envelope_path.exists():
        raise FileExistsError(f"refusing to overwrite {envelope_path.name}")
    _, binding = _load_receipt_and_binding(backup_dir)
    recipient = _load_rsa_public_key(Path(recipient_path))
    actual_fingerprint = _recipient_fingerprint(recipient)
    if not re.fullmatch(r"sha256:[0-9a-f]{64}", expected_recipient_fingerprint):
        raise RecoveryEnvelopeError("expected recipient fingerprint is invalid")
    if not secrets.compare_digest(actual_fingerprint, expected_recipient_fingerprint):
        raise RecoveryEnvelopeError("recipient fingerprint does not match pinned value")

    key = key_loader(backup_dir / "key.dpapi")
    if not isinstance(key, bytes):
        raise RecoveryEnvelopeError("key loader returned an invalid value")
    _decrypt_archives_with_key(backup_dir, binding, key)

    wrapped_key = recipient.encrypt(
        key,
        padding.OAEP(
            mgf=padding.MGF1(algorithm=hashes.SHA256()),
            algorithm=hashes.SHA256(),
            label=_oaep_label(binding),
        ),
    )
    envelope = {
        "format": FORMAT,
        "key_wrap": KEY_WRAP,
        "recipient_fingerprint": actual_fingerprint,
        "binding_sha256": _binding_digest(binding).hex(),
        "binding": binding,
        "wrapped_key_base64": base64.b64encode(wrapped_key).decode("ascii"),
    }
    _exclusive_write(
        envelope_path,
        json.dumps(envelope, indent=2, sort_keys=True).encode("utf-8") + b"\n",
        0o644,
    )
    return {
        "recipient_fingerprint": envelope["recipient_fingerprint"],
        "archive_labels": sorted(EXPECTED_LABELS),
        "binding_sha256": envelope["binding_sha256"],
    }


def _read_envelope(path: Path) -> dict[str, Any]:
    try:
        envelope = json.loads(path.read_bytes())
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as error:
        raise RecoveryEnvelopeError("recovery envelope is missing or invalid") from error
    expected_fields = {
        "format",
        "key_wrap",
        "recipient_fingerprint",
        "binding_sha256",
        "binding",
        "wrapped_key_base64",
    }
    if not isinstance(envelope, dict) or set(envelope) != expected_fields:
        raise RecoveryEnvelopeError("recovery envelope fields are invalid")
    if envelope["format"] != FORMAT or envelope["key_wrap"] != KEY_WRAP:
        raise RecoveryEnvelopeError("unsupported recovery envelope format")
    if not isinstance(envelope["binding"], dict):
        raise RecoveryEnvelopeError("recovery envelope binding is invalid")
    actual_binding_digest = _binding_digest(envelope["binding"]).hex()
    if envelope["binding_sha256"] != actual_binding_digest:
        raise RecoveryEnvelopeError("recovery envelope binding digest mismatch")
    return envelope


def decrypt_backup_archives(
    backup_dir: Path,
    envelope_path: Path,
    private_path: Path,
    passphrase: bytes,
) -> dict[str, bytes]:
    """Decrypt both archives in memory after verifying every package binding."""

    backup_dir = Path(backup_dir).resolve()
    envelope = _read_envelope(Path(envelope_path))
    _, expected_binding = _load_receipt_and_binding(backup_dir)
    if envelope["binding"] != expected_binding:
        raise RecoveryEnvelopeError("recovery envelope binding does not match backup")

    try:
        private_key = serialization.load_pem_private_key(
            Path(private_path).read_bytes(), password=passphrase
        )
    except (OSError, TypeError, ValueError) as error:
        raise RecoveryEnvelopeError("encrypted recovery identity could not be opened") from error
    if not isinstance(private_key, rsa.RSAPrivateKey):
        raise RecoveryEnvelopeError("recovery identity must be an RSA private key")
    if private_key.key_size < 3072:
        raise RecoveryEnvelopeError("recovery RSA key must contain at least 3072 bits")
    if envelope["recipient_fingerprint"] != _recipient_fingerprint(
        private_key.public_key()
    ):
        raise RecoveryEnvelopeError("recovery identity does not match recipient")

    try:
        wrapped_key = base64.b64decode(
            envelope["wrapped_key_base64"], validate=True
        )
        key = private_key.decrypt(
            wrapped_key,
            padding.OAEP(
                mgf=padding.MGF1(algorithm=hashes.SHA256()),
                algorithm=hashes.SHA256(),
                label=_oaep_label(expected_binding),
            ),
        )
    except (ValueError, TypeError) as error:
        raise RecoveryEnvelopeError("portable recovery key unwrap failed") from error
    return _decrypt_archives_with_key(backup_dir, expected_binding, key)


def _load_dpapi_key(path: Path) -> bytes:
    if sys.platform != "win32":
        raise RecoveryEnvelopeError("DPAPI wrapping is available only on Windows")
    try:
        import win32crypt  # type: ignore[import-untyped]
    except ImportError as error:
        raise RecoveryEnvelopeError("DPAPI key could not be opened") from error
    try:
        return win32crypt.CryptUnprotectData(path.read_bytes(), None, None, None, 1)[1]
    except Exception as error:
        raise RecoveryEnvelopeError("DPAPI key could not be opened") from error


def _read_passphrase(file_descriptor: int | None, *, confirm: bool) -> bytes:
    if file_descriptor is None:
        first = getpass.getpass("Recovery identity passphrase: ")
        if confirm and first != getpass.getpass("Confirm passphrase: "):
            raise RecoveryEnvelopeError("recovery passphrases do not match")
        return first.encode("utf-8")
    with os.fdopen(os.dup(file_descriptor), "rb") as stream:
        first = stream.readline().rstrip(b"\r\n")
        if confirm:
            second = stream.readline().rstrip(b"\r\n")
            if first != second:
                raise RecoveryEnvelopeError("recovery passphrases do not match")
        return first


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Manage a DPAPI-independent Devisia recovery envelope."
    )
    commands = parser.add_subparsers(dest="command", required=True)

    identity = commands.add_parser("generate-identity")
    identity.add_argument("--private-key", type=Path, required=True)
    identity.add_argument("--public-key", type=Path, required=True)
    identity.add_argument("--passphrase-fd", type=int)

    wrap = commands.add_parser("wrap-dpapi")
    wrap.add_argument("--backup", type=Path, required=True)
    wrap.add_argument("--recipient", type=Path, required=True)
    wrap.add_argument("--recipient-fingerprint", required=True)
    wrap.add_argument("--output", type=Path, required=True)

    verify = commands.add_parser("verify")
    verify.add_argument("--backup", type=Path, required=True)
    verify.add_argument("--envelope", type=Path, required=True)
    verify.add_argument("--identity", type=Path, required=True)
    verify.add_argument("--passphrase-fd", type=int)
    return parser


def main(argv: list[str] | None = None) -> int:
    args = _build_parser().parse_args(argv)
    try:
        if args.command == "generate-identity":
            result = create_recovery_identity(
                args.private_key,
                args.public_key,
                _read_passphrase(args.passphrase_fd, confirm=True),
            )
        elif args.command == "wrap-dpapi":
            result = wrap_backup_key(
                args.backup,
                args.recipient,
                args.output,
                key_loader=_load_dpapi_key,
                expected_recipient_fingerprint=args.recipient_fingerprint,
            )
        else:
            plaintext = decrypt_backup_archives(
                args.backup,
                args.envelope,
                args.identity,
                _read_passphrase(args.passphrase_fd, confirm=False),
            )
            result = {
                "verified": True,
                "archive_labels": sorted(plaintext),
            }
        print(json.dumps(result, sort_keys=True))
        return 0
    except (RecoveryEnvelopeError, FileExistsError) as error:
        print(f"recovery envelope error: {error}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
