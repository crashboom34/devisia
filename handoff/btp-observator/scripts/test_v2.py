from unittest import TestCase
from copy import deepcopy
from sync import tick,report,parse,read_feed,datetime,timezone,timedelta,sqlite3,json,Path,io
from analysis_btp import windows,basket,margin,compare
import csv

class V2(TestCase):
    def setUp(self):
        self.data=json.loads((Path(__file__).resolve().parents[1]/'references/demo.json').read_text())
        self.rows=self.data['records'][:2]
        self.q=self.data['request']
        self.c=dict(org='TEST',supplier='A',format='json',every_hours=24,trusted=True,
                    approved_keys=[['S1','interrupteur-encastre-A','u','livre-30j']])
        self.t=datetime(2026,12,22,tzinfo=timezone.utc)
        self.db=sqlite3.connect(':memory:')
        self.addCleanup(self.db.close)
    def run_feed(self,h=0):
        return tick(self.db,self.c,self.t+timedelta(hours=h),lambda _:json.dumps(self.rows).encode())
    def test_schedule(self):
        self.assertEqual(self.run_feed(),2)
        self.assertEqual(self.run_feed(23),'not_due')
        self.assertEqual(self.run_feed(24),0)
        self.assertEqual(report(self.db,self.q)['ranking'][0]['total_ht'],'114.00')
    def test_network_failure(self):
        self.run_feed()
        with self.assertRaises(TimeoutError):
            tick(self.db,self.c,self.t+timedelta(days=1),lambda _:(_ for _ in ()).throw(TimeoutError()))
        self.assertEqual(self.run_feed(24),0)
    def test_drift(self):
        self.run_feed()
        self.rows[0]['pack_price']=47
        with self.assertRaises(ValueError):self.run_feed(24)
        self.assertEqual(report(self.db,self.q)['history']['A'][0]['total_ht'],'105.00')
    def test_atomic(self):
        self.rows[1]['org']='B'
        with self.assertRaises(ValueError):self.run_feed()
        self.assertFalse(report(self.db,self.q)['ranking'])
    def test_untrusted(self):
        self.c['trusted']=False
        self.run_feed()
        self.assertFalse(report(self.db,self.q)['ranking'])
    def test_conflict(self):
        self.rows[1]['date']=self.rows[0]['date']
        with self.assertRaises(ValueError):self.run_feed()
    def test_no_future(self):
        self.run_feed()
        self.assertFalse(report(self.db,dict(self.q,as_of='2026-12-21'))['history'])
    def test_compare_window(self):
        a=windows(compare(self.data))['A']
        self.assertEqual(a[30]['change_pct'],'8.57')
        self.assertIsNone(a[90])
    def test_csv(self):
        f=io.StringIO()
        w=csv.DictWriter(f,fieldnames=self.rows[0].keys(),delimiter=';')
        w.writeheader()
        w.writerows(self.rows)
        self.assertTrue(parse(f.getvalue().encode(),'csv')[0]['approved'])
    def test_host(self):
        with self.assertRaises(ValueError):read_feed(dict(url='https://other.invalid/',host='supplier.invalid'))
    def test_excel(self):
        import openpyxl
        b=openpyxl.Workbook()
        f=io.BytesIO()
        b.active.append(['price'])
        b.active.append([125])
        b.save(f)
        self.assertEqual(parse(f.getvalue(),'xlsx'),[{'price':125}])
    def test_pdf(self):
        from pypdf import PdfWriter
        f=io.BytesIO()
        w=PdfWriter()
        w.add_blank_page(20,20)
        w.write(f)
        self.assertTrue(parse(f.getvalue(),'pdf')['review_required'])
    def test_basket(self):
        second=deepcopy(self.data)
        second['request']['spec']='autre'
        for r in second['records'][:3]:
            r['spec']='autre'
            r['source']+='-2'
        rules={'A':dict(freight=0,fees=0,free_from=None),'B':dict(freight=30,fees=0,free_from=200)}
        b=basket([self.data,second],rules)
        self.assertEqual(b['total_ht'],'211.68')
        self.assertEqual(b['combinations'],4)
        rules['B']['free_from']=None
        self.assertEqual(basket([self.data,second],rules)['total_ht'],'228.00')
        second['request']['org']='X'
        with self.assertRaises(ValueError):basket([self.data,second],rules)
    def test_margin(self):
        self.assertEqual(margin(100,10,12,500,2000)['margin_delta_ht'],'-200.00')
        with self.assertRaises(ValueError):margin(100,None,12,500,2000)
