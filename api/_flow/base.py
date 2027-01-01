"""Los datos de quien pide, leídos de Supabase con su propia sesión (las reglas de Supabase solo entregan lo suyo).

Se copian a una base temporal en memoria para hacer los reportes con consultas normales."""
import json
import os
import sqlite3
import threading
import urllib.error
import urllib.parse
import urllib.request
from decimal import Decimal

URL = (os.getenv("NEXT_PUBLIC_SUPABASE_URL") or "").rstrip("/")
KEY = os.getenv("NEXT_PUBLIC_SUPABASE_ANON_KEY") or ""
PAGE = 1000
_here = threading.local()


class HTTPException(Exception):
    def __init__(self, status, detail):
        super().__init__(detail)
        self.status, self.detail = status, detail


def fetch(path, token):
    req = urllib.request.Request(URL + path, headers={"apikey": KEY, "Authorization": f"Bearer {token}"})
    try:
        with urllib.request.urlopen(req, timeout=25) as r:
            return r.read()
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", "replace")
        if e.code == 401:
            raise HTTPException(401, "Tu sesión se cerró. Entra otra vez.")
        if "PGRST205" in body or "42P01" in body:
            raise HTTPException(400, "Falta correr en Supabase el SQL de comprobantes y conciliaciones.")
        raise HTTPException(502, "No se pudieron leer tus datos.")
    except OSError:
        raise HTTPException(502, "Supabase no respondió. Intenta otra vez.")


def user_id(token):
    """Comprueba la sesión con Supabase."""
    if not token:
        raise HTTPException(401, "Entra a tu cuenta.")
    try:
        return json.loads(fetch("/auth/v1/user", token))["id"]
    except HTTPException as e:
        raise HTTPException(401, "Tu sesión se cerró. Entra otra vez.") if e.status == 502 and "datos" in e.detail else e


def table(name, token, query):
    rows = []
    while True:
        part = json.loads(fetch(f"/rest/v1/{name}?{urllib.parse.urlencode({**query, 'limit': PAGE, 'offset': len(rows)})}", token), parse_float=Decimal)
        rows += part
        if len(part) < PAGE:
            return rows


def cents(v):
    return int(round(Decimal(str(v or 0)) * 100))


class Data:
    """Abre los datos de una persona durante un pedido. Los uuid pasan a números en orden de creación."""

    def __init__(self, token):
        self.token, self.files = token, {}

    def __enter__(self):
        t, order = self.token, {"order": "created_at,id"}
        accounts = table("accounts", t, {"select": "id,name,type,balance", **order})
        txs = table("transactions", t, {"select": "id,date,amount,type,category,merchant,description,account_id", **order})
        debts = table("debts", t, {"select": "name,type,total_amount,remaining_amount,monthly_payment,due_date", **order})
        owed = table("receivables", t, {"select": "debtor_name,amount,due_date,notes,status", **order})
        proofs = table("proofs", t, {"select": "id,user_id,sha,kind,name", **order})
        links = table("tx_proofs", t, {"select": "tx_id,proof_id,page,top,bottom", "order": "tx_id"})
        self.accounts = {a["id"]: i for i, a in enumerate(accounts, 1)}
        self.account_ids = {i: u for u, i in self.accounts.items()}
        self.txs = {x["id"]: i for i, x in enumerate(txs, 1)}
        self.proofs = {i: p for i, p in enumerate(proofs, 1)}
        number = {p["id"]: i for i, p in self.proofs.items()}
        c = self.c = sqlite3.connect(":memory:")
        c.row_factory = sqlite3.Row
        c.create_function("archivo", 1, self.file)
        c.executescript("""
            CREATE TABLE fin_accounts(id INTEGER PRIMARY KEY, name, type, balance INTEGER);
            CREATE TABLE fin_tx(id INTEGER PRIMARY KEY, date, amount INTEGER, type, category, merchant, description, account_id INTEGER);
            CREATE TABLE fin_debts(id INTEGER PRIMARY KEY, name, type, total_amount INTEGER, remaining_amount INTEGER, monthly_payment INTEGER, due_date);
            CREATE TABLE fin_receivables(id INTEGER PRIMARY KEY, debtor_name, amount INTEGER, due_date, notes, status);
            CREATE TABLE p(id INTEGER PRIMARY KEY, kind, name);
            CREATE TABLE fin_tx_proof(tx_id INTEGER PRIMARY KEY, proof_id INTEGER, page INTEGER, top REAL, bottom REAL);
            CREATE VIEW fin_proofs AS SELECT id, kind, name, archivo(id) AS data FROM p;
        """)
        c.executemany("INSERT INTO fin_accounts VALUES (?,?,?,?)", [(self.accounts[a["id"]], a["name"], a["type"], cents(a["balance"])) for a in accounts])
        c.executemany("INSERT INTO fin_tx VALUES (?,?,?,?,?,?,?,?)", [(self.txs[x["id"]], x["date"], cents(x["amount"]), x["type"], x["category"],
                      x["merchant"], x["description"], self.accounts.get(x["account_id"])) for x in txs])
        c.executemany("INSERT INTO fin_debts(name, type, total_amount, remaining_amount, monthly_payment, due_date) VALUES (?,?,?,?,?,?)",
                      [(d["name"], d["type"], cents(d["total_amount"]), cents(d["remaining_amount"]), cents(d["monthly_payment"]), d["due_date"]) for d in debts])
        c.executemany("INSERT INTO fin_receivables(debtor_name, amount, due_date, notes, status) VALUES (?,?,?,?,?)",
                      [(r["debtor_name"], cents(r["amount"]), r["due_date"], r["notes"], r["status"]) for r in owed])
        c.executemany("INSERT INTO p VALUES (?,?,?)", [(i, p["kind"], p["name"]) for i, p in self.proofs.items()])
        c.executemany("INSERT INTO fin_tx_proof VALUES (?,?,?,?,?)", [(self.txs[x["tx_id"]], number[x["proof_id"]], x["page"],
                      None if x["top"] is None else float(x["top"]), None if x["bottom"] is None else float(x["bottom"]))
                      for x in links if x["tx_id"] in self.txs and x["proof_id"] in number])
        _here.data = self
        return self

    def __exit__(self, *_):
        _here.data = None
        self.c.close()

    def file(self, i):
        """El archivo se baja solo cuando hace falta."""
        if i not in self.files:
            self.files[i] = download(self.proofs[i], self.token)
        return self.files[i]


def download(proof, token):
    return fetch(f"/storage/v1/object/authenticated/comprobantes/{proof['user_id']}/{proof['sha']}", token)


def query(sql, params=()):
    data = _here.data
    if sql.startswith("SELECT data FROM fin_proofs WHERE id="):     # directo, para que un fallo al bajarlo se explique bien
        return [{"data": data.file(params[0])}]
    return [dict(r) for r in data.c.execute(sql, params).fetchall()]
