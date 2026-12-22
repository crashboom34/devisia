"""Double submission of the V2.6 quote actions on independent PostgreSQL sessions. Disposable database only."""

from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import runpy
import time

HARNESS = runpy.run_path(str(Path(__file__).with_name('commercial-concurrency.py')))
one_line, wait_for_lock = HARNESS['one_line'], HARNESS['wait_for_lock']
ADMIN, BUSINESS = HARNESS['ADMIN'], HARNESS['BUSINESS']
PROJECT = '13700000-0000-4000-9000-000000000003'
TARGET = '13700000-0000-4000-9000-000000000013'
IMPORT_ID = '26000000-0000-4000-b000-000000000001'
COPY_ID = '26000000-0000-4000-b000-000000000002'
FEATURES = ('library_assemblies', 'quote_gap_review', 'quote_pdf_import')
IMPORT = f"""select public.import_pdf_quote('{PROJECT}','{IMPORT_ID}','Reprise concurrente',
  '[{{"name":"Lot","items":[{{"poste":"Dépose","quantity":2,"unit":"u","unit_price_ht":50,"tva_percent":20}}]}}]',
  '{{"file_name":"a.pdf","page_count":1,"sha256":"{'a' * 64}","document_total_ht":100}}');"""
COPY = f"select public.duplicate_quote('{IMPORT_ID}','Copie concurrente','{COPY_ID}','{TARGET}');"
RENAME = f"""with saved as (update public.estimates set quote_title='Édition tardive'
  where id='{COPY_ID}' and quote_status='draft' and revision=(REVISION) returning 1) select count(*) from saved;"""


def session(name, sql, actor=BUSINESS, hold=False):
    return f"""set application_name to '{name}';
      set role authenticated;
      set request.jwt.claims to '{{"sub":"{actor}","role":"authenticated"}}';
      set statement_timeout to '20s';
      begin; {sql} {"select pg_sleep(3);" if hold else ""} commit;"""


def race(pg, database, label, first, second):
    """Runs `second` while `first` still holds its transaction; returns the output of the second session."""
    with ThreadPoolExecutor(max_workers=2) as pool:
        holder = pool.submit(one_line, pg, database, session('v26_holder', first, hold=True))
        deadline = time.monotonic() + 8
        while one_line(pg, database, "select exists(select from pg_stat_activity where application_name='v26_holder' and query like '%pg_sleep%' and state='active' and wait_event='PgSleep');") != 't':
            if time.monotonic() > deadline or holder.done():
                holder.result()
                raise RuntimeError(f'{label}: the first session never held its transaction')
            time.sleep(0.05)
        waiter = pool.submit(one_line, pg, database, session('v26_waiter', second))
        if not wait_for_lock(pg, database, waiter, 'v26_waiter', 'v26_holder'):
            raise RuntimeError(f'{label}: the second session did not wait for the first')
        holder.result()
        return waiter.result()


def run(pg, database):
    for feature in FEATURES:
        for change in (f'{{"type":"mode","feature_key":"{feature}","mode":"beta"}}',
                       f'{{"type":"override","organization_id":"{BUSINESS}","feature_keys":["{feature}"],"effect":"allow"}}'):
            one_line(pg, database, session('v26_setup', f"""select public.apply_commercial_change_admin('{change}',
              public.preview_commercial_change_admin('{change}')->>'token','Témoin de concurrence V2.6');""", ADMIN))

    if IMPORT_ID not in race(pg, database, 'import', IMPORT, IMPORT):
        raise RuntimeError('The repeated import did not return the first quote')
    race(pg, database, 'copy', COPY, COPY)
    rows = one_line(pg, database, f"""select count(*) filter (where id='{IMPORT_ID}'), count(*) filter (where quote_title='Reprise concurrente'),
      count(*) filter (where id='{COPY_ID}'), count(*) filter (where quote_title='Copie concurrente') from public.estimates;""")
    if rows != '1|1|1|1':
        raise RuntimeError(f'Double submission created duplicates: {rows}')
    print('OK V2.6 Two concurrent imports and two concurrent copies create one quote each.', flush=True)

    revision = one_line(pg, database, f"select revision from public.estimates where id='{COPY_ID}';")
    late = race(pg, database, 'accept', f"select public.accept_estimate_and_create_job('{COPY_ID}');", RENAME.replace('REVISION', revision))
    state = one_line(pg, database, f"select quote_status, quote_title from public.estimates where id='{COPY_ID}';")
    if state != 'accepted|Copie concurrente' or late.splitlines()[-1] != '0':
        raise RuntimeError(f'A late edit changed an accepted quote: {state} / {late}')
    print('OK V2.6 An edit racing with the acceptance changes nothing.', flush=True)
