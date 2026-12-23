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


UNITS = {"g": ("kg", "0.001"), "kg": ("kg", 1), "t": ("kg", 1000),
         "mm": ("m", "0.001"), "cm": ("m", "0.01"), "m": ("m", 1),
         "l": ("m3", "0.001"), "m3": ("m3", 1), "m2": ("m2", 1), "u": ("u", 1)}
REQUIRED = {"bloc": ["length_mm", "height_mm", "width_mm", "strength", "type"],
            "isolant": ["thickness_mm", "lambda", "type"], "ciment": ["type", "class"],
            "tube": ["diameter_mm", "type", "pressure"]}


def normalize(r):
    unit, scale = UNITS[r["unit"].lower().replace("²", "2").replace("³", "3")]
    size = num(r["size"], True) * D(scale) * num(r.get("count", 1), True)
    check(num(r.get("count", 1)) % 1 == 0, "nombre de colis fractionnaire")
    code = r.get("gtin")
    if code:
        check(isinstance(code, str) and code.isascii() and code.isdigit() and
              len(code) in (8, 12, 13, 14) and int(code) and
              sum(int(c) * (1 if i % 2 == 0 else 3) for i, c in enumerate(code[::-1])) % 10 == 0,
              "GTIN invalide")
    for k, v in r["spec"].items():
        if k.endswith("_mm") or k == "lambda":
            num(v, True)
    return unit, size, code.zfill(14) if code else None


def run(d):
    ref, *options = rows(d, "items")
    unit, size, code = normalize(ref)
    family = ref["family"]
    required = set(REQUIRED.get(family, [])) | set(d.get("required", []))
    check(family and required and options, "famille, propriétés et candidats requis")
    result = []
    for r in options:
        u, s, g = normalize(r)
        a, b = ref["spec"], r["spec"]
        conflicts = sorted(k for k in a.keys() & b.keys() if a[k] != b[k])
        missing = sorted(k for k in required if not a.get(k) or not b.get(k))
        same_ref = all(ref.get(k) and ref[k] == r.get(k) for k in ("maker", "mpn"))
        same_code = bool(code and code == g)
        evidence = [k for k, v in (("gtin", same_code), ("maker+mpn", same_ref)) if v]
        if u != unit or family != r["family"] or conflicts:
            status = "incompatible"
        elif missing or (same_code and size != s) or (same_code and any(
                ref.get(k) and r.get(k) and ref[k] != r[k] for k in ("maker", "mpn"))):
            status = "review"
        elif same_code or (same_ref and size == s and not (code and g and code != g)):
            status = "possible_duplicate"
        elif same_ref and size != s:
            status = "repack"
        else:
            status = "possible_substitute"
        result.append(dict(id=r["id"], status=status, evidence=evidence, conflicts=conflicts,
                           missing=missing, unit=u, content=s, approval_required=True,
                           confidence="high" if status == "possible_duplicate" else
                           "medium" if status == "repack" else "low",
                           unit_ht=num(r["pack_ht"]) / s if r.get("pack_ht") is not None else None))
    return dict(reference=ref["id"], family=family, unit=unit, content=size, candidates=result)


if __name__ == "__main__":
    try:
        payload = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8-sig"), parse_float=D)
        print(json.dumps(run(payload), default=lambda v: format(v, "f"), ensure_ascii=False, indent=2))
    except (ValueError, KeyError, TypeError, ArithmeticError, IndexError, OSError) as exc:
        sys.exit(f"Entrée refusée ({type(exc).__name__}) : {exc}")
