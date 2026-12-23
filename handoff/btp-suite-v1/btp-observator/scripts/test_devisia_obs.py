import json
import unittest
from decimal import Decimal as D
from pathlib import Path
from devisia_obs import run


class Cases(unittest.TestCase):
    def setUp(self):
        self.data = json.loads((Path(__file__).resolve().parents[1] / "references/devisia_obs.json").read_text(encoding="utf8"))

    def test_shrink(self):
        d = self.data
        v = run(d)
        self.assertTrue(v['changes'][0]['hidden'] and v['trend_pct']==D('11.42'))

    def test_claim(self):
        d = self.data
        v = run(d)
        self.assertTrue(v['claims'][0]['potential_credit']==378 and v['negotiation']['potential_ht']==165)

    def test_credit(self):
        d = self.data
        x = d['purchases'][0]
        x['credit']=100
        v = run(d)
        self.assertTrue(v['claims'][0]['potential_credit']==278)

    def test_partial(self):
        d = self.data
        x = d['purchases'][0]
        x['delivered']=100
        v = run(d)
        self.assertTrue(v['claims'][0]['potential_credit']==9 and v['claims'][0]['quantity_gap']==4100)

    def test_fees(self):
        d = self.data
        x = d['purchases'][0]
        d['prices'][0]['discount_pct']=10
        d['prices'][1].update(eco=1,freight=1)
        v = run(d)
        self.assertTrue(v['changes'][0]['lost_discount'] and 'eco' in v['changes'][0]['changed'])

    def test_date(self):
        d = self.data
        x = d['purchases'][0]
        d['prices'].reverse()
        with self.assertRaises((ValueError, KeyError, ArithmeticError, TypeError)):
            run(d)

    def test_approval(self):
        d = self.data
        x = d['purchases'][0]
        d['alternatives'][0]['approved']=False
        with self.assertRaises((ValueError, KeyError, ArithmeticError, TypeError)):
            run(d)

    def test_mixed(self):
        d = self.data
        x = d['purchases'][0]
        x['agency']='X'
        with self.assertRaises((ValueError, KeyError, ArithmeticError, TypeError)):
            run(d)

    def test_org(self):
        d = self.data
        x = d['purchases'][0]
        x['org']='B'
        with self.assertRaises((ValueError, KeyError, ArithmeticError, TypeError)):
            run(d)

    def test_duplicate_id(self):
        d = self.data
        x = d['purchases'][0]
        d['purchases'].append(x.copy())
        with self.assertRaises((ValueError, KeyError, ArithmeticError, TypeError)):
            run(d)
