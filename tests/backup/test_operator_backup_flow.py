import pathlib
import sys
import tempfile
import unittest


ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "backup"))

from migration_guard import load_profile  # noqa: E402
from operator_backup_flow import capture_database_archive  # noqa: E402


PROFILES = ROOT / "scripts" / "backup" / "migration_profiles.json"


def migration_copy(versions):
    rows = "\n".join(f"{version}\t[]\tname" for version in versions)
    return (
        "COPY supabase_migrations.schema_migrations "
        "(version, statements, name) FROM stdin;\n"
        + rows
        + "\n\\.\n"
    ).encode()


class OperatorBackupFlowTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.profile = load_profile(PROFILES, "production_p0b_p1")

    def test_valid_snapshot_checks_live_before_dump_inside_dump_and_live_after(self):
        calls = []
        live_versions = ("\n".join(self.profile.versions) + "\n").encode()
        responses = iter(
            [
                b"postgres|postgres|t|t|t\n",
                b"SSL connection (protocol: TLSv1.3)\n",
                live_versions,
                b"PGDMP synthetic",
                migration_copy(self.profile.versions),
                b"postgres|postgres|t|t|t\n",
                b"SSL connection (protocol: TLSv1.3)\n",
                live_versions,
            ]
        )

        def run(binary, args, input_data=None):
            calls.append((binary, tuple(args), input_data))
            return next(responses)

        result = capture_database_archive(
            run=run,
            profiles_path=PROFILES,
            profile_name="production_p0b_p1",
            project="fwuwzoxanrmsobwfnbxe",
        )
        self.assertEqual(result.archive_registry["count"], 42)
        self.assertTrue(result.database.startswith(b"PGDMP"))
        self.assertEqual([call[0] for call in calls].count("psql.exe"), 6)
        self.assertEqual([call[0] for call in calls].count("pg_dump.exe"), 1)
        self.assertEqual([call[0] for call in calls].count("pg_restore.exe"), 1)

    def test_phase_two_injected_into_dump_after_clean_precheck_stops_before_success(self):
        calls = []
        live_versions = ("\n".join(self.profile.versions) + "\n").encode()
        archive_versions = self.profile.versions + ("20261123140000",)
        responses = iter(
            [
                b"postgres|postgres|t|t|t\n",
                b"SSL connection (protocol: TLSv1.3)\n",
                live_versions,
                b"PGDMP synthetic",
                migration_copy(archive_versions),
            ]
        )

        def run(binary, args, input_data=None):
            calls.append((binary, tuple(args), input_data))
            return next(responses)

        with tempfile.TemporaryDirectory() as empty_destination:
            with self.assertRaisesRegex(RuntimeError, "forbidden.*20261123140000"):
                capture_database_archive(
                    run=run,
                    profiles_path=PROFILES,
                    profile_name="production_p0b_p1",
                    project="fwuwzoxanrmsobwfnbxe",
                )
            self.assertEqual(list(pathlib.Path(empty_destination).iterdir()), [])

        self.assertNotIn("pg_dumpall.exe", [call[0] for call in calls])
        self.assertEqual(calls[-1][0], "pg_restore.exe")


if __name__ == "__main__":
    unittest.main()
