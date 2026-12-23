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
    sale, budget = num(d["sale"], True), num(d["budget"])
    threshold = pct(d["min_margin_pct"])
    check(sale == money(sale), "vente au centime requise")
    tasks = []
    for t in rows(d, "tasks"):
        # Engagement brut et part déjà comptabilisée sur cet engagement.
        actual, order, billed, remaining, risk = (num(t[k]) for k in
            ("actual", "ordered", "billed_on_order", "uncommitted", "risk"))
        check(all(money(v) == v for v in (actual, order, billed, remaining, risk)), "montants au centime requis")
        check(billed <= min(actual, order), "chevauchement incohérent")
        open_cost = order - billed
        total = money(actual + open_cost + remaining)
        tasks.append(dict(id=t["id"], actual=actual, open=open_cost, remaining=remaining,
                          eac=total, risk=risk, variance=money(total - num(t["budget"]))))
    check(tasks and sum(num(t["budget"]) for t in d["tasks"]) == budget, "budget non ventilé")
    cost = sum(t["eac"] for t in tasks)
    risk = sum(t["risk"] for t in tasks)
    def simulate(discount, saving):
        revenue = money(sale * (1 - pct(discount)))
        check(revenue > 0 and saving <= sum(t["remaining"] for t in tasks), "simulation impossible")
        margin = money(revenue - cost + saving)
        return dict(revenue=revenue, margin=margin, margin_pct=money(100 * margin / revenue),
                    downside=money(margin - risk), below_target=margin < revenue * threshold,
                    risk_alert=margin - risk < revenue * threshold)
    scenarios = {s["id"]: simulate(s["discount_pct"], num(s["savings"])) for s in rows(d, "scenarios")}
    return dict(tasks=tasks, eac=cost, risk=risk, baseline_margin=money(sale - budget),
                drift=money(cost - budget), forecast=simulate(0, 0), scenarios=scenarios,
                max_discount_pct=((1 - cost / (sale * (1 - threshold))) * 100).quantize(D(".01"), rounding="ROUND_FLOOR"))


if __name__ == "__main__":
    try:
        payload = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8-sig"), parse_float=D)
        print(json.dumps(run(payload), default=lambda v: format(v, "f"), ensure_ascii=False, indent=2))
    except (ValueError, KeyError, TypeError, ArithmeticError, IndexError, OSError) as exc:
        sys.exit(f"Entrée refusée ({type(exc).__name__}) : {exc}")
