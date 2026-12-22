"""The read-only diagnosis of existing quotes, checked against the database rule. Synthetic data only."""
import json
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[2] / 'scripts/quotes/diagnostic-couts-incomplets.sql'
STATE = "select md5(string_agg(to_jsonb(e)::text, '' order by e.id)) from public.estimates e;"
RULE = """select jsonb_object_agg(e.id, private.quote_cost_coverage(e.id)) from public.estimates e where estimate_kind = 'quote';"""


def run(pg, database):
    before = pg.run(database, sql=STATE, capture=True).stdout.strip()
    report = json.loads(pg.run(database, path=SCRIPT, capture=True).stdout)
    rule = json.loads(pg.run(database, sql=RULE, capture=True).stdout)
    if pg.run(database, sql=STATE, capture=True).stdout.strip() != before:
        raise RuntimeError('The diagnosis changed a quote')
    expected = {}
    for quote, coverage in rule.items():
        verdict = {'unknown': 'inconnu', 'partial': 'partiel'}.get(coverage['status'], 'a_verifier' if coverage['zero_cost_lines'] else 'complet')
        if verdict != 'complet':
            expected[quote] = verdict
    found = {entry['devis']: entry['classement'] for entry in report['devis']}
    if found != expected:
        raise RuntimeError(f'Diagnosis {found} differs from the database rule {expected}')
    if {'inconnu', 'partiel'} - set(found.values()) or not report['budgets_errones']:
        raise RuntimeError('The synthetic data no longer covers every case')
    if sum(row['devis'] for row in report['synthese']) != len(rule):
        raise RuntimeError('Some quotes are missing from the summary')
    print(f"OK coûts V2.6 diagnostic en lecture seule : {len(rule)} devis classés, {len(found)} à reprendre, "
          f"{report['budgets_errones']} budgets de chantier non fiables.", flush=True)
