"""Generate deterministic, fictitious architectural sheets for takeoff qualification."""
from __future__ import annotations

from pathlib import Path
from typing import Iterable

from PIL import Image, ImageDraw, ImageFont
from pypdf import PdfReader, PdfWriter
from reportlab.lib.colors import Color
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen.canvas import Canvas

OUT = Path(__file__).resolve().parents[2] / "public" / "plans-takeoff-corpus"
OUT.mkdir(parents=True, exist_ok=True)
PAGE = (1190, 842)
PT_PER_M_50 = 72 / 25.4 * 1000 / 50


def header(c: Canvas, title: str, plan: str, revision: str, level: str, scale: int | None = 50, document_type: str = "PLAN DE NIVEAU"):
    c.setFillColor(Color(.08, .14, .18))
    c.setFont("Helvetica-Bold", 18)
    c.drawString(35, 800, title)
    c.setFont("Helvetica", 9)
    c.drawString(35, 782, f"TYPE : {document_type} | PLAN N° {plan} | REVISION {revision} | NIVEAU : {level} | UNITE : m")
    if scale:
        c.drawString(900, 782, f"Echelle 1:{scale}")
    c.line(35, 772, 1155, 772)


def room(c: Canvas, x: float, y: float, width_m: float, depth_m: float, name: str, *, scale: int = 50, display_dimensions: tuple[float, float] | None = None):
    pt_per_m = 72 / 25.4 * 1000 / scale
    width, depth = width_m * pt_per_m, depth_m * pt_per_m
    c.setLineWidth(4)
    c.setStrokeColor(Color(.12, .23, .25))
    c.setFillColor(Color(.93, .96, .95))
    c.rect(x, y, width, depth, stroke=1, fill=1)
    c.setFillColor(Color(.12, .23, .25))
    c.setFont("Helvetica-Bold", 11)
    c.drawCentredString(x + width / 2, y + depth / 2, name)
    c.setFont("Helvetica", 8)
    shown_width, shown_depth = display_dimensions or (width_m, depth_m)
    c.drawCentredString(x + width / 2, y + depth / 2 - 14, f"{shown_width:.2f} x {shown_depth:.2f} m")
    return width * depth


def note(c: Canvas, x: float, y: float, value: str, *, size: int = 9):
    c.setFillColor(Color(.12, .23, .25))
    c.setFont("Helvetica", size)
    c.drawString(x, y, value)


def pdf(name: str, pages: Iterable):
    c = Canvas(str(OUT / name), pagesize=PAGE, invariant=1, pageCompression=0)
    c.setAuthor("Devizia - corpus fictif de qualification")
    for draw in pages:
        draw(c)
        c.showPage()
    c.save()


def crop_transformed_fixture():
    path = OUT / "rectangle-transforme.pdf"
    reader = PdfReader(path)
    page = reader.pages[0]
    page.cropbox.lower_left = (20, 30)
    page.cropbox.upper_right = (820, 1160)
    writer = PdfWriter()
    writer.add_page(page)
    writer.add_metadata({"/Author": "Devizia - corpus fictif de qualification", "/Title": "Rectangle transforme"})
    temporary = path.with_suffix(".tmp.pdf")
    with temporary.open("wb") as stream:
        writer.write(stream)
    temporary.replace(path)


def plain_pied(c: Canvas):
    header(c, "MAISON INDIVIDUELLE PLAIN-PIED", "A-101", "B", "RDC")
    room(c, 70, 430, 5, 4, "Séjour")
    room(c, 410, 430, 3, 4, "Cuisine")
    room(c, 70, 220, 4, 3, "Chambre 1")
    room(c, 340, 220, 2, 3, "Sdb")
    note(c, 760, 720, "HSP : 2,50 m")
    note(c, 760, 690, "Ouvertures Séjour: 1 porte 0,90 x 2,04 m; 2 fenêtres 1,20 x 1,15 m")
    note(c, 760, 670, "Ouvertures Cuisine: 1 fenêtre 1,00 x 1,15 m")


def etage_rdc(c: Canvas):
    header(c, "MAISON A ETAGE", "A-201", "A", "RDC")
    room(c, 100, 330, 6, 5, "Séjour")
    room(c, 470, 330, 3, 5, "Cuisine")
    note(c, 800, 700, "HSP : 2,60 m")


def etage_1(c: Canvas):
    header(c, "MAISON A ETAGE", "A-202", "A", "ETAGE 1")
    room(c, 100, 360, 4, 3.5, "Chambre 1")
    room(c, 370, 360, 4, 3.5, "Chambre 2")
    room(c, 640, 360, 2.5, 3.5, "Salle de bains")
    note(c, 850, 700, "HSP : 2,50 m")


def openings(c: Canvas):
    header(c, "PLAN DES OUVERTURES", "A-301", "C", "RDC")
    room(c, 120, 310, 7, 5, "Séjour")
    note(c, 650, 700, "HSP : 2,70 m")
    note(c, 650, 670, "Ouvertures Séjour: 2 portes 0,90 x 2,04 m; 4 fenêtres 1,20 x 1,35 m")


def multiple_scales(c: Canvas):
    header(c, "DETAILS A ECHELLES MULTIPLES", "D-401", "A", "DETAILS", None)
    note(c, 100, 720, "ZONE A | Echelle 1:50")
    room(c, 100, 420, 4, 3, "Bureau", scale=50)
    note(c, 700, 720, "ZONE B | Echelle 1:100")
    room(c, 700, 500, 8, 6, "Garage", scale=100)
    note(c, 500, 260, "HSP : 2,50 m")


def vector_detail(c: Canvas):
    header(c, "PLAN VECTORIEL DETAILLE", "A-501", "D", "RDC")
    room(c, 80, 400, 4.5, 3.5, "Atelier")
    room(c, 370, 400, 3, 3.5, "Bureau")
    room(c, 570, 400, 2, 3.5, "Cellier")
    note(c, 820, 700, "HSP : 3,00 m")
    note(c, 820, 670, "Ouvertures Atelier: 1 porte 1,80 x 2,20 m; 2 fenêtres 1,50 x 1,20 m")


def contradiction(c: Canvas):
    header(c, "PLAN A COTES CONTRADICTOIRES", "A-601", "A", "RDC")
    room(c, 100, 350, 5, 4, "Séjour")
    note(c, 700, 700, "HSP : 2,50 m")
    note(c, 700, 660, "Longueur mur A : 5,00 m")
    note(c, 700, 640, "Longueur mur A : 5,40 m")


def incomplete(c: Canvas):
    header(c, "ESQUISSE INCOMPLETE", "E-701", "A", "RDC", None)
    room(c, 100, 350, 5, 4, "Séjour")
    note(c, 700, 660, "DOCUMENT DE TRAVAIL - ECHELLE NON RENSEIGNEE")


def section(c: Canvas):
    header(c, "COUPE AA", "C-801", "B", "COUPE", 50, "COUPE")
    note(c, 100, 650, "COUPE")
    note(c, 100, 610, "Hauteur sous plafond : 2,50 m")
    note(c, 100, 580, "Hauteur totale : 5,80 m")
    c.setLineWidth(3)
    c.line(100, 250, 950, 250)
    c.line(180, 250, 180, 600)
    c.line(800, 250, 800, 600)
    c.line(180, 600, 800, 600)


def facade(c: Canvas):
    header(c, "FACADE SUD", "F-802", "B", "FACADE", 100, "FACADE")
    note(c, 100, 650, "FACADE")
    note(c, 100, 610, "Largeur bâtiment : 12,00 m")
    c.setLineWidth(3)
    c.rect(180, 250, 680, 300, stroke=1, fill=0)


def path_traps(c: Canvas):
    header(c, "GEOMETRIES NON RECTANGULAIRES", "T-901", "A", "RDC")
    c.setLineWidth(4)
    triangle = c.beginPath()
    triangle.moveTo(90, 420)
    triangle.lineTo(330, 420)
    triangle.lineTo(210, 650)
    triangle.close()
    c.drawPath(triangle, stroke=1, fill=0)
    note(c, 180, 500, "Atelier", size=11)
    opened = c.beginPath()
    opened.moveTo(410, 420)
    opened.lineTo(650, 420)
    opened.lineTo(650, 650)
    opened.lineTo(520, 650)
    c.drawPath(opened, stroke=1, fill=0)
    note(c, 520, 500, "Bureau", size=11)
    compound = c.beginPath()
    compound.rect(740, 420, 160, 200)
    compound.rect(920, 420, 160, 200)
    c.drawPath(compound, stroke=1, fill=0)
    note(c, 850, 500, "Cuisine", size=11)
    note(c, 800, 700, "HSP : 2,50 m")


def transformed_rectangle(c: Canvas):
    c.setPageRotation(90)
    header(c, "RECTANGLE TRANSFORME", "T-902", "A", "RDC")
    note(c, 650, 740, "Echelle 1:50")
    c.saveState()
    c.translate(120, 320)
    c.scale(1.25, 1.25)
    room(c, 0, 0, 4, 3, "Garage", display_dimensions=(5, 3.75))
    c.restoreState()
    note(c, 650, 700, "HSP : 2,50 m")


def duplicated_room_labels(c: Canvas):
    header(c, "LIBELLES DE PIECES DUPLIQUES", "T-903", "A", "RDC")
    room(c, 100, 350, 4, 3, "Chambre 1")
    room(c, 430, 350, 4, 3, "Chambre 1")
    note(c, 800, 700, "HSP : 2,50 m")


def opening_prefix(c: Canvas):
    header(c, "RATTACHEMENT EXACT DES OUVERTURES", "T-904", "A", "RDC")
    room(c, 100, 350, 4, 3, "Chambre 1")
    note(c, 800, 700, "HSP : 2,50 m")
    note(c, 700, 660, "Ouvertures Chambre 10: 2 fenêtres 1,20 x 1,15 m")


def ambiguous_heights(c: Canvas):
    header(c, "HAUTEURS NON RATTACHEES", "T-905", "A", "RDC")
    room(c, 100, 350, 5, 4, "Séjour")
    note(c, 800, 700, "HSP : 2,50 m")
    note(c, 800, 670, "HSP : 2,70 m")


def openings_without_height(c: Canvas):
    header(c, "OUVERTURES SANS HAUTEUR", "T-906", "A", "RDC")
    room(c, 100, 350, 4, 3, "Salon")
    note(c, 700, 660, "Ouvertures Salon: 1 porte 0,90 x 2,04 m; 2 fenêtres 1,20 x 1,15 m")


def scan_pdf():
    image = Image.new("RGB", (1400, 990), "white")
    draw = ImageDraw.Draw(image)
    font = ImageFont.load_default(size=24)
    draw.text((50, 40), "PLAN NUMERISE / MAISON TEMOIN", fill="#243b3d", font=font)
    draw.rectangle((180, 220, 780, 720), outline="#243b3d", width=8)
    draw.text((400, 450), "SEJOUR", fill="#243b3d", font=font)
    draw.text((370, 170), "6,00 m", fill="#243b3d", font=font)
    draw.text((80, 450), "5,00 m", fill="#243b3d", font=font)
    c = Canvas(str(OUT / "plan-scanne.pdf"), pagesize=PAGE, invariant=1, pageCompression=0)
    c.drawImage(ImageReader(image), 0, 0, width=PAGE[0], height=PAGE[1])
    c.save()


def main():
    pdf("maison-plain-pied.pdf", [plain_pied])
    pdf("maison-etage.pdf", [etage_rdc, etage_1])
    pdf("ouvertures-multiples.pdf", [openings])
    pdf("zones-multi-echelles.pdf", [multiple_scales])
    pdf("plan-vectoriel-detaille.pdf", [vector_detail])
    scan_pdf()
    pdf("cotes-contradictoires.pdf", [contradiction])
    pdf("plan-incomplet.pdf", [incomplete])
    pdf("coupe-facade.pdf", [section, facade])
    pdf("geometries-piegeuses.pdf", [path_traps])
    pdf("rectangle-transforme.pdf", [transformed_rectangle])
    crop_transformed_fixture()
    pdf("associations-ambigues.pdf", [duplicated_room_labels, opening_prefix, ambiguous_heights, openings_without_height])
def polygon_room(c, x, y, vertices, name, label_at):
    contour = c.beginPath()
    for index, (dx, dy) in enumerate(vertices):
        drawing_command = contour.moveTo if index == 0 else contour.lineTo
        drawing_command(x + dx * PT_PER_M_50, y + dy * PT_PER_M_50)
    contour.close()
    c.drawPath(contour, stroke=1, fill=0)
    note(c, x + label_at[0] * PT_PER_M_50, y + label_at[1] * PT_PER_M_50, name, size=11)


def irregular_ground_floor(c: Canvas):
    header(c, "MAISON TEST - RDC", "Q-132", "A", "RDC")
    polygon_room(c, 90, 370, [(0, 0), (5, 0), (5, 2), (3, 2), (3, 4), (0, 4)], "Séjour", (1, 1))
    polygon_room(c, 560, 370, [(0, 0), (6, 0), (6, 5), (4, 5), (4, 2), (2, 2), (2, 5), (0, 5)], "Atelier", (.4, 3))
    note(c, 90, 280, "HSP : 2,50 m")
    note(c, 90, 255, "Ouvertures Séjour: 1 porte 0,90 x 2,00 m")
    note(c, 90, 230, "Largeur bâtiment : 12,00 m")
    note(c, 90, 205, "Refend RF-01 | Poteau P01 | Escalier E01")


def irregular_attic(c: Canvas):
    header(c, "MAISON TEST - ETAGE", "Q-133", "A", "R+1")
    polygon_room(c, 130, 410, [(0, 0), (6, 0), (3, 4), (0, 4)], "Bureau", (1, 1))
    note(c, 90, 280, "HSP Bureau : 2,35 m")


def irregular_section(c: Canvas):
    header(c, "MAISON TEST - COUPE", "Q-134", "A", "RDC", document_type="COUPE")
    note(c, 90, 690, "Largeur bâtiment : 12,50 m")
    note(c, 90, 660, "HSP Séjour : 2,50 m")
    note(c, 90, 630, "Matériau parois : brique")


def topology_traps(c: Canvas):
    header(c, "MAISON TEST - RESERVATIONS", "Q-135", "A", "R+2")
    polygon_room(c, 80, 320, [(0, 0), (5, 0), (5, 5), (0, 5)], "Cellier", (.4, .4))
    c.rect(145, 410, 45, 50, stroke=1, fill=0)
    polygon_room(c, 480, 320, [(0, 0), (5, 0), (5, 2), (2, 2), (2, 5), (0, 5)], "Chambre 1", (3, 3))
    polygon_room(c, 820, 320, [(0, 0), (4, 3), (0, 3), (4, 0)], "Chambre 2", (1, 1))


def v132_corpus():
    pdf("maison-irreguliere-tce.pdf", [irregular_ground_floor, irregular_attic, irregular_section, topology_traps])

def knowledge_ground(c: Canvas):
    header(c, "CHANTIER TEMOIN - REZ-DE-CHAUSSEE", "IPE-01", "A", "RDC")
    room(c, 160, 340, 5, 4, "Séjour")
    note(c, 70, 235, "Surface totale des travaux : 32 m²")
    note(c, 70, 210, "Altitude du niveau : 0,00 m")
    note(c, 70, 188, "Matériau parois : brique")


def knowledge_section(c: Canvas):
    header(c, "CHANTIER TEMOIN - COUPE", "IPE-02", "A", "RDC", document_type="COUPE")
    note(c, 90, 690, "HSP Séjour : 2,50 m")


def knowledge_conflict(c: Canvas):
    header(c, "CHANTIER TEMOIN - COUPE A VERIFIER", "IPE-03", "A", "RDC", document_type="COUPE")
    note(c, 90, 690, "HSP Séjour : 2,70 m")


def knowledge_upper(c: Canvas):
    header(c, "CHANTIER TEMOIN - ETAGE", "IPE-04", "A", "R+1")
    room(c, 160, 340, 4, 3, "Bureau")
    note(c, 70, 235, "HSP Bureau : 2,40 m")
    note(c, 70, 210, "Altitude du niveau : 3,10 m")


def v133_corpus():
    pdf("chantier-temoin-v133.pdf", [knowledge_ground, knowledge_section, knowledge_conflict, knowledge_upper])


if __name__ == "__main__":
    main()
    v132_corpus()
    v133_corpus()
