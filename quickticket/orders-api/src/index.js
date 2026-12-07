// orders-api : prend les commandes, les enregistre, et les depose dans une file
// d'attente. Il ne fabrique PAS les billets : c'est le travail du worker.
//
// Se lance avec :  npm start      (Node.js 20 ou plus)

const express = require('express');
const { Pool } = require('pg');
const { createClient } = require('redis');

function env(name, fallback) {
  const value = process.env[name] || fallback;
  if (!value) {
    console.error(`[orders-api] ERREUR : variable d'environnement ${name} manquante`);
    process.exit(1);
  }
  return value;
}

const pool = new Pool({
  host: env('DB_HOST'),
  port: parseInt(env('DB_PORT', '5432'), 10),
  user: env('DB_USER'),
  password: env('DB_PASSWORD'),
  database: env('DB_NAME'),
  connectionTimeoutMillis: 3000,
});

const CATALOG_URL = env('CATALOG_URL');   // ex. http://nom-du-service:port
const REDIS_URL = env('REDIS_URL');       // ex. redis://nom-du-service:6379
const QUEUE_NAME = env('QUEUE_NAME', 'tickets');
const PORT = parseInt(env('PORT', '4000'), 10);

// Une connexion courte a la file pour chaque depot : si la file est en panne,
// on le sait tout de suite et on refuse la commande proprement.
async function withQueue(fn) {
  const client = createClient({
    url: REDIS_URL,
    socket: { connectTimeout: 2000, reconnectStrategy: false },
  });
  client.on('error', () => {});
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.quit().catch(() => {});
  }
}

const app = express();
app.use(express.json());

app.get('/healthz', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', service: 'orders-api' });
  } catch (err) {
    res.status(503).json({ error: `base injoignable : ${err.message}` });
  }
});

app.get('/orders', async (_req, res) => {
  try {
    const result = await pool.query('SELECT * FROM orders ORDER BY id DESC LIMIT 30');
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/orders', async (req, res) => {
  const { concert_id, quantity, customer_name, customer_email } = req.body || {};
  if (!concert_id || !quantity || !customer_name || !customer_email) {
    return res.status(400).json({ error: 'concert_id, quantity, customer_name et customer_email sont obligatoires' });
  }

  // 1. La file doit etre joignable, sinon on ne prend pas la commande.
  try {
    await withQueue((q) => q.ping());
  } catch (err) {
    return res.status(503).json({ error: `file d'attente injoignable (${err.message})` });
  }

  // 2. On demande au catalogue de retirer les places du stock.
  let concert;
  try {
    const resp = await fetch(`${CATALOG_URL}/concerts/${concert_id}/reserve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ quantity }),
      signal: AbortSignal.timeout(4000),
    });
    if (resp.status === 404) return res.status(404).json({ error: 'concert inconnu' });
    if (resp.status === 409) return res.status(409).json({ error: 'plus assez de places' });
    if (!resp.ok) return res.status(502).json({ error: `catalog-api a repondu ${resp.status}` });
    concert = await resp.json();
  } catch (err) {
    return res.status(502).json({ error: `catalog-api injoignable (${err.message})` });
  }

  // 3. On enregistre la commande, puis on la depose dans la file.
  try {
    const result = await pool.query(
      `INSERT INTO orders (concert_id, concert_name, quantity, customer_name, customer_email, status)
       VALUES ($1, $2, $3, $4, $5, 'pending') RETURNING *`,
      [concert_id, concert.name, quantity, customer_name, customer_email]
    );
    const order = result.rows[0];
    await withQueue((q) => q.lPush(QUEUE_NAME, JSON.stringify({
      order_id: order.id,
      concert_name: concert.name,
      city: concert.city,
      concert_date: concert.concert_date,
      quantity,
      customer_name,
      customer_email,
    })));
    console.log(`[orders-api] commande ${order.id} deposee dans la file "${QUEUE_NAME}"`);
    res.status(202).json(order);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Route INTERNE : appelee par le worker quand le billet est emis.
// Elle ne doit pas etre accessible depuis le navigateur.
app.post('/internal/orders/:id/issued', async (req, res) => {
  const { ticket_code } = req.body || {};
  if (!ticket_code) return res.status(400).json({ error: 'ticket_code obligatoire' });
  try {
    const result = await pool.query(
      `UPDATE orders SET status = 'issued', ticket_code = $1, issued_at = NOW()
       WHERE id = $2 RETURNING *`,
      [ticket_code, req.params.id]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'commande inconnue' });
    console.log(`[orders-api] commande ${req.params.id} : billet ${ticket_code} emis`);
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

async function main() {
  try {
    await pool.query('SELECT 1 FROM orders LIMIT 1');
  } catch (err) {
    console.error(`[orders-api] ERREUR au demarrage : ${err.message}`);
    console.error('[orders-api] la base est-elle prete ? le script db/orders-init.sql a-t-il ete joue ?');
    process.exit(1);
  }
  const server = app.listen(PORT, () => console.log(`[orders-api] en ecoute sur le port ${PORT}`));
  for (const signal of ['SIGTERM', 'SIGINT']) {
    process.on(signal, () => {
      console.log(`[orders-api] ${signal} recu, arret propre`);
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 2000).unref();
    });
  }
}

main();
