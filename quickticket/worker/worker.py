"""worker : fabrique les billets.

Il n'ecoute sur AUCUN port. Il attend qu'une commande arrive dans la file,
fabrique le billet, envoie le mail au client, puis previent orders-api.

Se lance avec :  python worker.py
"""
import json
import os
import signal
import smtplib
import socket
import sys
import time
import uuid
from email.message import EmailMessage
from pathlib import Path

import redis
import requests


def env(name, default=None):
    value = os.environ.get(name, default)
    if value is None or value == "":
        print(f"[worker] ERREUR : variable d'environnement {name} manquante", flush=True)
        sys.exit(1)
    return value


REDIS_URL = env("REDIS_URL")            # ex. redis://nom-du-service:6379
ORDERS_URL = env("ORDERS_URL")          # ex. http://nom-du-service:port
SMTP_HOST = env("SMTP_HOST")            # le serveur de mail
SMTP_PORT = int(env("SMTP_PORT", "1025"))
DEPLOYED_BY = env("DEPLOYED_BY")      # votre nom : il apparait dans chaque mail
QUEUE_NAME = env("QUEUE_NAME", "tickets")
MAIL_FROM = env("MAIL_FROM", "billetterie@quickticket.test")
PROCESSING_SECONDS = float(env("PROCESSING_SECONDS", "3"))

ME = socket.gethostname()
HEARTBEAT = Path("/tmp/worker-heartbeat")   # touche a chaque tour de boucle

running = True


def stop(signum, _frame):
    global running
    print(f"[worker {ME}] signal {signum} recu, arret apres la tache en cours", flush=True)
    running = False


signal.signal(signal.SIGTERM, stop)
signal.signal(signal.SIGINT, stop)


def process(job):
    print(f"[worker {ME}] commande {job['order_id']} : fabrication du billet...", flush=True)
    time.sleep(PROCESSING_SECONDS)   # simule un traitement long (PDF, QR code...)
    ticket_code = "QT-" + uuid.uuid4().hex[:8].upper()

    mail = EmailMessage()
    mail["From"] = MAIL_FROM
    mail["To"] = job["customer_email"]
    mail["Subject"] = f"Votre billet {ticket_code} - {job['concert_name']}"
    mail.set_content(
        f"Bonjour {job['customer_name']},\n\n"
        f"Votre commande n{job['order_id']} est confirmee.\n"
        f"Concert : {job['concert_name']} ({job['city']}, le {job['concert_date']})\n"
        f"Places  : {job['quantity']}\n"
        f"Billet  : {ticket_code}\n\n"
        f"Billet fabrique par le worker {ME} (plateforme deployee par {DEPLOYED_BY}).\n"
    )
    with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=5) as smtp:
        smtp.send_message(mail)

    resp = requests.post(
        f"{ORDERS_URL}/internal/orders/{job['order_id']}/issued",
        json={"ticket_code": ticket_code},
        timeout=5,
    )
    resp.raise_for_status()
    print(f"[worker {ME}] commande {job['order_id']} : billet {ticket_code} envoye a {job['customer_email']}", flush=True)


def main():
    queue = redis.Redis.from_url(REDIS_URL, decode_responses=True, socket_connect_timeout=3)
    print(f"[worker {ME}] plateforme deployee par {DEPLOYED_BY}", flush=True)
    print(f"[worker {ME}] demarre, en attente sur la file \"{QUEUE_NAME}\"", flush=True)
    while running:
        HEARTBEAT.touch()
        try:
            item = queue.brpop(QUEUE_NAME, timeout=2)
        except redis.exceptions.RedisError as exc:
            print(f"[worker {ME}] file injoignable ({exc}), nouvel essai dans 3 s", flush=True)
            time.sleep(3)
            continue
        if item is None:
            continue
        raw = item[1]
        try:
            process(json.loads(raw))
        except Exception as exc:
            print(f"[worker {ME}] ECHEC ({exc}) : la commande retourne dans la file", flush=True)
            try:
                queue.rpush(QUEUE_NAME, raw)
            except redis.exceptions.RedisError:
                print(f"[worker {ME}] impossible de remettre la commande dans la file", flush=True)
            time.sleep(5)
    print(f"[worker {ME}] arrete", flush=True)


if __name__ == "__main__":
    main()
