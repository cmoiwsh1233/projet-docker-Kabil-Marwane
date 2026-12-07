"""Configuration commune a app.py et seed.py : tout vient des variables d'environnement."""
import os
import sys

import psycopg
from psycopg.rows import dict_row


def env(name, default=None):
    value = os.environ.get(name, default)
    if value is None or value == "":
        print(f"[catalog] ERREUR : variable d'environnement {name} manquante", flush=True)
        sys.exit(1)
    return value


DB_HOST = env("DB_HOST")
DB_PORT = env("DB_PORT", "5432")
DB_USER = env("DB_USER")
DB_PASSWORD = env("DB_PASSWORD")
DB_NAME = env("DB_NAME")

# Nom de la personne (ou du binome) qui deploie : affiche en bas du site.
DEPLOYED_BY = env("DEPLOYED_BY")


def connect():
    return psycopg.connect(
        host=DB_HOST,
        port=DB_PORT,
        user=DB_USER,
        password=DB_PASSWORD,
        dbname=DB_NAME,
        connect_timeout=3,
        row_factory=dict_row,
    )
