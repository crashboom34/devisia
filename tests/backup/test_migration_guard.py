import json
import pathlib
import sys
import unittest


ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "backup"))

from migration_guard import (  # noqa: E402
    MIGRATION_QUERY,
    MigrationGuardError,
    load_profile,
    parse_connection_info,
    parse_identity,
    parse_pg_restore_versions,
    parse_versions,
    validate_connection_config,
    validate_operator_registry,
    validate_migration_state,
)


PROFILES = ROOT / "scripts" / "backup" / "migration_profiles.json"
ISOLATE_PROFILES = ROOT / "scripts" / "backup" / "migration_profiles_isolat.json"


class MigrationGuardTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pre_release = load_profile(PROFILES, "pre_release_20261129")
        cls.production = load_profile(PROFILES, "production_p0b_p1")

    def test_plans_scan_queue_profile_is_additive_and_keeps_financial_phase_two_forbidden(self):
        baseline = load_profile(PROFILES, "production_v1_2_20261207")
        candidate = load_profile(PROFILES, "candidate_plans_v1_3_6")
        quote_documents = load_profile(PROFILES, "candidate_plans_v1_3_6_quote_documents")
        expected = (
            *baseline.versions,
            "20261204120000", "20261204133000", "20261204150000",
            "20261204170000", "20261204180000", "20261204190000",
            "20261204200000", "20261204210000", "20261206100000",
            "20261206110000", "20261207100000", "20261209120000",
        )
        self.assertEqual(len(baseline.versions), 48)
        self.assertEqual(baseline.versions[-1], "20261203143000")
        self.assertEqual(candidate.versions, expected)
        self.assertIn("20261123140000", candidate.forbidden_versions)
        self.assertEqual(quote_documents.versions, (*expected, "20261212165529"))
        self.assertEqual(quote_documents.forbidden_versions, candidate.forbidden_versions)
        for version in quote_documents.versions[48:]:
            self.assertEqual(len(list((ROOT / "supabase" / "migrations").glob(f"{version}_*.sql"))), 1)

    def test_commercial_candidate_adds_only_two_versions_to_production_61(self):
        base = load_profile(PROFILES, "candidate_plans_v1_3_6_quote_documents")
        new = load_profile(PROFILES, "candidate_commercial_v1_3_7")
        self.assertEqual(len(new.versions), 63)
        self.assertEqual(new.versions, (*base.versions, "20261213130000", "20261213131000"))
        self.assertIn("20261123140000", new.forbidden_versions)
        self.assertNotIn("20261212171405", new.versions)
        for version in new.versions[-2:]:
            self.assertEqual(len(list((ROOT / "supabase" / "migrations").glob(f"{version}_*.sql"))), 1)

    def test_commercial_batch_adds_one_version_to_unchanged_63(self):
        previous = load_profile(PROFILES, "candidate_commercial_v1_3_7")
        final = load_profile(PROFILES, "candidate_commercial_v1_3_7_batch")
        self.assertEqual(len(final.versions), 64)
        self.assertEqual(final.versions, (*previous.versions, "20261213160000"))
        self.assertEqual(final.forbidden_versions, previous.forbidden_versions)
        self.assertNotIn("20261212171405", final.versions)
        versions = list((ROOT / "supabase" / "migrations").glob("20261213160000_*.sql"))
        self.assertEqual([path.name for path in versions], ["20261213160000_commercial_impact_batch.sql"])
        for invalid in [previous.versions, (*final.versions[:-1], "20261212171405"), (*final.versions, "20261123140000")]:
            with self.assertRaises(MigrationGuardError):
                validate_migration_state(
                    project=final.project,
                    identity=parse_identity("postgres|postgres|t|t|t\n"),
                    versions=invalid,
                    profile=final,
                )

    def test_workspace_candidate_has_six_explicit_additions_and_no_alias(self):
        baseline = load_profile(PROFILES, "candidate_commercial_v1_3_7_batch")
        candidate = load_profile(PROFILES, "candidate_workspace_v1_3_8")
        added = ("20261214080000", "20261214081000", "20261214092000", "20261214100000", "20261214103000", "20261214110000")
        self.assertEqual(candidate.versions, (*baseline.versions, *added))
        self.assertEqual(len(candidate.versions), 70)
        self.assertEqual(candidate.forbidden_versions, baseline.forbidden_versions)
        self.assertNotIn("20261212171405", candidate.versions)
        for version in added:
            self.assertEqual(len(list((ROOT / "supabase" / "migrations").glob(f"{version}_*.sql"))), 1)

    def test_workspace_quota_fix_keeps_the_70_checkpoint_and_requires_the_71st_version(self):
        baseline = load_profile(PROFILES, "candidate_commercial_v1_3_7_batch")
        checkpoint = load_profile(PROFILES, "candidate_workspace_v1_3_8")
        fixed = load_profile(PROFILES, "candidate_workspace_v1_3_8_quota_separated")
        version = "20261214113000"
        self.assertEqual(len(fixed.versions), 71)
        self.assertEqual(fixed.versions, (*checkpoint.versions, version))
        self.assertEqual(fixed.versions[:64], baseline.versions)
        self.assertEqual(fixed.forbidden_versions, baseline.forbidden_versions)
        self.assertEqual(len(list((ROOT / "supabase" / "migrations").glob(f"{version}_*.sql"))), 1)
        identity = parse_identity("postgres|postgres|t|t|t\n")
        for profile in (baseline, checkpoint, fixed):
            for other in (baseline, checkpoint, fixed):
                if profile is not other:
                    with self.subTest(profile=profile.name, other=other.name), self.assertRaises(MigrationGuardError):
                        validate_migration_state(
                            project=profile.project, identity=identity, versions=other.versions, profile=profile,
                        )

    def test_quote_duplication_candidate_adds_only_the_target_project_version(self):
        production = load_profile(PROFILES, "candidate_workspace_v1_3_8_quota_separated")
        candidate = load_profile(PROFILES, "candidate_quote_duplication_v2_2")
        version = "20261221120000"
        self.assertEqual(len(candidate.versions), 72)
        self.assertEqual(candidate.versions, (*production.versions, version))
        self.assertEqual(candidate.forbidden_versions, production.forbidden_versions)
        self.assertEqual(len(list((ROOT / "supabase" / "migrations").glob(f"{version}_*.sql"))), 1)
        identity = parse_identity("postgres|postgres|t|t|t\n")
        with self.assertRaises(MigrationGuardError):
            validate_migration_state(
                project=candidate.project, identity=identity, versions=production.versions, profile=candidate,
            )
        result = validate_migration_state(
            project=candidate.project, identity=identity, versions=candidate.versions, profile=candidate,
        )
        self.assertEqual(result["count"], 72)
        self.assertEqual(result["last"], version)

    def test_library_assemblies_candidate_adds_only_the_library_version(self):
        production = load_profile(PROFILES, "candidate_workspace_v1_3_8_quota_separated")
        candidate = load_profile(PROFILES, "candidate_library_assemblies_v2_3")
        version = "20261221130000"
        self.assertEqual(len(candidate.versions), 72)
        self.assertEqual(candidate.versions, (*production.versions, version))
        self.assertEqual(candidate.forbidden_versions, production.forbidden_versions)
        self.assertEqual(len(list((ROOT / "supabase" / "migrations").glob(f"{version}_*.sql"))), 1)
        identity = parse_identity("postgres|postgres|t|t|t\n")
        with self.assertRaises(MigrationGuardError):
            validate_migration_state(
                project=candidate.project, identity=identity, versions=production.versions, profile=candidate,
            )
        result = validate_migration_state(
            project=candidate.project, identity=identity, versions=candidate.versions, profile=candidate,
        )
        self.assertEqual(result["count"], 72)
        self.assertEqual(result["last"], version)

    def test_quote_pdf_import_candidate_adds_only_the_import_version(self):
        production = load_profile(PROFILES, "candidate_workspace_v1_3_8_quota_separated")
        candidate = load_profile(PROFILES, "candidate_quote_pdf_import_v2_6")
        version = "20261221150000"
        self.assertEqual(len(candidate.versions), 72)
        self.assertEqual(candidate.versions, (*production.versions, version))
        self.assertEqual(candidate.forbidden_versions, production.forbidden_versions)
        self.assertEqual(len(list((ROOT / "supabase" / "migrations").glob(f"{version}_*.sql"))), 1)
        identity = parse_identity("postgres|postgres|t|t|t\n")
        with self.assertRaises(MigrationGuardError):
            validate_migration_state(
                project=candidate.project, identity=identity, versions=production.versions, profile=candidate,
            )
        result = validate_migration_state(
            project=candidate.project, identity=identity, versions=candidate.versions, profile=candidate,
        )
        self.assertEqual(result["count"], 72)
        self.assertEqual(result["last"], version)

    def test_quote_gap_review_candidate_stacks_on_the_library(self):
        library = load_profile(PROFILES, "candidate_library_assemblies_v2_3")
        candidate = load_profile(PROFILES, "candidate_quote_gap_review_v2_5")
        version = "20261221140000"
        self.assertEqual(len(candidate.versions), 73)
        self.assertEqual(candidate.versions, (*library.versions, version))
        self.assertEqual(candidate.forbidden_versions, library.forbidden_versions)
        self.assertEqual(len(list((ROOT / "supabase" / "migrations").glob(f"{version}_*.sql"))), 1)
        identity = parse_identity("postgres|postgres|t|t|t\n")
        with self.assertRaises(MigrationGuardError):
            validate_migration_state(
                project=candidate.project, identity=identity, versions=library.versions, profile=candidate,
            )
        result = validate_migration_state(
            project=candidate.project, identity=identity, versions=candidate.versions, profile=candidate,
        )
        self.assertEqual(result["count"], 73)
        self.assertEqual(result["last"], version)

    def test_consolidation_v2_6_is_exactly_the_union_of_the_candidates(self):
        production = load_profile(PROFILES, "candidate_workspace_v1_3_8_quota_separated")
        candidate = load_profile(PROFILES, "candidate_consolidation_v2_6")
        parts = [load_profile(PROFILES, name) for name in (
            "candidate_quote_duplication_v2_2", "candidate_library_assemblies_v2_3",
            "candidate_quote_gap_review_v2_5", "candidate_quote_pdf_import_v2_6")]
        added = sorted({version for part in parts for version in part.versions} - set(production.versions))
        # Written on the consolidation itself: confidentiality of internal costs, then their coverage.
        added += ["20261222100000", "20261222110000"]
        self.assertEqual(len(candidate.versions), 77)
        self.assertEqual(candidate.versions, (*production.versions, *added))
        self.assertEqual(candidate.forbidden_versions, production.forbidden_versions)
        identity = parse_identity("postgres|postgres|t|t|t\n")
        # Neither production nor any partial candidate passes for the consolidation.
        for other in (production, *parts):
            with self.subTest(other=other.name), self.assertRaises(MigrationGuardError):
                validate_migration_state(
                    project=candidate.project, identity=identity, versions=other.versions, profile=candidate,
                )

    def test_isolate_profiles_differ_from_production_by_the_two_known_gaps_only(self):
        production = load_profile(PROFILES, "candidate_workspace_v1_3_8_quota_separated")
        candidate = load_profile(PROFILES, "candidate_consolidation_v2_6")
        before = load_profile(ISOLATE_PROFILES, "isolat_before_v2_6")
        after = load_profile(ISOLATE_PROFILES, "isolat_after_v2_6")
        self.assertEqual((len(before.versions), len(after.versions)), (72, 78))
        self.assertEqual(set(production.versions) - set(before.versions), {"20261212165529"})
        self.assertEqual(set(before.versions) - set(production.versions), {"20261212171405", "20261215100000"})
        # The same six migrations, in the same order, as the production candidate.
        self.assertEqual(after.versions, (*before.versions, *candidate.versions[71:]))

    def test_isolate_and_production_profiles_never_replace_each_other(self):
        identity = parse_identity("postgres|postgres|t|t|t\n")
        before = load_profile(ISOLATE_PROFILES, "isolat_before_v2_6")
        after = load_profile(ISOLATE_PROFILES, "isolat_after_v2_6")
        candidate = load_profile(PROFILES, "candidate_consolidation_v2_6")
        self.assertEqual((before.project, after.project), ("vibvekzkhadsiabfvhkp",) * 2)

        def verify(profile, versions, project=None):
            return validate_migration_state(
                project=project or profile.project, identity=identity, versions=versions, profile=profile,
            )

        self.assertEqual(verify(before, before.versions)["count"], 72)
        self.assertEqual(verify(after, after.versions)["count"], 78)
        for profile, versions, project in (
            (before, before.versions, "fwuwzoxanrmsobwfnbxe"), (after, after.versions, "fwuwzoxanrmsobwfnbxe"),
            (candidate, candidate.versions, "vibvekzkhadsiabfvhkp"),
            (after, candidate.versions, None), (candidate, after.versions, None),
            (before, after.versions, None), (after, before.versions, None), (after, after.versions[:-1], None),
        ):
            with self.subTest(profile=profile.name, count=len(versions)), self.assertRaises(MigrationGuardError):
                verify(profile, versions, project)
        # `supabase db push` would replay the quote document correction under its repository number.
        replayed = sorted({*before.versions, "20261212165529"})
        with self.assertRaisesRegex(MigrationGuardError, "forbidden"):
            verify(before, replayed)

    def test_production_profile_requires_the_exact_42_version_sequence(self):
        actual = list(self.production.versions)
        result = validate_migration_state(
            project="fwuwzoxanrmsobwfnbxe",
            identity=parse_identity("postgres|postgres|t|t|t\n"),
            versions=actual,
            profile=self.production,
        )
        self.assertEqual(result["count"], 42)
        self.assertEqual(result["profile"], "production_p0b_p1")
        self.assertEqual(result["last"], "20261123130000")

    def test_ai_candidate_accepts_only_the_expected_44_version_sequence(self):
        profile = load_profile(PROFILES, "candidate_ai_control_v1")
        expected = (*self.production.versions, "20261201120000", "20261201120100")
        self.assertEqual(profile.versions, expected)
        identity = parse_identity("postgres|postgres|t|t|t")

        def verify(versions):
            return validate_migration_state(
                project=profile.project, identity=identity, versions=versions, profile=profile,
            )

        self.assertEqual(verify(expected)["count"], 44)
        for incomplete in (expected[:-1], self.production.versions):
            with self.subTest(count=len(incomplete)), self.assertRaises(MigrationGuardError):
                verify(incomplete)
        with self.assertRaisesRegex(MigrationGuardError, "forbidden"):
            verify(sorted((*expected, "20261123140000")))
        with self.assertRaises(MigrationGuardError):
            self._validate_production(expected)

    def test_commercial_ai_candidate_requires_the_corrective_45th_version(self):
        historical = load_profile(PROFILES, "candidate_ai_control_v1")
        profile = load_profile(PROFILES, "candidate_ai_control_v1_1_commercial")
        expected = (*historical.versions, "20261202120000")
        self.assertEqual(profile.versions, expected)
        identity = parse_identity("postgres|postgres|t|t|t")

        result = validate_migration_state(
            project=profile.project,
            identity=identity,
            versions=expected,
            profile=profile,
        )
        self.assertEqual(result["count"], 45)
        self.assertEqual(result["last"], "20261202120000")
        with self.assertRaises(MigrationGuardError):
            validate_migration_state(
                project=profile.project,
                identity=identity,
                versions=historical.versions,
                profile=profile,
            )
        with self.assertRaisesRegex(MigrationGuardError, "forbidden"):
            validate_migration_state(
                project=profile.project,
                identity=identity,
                versions=sorted((*expected, "20261123140000")),
                profile=profile,
            )

    def test_compatible_commercial_candidate_inserts_the_prerequisite_before_ai_control(self):
        historical = load_profile(PROFILES, "candidate_ai_control_v1_1_commercial")
        profile = load_profile(PROFILES, "candidate_ai_control_v1_1_commercial_compatible")
        expected = (
            *self.production.versions,
            "20261201115900",
            "20261201120000",
            "20261201120100",
            "20261202120000",
        )
        self.assertEqual(len(historical.versions), 45)
        self.assertNotIn("20261201115900", historical.versions)
        self.assertEqual(profile.versions, expected)

        result = validate_migration_state(
            project=profile.project,
            identity=parse_identity("postgres|postgres|t|t|t"),
            versions=expected,
            profile=profile,
        )
        self.assertEqual(result["count"], 46)
        self.assertEqual(result["last"], "20261202120000")

        for incomplete in (historical.versions, self.production.versions, expected[:-1]):
            with self.subTest(count=len(incomplete)), self.assertRaises(MigrationGuardError):
                validate_migration_state(
                    project=profile.project,
                    identity=parse_identity("postgres|postgres|t|t|t"),
                    versions=incomplete,
                    profile=profile,
                )

    def test_final_commercial_candidate_adds_the_null_premium_rpc_correction(self):
        historical = load_profile(PROFILES, "candidate_ai_control_v1_1_commercial_compatible")
        profile = load_profile(PROFILES, "candidate_ai_control_v1_1_commercial_final")
        expected = (*historical.versions, "20261202130000")
        self.assertEqual(len(historical.versions), 46)
        self.assertEqual(profile.versions, expected)

        result = validate_migration_state(
            project=profile.project,
            identity=parse_identity("postgres|postgres|t|t|t"),
            versions=expected,
            profile=profile,
        )
        self.assertEqual(result["count"], 47)
        self.assertEqual(result["last"], "20261202130000")
        with self.assertRaises(MigrationGuardError):
            validate_migration_state(
                project=profile.project,
                identity=parse_identity("postgres|postgres|t|t|t"),
                versions=historical.versions,
                profile=profile,
            )

    def test_pre_release_snapshot_profile_remains_valid_for_the_40_version_archive(self):
        result = validate_migration_state(
            project="fwuwzoxanrmsobwfnbxe",
            identity=parse_identity("postgres|postgres|t|t|t"),
            versions=list(self.pre_release.versions),
            profile=self.pre_release,
        )
        self.assertEqual(result["count"], 40)
        self.assertEqual(result["last"], "20261010143718")

    def test_missing_release_version_is_rejected(self):
        actual = list(self.production.versions)
        actual.remove("20261122120000")
        with self.assertRaisesRegex(MigrationGuardError, "missing.*20261122120000"):
            self._validate_production(actual)

    def test_replaced_version_is_rejected_even_when_count_remains_42(self):
        actual = list(self.production.versions)
        actual[12] = "20251107112821"
        with self.assertRaisesRegex(MigrationGuardError, "unexpected.*20251107112821"):
            self._validate_production(actual)

    def test_extra_version_is_rejected(self):
        actual = list(self.production.versions) + ["20990101000000"]
        with self.assertRaisesRegex(MigrationGuardError, "unexpected.*20990101000000"):
            self._validate_production(actual)

    def test_phase_two_is_rejected_with_a_specific_error(self):
        actual = list(self.production.versions) + ["20261123140000"]
        with self.assertRaisesRegex(MigrationGuardError, "forbidden.*20261123140000"):
            self._validate_production(actual)

    def test_duplicate_and_out_of_order_versions_are_rejected(self):
        with self.assertRaisesRegex(MigrationGuardError, "duplicate"):
            parse_versions("20261122120000\n20261122120000\n")
        with self.assertRaisesRegex(MigrationGuardError, "strictly increasing"):
            parse_versions("20261123130000\n20261122120000\n")

    def test_invalid_version_text_is_rejected(self):
        with self.assertRaisesRegex(MigrationGuardError, "14 digits"):
            parse_versions("20261122120000\nDROP TABLE\n")

    def test_identity_requires_postgres_17_tls_and_expected_database(self):
        for value in (
            "other|postgres|t|t|t",
            "postgres|other|t|t|t",
            "postgres|postgres|f|t|t",
            "postgres|postgres|t|f|t",
            "postgres|postgres|t|t|f",
        ):
            with self.subTest(value=value):
                with self.assertRaises(MigrationGuardError):
                    self._validate_production(
                        list(self.production.versions), identity=parse_identity(value)
                    )

    def test_wrong_project_is_rejected(self):
        with self.assertRaisesRegex(MigrationGuardError, "project"):
            validate_migration_state(
                project="wrong-project",
                identity=parse_identity("postgres|postgres|t|t|t"),
                versions=list(self.production.versions),
                profile=self.production,
            )

    def test_query_reads_versions_in_deterministic_order(self):
        normalized = " ".join(MIGRATION_QUERY.lower().split())
        self.assertIn("select version", normalized)
        self.assertIn("from supabase_migrations.schema_migrations", normalized)
        self.assertIn("order by version", normalized)
        self.assertIn("set transaction read only", normalized)

    def test_connection_config_binds_project_host_user_ca_and_read_only_mode(self):
        validate_connection_config(
            {
                "PGHOST": "aws-1-eu-west-1.pooler.supabase.com",
                "PGDATABASE": "postgres",
                "PGUSER": "postgres.fwuwzoxanrmsobwfnbxe",
                "PGSSLMODE": "verify-full",
                "PGSSLROOTCERT": str(PROFILES),
                "PGOPTIONS": "-c default_transaction_read_only=on",
            },
            project="fwuwzoxanrmsobwfnbxe",
            approved_host="aws-1-eu-west-1.pooler.supabase.com",
        )

    def test_connection_config_rejects_wrong_host_user_ca_tls_or_read_only_mode(self):
        valid = {
            "PGHOST": "aws-1-eu-west-1.pooler.supabase.com",
            "PGDATABASE": "postgres",
            "PGUSER": "postgres.fwuwzoxanrmsobwfnbxe",
            "PGSSLMODE": "verify-full",
            "PGSSLROOTCERT": str(PROFILES),
            "PGOPTIONS": "-c default_transaction_read_only=on",
        }
        for field, value in (
            ("PGHOST", "other.example.com"),
            ("PGDATABASE", "other"),
            ("PGUSER", "postgres.other"),
            ("PGSSLMODE", "require"),
            ("PGSSLROOTCERT", "missing-ca.pem"),
            ("PGOPTIONS", ""),
        ):
            with self.subTest(field=field):
                candidate = dict(valid, **{field: value})
                with self.assertRaises(MigrationGuardError):
                    validate_connection_config(
                        candidate,
                        project="fwuwzoxanrmsobwfnbxe",
                        approved_host="aws-1-eu-west-1.pooler.supabase.com",
                    )

    def test_conninfo_requires_a_negotiated_ssl_connection(self):
        parse_connection_info(
            'You are connected to database "postgres". SSL connection (protocol: TLSv1.3)'
        )
        with self.assertRaisesRegex(MigrationGuardError, "negotiated SSL"):
            parse_connection_info('You are connected to database "postgres".')

    def test_operator_integration_checks_identity_conninfo_and_versions(self):
        calls = []

        def run(binary, args):
            calls.append((binary, args))
            if len(calls) == 1:
                return b"postgres|postgres|t|t|t\n"
            if len(calls) == 2:
                return b"SSL connection (protocol: TLSv1.3)\n"
            return ("\n".join(self.production.versions) + "\n").encode()

        result = validate_operator_registry(
            run=run,
            profiles_path=PROFILES,
            profile_name="production_p0b_p1",
            project="fwuwzoxanrmsobwfnbxe",
        )
        self.assertEqual(result["count"], 42)
        self.assertEqual(len(calls), 3)
        for binary, args in calls:
            self.assertEqual(binary, "psql.exe")
        self.assertEqual(calls[0][1][:5], ["-X", "-w", "-q", "-1", "-Atc"])
        self.assertEqual(calls[1][1], ["-X", "-w", "-c", r"\conninfo"])
        self.assertEqual(calls[2][1][:5], ["-X", "-w", "-q", "-1", "-Atc"])

    def test_operator_integration_stops_on_phase_two(self):
        responses = iter(
            [
                b"postgres|postgres|t|t|t\n",
                b"SSL connection (protocol: TLSv1.3)\n",
                ("\n".join(self.production.versions + ("20261123140000",)) + "\n").encode(),
            ]
        )
        with self.assertRaisesRegex(MigrationGuardError, "forbidden"):
            validate_operator_registry(
                run=lambda _binary, _args: next(responses),
                profiles_path=PROFILES,
                profile_name="production_p0b_p1",
                project="fwuwzoxanrmsobwfnbxe",
            )

    def test_archive_registry_parser_reads_only_the_migration_copy_section(self):
        sql = b"""COPY public.other (version) FROM stdin;
99999999999999
\\.
COPY supabase_migrations.schema_migrations (version, statements, name) FROM stdin;
20261122120000	[]	phase1
20261123130000	[]	p1
\\.
"""
        self.assertEqual(
            parse_pg_restore_versions(sql),
            ("20261122120000", "20261123130000"),
        )

    def test_archive_registry_parser_rejects_missing_or_duplicate_sections(self):
        with self.assertRaisesRegex(MigrationGuardError, "missing"):
            parse_pg_restore_versions(b"COPY public.other (version) FROM stdin;\n\\.\n")
        duplicate = b"""COPY supabase_migrations.schema_migrations (version) FROM stdin;
20261122120000
\\.
COPY supabase_migrations.schema_migrations (version) FROM stdin;
20261123130000
\\.
"""
        with self.assertRaisesRegex(MigrationGuardError, "multiple"):
            parse_pg_restore_versions(duplicate)

    def test_profile_file_has_no_secret_or_archive_material(self):
        data = json.loads(PROFILES.read_text(encoding="utf-8"))
        serialized = json.dumps(data).lower()
        for forbidden in ("password", "private_key", "ciphertext", "database.dump"):
            self.assertNotIn(forbidden, serialized)

    def _validate_production(self, versions, identity=None):
        return validate_migration_state(
            project="fwuwzoxanrmsobwfnbxe",
            identity=identity or parse_identity("postgres|postgres|t|t|t"),
            versions=versions,
            profile=self.production,
        )


if __name__ == "__main__":
    unittest.main()
