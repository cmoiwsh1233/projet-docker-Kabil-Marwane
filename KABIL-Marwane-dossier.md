# TP noté — QuickTicket : mon architecture Docker

**Marwane KABIL** — ESGI, Développement avec Docker — Année 2026-2027

---

## Partie 1 — Comprendre avant de décider

> Travail fait sans rien lancer, juste en lisant le code.

### 1.1 — Tableau des quatre programmes

| Programme | Langage / techno | Commande de démarrage | Port réel | Variables obligatoires (sinon il refuse de démarrer) | À qui il parle |
|---|---|---|---|---|---|
| **web** | nginx (statique + reverse-proxy) | image nginx (substitue le template au boot) | **80** | `CATALOG_URL`, `ORDERS_URL` | navigateur, catalog-api, orders-api |
| **catalog-api** | Python 3.12 — FastAPI / uvicorn | `uvicorn app:app --host 0.0.0.0 --port 8000` | **8000** | `DB_HOST`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DEPLOYED_BY` | PostgreSQL (concerts) |
| **orders-api** | Node.js 20+ — Express | `npm start` → `node src/index.js` | **`PORT`, défaut 4000** | `DB_HOST`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `CATALOG_URL`, `REDIS_URL` | catalog-api, PostgreSQL (commandes), Redis |
| **worker** | Python 3.12 | `python worker.py` | **aucun** | `REDIS_URL`, `ORDERS_URL`, `SMTP_HOST`, `DEPLOYED_BY` | Redis, SMTP/Mailpit, orders-api |

J'ai regardé comment chaque service démarre. Chaque programme a une fonction `env()`. Elle coupe tout si une variable manque ou est vide (`config.py:9-14`, `index.js:10-17`, `worker.py:23-28`). Donc les variables du tableau sont obligatoires.

`DEPLOYED_BY` n'est demandé que par catalog-api et le worker. Pas par orders-api. Ça colle avec la règle « deux programmes ».

Catalog-api ne plante pas que sur une variable. Au démarrage il fait `SELECT 1 FROM concerts` (`app.py:14-21`). Donc la base doit répondre. Et la table doit déjà exister. C'est `seed.py` qui la crée. Pareil pour orders-api avec `orders` (`index.js:144-150`). Ça compte pour l'ordre de démarrage.

### 1.2 — Deux erreurs dans les notes des développeurs

**Erreur 1 — le port d'orders-api.** Les notes disent 3000. Le code dit 4000 (`index.js:31`). Par défaut c'est 4000. Si je crois les notes, je branche tout sur 3000. Mais orders-api écoute sur 4000. Résultat : 502 sur les commandes. Donc je fixe le port moi-même dans mon `.env` (`PORT=3000`).

**Erreur 2 — le port 9000 du worker.** Les notes parlent d'un port 9000. Le worker n'ouvre aucun port. C'est écrit en haut du fichier (`worker.py:3`). Il touche juste un fichier `/tmp/worker-heartbeat` (`worker.py:41` et `90`). Si je mets un healthcheck sur 9000, le conteneur reste en `unhealthy`. Donc je fais le healthcheck sur le fichier.

### 1.3 — Le trajet d'une commande, étape par étape

1. Je clique sur « Commander ». La page envoie la commande à nginx (`app.js:136`).
2. Nginx reçoit `/api/orders`. Il la transmet à orders-api (`default.conf.template:33-35`).
3. Orders-api vérifie que Redis répond. Si Redis est mort, il refuse la commande (503).
4. Orders-api demande à catalog-api d'enlever les places du stock.
5. Orders-api enregistre la commande en base, statut « pending ».
6. Orders-api met la commande dans la file Redis.
7. Orders-api me répond avec un `202`. Là, le billet n'existe pas encore.
8. Le worker prend la commande dans la file (`worker.py:92`).
9. Le worker fabrique le billet. Il génère un code `QT-XXXXXXXX`.
10. Le worker envoie le mail au client (SMTP / Mailpit).
11. Le worker dit à orders-api de passer la commande en « issued ».
12. La page se rafraîchit toute seule toutes les 2 secondes (`app.js:161`). Je vois la commande passer de « en attente » à « billet envoyé ».

**Quand le navigateur reçoit-il sa réponse ?**
Avant la fabrication du billet. La réponse `202` arrive à l'étape 7. Le worker ne travaille qu'après, aux étapes 8 à 11. C'est asynchrone.

**Différence avec StayBook ?**
StayBook c'était synchrone : on attendait que tout soit fini pour avoir la réponse. Ici on répond direct, et le worker gère après. L'avantage : si le worker est arrêté, la commande reste dans la file. Elle n'est pas perdue.

---

## Partie 2 — Décider mon architecture

### 2.1 — Le schéma

![Schéma d'architecture QuickTicket](schema-architecture.svg)

En résumé :

- **9 conteneurs** : web, catalog-api, orders-api, worker, catalog-db, orders-db, redis, mailpit, et catalog-seed (tâche ponctuelle).
- **2 réseaux** : `frontend` (web + les 2 API) et `backend` (les 2 API + worker + redis + mailpit + les 2 bases + le seed).
- **2 ports publiés** vers ma machine : `8080` pour le site (web), `8025` pour la boîte mail de test (mailpit).
- **2 volumes** : `catalog-db-data` et `orders-db-data`.

Ce qui est **visible depuis le navigateur** : le site et la boîte mail de test. Rien d'autre. Les bases, redis, le SMTP et les API ne sont pas publiés.

Point important : **web est sur `frontend` uniquement**. Donc il ne peut pas joindre les bases ni redis. Les deux API, elles, sont sur les deux réseaux : elles font le pont entre le web et les données.

### 2.2 — Tableau de décisions

| Décision | Mon choix | Alternative écartée | Pourquoi |
|---|---|---|---|
| **Combien de conteneurs ?** | 9 : web, catalog-api, orders-api, worker, catalog-db, orders-db, redis, mailpit, catalog-seed | Regrouper des services (ex. les 2 API ensemble) | Un conteneur = un rôle. Plus simple à redémarrer, scaler, surveiller. |
| **Une instance Postgres ou une par service ?** | Deux instances : catalog-db et orders-db | Une seule instance avec deux bases | Chaque service a sa base isolée. Et l'init SQL des commandes se joue tout seul au premier démarrage de orders-db. Moins de couplage. |
| **Images de base ?** | nginx:1.27-alpine, python:3.12-slim, node:20-alpine, postgres:16-alpine, redis:7-alpine, axllent/mailpit | Images « full » (python:3.12, node:20) | Alpine/slim = images légères. Versions fixées pour que ça build pareil partout. Postgres 16 et Redis 7 comme les devs. |
| **Un réseau ou plusieurs ?** | Deux : frontend et backend | Un seul réseau pour tout | web est sur frontend seulement, donc il ne voit pas les bases ni redis. C'est ce que demande l'épreuve E4. |
| **Quels ports publier ?** | Deux : 8080→80 (site) et 8025 (boîte mail) | Publier aussi les API ou les bases | On ne publie que ce que l'utilisateur doit voir. Le reste reste privé dans les réseaux Docker. |
| **Quelles données survivent à `down` ?** | Volumes nommés sur les deux bases. Pas de volume sur redis/mailpit | Volume aussi sur redis | La vraie donnée est en base, pas dans la file. La file est un transit. À `down -v`, les volumes partent → bases vides → seed rejoue. |
| **Ordre de démarrage ?** | `depends_on` avec conditions + healthchecks | Tout démarrer en même temps | Les API refusent de démarrer si la base ou la table n'est pas prête. Il faut vraiment attendre `healthy`, pas juste `started`. |
| **Comment `seed.py` est lancé ?** | Un service à part (catalog-seed). catalog-api attend avec `service_completed_successfully` | Lancer seed dans le conteneur de l'API avant uvicorn | seed est une tâche ponctuelle. En la séparant, catalog-api ne démarre que quand le seed a fini (Exited 0). Ça garantit que la table existe. |
| **Politique de redémarrage ?** | `restart: unless-stopped` partout, sauf catalog-seed en `restart: "no"` | `restart: always` partout, seed compris | Si je mets restart sur le seed, il finit, redémarre, finit… boucle infinie. Le seed DOIT rester Exited 0. Les autres se relèvent seuls s'ils plantent. |
| **Où ranger mots de passe et nom ?** | Dans un `.env`. Le Compose lit les valeurs avec `${...}`. Je fournis `.env.example` sans les vrais mots de passe | Écrire les mots de passe direct dans le Compose | Le sujet interdit les mots de passe dans le Compose et les Dockerfile. Et c'est une mauvaise pratique. |

---

## Partie 3 — Construire

### Les fichiers que j'ai écrits

Dans `quickticket/` : un `Dockerfile` par service (web, catalog-api, orders-api, worker), le `docker-compose.yml`, le `.env.example`, mon `.env` (non rendu), un `.gitignore` et un `.dockerignore` par service.

Tout démarre avec **une seule commande** (dossier fraîchement dézippé, après `cp .env.example .env`) :

```
docker compose up -d --build
```

### Mes Dockerfiles

Dans chaque Dockerfile je copie le fichier de dépendances **avant** le code, et j'installe, **puis** je copie le code. C'est fait exprès pour le cache : si je modifie une ligne de code, Docker ne refait pas l'installation des dépendances (voir C5).

- **web** : `nginx:1.27-alpine`. Je copie `public/` dans le dossier des pages, et `default.conf.template` dans `/etc/nginx/templates/`. L'image nginx remplit `${CATALOG_URL}` et `${ORDERS_URL}` toute seule au démarrage.
- **catalog-api** et **worker** : `python:3.12-slim`. `requirements.txt` d'abord, `pip install`, puis le code.
- **orders-api** : `node:20-alpine`. `package.json` d'abord, `npm install`, puis le code.

### Mon docker-compose.yml (les points importants)

- **2 bases** (`catalog-db`, `orders-db`) en `postgres:16-alpine`, chacune avec son volume.
- La table `orders` est créée toute seule : je monte `db/orders-init.sql` dans `/docker-entrypoint-initdb.d/` de `orders-db`. Ce dossier est joué une seule fois, quand le volume est vide.
- **catalog-seed** : un service à part qui lance `python seed.py` puis s'arrête. `restart: "no"`. catalog-api l'attend avec `condition: service_completed_successfully`.
- **Ordre de démarrage** : `depends_on` + healthchecks. Les bases doivent être `healthy`, redis aussi, avant que les API démarrent.
- **Healthchecks** : HTTP pour les API, `pg_isready` pour les bases, `redis-cli ping` pour redis, et pour le worker je surveille la **fraîcheur du fichier `/tmp/worker-heartbeat`** (il n'a pas de port).
- **restart** : `unless-stopped` partout, sauf le seed.
- **Pas de mot de passe en dur** : tout vient de `.env` via `${...}`.
- **Réseaux** : `frontend` (web + API) et `backend` (le reste). web est sur frontend seulement.
- **Worker** : pas de `container_name`, pas de `ports` → il reste scalable (E5).

### C1 — `docker compose ps -a`

Commande : `docker compose ps -a`

> Les 8 services tournent et sont `healthy`. La 9e ligne, `catalog-seed`, est en `Exited (0)`. C'est normal : c'est une tâche ponctuelle. Elle crée la table concerts, la remplit, puis s'arrête. Elle ne doit pas rester `Up`. Je l'ai mise en `restart: "no"` pour qu'elle ne redémarre pas en boucle.

### C2 — le site + le bas de page

Commande : ouvrir `http://localhost:8080`

> Le site s'affiche. En bas de page : « Déployé par Marwane KABIL », le nom du conteneur, et l'heure de démarrage. Ces infos viennent de `/api/about` (catalog-api), qui lit la variable `DEPLOYED_BY`.

### C3 — une commande « billet envoyé » + le mail

Commande : passer une commande sur le site, puis ouvrir `http://localhost:8025`

> J'ai passé une commande. Sur le site elle est passée de « en attente » à « billet envoyé » avec un code `QT-…`. Le mail correspondant est arrivé dans Mailpit. Mon nom apparaît dedans. Le billet a été fabriqué par le worker, après que le site m'a répondu (asynchrone).

### C4 — réseaux, volumes, images

Commandes : `docker network ls` · `docker volume ls` · `docker compose images`

> Deux réseaux : `quickticket_frontend` et `quickticket_backend`. Deux volumes : `quickticket_catalog-db-data` et `quickticket_orders-db-data`. Ça colle à mon schéma : web sur frontend, les bases sur backend avec leur volume. `docker compose images` montre mes 4 images construites + les images officielles (postgres, redis, mailpit).

### C5 — rebuild après une modif de code (cache)

Commandes : modifier une ligne de `worker/worker.py` (ajouter un commentaire), puis `docker compose build worker`, puis annuler la modif.

> J'ai ajouté une ligne de commentaire dans `worker.py` et j'ai relancé le build. Les étapes `COPY requirements.txt` et `pip install` sortent du cache (`CACHED`). Seules la couche `COPY . .` et ce qui suit sont refaites. C'est grâce à l'ordre de mon Dockerfile : j'installe les dépendances avant de copier le code. Donc une modif de code ne réinstalle pas les dépendances. (J'ai annulé la modif ensuite.)

---

## Partie 4 — Prouver

### E1 — Le worker tombe

Commandes :
```
docker compose stop worker
# passer 2 commandes sur le site
docker compose exec redis redis-cli LLEN tickets
docker compose start worker
```
*[coller la capture]*
> J'ai arrêté le worker, puis passé 2 commandes. Le client voit « en attente » : le site répond quand même (202), parce que orders-api dépose la commande dans la file sans attendre le worker. Pendant ce temps les commandes sont dans Redis : `LLEN tickets = 2`. Je relance le worker : il prend les 2 commandes avec `brpop` et fabrique les billets. Rien n'est perdu, parce que la file Redis garde les commandes tant que personne ne les a consommées.

### E2 — Les données survivent

Commandes :
```
docker compose down
docker compose up -d
docker compose logs catalog-seed
docker compose down -v
docker compose up -d
```
*[coller la capture]*
> Après `down` puis `up`, mes commandes sont toujours là (9 avant, 9 après). C'est grâce au volume de orders-db. Au 2e démarrage, le seed dit « table deja remplie, rien a faire » : il est idempotent, il ne réinsère pas. Après `down -v`, les volumes sont supprimés : les commandes disparaissent (0) et le seed réinsère les 6 concerts dans une base vide. Différence : `down` garde les volumes, `down -v` les supprime.

### E3 — Le catalogue tombe

Commandes :
```
docker compose stop catalog-api
curl -i http://localhost:8080/api/concerts
curl -i http://localhost:8080/api/orders
curl -i -X POST http://localhost:8080/api/orders -H "Content-Type: application/json" -d "{\"concert_id\":2,\"quantity\":1,\"customer_name\":\"Test\",\"customer_email\":\"t@test.fr\"}"
```
*[coller la capture]*
> catalog-api arrêté. `GET /api/concerts` → **502**, renvoyé par nginx (web), parce qu'il n'arrive pas à joindre catalog-api. `GET /api/orders` → **200**, renvoyé par orders-api qui lit sa propre base : ça marche encore. `POST /api/orders` → **502 « catalog-api injoignable »**, renvoyé par orders-api, parce qu'il doit appeler catalog-api pour réserver les places et n'y arrive pas. Marche encore : afficher les commandes existantes. Cassé : voir les concerts, passer une nouvelle commande.

### E4 — Ce qui est fermé

Commandes :
```
docker compose ps
curl -i http://localhost:8080/concerts/1/reserve
curl -i -X POST http://localhost:8080/internal/orders/1/issued -d "{}"
docker compose exec web getent hosts orders-db
```
*[coller la capture]*
> Les bases et la file n'ont **aucun port publié** : dans `docker compose ps`, leur colonne PORTS montre seulement le port interne (`5432/tcp`, `6379/tcp`), pas de `0.0.0.0->`. Elles ne sont donc pas joignables depuis ma machine. Les routes `/concerts/1/reserve` et `/internal/orders/1/issued` ne sont pas proxifiées par nginx : le navigateur tombe sur la page statique (200 html) ou reçoit 405, il n'atteint jamais l'API. Le fichier qui l'explique : **`web/default.conf.template`** (seules 3 routes sont proxifiées). Depuis le conteneur web, `getent hosts orders-db` échoue : web est sur `frontend` seulement, pas sur `backend`. C'est exactement ce que mon schéma annonçait.

### E5 — Trois workers

Commandes :
```
docker compose up -d --scale worker=3
# passer 6 commandes rapidement
docker compose logs worker
```
*[coller la capture]*
> J'ai lancé 3 workers avec `--scale worker=3`, sans arrêter l'app. J'ai passé 6 commandes. Dans les logs, 3 noms de workers différents : chacun a fabriqué des billets différents. C'est parce que les workers font tous `brpop` sur la **même file Redis** : chaque billet n'est pris que par un seul worker. Le worker se multiplie sans rien changer parce qu'il n'a **pas de port publié ni de nom fixe**. Ce qui empêcherait de le scaler (2 raisons) : (1) un `container_name` fixe → Docker ne peut pas créer 2 conteneurs du même nom ; (2) un `ports:` publié → conflit de port sur l'hôte au 2e exemplaire.

---

## Partie 5 — L'IA et vous

### 5.1 — Est-ce que j'ai utilisé une IA ?

Oui, j'ai utilisé un assistant IA (Claude). Je m'en suis servi pour : comprendre le code des 4 services, décider l'architecture, écrire les Dockerfiles et le `docker-compose.yml`, et tester. Je lui ai fourni le **sujet** (le PDF), les **notes des développeurs** (l'annexe) et le **code** des services. Mais j'ai vérifié chaque proposition dans le code et je l'ai testée sur ma machine. Je reste le décideur : les choix d'architecture (2 bases, 2 réseaux, quels ports fermer) sont les miens.

### 5.2 — Deux propositions de l'IA qui étaient fausses

**Erreur 1 — le healthcheck de `web` (repérée en testant).**
Au début, le healthcheck de `web` tapait sur `http://localhost/`. Résultat : le conteneur `web` restait `unhealthy`, alors que le site marchait. Je m'en suis aperçu avec `docker compose ps -a` (web en `unhealthy`), puis en testant `wget` dans le conteneur. Le problème : `localhost` résout d'abord en IPv6 (`::1`), mais nginx n'écoute qu'en IPv4 (`listen 80`). **Correction** : j'ai mis `http://127.0.0.1/`.
*[coller la capture : la conversation + `docker compose ps` montrant web unhealthy]*

**Erreur 2 — le port 3000 et le port 9000 (repérée en lisant le code).**
J'ai demandé à l'IA un `docker-compose` en lui donnant **seulement l'annexe**. Elle a proposé d'exposer orders-api sur le port **3000** et de mettre une page de supervision du worker sur le port **9000**. Les deux sont faux : le code met orders-api sur **4000** par défaut (`index.js:31`) et le worker **n'ouvre aucun port** (`worker.py:3`). Je m'en suis aperçu en lisant le code. **Correction** : j'ai forcé `PORT=3000` explicitement, et j'ai fait le healthcheck du worker sur le fichier `/tmp/worker-heartbeat`, pas sur un port.
*[coller la capture : la réponse de l'IA avec les ports 3000 et 9000]*

### 5.3 — Ce que l'IA m'a apporté (5 lignes)

L'IA m'a fait gagner du temps sur la syntaxe : Dockerfiles, Compose, healthchecks, `depends_on`.
Elle a aussi repéré vite les erreurs des notes.
Mais elle ne pouvait pas décider l'architecture à ma place : combien de réseaux, une ou deux bases, quels ports fermer — elle devine.
Ces choix dépendent du projet et de ce que j'ai compris du TP StayBook.
Pour se tromper moins, il lui faut le **vrai code** (pas juste les notes), et que je **teste chaque proposition** sur ma machine.

### 5.4 — Deux limites de mon architecture pour une vraie mise en production

**1. Le mail.** J'utilise Mailpit, qui **attrape** les mails mais ne les envoie pas vraiment. Pour ouvrir au public, il faudrait un vrai service SMTP (SendGrid, Amazon SES…) avec authentification et gestion des rebonds.

**2. La sécurité / le réseau.** Le site est en **HTTP** sur le port 8080, sans TLS. Il faudrait un reverse-proxy avec **HTTPS** (Caddy, Traefik), un vrai nom de domaine, et sortir les mots de passe d'un simple `.env` (secrets Docker ou coffre-fort).

*Autres limites que je changerais : une seule base et un seul Redis sans sauvegarde ni réplication = point de panne unique ; tout tourne sur une seule machine, donc pas de montée en charge multi-serveurs (il faudrait un orchestrateur comme Kubernetes ou Swarm).*
