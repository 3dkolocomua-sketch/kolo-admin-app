/* Kolo Admin — керування магазином WooCommerce з телефона */
'use strict';

const APP_VERSION = '1.0';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const view = $('#view');

/* ---------- utils ---------- */
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (v, cur = 'UAH') => {
  const n = Number(v || 0);
  const s = n.toLocaleString('uk-UA', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
  return cur === 'UAH' ? `${s} ₴` : `${s} ${cur}`;
};
const fmtDate = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleString('uk-UA', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
};
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const stripTags = (h) => { const t = document.createElement('div'); t.innerHTML = h || ''; return t.textContent || ''; };

let toastTimer;
function toast(msg, bad = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast show' + (bad ? ' bad' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = 'toast' + (bad ? ' bad' : ''); }, 2600);
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); }
  catch {
    const ta = document.createElement('textarea');
    ta.value = text; document.body.appendChild(ta); ta.select();
    document.execCommand('copy'); ta.remove();
  }
  toast('Скопійовано');
}

/* ---------- settings ---------- */
const Settings = {
  load() {
    try { return JSON.parse(localStorage.getItem('kolo.cfg') || '{}'); } catch { return {}; }
  },
  save(cfg) { localStorage.setItem('kolo.cfg', JSON.stringify(cfg)); },
  ok() { const c = this.load(); return !!(c.url && c.ck && c.cs); },
};

/* ---------- API ---------- */
class ApiError extends Error {}

async function api(path, { method = 'GET', body, params = {} } = {}) {
  const cfg = Settings.load();
  if (!cfg.url) throw new ApiError('Не налаштовано підключення до магазину');
  const base = cfg.url.replace(/\/+$/, '');
  const url = new URL(base + '/wp-json/wc/v3' + path);
  Object.entries(params).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v); });
  const headers = { 'Accept': 'application/json' };
  if (cfg.qauth) {
    url.searchParams.set('consumer_key', cfg.ck);
    url.searchParams.set('consumer_secret', cfg.cs);
  } else {
    headers['Authorization'] = 'Basic ' + btoa(`${cfg.ck}:${cfg.cs}`);
  }
  if (body) headers['Content-Type'] = 'application/json';

  let res;
  try {
    res = await fetch(url.toString(), { method, headers, body: body ? JSON.stringify(body) : undefined });
  } catch (e) {
    throw new ApiError('Немає зʼєднання з сайтом. Перевірте інтернет і адресу магазину.');
  }
  let data = null;
  const text = await res.text();
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!res.ok) {
    let msg = (data && data.message) ? stripTags(data.message) : `Помилка ${res.status}`;
    if (res.status === 401) msg = 'Доступ заборонено (401). Перевірте ключі API або увімкніть «Ключі в адресі запиту» в налаштуваннях.';
    if (res.status === 404 && !data) msg = 'REST API не знайдено (404). Перевірте адресу сайту.';
    throw new ApiError(msg);
  }
  if (data === null && text) throw new ApiError('Сайт повернув не JSON. Можливо, запит блокує захист сайту (кеш/фаєрвол).');
  return {
    data,
    total: Number(res.headers.get('x-wp-total') || 0),
    pages: Number(res.headers.get('x-wp-totalpages') || 0),
  };
}

/* ---------- order statuses ---------- */
const STATUS_NAMES = {
  'pending': 'Очікує оплати',
  'processing': 'В обробці',
  'on-hold': 'На утриманні',
  'completed': 'Виконано',
  'cancelled': 'Скасовано',
  'refunded': 'Повернено',
  'failed': 'Не вдалося',
  'checkout-draft': 'Чернетка',
};
let statusList = null; // [{slug,name,total}]
async function loadStatuses(force = false) {
  if (statusList && !force) return statusList;
  try {
    const { data } = await api('/reports/orders/totals');
    statusList = data.map((s) => ({ slug: s.slug, name: STATUS_NAMES[s.slug] || s.name, total: s.total }));
  } catch {
    statusList = Object.entries(STATUS_NAMES).map(([slug, name]) => ({ slug, name, total: null }));
  }
  return statusList;
}
const statusName = (slug) => (statusList || []).find((s) => s.slug === slug)?.name || STATUS_NAMES[slug] || slug;
const badge = (slug) => `<span class="badge st-${esc(slug)}">${esc(statusName(slug))}</span>`;

/* ---------- navigation ---------- */
const stack = []; // [{title, render}]
let currentTab = 'dashboard';
const TAB_TITLES = { dashboard: 'Огляд', orders: 'Замовлення', products: 'Товари', settings: 'Налаштування' };
const TABS = {};

function renderTop() {
  const top = stack[stack.length - 1];
  $('#title').textContent = top ? top.title : (currentTab === 'dashboard' ? 'Kolo Admin' : TAB_TITLES[currentTab]);
  $('#backBtn').hidden = stack.length === 0;
  $('#tabbar').classList.toggle('hidden', stack.length > 0);
  $$('#tabbar button').forEach((b) => b.classList.toggle('active', b.dataset.tab === currentTab));
}

function showTab(tab) {
  if (!Settings.ok() && tab !== 'settings') tab = 'settings';
  currentTab = tab;
  stack.length = 0;
  renderTop();
  window.scrollTo(0, 0);
  TABS[tab]();
}

function push(title, render) {
  stack.push({ title, render, scroll: window.scrollY });
  renderTop();
  window.scrollTo(0, 0);
  render();
}

function back() {
  if (!stack.length) return false;
  stack.pop();
  renderTop();
  const top = stack[stack.length - 1];
  if (top) top.render(); else TABS[currentTab]();
  return true;
}

function refresh() {
  const top = stack[stack.length - 1];
  if (top) top.render(); else TABS[currentTab]();
}

const loading = () => { view.innerHTML = '<div class="loading">Завантаження…</div>'; };
const showError = (e, el = view) => { el.innerHTML = `<div class="error">${esc(e.message || e)}</div><div class="center"><button class="btn small ghost" onclick="refresh()">Спробувати ще</button></div>`; };

/* ---------- Dashboard ---------- */
let dashPeriod = 'today';
TABS.dashboard = async function () {
  view.innerHTML = `
    <div class="seg" id="period">
      <button data-p="today">Сьогодні</button>
      <button data-p="week">7 днів</button>
      <button data-p="month">30 днів</button>
    </div>
    <div id="dashStats"><div class="loading">Завантаження…</div></div>
    <div class="card"><h2>Статуси замовлень</h2><div class="chips" id="dashStatuses" style="flex-wrap:wrap"></div></div>
    <div class="card" style="padding:0">
      <div class="row between" style="padding:14px 14px 4px"><h2 style="margin:0">Потребують обробки</h2></div>
      <div id="dashOrders"><div class="loading">Завантаження…</div></div>
    </div>`;
  $$('#period button').forEach((b) => {
    b.classList.toggle('on', b.dataset.p === dashPeriod);
    b.onclick = () => { dashPeriod = b.dataset.p; TABS.dashboard(); };
  });

  const now = new Date();
  const from = new Date(now);
  if (dashPeriod === 'week') from.setDate(from.getDate() - 6);
  if (dashPeriod === 'month') from.setDate(from.getDate() - 29);

  const statsP = api('/reports/sales', { params: { date_min: ymd(from), date_max: ymd(now) } })
    .then(({ data }) => {
      const r = Array.isArray(data) ? data[0] : data;
      const orders = Number(r?.total_orders || 0);
      const sales = Number(r?.total_sales || 0);
      $('#dashStats').innerHTML = `
        <div class="stats">
          <div class="stat accent"><div class="v">${money(sales)}</div><div class="l">Продажі</div></div>
          <div class="stat"><div class="v">${orders}</div><div class="l">Замовлень</div></div>
          <div class="stat"><div class="v">${orders ? money(sales / orders) : '—'}</div><div class="l">Середній чек</div></div>
          <div class="stat"><div class="v">${Number(r?.total_items || 0)}</div><div class="l">Продано одиниць</div></div>
        </div>`;
    })
    .catch((e) => { $('#dashStats').innerHTML = `<div class="card error small">${esc(e.message)}</div>`; });

  const statusP = loadStatuses(true).then((list) => {
    $('#dashStatuses').innerHTML = list
      .filter((s) => s.total)
      .map((s) => `<button class="chip" data-s="${esc(s.slug)}">${esc(s.name)}<b>${s.total}</b></button>`)
      .join('') || '<span class="muted small">Немає даних</span>';
    $$('#dashStatuses .chip').forEach((c) => c.onclick = () => { ordersState.status = c.dataset.s; showTab('orders'); });
  });

  const ordersP = api('/orders', { params: { status: 'processing,on-hold,pending', per_page: 10 } })
    .then(({ data }) => {
      $('#dashOrders').innerHTML = data.length
        ? `<div>${data.map(orderRow).join('')}</div>`
        : '<div class="empty">Все оброблено 🎉</div>';
      bindOrderRows($('#dashOrders'));
    })
    .catch((e) => showError(e, $('#dashOrders')));

  await Promise.allSettled([statsP, statusP, ordersP]);
};

/* ---------- Orders ---------- */
const ordersState = { status: 'any', search: '', page: 1, items: [], pages: 1 };

function orderRow(o) {
  const name = [o.billing?.first_name, o.billing?.last_name].filter(Boolean).join(' ') || o.billing?.email || 'Гість';
  const qty = (o.line_items || []).reduce((a, i) => a + Number(i.quantity || 0), 0);
  return `<div class="item tap" data-order="${o.id}">
    <div class="grow">
      <div class="row between"><span class="title">#${esc(o.number)}</span>${badge(o.status)}</div>
      <div class="row between small mt" style="margin-top:4px">
        <span class="muted ellipsis">${esc(name)} · ${qty} шт · ${fmtDate(o.date_created)}</span>
        <span class="price">${money(o.total, o.currency)}</span>
      </div>
    </div>
  </div>`;
}
function bindOrderRows(el) {
  $$('[data-order]', el).forEach((r) => r.onclick = () => openOrder(Number(r.dataset.order)));
}

TABS.orders = async function () {
  const list = await loadStatuses();
  view.innerHTML = `
    <input class="search" id="oSearch" type="search" placeholder="Пошук: номер, імʼя, телефон, email" value="${esc(ordersState.search)}">
    <div class="chips" id="oChips">
      <button class="chip" data-s="any">Всі</button>
      ${list.map((s) => `<button class="chip" data-s="${esc(s.slug)}">${esc(s.name)}${s.total ? `<b>${s.total}</b>` : ''}</button>`).join('')}
    </div>
    <div id="oList"></div>`;
  $$('#oChips .chip').forEach((c) => {
    c.classList.toggle('on', c.dataset.s === ordersState.status);
    c.onclick = () => { ordersState.status = c.dataset.s; $$('#oChips .chip').forEach((x) => x.classList.toggle('on', x === c)); loadOrders(true); };
  });
  $('#oChips .chip.on')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  let t;
  $('#oSearch').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { ordersState.search = e.target.value.trim(); loadOrders(true); }, 450); };
  loadOrders(true);
};

async function loadOrders(reset) {
  const box = $('#oList');
  if (!box) return;
  if (reset) { ordersState.page = 1; ordersState.items = []; box.innerHTML = '<div class="loading">Завантаження…</div>'; }
  try {
    const { data, pages } = await api('/orders', {
      params: { status: ordersState.status, search: ordersState.search, page: ordersState.page, per_page: 20 },
    });
    ordersState.items.push(...data);
    ordersState.pages = pages;
    if (!ordersState.items.length) { box.innerHTML = '<div class="empty">Замовлень не знайдено</div>'; return; }
    box.innerHTML = `<div class="list">${ordersState.items.map(orderRow).join('')}</div>` +
      (ordersState.page < pages ? '<button class="btn ghost" id="oMore">Показати ще</button>' : '');
    bindOrderRows(box);
    const more = $('#oMore');
    if (more) more.onclick = () => { more.disabled = true; more.textContent = 'Завантаження…'; ordersState.page++; loadOrders(false); };
  } catch (e) { showError(e, box); }
}

/* Nova Poshta TTN detection in order meta */
function findTTNs(order) {
  const found = [];
  const seen = new Set();
  const add = (num, src) => { if (num && !seen.has(num)) { seen.add(num); found.push({ num, src }); } };
  const ttnRe = /\b(20|59)\d{12}\b/g;
  (order.meta_data || []).forEach((m) => {
    const key = String(m.key || '');
    const val = typeof m.value === 'string' || typeof m.value === 'number' ? String(m.value) : JSON.stringify(m.value || '');
    if (/ttn|invoice|express|np_|nova|morkva|tracking|ттн/i.test(key)) {
      (val.match(ttnRe) || []).forEach((n) => add(n, key));
    }
  });
  return found;
}
function npDeliveryInfo(order) {
  const ship = order.shipping_lines?.[0];
  const s = order.shipping?.address_1 || order.shipping?.city ? order.shipping : order.billing;
  const parts = [];
  if (ship) parts.push(ship.method_title);
  const addr = [s?.city, s?.address_1, s?.address_2].filter(Boolean).join(', ');
  return { method: ship?.method_title || '', addr, cost: ship?.total };
}

async function openOrder(id) {
  push('Замовлення', () => renderOrder(id));
}

async function renderOrder(id) {
  loading();
  try {
    const [{ data: o }, notesRes] = await Promise.all([
      api(`/orders/${id}`),
      api(`/orders/${id}/notes`).catch(() => ({ data: [] })),
    ]);
    await loadStatuses();
    $('#title').textContent = `Замовлення #${o.number}`;
    const b = o.billing || {};
    const name = [b.first_name, b.last_name].filter(Boolean).join(' ');
    const shipName = [o.shipping?.first_name, o.shipping?.last_name].filter(Boolean).join(' ');
    const phone = b.phone || o.shipping?.phone || '';
    const del = npDeliveryInfo(o);
    const ttns = findTTNs(o);
    const notes = notesRes.data || [];

    const shipText = [
      `Замовлення #${o.number}`,
      `Отримувач: ${shipName || name}`,
      phone && `Телефон: ${phone}`,
      del.method && `Доставка: ${del.method}`,
      del.addr && `Адреса: ${del.addr}`,
      '',
      ...(o.line_items || []).map((i) => `• ${i.name}${i.sku ? ` (${i.sku})` : ''} × ${i.quantity}`),
      '',
      `Сума: ${money(o.total, o.currency)} · ${o.payment_method_title || ''}${o.date_paid ? ' (оплачено)' : ''}`,
    ].filter((x) => x !== false && x !== undefined && x !== null).join('\n');

    view.innerHTML = `
      <div class="card">
        <div class="row between"><div><div class="title" style="font-size:20px;font-weight:700">${money(o.total, o.currency)}</div>
          <div class="muted small">${fmtDate(o.date_created)}</div></div>${badge(o.status)}</div>
        <div class="field mt" style="margin-bottom:0">
          <label>Змінити статус</label>
          <select id="stSel">${(statusList || []).map((s) => `<option value="${esc(s.slug)}" ${s.slug === o.status ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>
        </div>
        ${o.status !== 'completed' ? '<button class="btn mt" id="doneBtn">✓ Позначити «Виконано»</button>' : ''}
      </div>

      <div class="card">
        <h2>Покупець</h2>
        <div class="title">${esc(name || 'Гість')}</div>
        ${phone ? `<div class="mt"><a href="tel:${esc(phone.replace(/[^\d+]/g, ''))}">📞 ${esc(phone)}</a></div>` : ''}
        ${b.email ? `<div style="margin-top:4px"><a href="mailto:${esc(b.email)}">✉️ ${esc(b.email)}</a></div>` : ''}
        ${o.customer_note ? `<div class="note cust mt">💬 ${esc(o.customer_note)}</div>` : ''}
      </div>

      <div class="card">
        <h2>Доставка</h2>
        <dl class="kv">
          ${del.method ? `<dt>Спосіб</dt><dd>${esc(del.method)}</dd>` : ''}
          ${shipName && shipName !== name ? `<dt>Отримувач</dt><dd>${esc(shipName)}</dd>` : ''}
          ${del.addr ? `<dt>Адреса</dt><dd>${esc(del.addr)}</dd>` : ''}
          ${del.cost && Number(del.cost) ? `<dt>Вартість</dt><dd>${money(del.cost, o.currency)}</dd>` : ''}
        </dl>
        ${ttns.length ? ttns.map((t) => `
          <div class="note mt"><div class="row between"><b>ТТН ${esc(t.num)}</b>
            <button class="btn small ghost" data-copy="${esc(t.num)}">Копіювати</button></div>
            <div class="link-row"><a href="https://novaposhta.ua/tracking/?cargo_number=${esc(t.num)}" target="_blank">Відстежити на сайті НП →</a></div>
          </div>`).join('') : '<div class="muted small mt">ТТН ще не створена</div>'}
        <button class="btn ghost mt" id="copyShip">📋 Скопіювати дані для відправки</button>
      </div>

      <div class="card">
        <h2>Оплата</h2>
        <dl class="kv">
          <dt>Спосіб</dt><dd>${esc(o.payment_method_title || '—')}</dd>
          <dt>Статус</dt><dd>${o.date_paid ? `Оплачено ${fmtDate(o.date_paid)}` : '<span class="stock-low">Не оплачено</span>'}</dd>
          ${o.transaction_id ? `<dt>Транзакція</dt><dd class="small">${esc(o.transaction_id)}</dd>` : ''}
        </dl>
      </div>

      <div class="card" style="padding:0">
        <h2 style="padding:14px 14px 0">Товари <span class="sub">${(o.line_items || []).reduce((a, i) => a + i.quantity, 0)} шт</span></h2>
        <div>${(o.line_items || []).map((i) => `
          <div class="item">
            <div class="thumb" style="${i.image?.src ? `background-image:url('${esc(i.image.src)}')` : ''}"></div>
            <div class="grow"><div class="title small">${esc(i.name)}</div>
              <div class="muted small">${i.sku ? `${esc(i.sku)} · ` : ''}${i.quantity} × ${money(i.price, o.currency)}</div></div>
            <div class="price">${money(i.total, o.currency)}</div>
          </div>`).join('')}
        </div>
        <div style="padding:10px 14px 14px">
          <dl class="kv">
            ${Number(o.discount_total) ? `<dt>Знижка</dt><dd>−${money(o.discount_total, o.currency)}</dd>` : ''}
            ${Number(o.shipping_total) ? `<dt>Доставка</dt><dd>${money(o.shipping_total, o.currency)}</dd>` : ''}
            <dt><b>Разом</b></dt><dd><b>${money(o.total, o.currency)}</b></dd>
          </dl>
        </div>
      </div>

      <div class="card">
        <h2>Нотатки</h2>
        ${notes.length ? notes.map((n) => `<div class="note ${n.customer_note ? 'cust' : ''}">${esc(stripTags(n.note))}
          <div class="meta">${fmtDate(n.date_created)} · ${esc(n.author || '')}${n.customer_note ? ' · надіслано покупцю' : ''}</div></div>`).join('') : '<div class="muted small">Нотаток немає</div>'}
        <div class="field mt"><textarea id="noteText" placeholder="Нова нотатка…"></textarea></div>
        <label class="check"><input type="checkbox" id="noteCust"> Надіслати покупцю (email)</label>
        <button class="btn dark" id="noteBtn">Додати нотатку</button>
      </div>`;

    $$('[data-copy]').forEach((btn) => btn.onclick = () => copyText(btn.dataset.copy));
    $('#copyShip').onclick = () => copyText(shipText);

    const setStatus = async (status) => {
      if (status === o.status) return;
      if (!confirm(`Змінити статус на «${statusName(status)}»?`)) { $('#stSel').value = o.status; return; }
      try {
        await api(`/orders/${id}`, { method: 'PUT', body: { status } });
        toast('Статус оновлено');
        statusList = null;
        renderOrder(id);
      } catch (e) { toast(e.message, true); $('#stSel').value = o.status; }
    };
    $('#stSel').onchange = (e) => setStatus(e.target.value);
    const done = $('#doneBtn');
    if (done) done.onclick = () => setStatus('completed');

    $('#noteBtn').onclick = async () => {
      const note = $('#noteText').value.trim();
      if (!note) return;
      const btn = $('#noteBtn'); btn.disabled = true;
      try {
        await api(`/orders/${id}/notes`, { method: 'POST', body: { note, customer_note: $('#noteCust').checked } });
        toast('Нотатку додано');
        renderOrder(id);
      } catch (e) { toast(e.message, true); btn.disabled = false; }
    };
  } catch (e) { showError(e); }
}

/* ---------- Products ---------- */
const productsState = { search: '', stock: '', page: 1, items: [], pages: 1 };

function stockLabel(p) {
  if (p.stock_status === 'outofstock') return '<span class="stock-out">Немає</span>';
  if (p.stock_status === 'onbackorder') return '<span class="stock-low">Під замовлення</span>';
  if (p.manage_stock && p.stock_quantity !== null) {
    const q = Number(p.stock_quantity);
    const cls = q <= 0 ? 'stock-out' : q <= 3 ? 'stock-low' : 'stock-ok';
    return `<span class="${cls}">${q} шт</span>`;
  }
  return '<span class="stock-ok">В наявності</span>';
}

function productRow(p) {
  const img = p.images?.[0]?.src;
  return `<div class="item tap" data-product="${p.id}">
    <div class="thumb" style="${img ? `background-image:url('${esc(img)}')` : ''}"></div>
    <div class="grow">
      <div class="title small ellipsis">${esc(p.name)}</div>
      <div class="row between small" style="margin-top:3px">
        <span class="muted">${p.type === 'variable' ? 'Варіації' : (p.sku ? esc(p.sku) : '')}${p.status !== 'publish' ? ' · чернетка' : ''}</span>
        ${stockLabel(p)}
      </div>
    </div>
    <div class="price small">${p.price ? money(p.price) : ''}</div>
  </div>`;
}

TABS.products = function () {
  view.innerHTML = `
    <input class="search" id="pSearch" type="search" placeholder="Пошук товару або SKU" value="${esc(productsState.search)}">
    <div class="chips" id="pChips">
      <button class="chip" data-s="">Всі</button>
      <button class="chip" data-s="instock">В наявності</button>
      <button class="chip" data-s="outofstock">Немає в наявності</button>
      <button class="chip" data-s="onbackorder">Під замовлення</button>
    </div>
    <div id="pList"></div>`;
  $$('#pChips .chip').forEach((c) => {
    c.classList.toggle('on', c.dataset.s === productsState.stock);
    c.onclick = () => { productsState.stock = c.dataset.s; $$('#pChips .chip').forEach((x) => x.classList.toggle('on', x === c)); loadProducts(true); };
  });
  let t;
  $('#pSearch').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { productsState.search = e.target.value.trim(); loadProducts(true); }, 450); };
  loadProducts(true);
};

async function loadProducts(reset) {
  const box = $('#pList');
  if (!box) return;
  if (reset) { productsState.page = 1; productsState.items = []; box.innerHTML = '<div class="loading">Завантаження…</div>'; }
  try {
    const { data, pages } = await api('/products', {
      params: { search: productsState.search, stock_status: productsState.stock, page: productsState.page, per_page: 30, status: 'any', orderby: 'title', order: 'asc' },
    });
    productsState.items.push(...data);
    productsState.pages = pages;
    if (!productsState.items.length) { box.innerHTML = '<div class="empty">Товарів не знайдено</div>'; return; }
    box.innerHTML = `<div class="list">${productsState.items.map(productRow).join('')}</div>` +
      (productsState.page < pages ? '<button class="btn ghost" id="pMore">Показати ще</button>' : '');
    $$('[data-product]', box).forEach((r) => r.onclick = () => push('Товар', () => renderProduct(Number(r.dataset.product))));
    const more = $('#pMore');
    if (more) more.onclick = () => { more.disabled = true; more.textContent = 'Завантаження…'; productsState.page++; loadProducts(false); };
  } catch (e) { showError(e, box); }
}

function stockEditor(prefix, item) {
  return `
    <label class="check"><input type="checkbox" id="${prefix}Manage" ${item.manage_stock ? 'checked' : ''}> Вести облік залишку</label>
    <div id="${prefix}QtyWrap" ${item.manage_stock ? '' : 'hidden'}>
      <div class="row between"><span class="muted small">Кількість</span>
        <div class="stepper">
          <button type="button" data-step="-1">−</button>
          <input type="number" inputmode="numeric" id="${prefix}Qty" value="${item.stock_quantity ?? 0}">
          <button type="button" data-step="1">+</button>
        </div>
      </div>
    </div>
    <div class="field mt" id="${prefix}StatusWrap" ${item.manage_stock ? 'hidden' : ''}>
      <label>Наявність</label>
      <select id="${prefix}Status">
        <option value="instock" ${item.stock_status === 'instock' ? 'selected' : ''}>В наявності</option>
        <option value="outofstock" ${item.stock_status === 'outofstock' ? 'selected' : ''}>Немає в наявності</option>
        <option value="onbackorder" ${item.stock_status === 'onbackorder' ? 'selected' : ''}>Під замовлення</option>
      </select>
    </div>`;
}
function bindStockEditor(root, prefix) {
  const manage = $(`#${prefix}Manage`, root);
  manage.onchange = () => {
    $(`#${prefix}QtyWrap`, root).hidden = !manage.checked;
    $(`#${prefix}StatusWrap`, root).hidden = manage.checked;
  };
  $$(`#${prefix}QtyWrap [data-step]`, root).forEach((b) => b.onclick = () => {
    const inp = $(`#${prefix}Qty`, root);
    inp.value = Math.max(0, Number(inp.value || 0) + Number(b.dataset.step));
  });
}
function readStock(root, prefix) {
  const manage = $(`#${prefix}Manage`, root).checked;
  return manage
    ? { manage_stock: true, stock_quantity: Number($(`#${prefix}Qty`, root).value || 0) }
    : { manage_stock: false, stock_status: $(`#${prefix}Status`, root).value };
}

async function renderProduct(id) {
  loading();
  try {
    const { data: p } = await api(`/products/${id}`);
    $('#title').textContent = p.name;
    const img = p.images?.[0]?.src;
    const isVar = p.type === 'variable';

    view.innerHTML = `
      <div class="card">
        <div class="row">
          <div class="thumb" style="width:72px;height:72px;${img ? `background-image:url('${esc(img)}')` : ''}"></div>
          <div class="grow">
            <div class="title">${esc(p.name)}</div>
            <div class="muted small">${p.sku ? `SKU: ${esc(p.sku)} · ` : ''}${p.status === 'publish' ? 'Опубліковано' : esc(p.status)}</div>
            <div class="small" style="margin-top:3px">${stockLabel(p)} · продано ${Number(p.total_sales || 0)}</div>
          </div>
        </div>
        <div class="link-row"><a href="${esc(p.permalink)}" target="_blank">Відкрити на сайті →</a></div>
      </div>
      ${isVar ? '<div class="card" style="padding:0"><h2 style="padding:14px 14px 0">Варіації</h2><div id="vars"><div class="loading">Завантаження…</div></div></div>' : `
      <div class="card" id="pEdit">
        <h2>Ціна</h2>
        <div class="btns">
          <div class="field"><label>Звичайна, ₴</label><input type="number" inputmode="decimal" id="pReg" value="${esc(p.regular_price)}"></div>
          <div class="field"><label>Зі знижкою, ₴</label><input type="number" inputmode="decimal" id="pSale" value="${esc(p.sale_price)}" placeholder="—"></div>
        </div>
        <h2>Склад</h2>
        ${stockEditor('p', p)}
        <button class="btn mt" id="pSave">Зберегти</button>
      </div>`}`;

    if (!isVar) {
      const root = $('#pEdit');
      bindStockEditor(root, 'p');
      $('#pSave').onclick = async () => {
        const btn = $('#pSave'); btn.disabled = true;
        try {
          await api(`/products/${id}`, { method: 'PUT', body: { regular_price: $('#pReg').value, sale_price: $('#pSale').value, ...readStock(root, 'p') } });
          toast('Збережено');
          renderProduct(id);
        } catch (e) { toast(e.message, true); btn.disabled = false; }
      };
    } else {
      loadVariations(p);
    }
  } catch (e) { showError(e); }
}

async function loadVariations(p) {
  const box = $('#vars');
  try {
    let page = 1, all = [], pages = 1;
    do {
      const r = await api(`/products/${p.id}/variations`, { params: { per_page: 100, page } });
      all.push(...r.data); pages = r.pages || 1; page++;
    } while (page <= pages);
    if (!all.length) { box.innerHTML = '<div class="empty">Варіацій немає</div>'; return; }
    box.innerHTML = all.map((v) => {
      const label = (v.attributes || []).map((a) => a.option).join(' · ') || `#${v.id}`;
      return `<div class="var" data-var="${v.id}">
        <div class="row between"><div class="name">${esc(label)}</div><div class="small">${stockLabel(v)}</div></div>
        ${v.sku ? `<div class="muted small" style="margin:-4px 0 8px">${esc(v.sku)}</div>` : ''}
        <div class="btns">
          <div class="field" style="margin:0"><label>Ціна, ₴</label><input class="price" type="number" inputmode="decimal" data-f="reg" value="${esc(v.regular_price)}"></div>
          <div class="field" style="margin:0"><label>Знижка, ₴</label><input class="price" type="number" inputmode="decimal" data-f="sale" value="${esc(v.sale_price)}" placeholder="—"></div>
        </div>
        <div class="mt">${stockEditor('v' + v.id, v)}</div>
        <button class="btn small dark mt" data-save style="width:100%">Зберегти варіацію</button>
      </div>`;
    }).join('');
    $$('[data-var]', box).forEach((row) => {
      const vid = row.dataset.var;
      bindStockEditor(row, 'v' + vid);
      $('[data-save]', row).onclick = async (e) => {
        const btn = e.currentTarget; btn.disabled = true;
        try {
          await api(`/products/${p.id}/variations/${vid}`, {
            method: 'PUT',
            body: { regular_price: $('[data-f=reg]', row).value, sale_price: $('[data-f=sale]', row).value, ...readStock(row, 'v' + vid) },
          });
          toast('Варіацію збережено');
        } catch (err) { toast(err.message, true); }
        btn.disabled = false;
      };
    });
  } catch (e) { showError(e, box); }
}

/* ---------- Settings ---------- */
TABS.settings = function () {
  const c = Settings.load();
  const first = !Settings.ok();
  view.innerHTML = `
    ${first ? `<div class="hero">
      <div class="logo"><svg viewBox="0 0 24 24" width="36" height="36"><circle cx="12" cy="12" r="8.5" fill="none" stroke="#e8572a" stroke-width="2"/><circle cx="12" cy="12" r="3" fill="none" stroke="#fff" stroke-width="2"/></svg></div>
      <h2>Kolo Admin</h2><div class="muted">Підключіть магазин, щоб почати</div></div>` : ''}
    <div class="card">
      <h2>Підключення до магазину</h2>
      <div class="field"><label>Адреса сайту</label><input id="sUrl" type="url" placeholder="https://3dkolo.com.ua" value="${esc(c.url || 'https://3dkolo.com.ua')}"></div>
      <div class="field"><label>Consumer key</label><input id="sCk" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="ck_…" value="${esc(c.ck || '')}"></div>
      <div class="field"><label>Consumer secret</label><input id="sCs" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="cs_…" value="${esc(c.cs || '')}"></div>
      <label class="check"><input type="checkbox" id="sQ" ${c.qauth ? 'checked' : ''}> Ключі в адресі запиту <span class="muted small">(якщо сервер не пропускає авторизацію)</span></label>
      <button class="btn" id="sSave">Зберегти і перевірити</button>
      <div id="sResult" class="small mt"></div>
    </div>
    <div class="card">
      <h2>Як отримати ключі</h2>
      <ol class="steps">
        <li>Адмінка сайту → <b>WooCommerce → Налаштування → Додатково → REST API</b></li>
        <li><b>Додати ключ</b>, опис «Kolo Admin», користувач — ваш адмін</li>
        <li>Права: <b>Читання/Запис</b></li>
        <li>Скопіюйте Consumer key і Consumer secret сюди</li>
      </ol>
    </div>
    ${!first ? '<button class="btn ghost" id="sLogout">Відʼєднати магазин</button>' : ''}
    <div class="center muted small mt">Kolo Admin v${APP_VERSION}</div>`;

  $('#sSave').onclick = async () => {
    let url = $('#sUrl').value.trim();
    if (url && !/^https?:\/\//i.test(url)) url = 'https://' + url;
    const cfg = { url: url.replace(/\/+$/, ''), ck: $('#sCk').value.trim(), cs: $('#sCs').value.trim(), qauth: $('#sQ').checked };
    if (!cfg.url || !cfg.ck || !cfg.cs) { $('#sResult').innerHTML = '<span class="stock-out">Заповніть усі поля</span>'; return; }
    Settings.save(cfg);
    const btn = $('#sSave'); btn.disabled = true; btn.textContent = 'Перевіряю…';
    try {
      const { total } = await api('/orders', { params: { per_page: 1 } });
      statusList = null;
      $('#sResult').innerHTML = `<span class="stock-ok">✓ Підключено. Замовлень у магазині: ${total}</span>`;
      toast('Магазин підключено');
      setTimeout(() => showTab('dashboard'), 700);
    } catch (e) {
      $('#sResult').innerHTML = `<span class="stock-out">${esc(e.message)}</span>`;
    }
    btn.disabled = false; btn.textContent = 'Зберегти і перевірити';
  };
  const lo = $('#sLogout');
  if (lo) lo.onclick = () => { if (confirm('Видалити ключі з цього телефона?')) { localStorage.removeItem('kolo.cfg'); showTab('settings'); } };
};

/* ---------- boot ---------- */
$$('#tabbar button').forEach((b) => b.onclick = () => showTab(b.dataset.tab));
$('#backBtn').onclick = back;
$('#refreshBtn').onclick = () => {
  const b = $('#refreshBtn'); b.classList.add('spin');
  statusList = null;
  refresh();
  setTimeout(() => b.classList.remove('spin'), 700);
};

// Android hardware back button
const CapApp = window.Capacitor?.Plugins?.App;
if (CapApp) {
  CapApp.addListener('backButton', () => {
    if (back()) return;
    if (currentTab !== 'dashboard' && Settings.ok()) { showTab('dashboard'); return; }
    CapApp.exitApp();
  });
  // refresh when returning to the app
  CapApp.addListener('resume', () => { if (Settings.ok()) refresh(); });
}

window.refresh = refresh;
showTab(Settings.ok() ? 'dashboard' : 'settings');
