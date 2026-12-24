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
    prices, changes, claims, savings = [], [], [], {}
    for p in rows(d, "prices"):
        check(all(p[k] == d[k] for k in ("article", "unit", "supplier", "agency")), "série hétérogène")
        check(p.get("approved") is True, "rapprochement non validé")
        net = num(p["list_ht"], True) * (1 - pct(p["discount_pct"]))
        full = net + num(p["freight"]) + num(p["eco"])
        unit = full / num(p["content"], True)
        day = date.fromisoformat(p["date"])
        if prices:
            check(day > prev_day, "dates non croissantes")
            old = prices[-1]
            causes = [k for k in ("list_ht", "discount_pct", "freight", "eco", "content")
                      if num(p[k]) != num(prev[k])]
            changes.append(dict(id=p["id"], changed=causes,
                                hidden=unit > old["unit_ht"] and net <= old["net_pack"],
                                lost_discount=num(p["discount_pct"]) < num(prev["discount_pct"]),
                                change_pct=money((unit / old["unit_ht"] - 1) * 100)))
        prices.append(dict(id=p["id"], date=p["date"], net_pack=net, unit_ht=unit))
        prev, prev_day = p, day
    check(prices, "série vide")
    for r in rows(d, "purchases"):
        check(all(r[k] == d[k] for k in ("article", "unit", "supplier", "agency")), "achat hors série")
        tariff, offer, order, invoice = [num(r[k]) for k in ("tariff", "offer", "order", "invoice")]
        ordered, delivered, billed = [num(r[k]) for k in ("ordered", "delivered", "billed")]
        credit = num(r["credit"])
        check(credit <= billed * invoice, "avoir excessif")
        matched = min(ordered, delivered, billed)
        diff = money(matched * (invoice - order))
        gap = money(max(D(0), diff - credit))
        flags = [name for name, a, b in (("offer", tariff, offer), ("order", offer, order),
                 ("delivery", ordered, delivered), ("billing", delivered, billed), ("invoice", order, invoice)) if a != b]
        claims.append(dict(id=r["id"], flags=flags, price_gap=diff, credit=credit,
                           quantity_gap=billed-delivered, potential_credit=gap,
                           draft=f"Merci de vérifier la ligne {r['id']} et l’écart résiduel de {gap} EUR HT sur {matched} unités." if gap else None))
    for a in rows(d, "alternatives"):
        check(a["approved"] is True and a["article"] == d["article"] and a["unit"] == d["unit"],
              "alternative non comparable")
        key = a["need"]
        baseline = num(a["current_delivered"])
        amount = num(a["alternative_delivered"])
        if key in savings:
            check(savings[key]["baseline"] == baseline, "bases différentes")
            if savings[key]["target"] <= amount:
                continue
        savings[key] = dict(supplier=a["supplier"], baseline=baseline, target=amount,
                            opportunity=money(max(D(0), baseline-amount)), evidence=a["id"])
    volume = sum((num(r["delivered"]) for r in d["purchases"]), D(0))
    return dict(delivered_volume=volume, prices=prices, changes=changes, claims=claims,
                trend_pct=money((prices[-1]["unit_ht"] / prices[0]["unit_ht"] - 1) * 100),
                negotiation=dict(supplier=d["supplier"], article=d["article"], by_need=savings,
                                 potential_ht=sum((s["opportunity"] for s in savings.values()), D(0))))


if __name__ == "__main__":
    try:
        payload = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8-sig"), parse_float=D)
        print(json.dumps(run(payload), default=lambda v: format(v, "f"), ensure_ascii=False, indent=2))
    except (ValueError, KeyError, TypeError, ArithmeticError, IndexError, OSError) as exc:
        sys.exit(f"Entrée refusée ({type(exc).__name__}) : {exc}")
