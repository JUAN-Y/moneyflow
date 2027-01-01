"""PDF de Money Flow en Vercel: renglones de los estados, imagen de cada comprobante y los tres reportes de la conciliación."""
import json
import os
import re
import sys
import traceback
from http.server import BaseHTTPRequestHandler
from urllib.parse import parse_qsl, urlsplit

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from _flow import base, comprobantes, informes  # noqa: E402

MONTH = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
UUID = re.compile(r"^[0-9a-fA-F-]{36}$")
LIMIT = 4_400_000       # Vercel no deja pasar más en un pedido ni en una respuesta
JSON = "application/json"


def answer(op, q, token, body):
    """(tipo, datos, cabeceras)"""
    if not op:
        return JSON, b'{"ok": true}', {}
    base.user_id(token)
    if op == "rows":
        words = []
        found = comprobantes.rows(body, words)
        return JSON, json.dumps({"monthly": any(part for _, part in words), "rows": [
            {"date": r[0], "cents": r[1], "page": r[2], "top": r[3], "bottom": r[4], "text": t, "part": part}
            for r, (t, part) in zip(found, words)]}).encode(), {}
    if op == "page":
        return "image/jpeg", informes.page(body, int(q.get("n") or 0)), {}
    if op == "image" and UUID.match(q.get("tx", "")):
        rows = base.table("tx_proofs", token, {"select": "page,top,bottom,proofs(user_id,sha,kind)", "tx_id": f"eq.{q['tx']}", "order": "tx_id"})
        if not rows or not rows[0]["proofs"]:
            raise base.HTTPException(404, "Ese movimiento no tiene comprobante.")
        r, proof = rows[0], rows[0]["proofs"]
        num = {k: None if r[k] is None else float(r[k]) for k in ("top", "bottom")}
        kind, data = comprobantes.image({"kind": proof["kind"], "page": r["page"], **num, "data": base.download(proof, token)})
        return kind, data, {}
    if op == "months":
        saved = base.table("conciliations", token, {"select": "account_id,month", "order": "account_id,month"})
        with base.Data(token) as d:
            rows = informes.from_stored({(d.accounts.get(s["account_id"]), s["month"]) for s in saved})
            return JSON, json.dumps({"data": [{**r, "account_id": d.account_ids[r["account_id"]]} for r in rows]}).encode(), {}
    first, last, kind = q.get("first", ""), q.get("last", ""), q.get("kind")
    if op == "report" and kind in ("app", "banco", "conciliacion") and MONTH.match(first) and MONTH.match(last) and first <= last:
        with base.Data(token) as d:
            name, data = informes.build(d.accounts.get(q.get("account")), first, last, kind)
        return "application/pdf", data, {"X-Name": name, "X-Pages": str(informes.page_count(data))}
    raise base.HTTPException(400, "Consulta no válida.")


class handler(BaseHTTPRequestHandler):
    def go(self):
        status, extra = 200, {}
        try:
            q = dict(parse_qsl(urlsplit(self.path).query))
            size = int(self.headers.get("content-length") or 0)
            if size > LIMIT:
                raise base.HTTPException(413, "El archivo pasa de 4 MB.")
            token = (self.headers.get("authorization") or "").removeprefix("Bearer ").strip()
            kind, data, extra = answer(q.get("op"), q, token, self.rfile.read(size))
            if len(data) > LIMIT:
                raise base.HTTPException(413, "El documento pesa demasiado para abrirlo. Hazlo con menos meses.")
        except base.HTTPException as e:
            status, kind, data, extra = e.status, JSON, json.dumps({"detail": e.detail}).encode(), {}
        except Exception:  # noqa
            traceback.print_exc()
            status, kind, data, extra = 500, JSON, json.dumps({"detail": "No se pudo leer ese archivo."}).encode(), {}
        self.send_response(status)
        for k, v in {"Content-Type": kind, "Content-Length": str(len(data)), "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", **extra}.items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(data)

    do_GET = do_POST = go
