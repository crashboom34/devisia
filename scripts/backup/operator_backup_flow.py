"""Testable, fail-closed database snapshot gate for Devisia operators."""

from __future__ import annotations

from dataclasses import dataclass
import pathlib

from migration_guard import (
    MigrationGuardError,
    load_profile,
    validate_archive_registry,
    validate_operator_registry,
)


@dataclass(frozen=True)
class GuardedDatabaseArchive:
    database: bytes
    archive_registry: dict[str, object]
    live_registry: dict[str, object]


def capture_database_archive(
    *,
    run,
    profiles_path: pathlib.Path | str,
    profile_name: str,
    project: str,
    dump_args: list[str] | None = None,
) -> GuardedDatabaseArchive:
    """Capture and validate a snapshot before its caller persists any backup.

    ``run`` must execute an operator binary and return stdout bytes. It accepts
    ``(binary, arguments, input_data=None)``. The live registry is checked both
    before and after pg_dump, while the registry contained in the dump is read
    from pg_restore output and checked independently.
    """

    profile = load_profile(profiles_path, profile_name)
    before = validate_operator_registry(
        run=run,
        profiles_path=profiles_path,
        profile_name=profile_name,
        project=project,
    )

    database = run(
        "pg_dump.exe",
        dump_args or ["-w", "-Fc", "--lock-wait-timeout=5s"],
    )
    if not database.startswith(b"PGDMP"):
        raise MigrationGuardError("pg_dump did not return a custom archive")

    data_sql = run(
        "pg_restore.exe",
        ["--data-only", "--table=schema_migrations", "--file=-"],
        database,
    )
    archive = validate_archive_registry(data_sql=data_sql, profile=profile)
    after = validate_operator_registry(
        run=run,
        profiles_path=profiles_path,
        profile_name=profile_name,
        project=project,
    )
    if before != after:
        raise MigrationGuardError("migration registry changed during backup")
    if archive["versions_sha256"] != before["versions_sha256"]:
        raise MigrationGuardError("archive registry differs from live registry")

    return GuardedDatabaseArchive(
        database=database,
        archive_registry=archive,
        live_registry=after,
    )
