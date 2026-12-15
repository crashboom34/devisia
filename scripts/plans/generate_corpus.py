"""Generate the public synthetic plans. All coordinates below are PDF points, from bottom left."""
from pathlib import Path
import json

from PIL import Image, ImageDraw, ImageFont
from reportlab.pdfgen.canvas import Canvas
from reportlab.lib.utils import ImageReader

OUT = Path(__file__).resolve().parents[2] / "public" / "plans-corpus"
OUT.mkdir(parents=True, exist_ok=True)
WIDTH, HEIGHT = 600, 400


def page(c, title, *, width=6, depth=4, dimensions=True, conflict=False, openings=False):
    x, y = 110, 82
    w, h = width * 50, depth * 50
    c.setFillColorRGB(.07, .19, .23)
    c.setFont("Helvetica-Bold", 18)
    c.drawString(28, 360, title)
    c.setFont("Helvetica", 9)
    c.drawString(28, 341, "DEVIZIA  /  DOSSIER SYNTHETIQUE  /  ETUDE DE METRES")
    c.setFillColorRGB(.93, .96, .95)
    c.setStrokeColorRGB(.12, .23, .25)
    c.setLineWidth(4)
    c.rect(x, y, w, h, fill=1)
    c.setFillColorRGB(.12, .23, .25)
    c.setFont("Helvetica", 13)
    c.drawCentredString(x+w/2, y+h/2, "Atelier")
    if dimensions:
        c.setLineWidth(.8)
        c.line(x, y+h+10, x+w, y+h+10)
        c.line(x-10, y, x-10, y+h)
        c.drawString(x+38, y+h+18, f"Longueur : {width},00 m")
        c.drawString(8, y+28, f"{depth},00 m")
    if conflict:
        c.drawString(x+12, y+20, "Longueur : 7,00 m")
    if openings:
        for i in range(2):
            ox = x + 24 + i*130
            c.setFillColorRGB(.99,.99,.99)
            c.rect(ox,y-3,45,6,stroke=0,fill=1)
            c.setFillColorRGB(.12,.23,.25)
            c.drawString(ox,y-22,f"Porte P{i+1}")
        c.drawString(x,42,"Ouvertures : 2 portes de 0,90 m x 2,00 m")
    c.setFont("Helvetica", 8)
    c.drawRightString(570, 15, f"PLAN DE NIVEAU   /   PAGE {c.getPageNumber()}")
    c.showPage()


def draw_pdf(name, pages):
    c = Canvas(str(OUT / name), pagesize=(WIDTH, HEIGHT), invariant=1, pageCompression=0)
    c.setAuthor("Devizia - corpus synthetique")
    for title, options in pages:
        page(c, title, **options)
    c.save()


def main():
    draw_pdf("atelier-cote.pdf", [("Atelier | Rez-de-chaussee", {})])
    draw_pdf("deux-niveaux.pdf", [("Atelier | Rez-de-chaussee", {}), ("Atelier | Etage 1", {"width": 4, "depth": 3})])
    draw_pdf("sans-echelle.pdf", [("Esquisse | Atelier", {"dimensions": False})])
    draw_pdf("contradiction.pdf", [("Cotes a rapprocher | Atelier", {"conflict": True})])
    draw_pdf("ouvertures.pdf", [("Releve des portes", {"openings": True})])
    im = Image.new("RGB", (600,400), "white")
    d = ImageDraw.Draw(im)
    d.rectangle((110,118,410,318), fill="#eaf1ee", outline="#213a3a", width=4)
    font = ImageFont.load_default(size=20)
    d.text((25,28), "Releve numerise / Atelier", fill="#213a3a", font=font)
    d.text((180,83), "6,00 m", fill="#213a3a", font=font)
    d.text((32,208), "4,00 m", fill="#213a3a", font=font)
    im.save(OUT / "atelier-scan.png")
    im.save(OUT / "atelier-scan.jpg", quality=90, optimize=True)
    c = Canvas(str(OUT / "atelier-scan.pdf"), pagesize=(WIDTH, HEIGHT), invariant=1)
    c.drawImage(ImageReader(im),0,0,width=WIDTH,height=HEIGHT)
    c.save()
    cases = {
        "atelier-cote.pdf": {"pages":1,"sides_m":[6,4],"area_m2":24,"pdf_rectangle":[110,82,300,200]},
        "deux-niveaux.pdf":{"pages":2,"areas_m2":[24,12],"sides_m":[[6,4],[4,3]]},
        "sans-echelle.pdf":{"pages":1,"length_m":None,"area_m2":None},
        "contradiction.pdf":{"pages":1,"conflicting_length_m":[6,7],"decision":"verification_humaine"},
        "ouvertures.pdf":{"pages":1,"doors":2,"opening_width_m":0.9,"opening_height_m":2,"openings_m2":3.6},
        "atelier-scan.pdf":{"pages":1,"text_items":0,"calibrated_area_m2":24},
        "atelier-scan.png":{"pixels":[600,400],"calibrated_area_m2":24},
        "atelier-scan.jpg":{"pixels":[600,400],"calibrated_area_m2":24},
    }
    (OUT / "references.json").write_text(json.dumps(cases,ensure_ascii=False,indent=2)+"\n", encoding="utf-8")


if __name__ == "__main__":
    main()
