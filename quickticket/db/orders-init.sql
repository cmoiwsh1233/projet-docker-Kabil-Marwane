-- Base des commandes : script a jouer UNE fois, a la creation de la base.
CREATE TABLE IF NOT EXISTS orders (
  id SERIAL PRIMARY KEY,
  concert_id INT NOT NULL,
  concert_name VARCHAR(120) NOT NULL,
  quantity INT NOT NULL CHECK (quantity > 0),
  customer_name VARCHAR(120) NOT NULL,
  customer_email VARCHAR(160) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  ticket_code VARCHAR(40),
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  issued_at TIMESTAMP
);
