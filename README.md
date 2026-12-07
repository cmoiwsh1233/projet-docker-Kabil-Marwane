# QuickTicket — TP noté Docker

**Marwane KABIL** — ESGI, Développement avec Docker (2026-2027)

Mise en conteneurs de QuickTicket (billetterie de concerts) : 4 services applicatifs
(web, catalog-api, orders-api, worker) + PostgreSQL, Redis et Mailpit.

## Démarrer

```bash
cd quickticket
cp .env.example .env     # puis remplir DEPLOYED_BY et les mots de passe
docker compose up -d --build
```

- Site : http://localhost:8080
- Boîte mail de test (Mailpit) : http://localhost:8025

## Contenu

- `quickticket/` — les Dockerfiles, le `docker-compose.yml`, le `.env.example`, les sources.
- `KABIL-Marwane-dossier.pdf` — le dossier complet (parties 1 à 5, schéma, captures, explications).

> Le fichier `.env` (mots de passe) n'est volontairement pas publié.
