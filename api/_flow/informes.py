"""Los tres PDF de cada conciliación: reporte de la app, estados del banco (unidos) y conciliación línea por línea."""
import io
import re
import unicodedata
from collections import Counter, defaultdict
from xml.sax.saxutils import escape

from . import base as db
from . import comprobantes
from .base import HTTPException

MESES = "enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre".split()


def money(c):
    return f"{c / 100:,.2f}"


def day(d):
    return "/".join(reversed(d.split("-")))


def month_name(m):
    return f"{MESES[int(m[5:]) - 1].capitalize()} {m[:4]}"


def _load(account_id, first, last):
    acc = db.query("SELECT id, name, type, balance FROM fin_accounts WHERE id=?", (account_id,))
    if not acc:
        raise HTTPException(404, "Esa cuenta ya no existe.")
    txs = []
    for r in db.query("SELECT id, date, amount, type, category, merchant, description FROM fin_tx "
                      "WHERE account_id=? AND date>=? AND date<=? ORDER BY date, id", (account_id, first + "-01", last + "-31")):
        txs.append({"id": r["id"], "date": r["date"][:10], "cents": r["amount"] if r["type"] == "income" else -r["amount"],
                    "category": r["category"] or "", "text": r["merchant"] or r["description"] or ""})
    return acc[0], txs


def _statements(txs):
    """Los PDF del banco enlazados a estos movimientos: {id: datos} y a qué renglón apunta cada movimiento."""
    ids = {t["id"] for t in txs}
    links = [r for r in db.query("SELECT l.tx_id, l.proof_id, l.page, l.top FROM fin_tx_proof l "
                                 "JOIN fin_proofs p ON p.id=l.proof_id WHERE p.kind='statement'") if r["tx_id"] in ids]
    files = {}
    for pid in sorted({r["proof_id"] for r in links}):
        data = db.query("SELECT data FROM fin_proofs WHERE id=?", (pid,))[0]["data"]
        words = []
        found = comprobantes.rows(data, words)
        files[pid] = {"data": data, "rows": [{"date": r[0], "cents": r[1], "page": r[2], "top": r[3], "text": t, "part": part}
                                             for r, (t, part) in zip(found, words)]}
    return files, {r["tx_id"]: (r["proof_id"], r["page"], round(r["top"] or 0, 1)) for r in links}


def bank_pdf(files):
    """Todos los estados del período en un solo PDF, del más viejo al más nuevo."""
    import pypdfium2
    out, sources = pypdfium2.PdfDocument.new(), []
    for f in sorted(files.values(), key=lambda f: min((r["date"] for r in f["rows"]), default="")):
        sources.append(pypdfium2.PdfDocument(f["data"]))
        out.import_pages(sources[-1])
    buf = io.BytesIO()
    out.save(buf)
    for d in sources + [out]:
        d.close()
    return buf.getvalue()


def _bank_balance(files):
    """(fecha, saldo) de la línea más reciente de los PDF de cuenta (los de tarjeta no traen saldo)."""
    import pypdfium2
    best = None
    for f in files.values():
        doc = pypdfium2.PdfDocument(f["data"])
        try:
            text = doc[0].get_textpage().get_text_range()
        finally:
            doc.close()
        dates = list(comprobantes.DATE.finditer(text))
        for i, m in enumerate(dates):
            part = text[m.end():dates[i + 1].start() if i + 1 < len(dates) else len(text)]
            got = re.search(r"(?:^|\s)-?[\d,]*\d\.\d{2}\s+(-?[\d,]*\d\.\d{2})(?=\s|$)", " ".join(part.split()))
            if got:
                row = (f"{m[3]}-{m[2]}-{m[1]}", round(float(got[1].replace(",", "")) * 100))
                if not best or row[0] > best[0]:
                    best = row
                break
    return best


def _pdf(title, subtitle, story):
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import letter
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    styles = getSampleStyleSheet()
    small = styles["BodyText"].clone("small", fontSize=7, leading=8.5)
    parts = [Paragraph(escape(title), styles["Title"]), Paragraph(escape(subtitle), styles["Heading3"])]
    for kind, *args in story:
        if kind == "h":
            parts.append(Paragraph(escape(args[0]), styles["Heading2"]))
        elif kind == "s":
            parts.append(Paragraph(escape(args[0]), styles["Heading4"]))
        elif kind == "p":
            parts += [Paragraph(escape(args[0]), styles["BodyText"]), Spacer(1, 6)]
        else:       # tabla: filas, anchos, columnas de montos
            rows, widths, right = args
            data = [rows[0]] + [[Paragraph(escape(c), small) if i not in right else c for i, c in enumerate(r)] for r in rows[1:]]
            table = Table(data, colWidths=widths, repeatRows=1)
            style = [("FONTSIZE", (0, 0), (-1, -1), 7.5), ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                     ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#dfe7e4")),
                     ("GRID", (0, 0), (-1, -1), 0.25, colors.HexColor("#bbbbbb")), ("VALIGN", (0, 0), (-1, -1), "TOP")]
            style += [("ALIGN", (i, 0), (i, -1), "RIGHT") for i in right]
            table.setStyle(TableStyle(style))
            parts += [table, Spacer(1, 8)]
    buf = io.BytesIO()
    SimpleDocTemplate(buf, pagesize=letter, leftMargin=36, rightMargin=36, topMargin=36, bottomMargin=34,
                      title=f"{title} - {subtitle}").build(parts)
    return buf.getvalue()


def _sums(rows):
    return sum(r["cents"] for r in rows if r["cents"] > 0), -sum(r["cents"] for r in rows if r["cents"] < 0)


INTERNAL = ("Transferencia propia", "Pago de tarjeta")      # las mismas que la app no cuenta como ingreso ni gasto


def _is_loan(category):
    plain = unicodedata.normalize("NFKD", category or "").encode("ascii", "ignore").decode().lower()
    return re.match(r"prestamo\b", plain) is not None


def _signed(r):
    return r["amount"] if r["type"] == "income" else -r["amount"]


def _by_category(title, rows, empty):
    """Sección con el total, el resumen por categoría y los movimientos de cada una."""
    story = [("h", title)]
    if not rows:
        return story + [("p", empty)]
    groups = defaultdict(list)
    for t in rows:
        groups[t["category"]].append(t)
    total = sum(abs(t["cents"]) for t in rows)
    ordered = sorted(groups.items(), key=lambda kv: -sum(abs(t["cents"]) for t in kv[1]))
    summary = [["Categoría", "Movimientos", "Monto"]]
    summary += [[name, str(len(g)), money(sum(abs(t["cents"]) for t in g))] for name, g in ordered]
    summary.append(["Total", str(len(rows)), money(total)])
    story.append(("t", summary, [300, 90, 130], (1, 2)))
    for name, g in ordered:
        story.append(("s", f"{name} · RD$ {money(sum(abs(t['cents']) for t in g))}"))
        story.append(("t", [["Fecha", "Concepto", "Monto"]] + [[day(t["date"]), t["text"], money(abs(t["cents"]))] for t in g],
                      [60, 380, 80], (2,)))
    return story


def _receivable(first, last):
    """Por cobrar: los préstamos (categorías «Préstamo …», de todas las cuentas) y lo anotado pendiente."""
    start, end = first + "-01", last + "-31"
    loans = defaultdict(list)
    for r in db.query("SELECT date, amount, type, category, merchant, description FROM fin_tx WHERE date<=? ORDER BY date, id", (end,)):
        if _is_loan(r["category"]):
            loans[r["category"]].append(r)
    story = [("h", "Por cobrar"), ("p", "Incluye los movimientos de todas las cuentas.")]
    summary = [["Préstamo", "Saldo anterior", "Prestado", "Abonado", "Saldo final"]]
    details, totals, pending = [], [0, 0, 0, 0], 0
    for name, rows in sorted(loans.items()):
        before = -sum(_signed(r) for r in rows if r["date"][:10] < start)
        inside = [r for r in rows if r["date"][:10] >= start]
        lent = sum(r["amount"] for r in inside if r["type"] != "income")
        paid = sum(r["amount"] for r in inside if r["type"] == "income")
        values = [before, lent, paid, before + lent - paid]
        summary.append([name] + [money(v) for v in values])
        totals = [a + b for a, b in zip(totals, values)]
        pending += max(0, values[3])
        if inside:
            details += [("s", name), ("t", [["Fecha", "Concepto", "Movimiento", "Monto"]] +
                         [[day(r["date"][:10]), r["merchant"] or r["description"] or "",
                           "Abonó" if r["type"] == "income" else "Se prestó", money(r["amount"])] for r in inside],
                         [60, 310, 70, 80], (3,))]
    other = db.query("SELECT debtor_name, amount, due_date, notes FROM fin_receivables WHERE status='pending' ORDER BY due_date")
    pending += sum(r["amount"] for r in other)
    story.append(("p", f"Total por cobrar: RD$ {money(pending)}"))
    if loans:
        summary.append(["Total"] + [money(v) for v in totals])
        story += [("t", summary, [200, 80, 80, 80, 80], (1, 2, 3, 4))] + details
    if other:
        story += [("s", "Otros cobros pendientes (a hoy)"),
                  ("t", [["Quién debe", "Nota", "Vence", "Monto"]] +
                   [[r["debtor_name"], r["notes"] or "", day(r["due_date"][:10]) if r["due_date"] else "", money(r["amount"])]
                    for r in other], [160, 220, 60, 80], (3,))]
    if not loans and not other:
        story.append(("p", "Nadie te debe."))
    return story


def _debts(title, where, empty):
    """Préstamos y Deudas: lo registrado, con su saldo a hoy (la app no guarda saldos por fecha)."""
    rows = db.query("SELECT name, total_amount, remaining_amount, monthly_payment, due_date FROM fin_debts " + where + " ORDER BY id")
    story = [("h", title)]
    if not rows:
        return story + [("p", empty)]
    table = [["Nombre", "Total", "Pagado", "Pendiente", "Cuota mensual", "Vence"]]
    table += [[r["name"], money(r["total_amount"]), money(r["total_amount"] - r["remaining_amount"]), money(r["remaining_amount"]),
               money(r["monthly_payment"]), day(r["due_date"][:10]) if r["due_date"] else ""] for r in rows]
    table.append(["Total", money(sum(r["total_amount"] for r in rows)),
                  money(sum(r["total_amount"] - r["remaining_amount"] for r in rows)),
                  money(sum(r["remaining_amount"] for r in rows)), money(sum(r["monthly_payment"] for r in rows)), ""])
    return story + [("p", "Saldo a la fecha de hoy."), ("t", table, [160, 75, 75, 75, 75, 60], (1, 2, 3, 4))]


def app_report(acc, txs, subtitle, first, last):
    months = sorted({t["date"][:7] for t in txs})
    table = [["Mes", "Movimientos", "Entró", "Salió", "Neto"]]
    for name, rows in [(month_name(m), [t for t in txs if t["date"][:7] == m]) for m in months] + [("Total", txs)]:
        i, o = _sums(rows)
        table.append([name, str(len(rows)), money(i), money(o), money(i - o)])
    real = [t for t in txs if t["category"] not in INTERNAL]
    moved = [t for t in txs if t["category"] in INTERNAL]
    story = [("p", "Montos en RD$."), ("h", "Resumen de la cuenta"), ("t", table, [130, 70, 110, 110, 110], (1, 2, 3, 4))]
    story += _by_category("Ingresos", [t for t in real if t["cents"] > 0], "No hubo ingresos en el período.")
    story += _by_category("Gastos", [t for t in real if t["cents"] < 0], "No hubo gastos en el período.")
    if moved:
        story += [("h", "Transferencias propias y pagos de tarjeta"),
                  ("p", "Dinero que solo cambia de bolsillo: no cuenta como ingreso ni gasto."),
                  ("t", [["Fecha", "Categoría", "Concepto", "Monto"]] +
                   [[day(t["date"]), t["category"], t["text"], money(t["cents"])] for t in moved], [55, 135, 260, 70], (3,))]
    story += _receivable(first, last)
    story += _debts("Préstamos", "WHERE type='loan'", "No hay préstamos registrados.")
    story += _debts("Deudas", "", "No hay deudas registradas.")
    return _pdf("Reporte de la app", subtitle, story)


def _missing(account_id, files, pairs, months):
    """Líneas del banco que ningún movimiento cubre (la misma línea en dos PDF cuenta una vez)."""
    seen = Counter()
    for f in files.values():
        here = Counter((r["part"], r["date"], r["cents"]) for r in f["rows"])
        for (_, date, cents), n in here.items():
            seen[(date, cents)] = max(seen[(date, cents)], n)
    used = Counter((b["date"], b["cents"]) for _, b in pairs if b)
    first = (db.query("SELECT MIN(date) AS d FROM fin_tx WHERE account_id=?", (account_id,))[0]["d"] or "")[:10]
    text_of = {(r["date"], r["cents"]): r["text"] for f in files.values() for r in f["rows"]}
    return sorted((date, cents, text_of[(date, cents)]) for (date, cents), n in (seen - used).items()
                  for _ in range(n) if date[:7] in months and date >= first)


def _match(files, links, txs):
    """Cada movimiento con la línea del banco a la que está enlazado (o None)."""
    at = {(pid, r["page"], round(r["top"], 1)): r for pid, f in files.items() for r in f["rows"]}
    return [(t, at.get(links.get(t["id"]))) for t in txs]


def from_stored(skip):
    """Conciliación de los meses sin resultado guardado, sacada de los estados que ya están subidos."""
    linked = db.query("SELECT DISTINCT t.account_id AS a, substr(t.date, 1, 7) AS m FROM fin_tx t "
                      "JOIN fin_tx_proof l ON l.tx_id=t.id JOIN fin_proofs p ON p.id=l.proof_id WHERE p.kind='statement'")
    todo = defaultdict(set)
    for r in linked:
        if (r["a"], r["m"]) not in skip:
            todo[r["a"]].add(r["m"])
    out = []
    for account_id, months in todo.items():
        _, txs = _load(account_id, min(months), max(months))
        files, links = _statements(txs)
        pairs = _match(files, links, txs)
        missing = _missing(account_id, files, pairs, months)
        for m in sorted(months):
            mine = [(t, b) for t, b in pairs if t["date"].startswith(m)]
            done = [t for t, b in mine if b]
            out.append({"account_id": account_id, "month": m, "matched": len(done), "extra": len(mine) - len(done),
                        "missing": sum(1 for x in missing if x[0].startswith(m)), "cents": sum(t["cents"] for t in done)})
    return out


def reconciliation(acc, txs, files, links, subtitle):
    pairs = _match(files, links, txs)
    months = sorted({t["date"][:7] for t in txs})
    missing = _missing(acc["id"], files, pairs, months)
    table = [["Mes", "En la app", "Con línea del banco", "Neto app", "Neto banco", "Diferencia", "Falta en app"]]
    for name, month in [(month_name(m), m) for m in months] + [("Total", "")]:
        rows = [(t, b) for t, b in pairs if t["date"].startswith(month)]
        app, bank = sum(t["cents"] for t, _ in rows), sum(b["cents"] for _, b in rows if b)
        table.append([name, str(len(rows)), str(sum(1 for _, b in rows if b)), money(app), money(bank), money(app - bank),
                      str(sum(1 for x in missing if x[0].startswith(month)))])
    done = sum(1 for _, b in pairs if b)
    total = len(pairs) + len(missing)
    percent = done * 100 // total if total else 0
    story = [("p", f"Resultado: {percent}% conciliado. {done} movimientos coinciden con el banco, {len(pairs) - done} sin línea "
                   f"del banco y {len(missing)} líneas del banco que faltan en la app. Montos en RD$."),
             ("t", table, [100, 52, 80, 82, 82, 70, 60], (1, 2, 3, 4, 5, 6))]
    balance = _bank_balance(files) if acc["type"] != "credit_card" else None
    if balance:
        date, bank = balance
        later = db.query("SELECT COALESCE(SUM(CASE type WHEN 'income' THEN amount ELSE -amount END), 0) AS s "
                         "FROM fin_tx WHERE account_id=? AND date>?", (acc["id"], date))[0]["s"]
        app = acc["balance"] - later
        story.append(("p", f"Saldo al {day(date)}: banco {money(bank)}, app {money(app)}, diferencia {money(app - bank)}."))
    if missing:
        story += [("h", "Faltan en la app"), ("t", [["Fecha", "Descripción en el banco", "Monto"]] +
                   [[day(d), text, money(c)] for d, c, text in missing], [60, 380, 80], (2,))]
    lines = [["Fecha", "Descripción en el banco", "Concepto en la app", "Monto banco", "Monto app", "OK"]]
    lines += [[day(t["date"]), b["text"] if b else "", t["text"], money(b["cents"]) if b else "", money(t["cents"]),
               "Sí" if b else "No"] for t, b in pairs]
    story += [("h", "Línea por línea"), ("t", lines, [52, 170, 170, 58, 58, 20], (3, 4))]
    return _pdf("Conciliación bancaria", subtitle, story)


def page_count(data):
    doc = comprobantes._pdf(data)
    try:
        return len(doc)
    finally:
        doc.close()


def page(data, n):
    """Una hoja del PDF como imagen, para verlo dentro de la app (el celular no muestra PDF ahí)."""
    doc = comprobantes._pdf(data)
    try:
        if not 0 <= n < len(doc):
            raise HTTPException(404, "Esa página no existe.")
        buf = io.BytesIO()
        doc[n].render(scale=1.6).to_pil().convert("RGB").save(buf, "JPEG", quality=75)
        return buf.getvalue()
    finally:
        doc.close()


def build(account_id, first, last, kind):
    """(nombre del archivo, PDF) del documento pedido."""
    acc, txs = _load(account_id, first, last)
    period = month_name(first) if first == last else f"{month_name(first)} a {month_name(last)}"
    subtitle = f"{acc['name']} · {period}"
    name = {"app": "Reporte app", "banco": "Reporte banco", "conciliacion": "Conciliacion"}[kind]
    if not txs:
        raise HTTPException(404, "No hay movimientos en ese período.")
    if kind == "app":
        data = app_report(acc, txs, subtitle, first, last)
    else:
        files, links = _statements(txs)
        if not files:
            raise HTTPException(404, "Primero compara ese período con el estado del banco.")
        data = bank_pdf(files) if kind == "banco" else reconciliation(acc, txs, files, links, subtitle)
    plain = unicodedata.normalize("NFKD", f"{name} {acc['name']} {first} {last}")
    safe = "".join(c for c in plain if c.isascii() and (c.isalnum() or c in " .-_"))
    return f"{safe}.pdf", data
