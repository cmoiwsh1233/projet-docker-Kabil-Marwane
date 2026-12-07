// La page ne connait qu'une seule adresse : la sienne. Tout passe par /api/.
const API = '/api';

const el = (id) => document.getElementById(id);

const COVERS = [
  'linear-gradient(135deg, #7c3aed, #db2777)',
  'linear-gradient(135deg, #0ea5e9, #6366f1)',
  'linear-gradient(135deg, #f59e0b, #ef4444)',
  'linear-gradient(135deg, #10b981, #0ea5e9)',
  'linear-gradient(135deg, #f43f5e, #8b5cf6)',
  'linear-gradient(135deg, #14b8a6, #84cc16)',
];

function show(node, text) {
  node.textContent = text;
  node.classList.remove('hidden');
}

function hide(node) {
  node.classList.add('hidden');
}

function cell(text) {
  const td = document.createElement('td');
  td.textContent = text;
  return td;
}

function frenchDate(iso) {
  return new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
}

async function loadConcerts() {
  try {
    const resp = await fetch(`${API}/concerts`);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const concerts = await resp.json();
    hide(el('concerts-error'));

    const cards = el('concerts');
    const select = el('concert');
    const selected = select.value;
    cards.replaceChildren();
    select.replaceChildren();

    for (const c of concerts) {
      const card = document.createElement('article');
      const cover = document.createElement('div');
      cover.className = 'cover';
      cover.style.background = COVERS[(c.id - 1) % COVERS.length];
      const city = document.createElement('span');
      city.textContent = c.city;
      cover.append(city);

      const body = document.createElement('div');
      body.className = 'body';
      const title = document.createElement('h3');
      title.textContent = c.name;
      const when = document.createElement('p');
      when.textContent = frenchDate(c.concert_date);
      const row = document.createElement('div');
      row.className = 'row';
      const price = document.createElement('strong');
      price.textContent = `${Number(c.price).toFixed(2).replace('.', ',')} €`;
      const seats = document.createElement('span');
      seats.className = c.seats_left === 0 ? 'pill bad' : c.seats_left <= 10 ? 'pill warn' : 'pill ok';
      seats.textContent = c.seats_left === 0 ? 'Complet' : `${c.seats_left} places`;
      row.append(price, seats);
      body.append(title, when, row);

      card.append(cover, body);
      card.addEventListener('click', () => {
        select.value = c.id;
        el('order-section').scrollIntoView({ behavior: 'smooth' });
      });
      cards.append(card);

      const option = document.createElement('option');
      option.value = c.id;
      option.textContent = `${c.name} — ${c.city}`;
      select.append(option);
    }
    if (selected) select.value = selected;

    el('stat-concerts').textContent = concerts.length;
    el('stat-seats').textContent = concerts.reduce((sum, c) => sum + c.seats_left, 0);
  } catch (err) {
    show(el('concerts-error'), `Catalogue indisponible (${err.message}).`);
  }
}

async function loadOrders() {
  try {
    const resp = await fetch(`${API}/orders`);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const orders = await resp.json();
    hide(el('orders-error'));

    const body = el('orders');
    body.replaceChildren();
    for (const o of orders) {
      const tr = document.createElement('tr');
      const state = document.createElement('td');
      const pill = document.createElement('span');
      pill.className = o.status === 'issued' ? 'pill ok' : 'pill warn';
      pill.textContent = o.status === 'issued' ? 'billet envoyé' : 'en attente';
      state.append(pill);
      const ticket = cell(o.ticket_code || '—');
      ticket.className = 'mono';
      tr.append(cell(o.id), cell(o.concert_name), cell(o.quantity), cell(o.customer_name), state, ticket);
      body.append(tr);
    }
    el('orders-empty').classList.toggle('hidden', orders.length > 0);
    el('stat-orders').textContent = orders.length;
  } catch (err) {
    show(el('orders-error'), `Commandes indisponibles (${err.message}).`);
  }
}

async function loadAbout() {
  try {
    const resp = await fetch(`${API}/about`);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const about = await resp.json();
    el('about').textContent = `Déployé par : ${about.deployed_by} · conteneur ${about.container} · démarré le ${about.started_at}`;
  } catch (_err) {
    el('about').textContent = 'Déployé par : — (catalogue indisponible)';
  }
}

el('order-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const message = el('order-message');
  try {
    const resp = await fetch(`${API}/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        concert_id: Number(el('concert').value),
        quantity: Number(el('quantity').value),
        customer_name: el('name').value,
        customer_email: el('email').value,
      }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(data.error || `HTTP ${resp.status}`);
    message.className = 'message ok';
    show(message, `Commande n°${data.id} enregistrée. Le billet arrive par e-mail.`);
  } catch (err) {
    message.className = 'message error';
    show(message, `Commande refusée : ${err.message}`);
  }
  loadConcerts();
  loadOrders();
});

loadConcerts();
loadOrders();
loadAbout();
setInterval(loadOrders, 2000);
setInterval(loadConcerts, 10000);
setInterval(loadAbout, 10000);
