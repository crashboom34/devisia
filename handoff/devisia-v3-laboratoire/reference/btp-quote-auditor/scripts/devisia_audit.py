"""Devisia • calcul local sans écriture. Python 3.10+."""
import json
import sys
from datetime import date
from decimal import Decimal as D, ROUND_HALF_UP, ROUND_CEILING
from pathlib import Path


def check(ok, message):
    if not ok:
        raise ValueError(message)


def num(value, positive=False):
    check(type(value) in (str, int, D), "décimal attendu en chaîne ou entier")
    x = D(value)
    check(x.is_finite() and 0 <= x < 10**12 and x.as_tuple().exponent >= -10, "nombre hors limites")
    check(not positive or x > 0, "quantité positive requise")
    return x


def pct(value):
    x = num(value)
    check(x < 100, "taux hors limites")
    return x / 100


def money(x):
    return D(x).quantize(D("0.01"), rounding=ROUND_HALF_UP)


def rows(data, key):
    check(isinstance(data["org"], str) and data["org"].strip(), "entreprise requise")
    seen = set()
    for r in data[key]:
        check(r["org"] == data["org"], "entreprise différente")
        check(isinstance(r["id"], str) and r["id"].strip() and r["id"] not in seen, "identifiant absent ou doublon")
        seen.add(r["id"])
        yield r


def run(d):
    today = date.fromisoformat(d["as_of"])
    threshold = pct(d["min_margin_pct"])
    alerts, coverage, seen = [], set(), set()
    revenue = cost = D(0)
    complete = True
    def warn(code, line, amount=None, level="review"):
        alerts.append(dict(code=code, line=line, exposure_ht=amount, severity=level))
    for r in rows(d, "lines"):
        i = r["id"]
        qty = num(r["qty"], True)
        sale = money(qty * num(r["unit_sale"]) * (1 - pct(r["discount_pct"])))
        revenue += sale
        if r["scope"] in seen:
            warn("possible_double_charge", i, sale)
        seen.add(r["scope"])
        if r.get("unit") != r.get("expected_unit") or not r.get("unit"):
            warn("unit", i, level="block")
        if r.get("expected_qty") is None:
            warn("quantity_unverified", i)
        elif qty != num(r["expected_qty"], True):
            warn("quantity", i)
        if r.get("technical_ok") is not True:
            warn("technical_review", i)
        if not r.get("valid_until") or date.fromisoformat(r["valid_until"]) < today:
            warn("price_expired_or_unknown", i)
        if r.get("vat_checked") is not True:
            warn("vat_review", i)
        coverage.update(r["includes"])
        if r.get("total_cost") is None or r.get("cost_complete") is not True:
            complete = False
            warn("unknown_cost", i, level="block")
            continue
        c = num(r["total_cost"])
        cost += c
        if c > sale:
            warn("below_cost", i, money(c - sale), "block")
        elif sale == 0 or sale - c < threshold * sale:
            warn("low_margin", i, money(c / (1 - threshold) - sale))
    check(seen, "devis vide")
    if not d["required"]:
        warn("empty_checklist", None, level="block")
        complete = False
    for item in rows(d, "required"):
        if item["id"] not in coverage:
            complete = False
            warn("missing:" + item["id"], None, None if item.get("risk") is None else num(item["risk"]), "block")
    for doc in sorted(set(d["documents_required"]) - set(d["documents_checked"])):
        warn("document:" + doc, None)
    if d.get("scope_checked") is not True:
        complete = False
        warn("scope_unverified", None, level="block")
    return dict(alerts=alerts, sale_ht=revenue, known_cost_ht=cost,
                margin_ht=money(revenue - cost) if complete else None,
                decision="block" if any(a["severity"] == "block" for a in alerts) else
                "review" if alerts else "clear_on_supplied_checks")


if __name__ == "__main__":
    try:
        payload = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8-sig"), parse_float=D)
        print(json.dumps(run(payload), default=lambda v: format(v, "f"), ensure_ascii=False, indent=2))
    except (ValueError, KeyError, TypeError, ArithmeticError, IndexError, OSError) as exc:
        sys.exit(f"Entrée refusée ({type(exc).__name__}) : {exc}")
