"""Fail-closed validation of a Devisia Supabase migration registry.

The module deliberately has no database driver dependency. Operator scripts run
the two read-only queries with their existing TLS-hardened psql wrapper, then
pass the returned values here for exact comparison with an approved profile.
"""

from __future__ import annotations

from dataclasses import dataclass
import hashlib
import json
import pathlib
import re
from typing import Iterable


IDENTITY_QUERY = (
    "set transaction read only; select current_user, current_database(), "
    "version() like 'PostgreSQL 17.%', current_setting('ssl') = 'on', "
    "current_setting('transaction_read_only') = 'on'"
)
MIGRATION_QUERY = (
    "set transaction read only; select version "
    "from supabase_migrations.schema_migrations order by version"
)
VERSION_PATTERN = re.compile(r"^[0-9]{14}$")


class MigrationGuardError(RuntimeError):
    """Raised when a database or migration registry is not the approved state."""


@dataclass(frozen=True)
class DatabaseIdentity:
    user: str
    database: str
    postgres_17: bool
    server_tls: bool
    read_only: bool


@dataclass(frozen=True)
class MigrationProfile:
    name: str
    project: str
    source: str
    versions: tuple[str, ...]
    forbidden_versions: tuple[str, ...]
    digest: str


def parse_identity(output: bytes | str) -> DatabaseIdentity:
    text = _decode(output).strip()
    fields = text.split("|")
    if len(fields) != 5 or any(value not in {"t", "f"} for value in fields[2:]):
        raise MigrationGuardError("invalid database identity response")
    return DatabaseIdentity(
        user=fields[0],
        database=fields[1],
        postgres_17=fields[2] == "t",
        server_tls=fields[3] == "t",
        read_only=fields[4] == "t",
    )


def parse_connection_info(output: bytes | str) -> None:
    if "ssl connection (" not in _decode(output).lower():
        raise MigrationGuardError("psql did not report a negotiated SSL connection")


def parse_versions(output: bytes | str | Iterable[str]) -> tuple[str, ...]:
    if isinstance(output, (bytes, str)):
        versions = tuple(
            line.strip() for line in _decode(output).splitlines() if line.strip()
        )
    else:
        versions = tuple(str(value).strip() for value in output)

    invalid = [value for value in versions if not VERSION_PATTERN.fullmatch(value)]
    if invalid:
        raise MigrationGuardError("migration versions must contain exactly 14 digits")
    if len(versions) != len(set(versions)):
        raise MigrationGuardError("duplicate migration version in registry")
    if tuple(sorted(versions)) != versions:
        raise MigrationGuardError("migration versions are not strictly increasing")
    return versions


def load_profile(path: pathlib.Path | str, name: str) -> MigrationProfile:
    data = json.loads(pathlib.Path(path).read_text(encoding="utf-8"))
    if data.get("schema_version") != 1:
        raise MigrationGuardError("unsupported migration profile schema")
    try:
        raw_profile = data["profiles"][name]
        project = data["project"]
        forbidden = tuple(data["forbidden_versions"])
    except (KeyError, TypeError) as exc:
        raise MigrationGuardError(f"invalid migration profile: {name}") from exc

    versions = parse_versions(raw_profile["versions"])
    forbidden_versions = parse_versions(forbidden)
    overlap = sorted(set(versions) & set(forbidden_versions))
    if overlap:
        raise MigrationGuardError(f"profile contains forbidden versions: {overlap}")
    return MigrationProfile(
        name=name,
        project=project,
        source=raw_profile["source"],
        versions=versions,
        forbidden_versions=forbidden_versions,
        digest=_version_digest(versions),
    )


def validate_connection_config(
    environment: dict[str, str], *, project: str, approved_host: str
) -> None:
    expected = {
        "PGHOST": approved_host,
        "PGDATABASE": "postgres",
        "PGUSER": f"postgres.{project}",
        "PGSSLMODE": "verify-full",
    }
    for name, value in expected.items():
        if environment.get(name) != value:
            raise MigrationGuardError(f"unexpected {name}")
    ca_path = pathlib.Path(environment.get("PGSSLROOTCERT", ""))
    if not ca_path.is_file():
        raise MigrationGuardError("trusted PostgreSQL CA is missing")
    if "default_transaction_read_only=on" not in environment.get("PGOPTIONS", ""):
        raise MigrationGuardError("read-only PostgreSQL session is required")


def validate_operator_registry(
    *, run, profiles_path: pathlib.Path | str, profile_name: str, project: str
) -> dict[str, object]:
    profile = load_profile(profiles_path, profile_name)
    readonly_args = ["-X", "-w", "-q", "-1", "-Atc"]
    identity = parse_identity(run("psql.exe", [*readonly_args, IDENTITY_QUERY]))
    parse_connection_info(run("psql.exe", ["-X", "-w", "-c", r"\conninfo"]))
    versions = run("psql.exe", [*readonly_args, MIGRATION_QUERY])
    return validate_migration_state(
        project=project,
        identity=identity,
        versions=versions,
        profile=profile,
    )


def parse_pg_restore_versions(data_sql: bytes | str) -> tuple[str, ...]:
    sections: list[list[str]] = []
    active: list[str] | None = None
    for raw_line in _decode(data_sql).splitlines():
        line = raw_line.rstrip("\r")
        if line.startswith("COPY supabase_migrations.schema_migrations ("):
            if active is not None:
                raise MigrationGuardError("nested migration COPY section")
            active = []
            sections.append(active)
        elif active is not None:
            if line == r"\.":
                active = None
            else:
                active.append(line.split("\t", 1)[0])
    if not sections:
        raise MigrationGuardError("migration COPY section is missing from archive")
    if len(sections) != 1:
        raise MigrationGuardError("multiple migration COPY sections in archive")
    if active is not None:
        raise MigrationGuardError("unterminated migration COPY section in archive")
    return parse_versions(sections[0])


def validate_archive_registry(
    *, data_sql: bytes | str, profile: MigrationProfile
) -> dict[str, object]:
    versions = parse_pg_restore_versions(data_sql)
    forbidden = sorted(set(versions) & set(profile.forbidden_versions))
    if forbidden:
        raise MigrationGuardError(f"forbidden migration versions present: {forbidden}")
    if versions != profile.versions:
        raise MigrationGuardError("archive migration registry differs from approved profile")
    return {
        "profile": profile.name,
        "count": len(versions),
        "last": versions[-1] if versions else None,
        "versions_sha256": profile.digest,
    }


def validate_migration_state(
    *,
    project: str,
    identity: DatabaseIdentity,
    versions: bytes | str | Iterable[str],
    profile: MigrationProfile,
) -> dict[str, object]:
    if project != profile.project:
        raise MigrationGuardError("unexpected Supabase project")
    if identity.user != "postgres":
        raise MigrationGuardError("unexpected database role")
    if identity.database != "postgres":
        raise MigrationGuardError("unexpected database name")
    if not identity.postgres_17:
        raise MigrationGuardError("PostgreSQL 17 is required")
    if not identity.server_tls:
        raise MigrationGuardError("PostgreSQL server TLS support is required")
    if not identity.read_only:
        raise MigrationGuardError("PostgreSQL session is not read-only")

    actual = parse_versions(versions)
    forbidden = sorted(set(actual) & set(profile.forbidden_versions))
    if forbidden:
        raise MigrationGuardError(f"forbidden migration versions present: {forbidden}")

    if actual != profile.versions:
        expected_set = set(profile.versions)
        actual_set = set(actual)
        unexpected = sorted(actual_set - expected_set)
        missing = sorted(expected_set - actual_set)
        order_mismatch = not unexpected and not missing
        raise MigrationGuardError(
            "migration registry mismatch: "
            f"unexpected={unexpected}, missing={missing}, "
            f"order_mismatch={order_mismatch}, "
            f"actual_count={len(actual)}, expected_count={len(profile.versions)}"
        )

    return {
        "project": project,
        "profile": profile.name,
        "source": profile.source,
        "count": len(actual),
        "last": actual[-1] if actual else None,
        "versions_sha256": profile.digest,
        "postgres_17": True,
        "tls": True,
    }


def _version_digest(versions: tuple[str, ...]) -> str:
    return hashlib.sha256("\n".join(versions).encode()).hexdigest()


def _decode(value: bytes | str) -> str:
    if isinstance(value, bytes):
        return value.decode("utf-8", "strict")
    return value
