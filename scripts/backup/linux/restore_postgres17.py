"""Restore and verify a portable Devisia backup inside an isolated PG17 image.

This module is intended to run as the unprivileged ``postgres`` OS user in the
official Supabase PostgreSQL image.  The recovery package, identity, passphrase,
database cluster and all decrypted bytes must live on tmpfs.  The caller is
responsible for starting the container with no network and no persistent mount.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import secrets
import subprocess
import sys
from pathlib import Path
from typing import Any

from scripts.backup.migration_guard import load_profile, parse_versions


class RecoveryTargetError(RuntimeError):
    """The isolated target or restored database failed a security check."""


PLATFORM_EXTENSIONS = (
    ("pg_graphql", "1.5.11"),
    ("supabase_vault", "0.3.1"),
    ("pgcrypto", "1.3"),
    ("pg_stat_statements", "1.11"),
    ("uuid-ossp", "1.1"),
)
BASE = Path("/tmp/devisia-supabase17")
SOCKET = BASE / "socket"
PORT = "55439"


def parse_copy_stream(raw: bytes) -> dict[str, list[bytes]]:
    """Parse COPY records from a pg_restore data-only stream."""

    tables: dict[str, list[bytes]] = {}
    active: str | None = None
    for line in raw.splitlines():
        if active is not None:
            if line == b"\\.":
                active = None
            else:
                tables[active].append(line)
            continue
        if not line.startswith(b"COPY "):
            continue
        if not line.endswith(b" FROM stdin;"):
            raise RecoveryTargetError("unknown COPY header")
        header = line[5 : -len(b" FROM stdin;")].decode("utf-8", "strict")
        if not re.fullmatch(r'[\w".]+ \([\w", ]+\)', header):
            raise RecoveryTargetError("unknown COPY header")
        active = header.split(" (", 1)[0]
        if active in tables:
            raise RecoveryTargetError("duplicate COPY header")
        tables[active] = []
    if active is not None:
        raise RecoveryTargetError("unterminated COPY stream")
    return tables


def classify_toc(
    entries: list[str],
) -> tuple[list[str], list[str], list[str], list[str]]:
    """Split the archive TOC in the order required by the Supabase image."""

    early = [
        line
        for line in entries
        if any(
            marker in line
            for marker in (
                " SCHEMA - extensions ",
                " SCHEMA - graphql_public ",
                " SCHEMA - graphql ",
                " FUNCTION extensions grant_pg_graphql_access() ",
                " EVENT TRIGGER - issue_pg_graphql_access ",
            )
        )
    ]
    native = [
        line
        for line in entries
        if any(
            marker in line
            for marker in (
                " EXTENSION - pgcrypto ",
                ' EXTENSION - uuid-ossp ',
                " EXTENSION - pg_stat_statements ",
            )
        )
    ]
    graphql = [line for line in entries if " EXTENSION - pg_graphql " in line]
    selected = set(early + native + graphql)
    remaining = [line for line in entries if line not in selected]
    if (len(early), len(native), len(graphql)) != (5, 3, 1):
        raise RecoveryTargetError("unexpected Supabase platform TOC")
    if len(selected) + len(remaining) != len(entries):
        raise RecoveryTargetError("archive TOC partition is incomplete")
    return early, native, graphql, remaining


def validate_runtime_evidence(
    *,
    swaps: str,
    default_routes: str,
    network_interfaces: tuple[str, ...],
    mount_types: tuple[str, ...],
    dpapi_present: bool,
    uid: int,
) -> None:
    if swaps.strip():
        raise RecoveryTargetError("swap is active")
    if default_routes.strip():
        raise RecoveryTargetError("network route is present")
    if set(network_interfaces) != {"lo"}:
        raise RecoveryTargetError("non-loopback network interface is present")
    if not mount_types or any(mount_type != "tmpfs" for mount_type in mount_types):
        raise RecoveryTargetError("recovery inputs or target are not on tmpfs")
    if dpapi_present:
        raise RecoveryTargetError("DPAPI material must not enter Linux recovery")
    if uid == 0:
        raise RecoveryTargetError("recovery must not run as root")


def _mount_type(path: Path) -> str:
    resolved = path.resolve()
    candidates: list[tuple[int, str]] = []
    for line in Path("/proc/self/mountinfo").read_text().splitlines():
        fields, _, tail = line.partition(" - ")
        if not tail:
            continue
        mountpoint = fields.split()[4].replace("\\040", " ")
        fs_type = tail.split()[0]
        root = Path(mountpoint)
        try:
            resolved.relative_to(root)
        except ValueError:
            continue
        candidates.append((len(root.parts), fs_type))
    if not candidates:
        raise RecoveryTargetError("recovery mount cannot be identified")
    return max(candidates)[1]


def _runtime_mount_types(
    backup: Path,
    envelope: Path,
    private_key: Path,
    target_parent: Path,
    passphrase_mount: str,
) -> tuple[str, ...]:
    """Return the filesystems for every sensitive input and output path."""

    return (
        _mount_type(backup),
        _mount_type(envelope),
        _mount_type(private_key),
        _mount_type(target_parent),
        passphrase_mount,
    )


def _default_routes() -> str:
    routes = Path("/proc/net/route").read_text().splitlines()[1:]
    return "\n".join(
        line for line in routes if line.split() and line.split()[1] == "00000000"
    )


def _run(
    args: list[str],
    *,
    stage: str,
    payload: bytes | None = None,
    env: dict[str, str] | None = None,
    timeout: int = 600,
) -> bytes:
    result = subprocess.run(
        args,
        input=payload,
        capture_output=True,
        env=env,
        timeout=timeout,
        check=False,
    )
    if result.returncode:
        raise RecoveryTargetError(f"stage failed: {stage} ({result.returncode})")
    return result.stdout


def _pg_env(database: str) -> dict[str, str]:
    return {
        **os.environ,
        "PGHOST": str(SOCKET),
        "PGPORT": PORT,
        "PGUSER": "supabase_admin",
        "PGDATABASE": database,
    }


def _sql(query: str, *, database: str = "devisia_restore") -> bytes:
    return _run(
        ["psql", "-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1"],
        payload=query.encode("utf-8"),
        env=_pg_env(database),
        stage="database query",
    )


def _render(args: list[str], archive: bytes) -> bytes:
    return _run(["pg_restore", *args], payload=archive, stage="archive rendering")


def _start_target() -> None:
    version = _run(["postgres", "--version"], stage="PostgreSQL version").decode()
    if " 17." not in version:
        raise RecoveryTargetError("PostgreSQL 17 is required")
    if BASE.exists():
        raise RecoveryTargetError("target data directory is not empty")
    BASE.mkdir(mode=0o700)
    SOCKET.mkdir(mode=0o700)
    _run(
        [
            "initdb",
            "-D",
            str(BASE / "data"),
            "--username=supabase_admin",
            "--auth-local=trust",
            "--auth-host=reject",
            "--encoding=UTF8",
            "--locale=en_US.UTF-8",
            "--locale-provider=icu",
            "--icu-locale=en-US",
        ],
        stage="target initialization",
    )
    config = BASE / "data" / "postgresql.conf"
    with config.open("a", encoding="utf-8") as stream:
        stream.write(
            "\nlisten_addresses = ''\n"
            f"port = {PORT}\n"
            f"unix_socket_directories = '{SOCKET}'\n"
            "unix_socket_permissions = 0700\n"
            "wal_level = logical\n"
            "shared_preload_libraries = 'pg_stat_statements'\n"
            "log_statement = 'none'\n"
            "log_min_error_statement = 'panic'\n"
            "log_error_verbosity = 'terse'\n"
        )
    _run(
        [
            "pg_ctl",
            "-D",
            str(BASE / "data"),
            "-l",
            str(BASE / "server.log"),
            "-w",
            "start",
        ],
        stage="target startup",
    )


def _stop_target() -> None:
    if (BASE / "data" / "postmaster.pid").exists():
        _run(
            ["pg_ctl", "-D", str(BASE / "data"), "-m", "fast", "-w", "stop"],
            stage="target shutdown",
        )


def _target_guard() -> None:
    required = ",".join(
        "('%s','%s')" % (name.replace("'", "''"), version.replace("'", "''"))
        for name, version in PLATFORM_EXTENSIONS
    )
    query = f"""
    SELECT current_user='supabase_admin'
      AND current_setting('listen_addresses')=''
      AND current_setting('data_directory')='{BASE / 'data'}'
      AND EXISTS(SELECT FROM pg_roles WHERE rolname='supabase_admin' AND oid=10)
      AND NOT EXISTS(SELECT FROM pg_roles WHERE rolname='postgres')
      AND NOT EXISTS(SELECT FROM pg_tables WHERE schemaname='public')
      AND NOT EXISTS(
        SELECT 1 FROM (VALUES {required}) AS req(ext,ver)
        WHERE NOT EXISTS(
          SELECT 1 FROM pg_available_extension_versions
          WHERE (name,version)=(req.ext,req.ver)
        )
      );
    """
    if _sql(query, database="postgres").strip() != b"t":
        raise RecoveryTargetError("unexpected isolated target")


def _restore_roles(roles: bytes) -> int:
    marker = b"CREATE ROLE supabase_admin;"
    if roles.splitlines().count(marker) != 1:
        raise RecoveryTargetError("roles archive bootstrap mismatch")
    guard = (
        b"DO $$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE oid=10 "
        b"AND rolname='supabase_admin') THEN RAISE EXCEPTION 'bootstrap mismatch'; "
        b"END IF; END $$;"
    )
    payload = roles.replace(marker, guard)
    _run(
        ["psql", "-X", "-q", "-1", "-v", "ON_ERROR_STOP=1"],
        payload=payload,
        env=_pg_env("postgres"),
        stage="roles restoration",
    )
    return len(re.findall(rb"^CREATE ROLE (.+?);\r?$", roles, re.MULTILINE))


def _restore_database(archive: bytes) -> int:
    _sql(
        "CREATE DATABASE devisia_fidelity WITH TEMPLATE template0 OWNER postgres;",
        database="postgres",
    )
    toc = _render(["--list"], archive).decode("utf-8").splitlines()
    entries = [line for line in toc if re.match(r"^\d+;", line)]
    early, _native, graphql, remaining = classify_toc(entries)
    env = _pg_env("devisia_fidelity")

    def restore_part(label: str, selected: list[str]) -> None:
        list_path = BASE / f"{label}.list"
        list_path.write_text("\n".join(selected) + "\n", encoding="utf-8")
        _run(
            [
                "pg_restore",
                f"--use-list={list_path}",
                "--single-transaction",
                "--exit-on-error",
                "--dbname=devisia_fidelity",
            ],
            payload=archive,
            env=env,
            stage=f"archive restoration {label}",
        )

    restore_part("platform-schema", early)
    schema = _render(["--schema-only", "--file=-"], archive).decode("utf-8")
    native_ddl: list[str] = []
    for extension in ("pg_stat_statements", "pgcrypto", "uuid-ossp"):
        matches = [
            line
            for line in schema.splitlines()
            if line.startswith("CREATE EXTENSION IF NOT EXISTS ")
            and line.split()[5].strip('"') == extension
        ]
        if len(matches) != 1 or not matches[0].endswith("WITH SCHEMA extensions;"):
            raise RecoveryTargetError("native extension DDL mismatch")
        native_ddl.extend(matches)
    _sql(
        "BEGIN; ALTER ROLE postgres SUPERUSER; SET LOCAL ROLE postgres;\n"
        + "\n".join(native_ddl)
        + "\nRESET ROLE; ALTER ROLE postgres NOSUPERUSER; COMMIT;",
        database="devisia_fidelity",
    )
    restore_part("graphql", graphql)
    start = schema.index("CREATE FUNCTION extensions.grant_pg_graphql_access()")
    begin = schema.index("    create or replace function graphql_public.graphql(", start)
    end = schema.index("end;", begin)
    prerequisite = schema[begin:end]
    if prerequisite.count("alter extension pg_graphql add function") != 1:
        raise RecoveryTargetError("GraphQL wrapper mismatch")
    if "drop function" in prerequisite.lower():
        raise RecoveryTargetError("unsafe GraphQL wrapper")
    _sql("BEGIN;\n" + prerequisite + "\nCOMMIT;", database="devisia_fidelity")
    vendor_paths = (
        Path("/docker-entrypoint-initdb.d/migrations/20220317095840_pg_graphql.sql"),
        Path(
            "/docker-entrypoint-initdb.d/migrations/"
            "20231017062225_grant_pg_graphql_permissions_for_custom_roles.sql"
        ),
    )
    vendor = [path.read_text(encoding="utf-8") for path in vendor_paths]
    grants = (
        ("grant usage on schema graphql_public to postgres, anon, authenticated, service_role;", 0),
        ("grant select on all tables in schema graphql to postgres, anon, authenticated, service_role;", 1),
        ("grant execute on all functions in schema graphql to postgres, anon, authenticated, service_role;", 1),
        ("grant all on all sequences in schema graphql to postgres, anon, authenticated, service_role;", 1),
    )
    if any(statement not in vendor[index] for statement, index in grants):
        raise RecoveryTargetError("vendor GraphQL grants mismatch")
    _sql(
        "BEGIN;\n" + "\n".join(statement for statement, _ in grants) + "\nCOMMIT;",
        database="devisia_fidelity",
    )
    restore_part("remaining", remaining)
    if _sql(
        "SELECT NOT rolsuper FROM pg_roles WHERE rolname='postgres';",
        database="devisia_fidelity",
    ).strip() != b"t":
        raise RecoveryTargetError("postgres retained superuser")
    _sql(
        "ALTER DATABASE devisia_fidelity RENAME TO devisia_restore;",
        database="postgres",
    )
    return len(entries)


def _restore_database_metadata(archive: bytes) -> int:
    schema = _render(["--create", "--schema-only", "--file=-"], archive).decode()
    statements = [
        line
        for line in schema.splitlines()
        if line.startswith(
            (
                "COMMENT ON DATABASE postgres IS ",
                "ALTER DATABASE postgres SET ",
                "GRANT CREATE ON DATABASE postgres TO ",
                "GRANT ALL ON DATABASE postgres TO ",
            )
        )
    ]
    if len(statements) != 4 or not any("jwt_exp" in line for line in statements):
        raise RecoveryTargetError("database metadata mismatch")
    rewritten = [line.replace("DATABASE postgres ", "DATABASE devisia_restore ", 1) for line in statements]
    _sql("BEGIN;\n" + "\n".join(rewritten) + "\nCOMMIT;")
    extension_sequence = _sql(
        """select e.extname,c.relname from pg_class c
        join pg_namespace n on n.oid=c.relnamespace
        join pg_depend d on d.classid='pg_class'::regclass and d.objid=c.oid and d.deptype='e'
        join pg_extension e on e.oid=d.refobjid
        where n.nspname='graphql' and c.relname='seq_schema_version';"""
    ).decode().strip()
    if extension_sequence != "pg_graphql|seq_schema_version":
        raise RecoveryTargetError("GraphQL sequence ownership mismatch")
    return len(statements)


def _row_digest(rows: list[bytes]) -> str:
    return hashlib.sha256(b"".join(row + b"\n" for row in sorted(rows))).hexdigest()


def _verify_rows(archive: bytes) -> tuple[int, int]:
    expected = parse_copy_stream(_render(["--data-only", "--file=-"], archive))
    marker = "DEVISIA_RECOVERY_TABLE_" + secrets.token_hex(12) + "_"
    headers: dict[str, str] = {}
    for line in _render(["--data-only", "--file=-"], archive).splitlines():
        if line.startswith(b"COPY ") and line.endswith(b" FROM stdin;"):
            header = line[5 : -len(b" FROM stdin;")].decode()
            headers[header.split(" (", 1)[0]] = header
    query = (
        "SET default_transaction_read_only=on; SET DateStyle='ISO'; SET TimeZone='UTC'; "
        "SET extra_float_digits=3; SET bytea_output='hex'; SET search_path=pg_catalog;\n"
    )
    for name, header in headers.items():
        query += f"\\echo {marker}{name}\nCOPY {header} TO STDOUT;\n"
    output = _sql(query)
    actual: dict[str, list[bytes]] = {}
    active: str | None = None
    for line in output.splitlines():
        if line.startswith(marker.encode()):
            active = line[len(marker) :].decode()
            actual[active] = []
        elif active is not None:
            actual[active].append(line)
    mismatches = [
        name
        for name, rows in expected.items()
        if name not in actual or _row_digest(rows) != _row_digest(actual[name])
    ]
    if mismatches:
        raise RecoveryTargetError("restored table data mismatch")
    return len(expected), sum(len(rows) for rows in expected.values())


def _verify_catalog_and_business(profile_path: Path, profile_name: str) -> dict[str, Any]:
    profile = load_profile(profile_path, profile_name)
    versions = parse_versions(
        _sql(
            "SELECT version FROM supabase_migrations.schema_migrations ORDER BY version;"
        ).decode()
    )
    forbidden = set(versions) & set(profile.forbidden_versions)
    if forbidden or versions != profile.versions:
        raise RecoveryTargetError("restored migration registry mismatch")

    catalog = json.loads(
        _sql(
            """select json_build_object(
              'public_tables',(select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p')),
              'rls_tables',(select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p') and c.relrowsecurity),
              'policies',(select count(*) from pg_policy p join pg_class c on c.oid=p.polrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','private')),
              'functions',(select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private')),
              'security_definer',(select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') and p.prosecdef),
              'relation_acl',(select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','private') and c.relacl is not null)
            );"""
        )
    )
    if min(catalog.values()) <= 0:
        raise RecoveryTargetError("restored catalog security objects are incomplete")

    financial_function = _sql(
        "SELECT to_regprocedure('private.calculate_job_financial_summary(public.jobs)') IS NOT NULL;"
    ).strip() == b"t"
    if financial_function:
        finances = json.loads(
            _sql(
                """with audited as (select j as job,
            b.sold_total_ht_cents+coalesce((select sum(sold_delta_cents) from public.job_change_orders where job_id=j.id and status='approved'),0) as sold,
            j.initial_budget_cents+coalesce((select sum(planned_cost_delta_cents) from public.job_change_orders where job_id=j.id and status='approved'),0) as budget,
            coalesce((select sum(amount_ht_cents) from public.job_cost_entries where job_id=j.id),0)+coalesce((select sum(round(minutes::numeric*hourly_cost_cents_snapshot/60)) from public.time_entries where job_id=j.id),0) as actual
            from public.jobs j join public.job_budget_snapshots b on b.job_id=j.id and b.version=1)
            select json_build_object('jobs',count(*),'mismatches',count(*) filter(where row(sold,budget,actual,sold-budget,sold-actual) is distinct from row(f.revised_sold_total_ht_cents,f.revised_budget_cents,f.actual_cost_cents,f.planned_margin_cents,f.current_margin_cents)))
            from audited cross join lateral private.calculate_job_financial_summary(job) f;"""
            )
        )
        if finances["mismatches"] != 0:
            raise RecoveryTargetError("financial integrity mismatch")
        finances["verification"] = "independent-calculation"
    else:
        finances = json.loads(
            _sql(
                """select json_build_object(
                'jobs',(select count(*) from public.jobs),
                'budget_snapshots',(select count(*) from public.job_budget_snapshots),
                'change_orders',(select count(*) from public.job_change_orders),
                'cost_entries',(select count(*) from public.job_cost_entries),
                'time_entries',(select count(*) from public.time_entries)
                );"""
            )
        )
        finances["verification"] = "full-archive-row-digest"
    return {
        "migrations": {
            "profile": profile_name,
            "count": len(versions),
            "versions_sha256": hashlib.sha256(
                "\n".join(versions).encode()
            ).hexdigest(),
        },
        "catalog": catalog,
        "finances": finances,
    }


def restore_and_verify(args: argparse.Namespace) -> dict[str, Any]:
    from scripts.backup.recovery_envelope import decrypt_backup_archives

    backup = args.backup.resolve()
    envelope = args.envelope.resolve()
    private_key = args.identity.resolve()
    passphrase_link = os.readlink(f"/proc/self/fd/{args.passphrase_fd}")
    passphrase_mount = (
        "tmpfs"
        if passphrase_link.startswith(("pipe:[", "socket:["))
        else _mount_type(Path(passphrase_link))
    )
    validate_runtime_evidence(
        swaps="\n".join(Path("/proc/swaps").read_text().splitlines()[1:]),
        default_routes=_default_routes(),
        network_interfaces=tuple(path.name for path in Path("/sys/class/net").iterdir()),
        mount_types=_runtime_mount_types(
            backup, envelope, private_key, BASE.parent, passphrase_mount
        ),
        dpapi_present=(backup / "key.dpapi").exists(),
        uid=os.geteuid(),
    )
    with os.fdopen(os.dup(args.passphrase_fd), "rb") as stream:
        passphrase = stream.readline().rstrip(b"\r\n")
    archives = decrypt_backup_archives(
        backup,
        envelope,
        private_key,
        passphrase,
    )
    del passphrase
    database_archive = archives["database.dump"]
    roles_archive = archives["roles.sql"]
    toc_entries = len(
        [
            line
            for line in _render(["--list"], database_archive).decode().splitlines()
            if re.match(r"^\d+;", line)
        ]
    )
    started = False
    try:
        _start_target()
        started = True
        _target_guard()
        role_count = _restore_roles(roles_archive)
        restored_toc = _restore_database(database_archive)
        metadata_count = _restore_database_metadata(database_archive)
        table_count, row_count = _verify_rows(database_archive)
        security = _verify_catalog_and_business(args.profiles, args.profile)
        if restored_toc != toc_entries:
            raise RecoveryTargetError("restored TOC count mismatch")
        return {
            "verified": True,
            "network": "none",
            "swap": False,
            "tmpfs": True,
            "dpapi_available": False,
            "postgres_major": 17,
            "toc_entries": toc_entries,
            "database_metadata_entries": metadata_count,
            "tables": table_count,
            "rows": row_count,
            "roles_in_archive": role_count,
            **security,
        }
    finally:
        if started:
            _stop_target()
        del database_archive
        del roles_archive
        del archives


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser()
    parser.add_argument("--backup", type=Path, required=True)
    parser.add_argument("--envelope", type=Path, required=True)
    parser.add_argument("--identity", type=Path, required=True)
    parser.add_argument("--profiles", type=Path, required=True)
    parser.add_argument("--profile", required=True)
    parser.add_argument("--passphrase-fd", type=int, default=0)
    return parser


def main(argv: list[str] | None = None) -> int:
    try:
        result = restore_and_verify(_parser().parse_args(argv))
        print(json.dumps(result, sort_keys=True))
        return 0
    except (RecoveryTargetError, OSError, ValueError) as error:
        print(f"isolated recovery failed: {error}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
