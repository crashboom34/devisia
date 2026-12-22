"""Prepare, offline, the V2.6 migrations for the private qualification project.

Writes one guarded SQL file per migration. This script never connects to a database: applying a
file is a separate, explicitly authorized step. Each file is a single transaction that

1. refuses to start unless the registry is exactly the expected one (so production, a replayed
   file, a skipped file or a half-applied sequence all stop before any change);
2. runs the migration, extracted from Git with LF line endings and checked by SHA-256;
3. records it in supabase_migrations.schema_migrations.

    python scripts/release/prepare_isolate_migrations.py --commit <SHA> --output <new directory>
"""

from __future__ import annotations

import argparse
import hashlib
import json
import pathlib
import subprocess

REPO = pathlib.Path(__file__).resolve().parents[2]
PROFILES = REPO / "scripts" / "backup" / "migration_profiles_isolat.json"
EXPECTED = {
    "20261221120000_duplicate_quote_to_project": "6411aa2ecc7b6dad7e494239ffe5ef5b60768191dc7ca0600e6e9a21eab959e6",
    "20261221130000_library_assemblies": "95459d40fda4216f4c4e19d876bea94b82599c4a96d943f00294d2a3a2bdb5c5",
    "20261221140000_quote_gap_review_catalog": "2e41c7695d201e4a7458a4446c54af78c05ec37f4e1c252a9f1a6cfbf9195dac",
    "20261221150000_quote_pdf_import": "681f0db3affe2604f944a36dce6bf94b6a275d1e240ad1a56d6c8379ec916fa9",
    "20261222100000_internal_cost_confidentiality": "67ce071b5fb4c6b422522d130025974a2827cfb08fc48beb4fabf86160e70a33",
    "20261222110000_job_budget_cost_coverage": "00c3ba11371a7c2bd232cd3f24fc1af3f1e8763bee4ca14b1e843a6986007135",
}


def git_blob(commit: str, name: str) -> bytes:
    return subprocess.run(
        ["git", "show", f"{commit}:supabase/migrations/{name}.sql"], cwd=REPO, check=True, capture_output=True
    ).stdout


def guarded(name: str, content: bytes, registry_before: list[str]) -> str:
    version, label = name.split("_", 1)
    sql = content.decode("utf-8")
    tag = f"$migration_{version}$"
    if tag in sql or "\r" in sql:
        raise RuntimeError(f"Unexpected content in {name}")
    expected = ",".join(f"'{item}'" for item in registry_before)
    return f"""\\set ON_ERROR_STOP on
begin;
set local lock_timeout = '5s';
set local statement_timeout = '120s';
lock table supabase_migrations.schema_migrations in share row exclusive mode;
do $guard$
begin
  if (select array_agg(version::text order by version) from supabase_migrations.schema_migrations)
     is distinct from array[{expected}]::text[] then
    raise exception using errcode = '55000', message = 'ISOLATE_REGISTRY_MISMATCH before {version}';
  end if;
end;
$guard$;
{sql}
insert into supabase_migrations.schema_migrations(version, name, statements)
values ('{version}', '{label}', array[{tag}{sql}{tag}]);
commit;
"""


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--commit", required=True, help="qualified commit of the pull request")
    parser.add_argument("--output", required=True, type=pathlib.Path, help="directory to create")
    args = parser.parse_args()

    profiles = json.loads(PROFILES.read_text(encoding="utf-8"))["profiles"]
    registry = list(profiles["isolat_before_v2_6"]["versions"])
    if [*registry, *(name.split("_", 1)[0] for name in EXPECTED)] != profiles["isolat_after_v2_6"]["versions"]:
        raise RuntimeError("The profiles and the migrations disagree")

    files = []
    for position, (name, digest) in enumerate(EXPECTED.items(), start=1):
        content = git_blob(args.commit, name)
        if hashlib.sha256(content).hexdigest() != digest:
            raise RuntimeError(f"Unexpected content for {name}: stop")
        files.append((f"{position}_{name}.sql", guarded(name, content, registry)))
        registry.append(name.split("_", 1)[0])

    args.output.mkdir(parents=True)
    for name, text in files:
        (args.output / name).write_text(text, encoding="utf-8", newline="\n")
        print(f"{hashlib.sha256(text.encode()).hexdigest()}  {name}")


if __name__ == "__main__":
    main()
