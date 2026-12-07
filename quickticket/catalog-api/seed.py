"""Tache ponctuelle : cree la table concerts et la remplit, puis s'arrete.

Se lance avec :  python seed.py
Peut etre rejouee sans risque (elle ne reinsere rien si la table est deja remplie).
"""
import sys

from config import connect

CONCERTS = [
    ("Nuit Électro", "Paris", "2027-03-12", 45.00, 120),
    ("Jazz sur les Quais", "Lyon", "2027-04-02", 32.00, 80),
    ("Rock en Baie", "Marseille", "2027-05-21", 39.50, 200),
    ("Orchestre du Capitole", "Toulouse", "2027-03-28", 55.00, 60),
    ("Rap Session", "Lille", "2027-06-05", 29.00, 150),
    ("Scène Ouverte", "Nantes", "2027-04-18", 12.00, 5),
]

try:
    conn = connect()
except Exception as exc:
    print(f"[seed] ERREUR : base injoignable ({exc})", flush=True)
    sys.exit(1)

with conn:
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS concerts (
          id SERIAL PRIMARY KEY,
          name VARCHAR(120) NOT NULL,
          city VARCHAR(80) NOT NULL,
          concert_date DATE NOT NULL,
          price NUMERIC(8,2) NOT NULL,
          seats_left INT NOT NULL CHECK (seats_left >= 0)
        )
        """
    )
    count = conn.execute("SELECT count(*) AS n FROM concerts").fetchone()["n"]
    if count == 0:
        for concert in CONCERTS:
            conn.execute(
                "INSERT INTO concerts (name, city, concert_date, price, seats_left) VALUES (%s, %s, %s, %s, %s)",
                concert,
            )
        print(f"[seed] {len(CONCERTS)} concerts inseres", flush=True)
    else:
        print(f"[seed] table deja remplie ({count} concerts), rien a faire", flush=True)

print("[seed] termine", flush=True)
