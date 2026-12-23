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
    lines, lots, scenarios, machines, history = [], {}, {}, {}, {}
    total = D(0)
    for r in rows(d, "lines"):
        qty = num(r["qty"], True)
        check(r["mode"] in ("fixed", "variable") and r["lot"] and r["unit"] and r["source"], "ligne incomplète")
        check(r["kind"] in ("material", "labor", "machine", "transport", "subcontract", "overhead"), "type inconnu")
        check(type(r["round_pack"]) is bool, "arrondi à préciser")
        multiplier = 1 if r["mode"] == "fixed" else num(d["quantity"], True)
        needed = qty * multiplier * (1 + num(r["loss_pct"]) / 100)
        pack = num(r["pack"], True)
        purchased = (needed / pack).to_integral_value(rounding=ROUND_CEILING) * pack if r["round_pack"] is True else needed
        amount = money(purchased * num(r["unit_cost"]))
        lines.append(dict(id=r["id"], lot=r["lot"], kind=r["kind"], source=r["source"], unit=r["unit"],
                          needed=needed, purchased=purchased, amount=amount))
        total += amount
        lots[r["lot"]] = lots.get(r["lot"], 0) + amount
    check(lines and d.get("coverage_confirmed") is True, "chiffrage incomplet")
    for m in rows(d, "machines"):
        fixed = (num(m["purchase"]) - num(m["resale"])) / num(m["life_years"], True) + num(m["annual_fixed"])
        check(num(m["resale"]) <= num(m["purchase"]), "revente excessive")
        hourly = fixed / num(m["annual_hours"], True) + num(m["variable_hour"])
        own = money(hourly * num(m["hours"], True) + num(m["mobilization"]))
        rent = money(num(m["rental_all_in"]))
        machines[m["id"]] = dict(hourly=hourly, own=own, rental=rent, rental_minus_own=rent-own)
    samples = [h for h in rows(d, "history") if h.get("approved") is True and
               all(h[k] == d[k] for k in ("assembly", "unit", "context"))]
    if samples:
        rates = [num(h["hours"], True) / num(h["quantity"], True) for h in samples]
        history = dict(hours_per_unit=sum(num(h["hours"]) for h in samples) /
                       sum(num(h["quantity"]) for h in samples), minimum=min(rates), maximum=max(rates),
                       sources=[h["id"] for h in samples], approval_required=True)
    for name in ("competitive", "balanced", "protected"):
        rate = pct(d["targets"][name])
        price = (total / (1 - rate)).quantize(D(".01"), rounding=ROUND_CEILING)
        scenarios[name] = dict(price_ht=price, margin=price-total)
    check(list(s["price_ht"] for s in scenarios.values()) == sorted(s["price_ht"] for s in scenarios.values()),
          "ordre des scénarios")
    effects = {}
    for s in rows(d, "stress"):
        extra = money(num(s["days"]) * num(s["daily_delay_cost"]) +
                      sum(r["amount"] * num(s[r["kind"] + "_pct"]) / 100 for r in lines
                          if r["kind"] in ("material", "labor")))
        effects[s["id"]] = dict(extra=extra, margins={k: v["margin"] - extra for k, v in scenarios.items()})
    return dict(lines=lines, by_lot=lots, total_ht=total, scenarios=scenarios, stress=effects,
                productivity_proposal=history or None, machines=machines)


if __name__ == "__main__":
    try:
        payload = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8-sig"), parse_float=D)
        print(json.dumps(run(payload), default=lambda v: format(v, "f"), ensure_ascii=False, indent=2))
    except (ValueError, KeyError, TypeError, ArithmeticError, IndexError, OSError) as exc:
        sys.exit(f"Entrée refusée ({type(exc).__name__}) : {exc}")
