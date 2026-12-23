import json
import unittest
from decimal import Decimal as D
from pathlib import Path
from devisia_est import run


class Cases(unittest.TestCase):
    def setUp(self):
        self.data = json.loads((Path(__file__).resolve().parents[1] / "references/devisia_est.json").read_text(encoding="utf8"))

    def test_wall(self):
        d = self.data
        v = run(d)
        self.assertTrue(v['total_ht']==D('3126.60') and v['lines'][0]['purchased']==756)

    def test_fixed(self):
        d = self.data
        x = d['lines'][0]
        d['quantity']=144
        v = run(d)
        self.assertTrue(v['total_ht']==D('4147.20'))

    def test_machine(self):
        d = self.data
        v = run(d)
        self.assertTrue(v['machines']['M']['hourly']==30 and v['machines']['M']['rental_minus_own']==30)

    def test_stress(self):
        d = self.data
        v = run(d)
        self.assertTrue(v['stress']['retard']['extra']==D('556.26'))

    def test_price(self):
        d = self.data
        v = run(d)
        self.assertTrue(v['scenarios']['balanced']['price_ht']==D('3908.25'))

    def test_history(self):
        d = self.data
        x = d['lines'][0]
        d['history'][0]['approved']=False
        v = run(d)
        self.assertTrue(v['productivity_proposal'] is None)

    def test_hours(self):
        d = self.data
        v = run(d)
        self.assertTrue(v['productivity_proposal']['hours_per_unit']==D(2)/3)

    def test_pack(self):
        d = self.data
        x = d['lines'][0]
        x['pack']=60
        v = run(d)
        self.assertTrue(v['lines'][0]['purchased']==780)

    def test_missing(self):
        d = self.data
        x = d['lines'][0]
        x['unit_cost']=None
        with self.assertRaises((ValueError, KeyError, ArithmeticError, TypeError)):
            run(d)

    def test_partial(self):
        d = self.data
        x = d['lines'][0]
        d['coverage_confirmed']=False
        with self.assertRaises((ValueError, KeyError, ArithmeticError, TypeError)):
            run(d)

    def test_limit(self):
        d = self.data
        x = d['lines'][0]
        d['targets']['protected']=100
        with self.assertRaises((ValueError, KeyError, ArithmeticError, TypeError)):
            run(d)

    def test_org(self):
        d = self.data
        x = d['lines'][0]
        x['org']='B'
        with self.assertRaises((ValueError, KeyError, ArithmeticError, TypeError)):
            run(d)

    def test_duplicate_id(self):
        d = self.data
        x = d['lines'][0]
        d['lines'].append(x.copy())
        with self.assertRaises((ValueError, KeyError, ArithmeticError, TypeError)):
            run(d)
