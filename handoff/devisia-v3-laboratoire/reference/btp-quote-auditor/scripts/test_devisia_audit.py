import json
import unittest
from decimal import Decimal as D
from pathlib import Path
from devisia_audit import run


class Cases(unittest.TestCase):
    def setUp(self):
        self.data = json.loads((Path(__file__).resolve().parents[1] / "references/devisia_audit.json").read_text(encoding="utf8"))

    def test_valid(self):
        d = self.data
        v = run(d)
        self.assertTrue(v['decision']=='clear_on_supplied_checks' and v['margin_ht']==D('873.40'))

    def test_unknown(self):
        d = self.data
        x = d['lines'][0]
        x['total_cost']=None
        v = run(d)
        self.assertTrue(v['decision']=='block' and v['margin_ht'] is None)

    def test_missing(self):
        d = self.data
        x = d['lines'][0]
        x['includes'].remove('transport')
        v = run(d)
        self.assertTrue(v['alerts'][0]['exposure_ht']==180 and v['margin_ht'] is None)

    def test_margin(self):
        d = self.data
        x = d['lines'][0]
        x['unit_sale']=3500
        v = run(d)
        self.assertTrue(v['alerts'][0]['code']=='low_margin')

    def test_loss(self):
        d = self.data
        x = d['lines'][0]
        x['discount_pct']=50
        v = run(d)
        self.assertTrue(v['alerts'][0]['code']=='below_cost')

    def test_duplicate(self):
        d = self.data
        x = d['lines'][0]
        d['lines'].append(dict(x,id='X'))
        v = run(d)
        self.assertTrue(v['alerts'][0]['code']=='possible_double_charge')

    def test_review(self):
        d = self.data
        x = d['lines'][0]
        x.update(expected_qty=3,vat_checked=False,technical_ok=False,valid_until='2026-01-01')
        d['documents_checked']=[]
        v = run(d)
        self.assertTrue(len(v['alerts'])==5)

    def test_unit(self):
        d = self.data
        x = d['lines'][0]
        x['unit']='m'
        v = run(d)
        self.assertTrue(v['decision']=='block')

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
