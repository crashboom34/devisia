"""Check synthetic fixtures against their independent known dimensions. No network."""
import hashlib
import json
import re
from pathlib import Path
from time import perf_counter

from PIL import Image
from pypdf import PdfReader

ROOT = Path(__file__).resolve().parents[2] / "public/plans-corpus"


def main():
    references = json.loads((ROOT / "references.json").read_text(encoding="utf-8"))
    results = []
    for name, reference in references.items():
        started = perf_counter()
        path = ROOT / name
        row = {"file":name,"sha256":hashlib.sha256(path.read_bytes()).hexdigest()}
        if name.endswith((".png",".jpg")):
            with Image.open(path) as im:
                assert list(im.size) == reference["pixels"]
                row["pixels"] = im.size
        else:
            pages = PdfReader(str(path)).pages
            assert len(pages) == reference["pages"]
            texts = [page.extract_text() for page in pages]
            row["pages"] = len(pages)
            row["text_pages"] = sum(bool(t.strip()) for t in texts)
            if name in ("atelier-cote.pdf","deux-niveaux.pdf"):
                page_results = []
                for i, page in enumerate(pages):
                    # Fixture contract: straight rectangle with no transform except identity.
                    operators = page.get_contents().operations
                    assert all([float(x) for x in args]==[1,0,0,1,0,0] for args,op in operators if op==b"cm")
                    rect, = [list(map(float,args)) for args,op in operators if op==b"re"]
                    explicit = re.search(r"Longueur : (\d+),00 m",texts[i])
                    assert explicit
                    length_m = float(explicit[1])
                    area_m2 = rect[2] * rect[3] * (length_m/rect[2])**2
                    expected = reference.get("areas_m2",[reference.get("area_m2")])[i]
                    assert abs(expected-area_m2)<1e-8
                    page_results.append({"page":i+1,"primitive":"re","area_m2":area_m2,
                        "absolute_error_m2":abs(expected-area_m2),"relative_error":abs(expected-area_m2)/expected})
                row["calibrated_geometry"] = page_results
            elif name=="contradiction.pdf":
                values = [int(x) for x in re.findall(r"Longueur : (\d+),00 m",texts[0])]
                assert values==reference["conflicting_length_m"]
                row["contradictory_values_m"]=values
            elif name=="atelier-scan.pdf":
                assert not any(t.strip() for t in texts)
            elif name=="sans-echelle.pdf":
                assert not re.search(r"\d[,.]?\d*\s*(mm|cm|m)\b",texts[0])
            elif name=="ouvertures.pdf":
                doors = re.findall(r"Porte P(\d+)",texts[0])
                assert len(set(doors))==reference["doors"]
                row["individually_labeled_doors"]=len(set(doors))
        row["elapsed_ms"]=round((perf_counter()-started)*1000,2)
        results.append(row)
    print(json.dumps({"scope":"Contrôle des sources synthétiques, indépendant de l’interface",
        "cases":results,"provider_calls":0,"provider_cost_usd":0,"human_correction_rate":None},ensure_ascii=False,indent=2))


if __name__=="__main__":
    main()
