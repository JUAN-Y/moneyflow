"""Lee los renglones de los estados del banco y recorta el de cada movimiento."""
import io
import re

from .base import HTTPException

DATE = re.compile(r"\b(\d{2})/(\d{2})/(\d{4})\b")
AMOUNTS = re.compile(r"(?:^|\s)(-?[\d,]*\d\.\d{2})\s+-?[\d,]*\d\.\d{2}(?=\s|$)")


def _pdf(data):
    import pypdfium2
    try:
        return pypdfium2.PdfDocument(data)
    except Exception:  # noqa
        raise HTTPException(400, "Ese PDF no se pudo abrir.")


MONTHS = "ene feb mar abr may jun jul ago sep oct nov dic".split()
CUT = re.compile(r"\b\d{2} (%s) (\d{4})\b" % "|".join(MONTHS), re.I)
# Renglón del estado de cuenta mensual de la tarjeta (mismo orden que src/lib/conciliar.ts)
MONTHLY = re.compile(r"\b\d{4}\s+(?:\d{2}/[A-Za-z]{3}\s+)?(\d{2})/([a-z]{3})\.\s+([\s\S]*?)\s+(-?[\d,]*\d\.\d{2})\s+(-?[\d,]*\d\.\d{2})(?=\s|$)")


def _money(s):
    return round(float(s.replace(",", "")) * 100)


def _monthly(text):
    """(posición, fecha, centavos, descripción) de cada renglón de una página de estado mensual."""
    cut = CUT.search(text)
    if not cut or "fecha de corte" not in text.lower():
        return []
    out = []
    for m in MONTHLY.finditer(text):
        month = MONTHS.index(m[2]) + 1 if m[2] in MONTHS else 0
        cents = _money(m[5]) - _money(m[4])
        if month and cents:
            year = int(cut[2]) - (1 if month > MONTHS.index(cut[1].lower()) + 1 else 0)
            out.append((m.start(), f"{year}-{month:02d}-{m[1]}", cents, " ".join(m[3].split())))
    return out


def rows(data, texts=None):
    """Cada renglón del PDF de movimientos: (fecha, centavos, página, arriba, abajo), en puntos del PDF."""
    out, monthly, doc = [], [], _pdf(data)
    words = {True: [], False: []}     # descripciones: de estados mensuales y de movimientos
    try:
        for n, page in enumerate(doc):
            tp = page.get_textpage()
            text = tp.get_text_range()
            here = []
            state = _monthly(text)
            for start, date, cents, text_ in state:
                words[True].append(text_)
                index = tp.get_textpage_index(start) if hasattr(tp, "get_textpage_index") else start
                here.append([date, cents, n, tp.get_charbox(index, loose=True)[3]])
            found = [] if state else list(DATE.finditer(text))
            for i, m in enumerate(found):
                part = text[m.end():found[i + 1].start() if i + 1 < len(found) else len(text)]
                amounts = AMOUNTS.search(part.replace("\r", " ").replace("\n", " ").strip())
                if not amounts:
                    continue
                cents = round(float(amounts.group(1).replace(",", "")) * 100)
                index = tp.get_textpage_index(m.start()) if hasattr(tp, "get_textpage_index") else m.start()
                top = tp.get_charbox(index, loose=True)[3]
                here.append([f"{m[3]}-{m[2]}-{m[1]}", cents, n, top])
                words[False].append(re.sub(r"^\d+\s*", "", " ".join(part[:part.find(amounts.group(1))].split())))
            for i, r in enumerate(here):
                below = here[i + 1][3] if i + 1 < len(here) else r[3] - 24
                (monthly if state else out).append((r[0], r[1], r[2], r[3], below if below < r[3] else r[3] - 24))
    finally:
        doc.close()
    if texts is not None:
        texts.extend([(t, 1) for t in words[True]] + [(t, 0) for t in words[False]])
    return monthly + out


def image(r):
    """La imagen del comprobante: (tipo, datos). r: kind, data, page, top, bottom."""
    if r["kind"] == "photo":
        return "image/jpeg", r["data"]
    from PIL import Image, ImageChops, ImageDraw
    scale, doc = 2.0, _pdf(r["data"])
    try:
        page = doc[r["page"] or 0]
        height = page.get_size()[1]
        img = page.render(scale=scale).to_pil().convert("RGB")
    finally:
        doc.close()
    if r["kind"] == "statement":
        # sin los márgenes en blanco de los lados, para que en el celular se lea
        box = ImageChops.difference(img, Image.new("RGB", img.size, "white")).getbbox()
        y0, y1 = (height - r["top"] - 3) * scale, (height - r["bottom"] - 3) * scale
        mark = Image.new("RGB", img.size, "white")
        ImageDraw.Draw(mark).rectangle([0, y0, img.width, y1], fill=(255, 236, 130))
        img = ImageChops.multiply(img, mark)
        around = 45 * scale
        left, right = (max(0, box[0] - 10), min(img.width, box[2] + 10)) if box else (0, img.width)
        img = img.crop((left, max(0, int(y0 - around)), right, min(img.height, int(y1 + around))))
    out = io.BytesIO()
    img.save(out, "PNG", optimize=True)
    return "image/png", out.getvalue()
