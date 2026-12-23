"""Run from the extracted suite. Only synthetic examples. No network."""
import importlib.util
import json
import subprocess
import sys
from decimal import Decimal as D
from pathlib import Path

root = Path(__file__).resolve().parent
models, data = {}, {}
for key in ("mat", "obs", "est", "audit", "profit"):
    script, = root.glob(f"btp-*/scripts/devisia_{key}.py")
    fixture = script.parents[1] / "references" / (script.stem + ".json")
    subprocess.run([sys.executable, "-B", "-m", "unittest", "discover", "-s",
                    str(script.parent), "-p", "test_" + script.name], check=True)
    spec = importlib.util.spec_from_file_location(script.stem, script)
    model = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(model)
    models[key] = model.run
    data[key] = json.loads(fixture.read_text(encoding="utf8"))
    actual = json.loads(subprocess.check_output([sys.executable, "-B", str(script), str(fixture)]))
    if actual != json.loads(json.dumps(model.run(data[key]), default=lambda x: format(x, "f"))):
        raise ValueError("CLI divergence: " + key)


def verify(ok, label):
    if not ok:
        raise ValueError(label)
    print("OK", label)


match = models["mat"](data["mat"])["candidates"][0]
verify(match["approval_required"] and match["confidence"] == "high", "review gate")
# Approval simulated for this synthetic match only. No freight allocated here.
series = data["obs"]
series.update(article="bloc", unit="u", alternatives=[], purchases=[])
for p, price in zip(series["prices"], ["1.25", match["unit_ht"]]):
    p.update(article="bloc", unit="u", content=1, list_ht=price, approved=True)
result = models["obs"](series)
verify(result["trend_pct"] == 8, "normalized trend")
estimate = data["est"]
estimate["lines"][0].update(unit_cost=result["prices"][-1]["unit_ht"], source="bloc-Q")
cost = models["est"](estimate)["total_ht"]
verify(cost == D("3126.60"), "wall cost")
quote = data["audit"]
quote["lines"][0]["total_cost"] = cost
report = models["audit"](quote)
verify(report["margin_ht"] == D("873.40"), "quote margin")
frozen = json.dumps(quote, default=str)
pilot = data["profit"]
pilot.update(sale=report["sale_ht"], budget=cost, scenarios=[])
pilot["tasks"][0].update(actual=1000, ordered=1500, billed_on_order=500,
                         uncommitted=cost-2000, risk=100, budget=cost)
forecast = models["profit"](pilot)
verify(forecast["forecast"]["margin"] == report["margin_ht"], "no double counting")
verify(forecast["forecast"]["risk_alert"], "downside threshold")
estimate["lines"][0]["unit_cost"] = "1.50"
verify(models["est"](estimate)["total_ht"] > cost and frozen == json.dumps(quote, default=str),
       "separate simulation leaves input unchanged")
