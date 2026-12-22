import unittest,json
from pathlib import Path
from observe import compare
class Cases(unittest.TestCase):
 def setUp(self):
  self.data=json.loads((Path(__file__).resolve().parents[1]/'references/demo.json').read_text())
  self.a=self.data['records'][1]
 def test_total(self):
  r=compare(self.data)
  self.assertEqual([x['total_ht'] for x in r['ranking']],['110.76','114.00'])
  self.assertEqual(r['ranking'][1]['gap_ht'],'3.24')
  self.assertEqual(r['ranking'][1]['surplus'],'9')
  self.assertEqual(r['excluded'][0][0],'C1')
 def test_history(self):
  self.assertEqual(compare(self.data)['alerts'][0]['change_pct'],'8.57')
 def test_reject(self):
  for key,val in dict(org='other',pack=0,fees=None,discount_pct=100,source='A1',date='2026-11-15',pack_price=-1).items():
   old=self.a[key];self.a[key]=val
   with self.assertRaises(ValueError):compare(self.data)
   self.a[key]=old
 def test_exclude(self):
  self.data['records'].pop(0)
  for key,val in dict(available=False,delivery=None,valid_until='2026-12-21',unit='kg',basis='TTC',currency='USD',approved=False).items():
   old=self.a[key];self.a[key]=val
   self.assertEqual(len(compare(self.data)['ranking']),1)
   self.a[key]=old
 def test_future(self):
  self.a['date']='2026-12-23'
  self.assertFalse(compare(self.data)['alerts'])
 def test_minimum(self):
  self.a.update(minimum=31,discount_pct=10,fees='2,50')
  self.assertEqual(compare(self.data)['ranking'][1]['total_ht'],'139.30')
 def test_no_offer(self):
  for r in self.data['records']:r['available']=False
  self.assertFalse(compare(self.data)['ranking'])
 def test_equal(self):
  self.a.update(pack=1,pack_price='5.04',freight='4.92')
  self.assertEqual(compare(self.data)['ranking'][1]['gap_ht'],'0.00')
