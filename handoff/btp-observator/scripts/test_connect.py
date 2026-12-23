import unittest, tempfile
from connect import *
ROOT=Path(__file__).resolve().parents[1]/'references'

class Connect(unittest.TestCase):
    def setUp(self):
        self.db=sqlite3.connect(':memory:')
        self.addCleanup(self.db.close)
        init(self.db)
        self.now=datetime(2026,12,23,tzinfo=timezone.utc)
        self.c=json.loads((ROOT/'connect-local.json').read_text())[0]
        self.c.pop('inbox')
        self.c.update(url='https://supplier.invalid/net',host='supplier.invalid',format='csv',every_hours=24)
        self.raw=(ROOT/'TarifAgence-demo.csv').read_bytes()

    def run_at(self,h,raw=None):
        return cycle(self.db,self.c,self.now+timedelta(hours=h),lambda _:self.raw if raw is None else raw)

    def test_schedule(self):
        self.assertEqual(self.run_at(0),(1,0))
        changed=self.raw.replace(b'1,32',b'1,45')
        self.assertEqual(self.run_at(23,changed),(0,0))
        self.assertEqual(self.run_at(24,changed),(1,0))
        self.assertEqual(self.run_at(48,changed),(0,0))
        self.assertEqual(self.db.execute('select count(*) from batches').fetchone()[0],2)

    def test_failed(self):
        self.run_at(0)
        with self.assertRaises(ValueError):self.run_at(24,b'')
        self.assertEqual(self.run_at(24,self.raw.replace(b'7,80',b'8,00')),(1,0))

    def test_unknown(self):
        self.c['columns'].pop('date')
        item=normalize(self.raw,'csv',self.c)[0]
        self.assertEqual(item['net_ht_eur'],'1.32')
        self.assertIsNone(item['effective'])
        self.assertEqual(item['status'],'review_required')

    def test_invalid(self):
        for raw in [self.raw.replace(b'1,32',b'0'),self.raw.replace(b'1,32',b'-3'),self.raw+self.raw.splitlines(True)[1]]:
            with self.assertRaises(ValueError):self.run_at(0,raw)

    def test_bad_hash(self):
        with self.assertRaises(ValueError):stage(self.db,self.c,self.raw,'csv',self.now,'bad')

    def test_tenant(self):
        with self.assertRaises(ValueError):normalize(b'[{"org":"other"}]','json',self.c)

    def test_xlsx(self):
        import openpyxl
        book=openpyxl.Workbook()
        f=io.BytesIO()
        for row in csv.reader(io.StringIO(self.raw.decode()),delimiter=';'):
            book.active.append(row)
        book.save(f)
        self.assertEqual(normalize(f.getvalue(),'xlsx',self.c),normalize(self.raw,'csv',self.c))
