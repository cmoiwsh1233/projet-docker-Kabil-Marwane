"""catalog-api : le catalogue des concerts et le nombre de places restantes.

Se lance avec :  uvicorn app:app --host 0.0.0.0 --port 8000
"""
import socket
import sys
from datetime import datetime, timezone

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from config import DEPLOYED_BY, connect

# Au demarrage : la base doit repondre ET la table doit exister (creee par seed.py).
try:
    with connect() as conn:
        conn.execute("SELECT 1 FROM concerts LIMIT 1")
except Exception as exc:
    print(f"[catalog-api] ERREUR au demarrage : {exc}", flush=True)
    print("[catalog-api] la base est-elle prete ? seed.py a-t-il ete execute ?", flush=True)
    sys.exit(1)

print("[catalog-api] base joignable, table concerts presente", flush=True)

app = FastAPI(title="QuickTicket - catalog-api")
STARTED_AT = datetime.now(timezone.utc).isoformat(timespec="seconds")


class Reservation(BaseModel):
    quantity: int = Field(ge=1, le=10)


@app.get("/health")
def health():
    try:
        with connect() as conn:
            conn.execute("SELECT 1")
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"base injoignable : {exc}")
    return {"status": "ok", "service": "catalog-api"}


@app.get("/about")
def about():
    """Qui a deploye cette instance, et dans quel conteneur elle tourne."""
    return {"deployed_by": DEPLOYED_BY, "container": socket.gethostname(), "started_at": STARTED_AT}


@app.get("/concerts")
def list_concerts():
    with connect() as conn:
        return conn.execute("SELECT * FROM concerts ORDER BY concert_date").fetchall()


@app.get("/concerts/{concert_id}")
def get_concert(concert_id: int):
    with connect() as conn:
        row = conn.execute("SELECT * FROM concerts WHERE id = %s", (concert_id,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="concert inconnu")
    return row


@app.post("/concerts/{concert_id}/reserve")
def reserve(concert_id: int, body: Reservation):
    """Retire des places du stock. Appele par orders-api, jamais par le navigateur."""
    with connect() as conn:
        row = conn.execute(
            "UPDATE concerts SET seats_left = seats_left - %s "
            "WHERE id = %s AND seats_left >= %s RETURNING *",
            (body.quantity, concert_id, body.quantity),
        ).fetchone()
        if row is None:
            exists = conn.execute("SELECT 1 FROM concerts WHERE id = %s", (concert_id,)).fetchone()
            if exists is None:
                raise HTTPException(status_code=404, detail="concert inconnu")
            raise HTTPException(status_code=409, detail="plus assez de places")
    print(f"[catalog-api] {body.quantity} place(s) reservee(s) pour le concert {concert_id}", flush=True)
    return row
