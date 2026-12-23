import json
import unittest
from decimal import Decimal as D
from pathlib import Path
from devisia_profit import run


class Cases(unittest.TestCase):
    def setUp(self):
        self.data = json.loads((Path(__file__).resolve().parents[1] / "references/devisia_profit.json").read_text(encoding="utf8"))

    def test_overlap(self):
        d = self.data
        v = run(d)
        self.assertTrue(v['eac']==68000 and v['forecast']['margin']==17000 and v['forecast']['risk_alert'])

    def test_sales(self):
        d = self.data
        v = run(d)
        self.assertTrue([s['margin'] for s in v['scenarios'].values()]==[10200,13700,17100])

    def test_drift(self):
        d = self.data
        x = d['tasks'][0]
        x['actual']=21000
        v = run(d)
        self.assertTrue(v['drift']==1000 and v['forecast']['below_target'])

    def test_negative(self):
        d = self.data
        x = d['tasks'][0]
        x['uncommitted']=-1
        with self.assertRaises((ValueError, KeyError, ArithmeticError, TypeError)):
            run(d)

    def test_unknown(self):
        d = self.data
        x = d['tasks'][0]
        x['risk']=None
        with self.assertRaises((ValueError, KeyError, ArithmeticError, TypeError)):
            run(d)

    def test_billing(self):
        d = self.data
        x = d['tasks'][0]
        x['billed_on_order']=22000
        with self.assertRaises((ValueError, KeyError, ArithmeticError, TypeError)):
            run(d)

    def test_budget(self):
        d = self.data
        x = d['tasks'][0]
        d['budget']=1
        with self.assertRaises((ValueError, KeyError, ArithmeticError, TypeError)):
            run(d)

    def test_saving(self):
        d = self.data
        x = d['tasks'][0]
        d['scenarios'][0]['savings']=30000
        with self.assertRaises((ValueError, KeyError, ArithmeticError, TypeError)):
            run(d)

    def test_org(self):
        d = self.data
        x = d['tasks'][0]
        x['org']='B'
        with self.assertRaises((ValueError, KeyError, ArithmeticError, TypeError)):
            run(d)

    def test_duplicate_id(self):
        d = self.data
        x = d['tasks'][0]
        d['tasks'].append(x.copy())
        with self.assertRaises((ValueError, KeyError, ArithmeticError, TypeError)):
            run(d)
