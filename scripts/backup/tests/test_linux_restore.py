import unittest
from pathlib import Path
from unittest.mock import call, patch

from scripts.backup.linux.restore_postgres17 import (
    RecoveryTargetError,
    _runtime_mount_types,
    classify_toc,
    parse_copy_stream,
    validate_runtime_evidence,
)


class LinuxRestoreUnitTests(unittest.TestCase):
    def test_all_sensitive_paths_are_checked_for_tmpfs(self) -> None:
        paths = tuple(Path(f'/tmp/path-{index}') for index in range(4))
        with patch(
            'scripts.backup.linux.restore_postgres17._mount_type',
            side_effect=('tmpfs',) * 4,
        ) as mount_type:
            result = _runtime_mount_types(*paths, 'tmpfs')
        self.assertEqual(result, ('tmpfs',) * 5)
        self.assertEqual(mount_type.call_args_list, [call(path) for path in paths])

    def test_linux_runbook_documents_nonpersistent_isolation(self) -> None:
        readme = (
            Path(__file__).parents[1] / 'linux' / 'README.md'
        ).read_text(encoding='utf-8')
        for contract in (
            '--network none',
            '--read-only',
            '--tmpfs /tmp:',
            '--user postgres',
            '--cap-drop all',
            '--entrypoint sleep',
            '--passphrase-fd 3',
            "awk 'NR > 1 { exit 1 }' /proc/swaps",
            'key.dpapi',
        ):
            with self.subTest(contract=contract):
                self.assertIn(contract, readme)

    def test_copy_parser_preserves_rows_and_rejects_unknown_headers(self) -> None:
        parsed = parse_copy_stream(
            b'COPY public.example (id, "value") FROM stdin;\n1\talpha\n2\tbeta\n\\.\n'
        )
        self.assertEqual(parsed, {'public.example': [b'1\talpha', b'2\tbeta']})

        with self.assertRaisesRegex(RecoveryTargetError, 'COPY header'):
            parse_copy_stream(b'COPY public.example; DROP TABLE x FROM stdin;\n\\.\n')

    def test_toc_partition_is_complete_and_platform_order_is_explicit(self) -> None:
        entries = [
            '1; 0 0 SCHEMA - extensions owner',
            '2; 0 0 SCHEMA - graphql_public owner',
            '3; 0 0 SCHEMA - graphql owner',
            '4; 0 0 FUNCTION extensions grant_pg_graphql_access() owner',
            '5; 0 0 EVENT TRIGGER - issue_pg_graphql_access owner',
            '6; 0 0 EXTENSION - pgcrypto owner',
            '7; 0 0 EXTENSION - uuid-ossp owner',
            '8; 0 0 EXTENSION - pg_stat_statements owner',
            '9; 0 0 EXTENSION - pg_graphql owner',
            '10; 0 0 TABLE public example owner',
        ]
        parts = classify_toc(entries)
        self.assertEqual([len(part) for part in parts], [5, 3, 1, 1])
        self.assertEqual(set().union(*(set(part) for part in parts)), set(entries))

    def test_runtime_rejects_swap_network_dpapi_and_non_tmpfs(self) -> None:
        validate_runtime_evidence(
            swaps='',
            default_routes='',
            network_interfaces=('lo',),
            mount_types=('tmpfs', 'tmpfs', 'tmpfs', 'tmpfs', 'tmpfs'),
            dpapi_present=False,
            uid=1000,
        )
        cases = [
            {'swaps': '/swap file', 'default_routes': '', 'network_interfaces': ('lo',), 'mount_types': ('tmpfs',) * 5, 'dpapi_present': False, 'uid': 1000},
            {'swaps': '', 'default_routes': '00000000', 'network_interfaces': ('lo',), 'mount_types': ('tmpfs',) * 5, 'dpapi_present': False, 'uid': 1000},
            {'swaps': '', 'default_routes': '', 'network_interfaces': ('lo', 'eth0'), 'mount_types': ('tmpfs',) * 5, 'dpapi_present': False, 'uid': 1000},
            {'swaps': '', 'default_routes': '', 'network_interfaces': ('lo',), 'mount_types': ('tmpfs', 'tmpfs', 'ext4', 'tmpfs', 'tmpfs'), 'dpapi_present': False, 'uid': 1000},
            {'swaps': '', 'default_routes': '', 'network_interfaces': ('lo',), 'mount_types': ('tmpfs',) * 5, 'dpapi_present': True, 'uid': 1000},
            {'swaps': '', 'default_routes': '', 'network_interfaces': ('lo',), 'mount_types': ('tmpfs',) * 5, 'dpapi_present': False, 'uid': 0},
        ]
        for evidence in cases:
            with self.subTest(evidence=evidence):
                with self.assertRaises(RecoveryTargetError):
                    validate_runtime_evidence(**evidence)


if __name__ == '__main__':
    unittest.main()
