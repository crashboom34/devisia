import json
import unittest
from decimal import Decimal as D
from pathlib import Path
from devisia_mat import run


class Cases(unittest.TestCase):
    def setUp(self):
        self.data = json.loads((Path(__file__).resolve().parents[1] / "references/devisia_mat.json").read_text(encoding="utf8"))

    def test_gtin(self):
        d = self.data
        v = run(d)['candidates']
        self.assertTrue(v[0]['status']=='possible_duplicate' and v[1]['status']=='repack')

    def test_invalid(self):
        d = self.data
        x = d['items'][1]
        x['gtin']='4006381333932'
        with self.assertRaises((ValueError, KeyError, ArithmeticError, TypeError)):
            run(d)

    def test_conflict(self):
        d = self.data
        x = d['items'][1]
        x['spec']['width_mm']=150
        v = run(d)['candidates']
        self.assertTrue(v[0]['status']=='incompatible')

    def test_missing(self):
        d = self.data
        x = d['items'][1]
        del x['spec']['type']
        v = run(d)['candidates']
        self.assertTrue(v[0]['status']=='review')

    def test_label(self):
        d = self.data
        x = d['items'][1]
        x.update(gtin=None,mpn=None)
        v = run(d)['candidates']
        self.assertTrue(v[0]['status']=='possible_substitute' and v[0]['approval_required'])

    def test_pack(self):
        d = self.data
        x = d['items'][1]
        x['size']=2
        v = run(d)['candidates']
        self.assertTrue(v[0]['status']=='review')

    def test_mass(self):
        d = self.data
        x = d['items'][1]
        x.update(unit='g',size=500,count=2)
        v = run(d)['candidates']
        self.assertTrue(v[0]['content']==1 and v[0]['status']=='incompatible')

    def test_zero(self):
        d = self.data
        x = d['items'][1]
        x['size']=0
        with self.assertRaises((ValueError, KeyError, ArithmeticError, TypeError)):
            run(d)

    def test_org(self):
        d = self.data
        x = d['items'][1]
        x['org']='B'
        with self.assertRaises((ValueError, KeyError, ArithmeticError, TypeError)):
            run(d)

    def test_duplicate_id(self):
        d = self.data
        x = d['items'][1]
        d['items'].append(x.copy())
        with self.assertRaises((ValueError, KeyError, ArithmeticError, TypeError)):
            run(d)
