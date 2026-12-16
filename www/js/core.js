/* Kolo Admin — ядро: утиліти, налаштування, API, навігація */
'use strict';

const APP_VERSION = 'dev';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const view = $('#view');
const P = window.Kolo || {}; // нативні плагіни (якщо запущено в Android)
const isNative = !!(P.Capacitor && P.Capacitor.isNativePlatform && P.Capacitor.isNativePlatform());

/* ---------- utils ---------- */
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (v, cur = 'UAH') => {
  const n = Number(v || 0);
  const s = n.toLocaleString('uk-UA', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
  return cur === 'UAH' ? `${s} ₴` : `${s} ${cur}`;
};
const fmtDate = (iso) => {
  if (!iso) return '';
  return new Date(iso).toLocaleString('uk-UA', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
};
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const stripTags = (h) => { const t = document.createElement('div'); t.innerHTML = h || ''; return t.textContent || ''; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const normPhone = (p) => {
  let d = String(p || '').replace(/\D/g, '');
  if (d.length === 10 && d.startsWith('0')) d = '38' + d;
  if (d.length === 9) d = '380' + d;
  return d;
};
const metaVal = (obj, key) => (obj?.meta_data || []).find((m) => m.key === key)?.value;

let toastTimer;
function toast(msg, bad = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast show' + (bad ? ' bad' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = 'toast' + (bad ? ' bad' : ''); }, 2800);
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

function openExternal(url) {
  // У Capacitor перехід на зовнішню адресу відкриває системний браузер / застосунок
  window.location.href = url;
}

/* ---------- settings ---------- */
const DEFAULTS = {
  url: 'https://3dkolo.com.ua', ck: '', cs: '', qauth: false,
  staff: '', theme: 'auto', updToken: '', updCheckedAt: 0, updSkip: 0,
  role: 'owner', ownerPin: '', errTgToken: '', errTgChat: '', leadDays: 7, coverDays: 30, fcPeriod: 60, pushActive: false, pushToken: '', pushRegAt: 0, pushPlugin: '', payDetails: '', npAuto: true, npAutoComplete: true, labelFormat: 'a4-3x8', lock: false, notify: true, notifyPaid: true, lowStock: 3,
  np: {
    key: '', senderRef: '', contactRef: '', senderPhone: '', senderName: '',
    cityRef: '', cityName: '', whRef: '', whName: '',
    weightPer: 1.3, l: 22, w: 22, h: 8, payer: 'Recipient',
    desc: 'Філамент для 3D-друку', notifyCustomer: true,
  },
};
/* Секрети (ключі API, токени, PIN) зберігаються в захищеному сховищі Android (Keystore),
   а не у звичайній памʼяті застосунку. Тут — їх копія в памʼяті на час роботи. */
const SECRET_KEYS = ['ck', 'cs', 'updToken', 'ownerPin', 'errTgToken'];
let secretCache = null; // null — ще не завантажено
const secureStore = () => (isNative && P.SecureStorage ? P.SecureStorage : null);
let secretWrite = Promise.resolve();
function persistSecrets() {
  const S = secureStore();
  if (!S) return;
  const data = JSON.stringify(secretCache || {});
  secretWrite = secretWrite.then(() => S.setItem('kolo.secrets', data)).catch((e) => console.warn('secure save', e));
}
async function initSecrets() {
  const S = secureStore();
  let raw = {};
  try { raw = JSON.parse(localStorage.getItem('kolo.cfg') || '{}'); } catch { raw = {}; }
  if (!S) { secretCache = null; return; } // у браузері — як раніше
  try { secretCache = JSON.parse((await S.getItem('kolo.secrets')) || '{}'); } catch { secretCache = {}; }
  // міграція зі старих версій: переносимо ключі з localStorage у захищене сховище
  const legacy = SECRET_KEYS.some((k) => raw[k]) || raw.np?.key;
  if (legacy) {
    SECRET_KEYS.forEach((k) => { if (raw[k] && !secretCache[k]) secretCache[k] = raw[k]; });
    if (raw.np?.key && !secretCache.npKey) secretCache.npKey = raw.np.key;
    Settings.save({ ...Settings.load(), ...Object.fromEntries(SECRET_KEYS.filter((k) => raw[k]).map((k) => [k, secretCache[k]])) });
    await secretWrite;
  }
}

const Settings = {
  load() {
    let c = {};
    try { c = JSON.parse(localStorage.getItem('kolo.cfg') || '{}'); } catch { c = {}; }
    const sec = secretCache || {};
    const out = { ...DEFAULTS, ...c, np: { ...DEFAULTS.np, ...(c.np || {}) } };
    if (secretCache) {
      SECRET_KEYS.forEach((k) => { out[k] = sec[k] ?? DEFAULTS[k] ?? ''; });
      out.np.key = sec.npKey ?? '';
    }
    return out;
  },
  save(cfg) {
    if (secretCache) {
      const pub = { ...cfg, np: { ...(cfg.np || {}) } };
      SECRET_KEYS.forEach((k) => { secretCache[k] = cfg[k] ?? ''; delete pub[k]; });
      secretCache.npKey = cfg.np?.key ?? '';
      delete pub.np.key;
      localStorage.setItem('kolo.cfg', JSON.stringify(pub));
      persistSecrets();
    } else {
      localStorage.setItem('kolo.cfg', JSON.stringify(cfg));
    }
  },
  patch(p) { const c = this.load(); const n = { ...c, ...p, np: { ...c.np, ...(p.np || {}) } }; this.save(n); return n; },
  ok() { const c = this.load(); return !!(c.url && c.ck && c.cs); },
};

/* ---------- ролі співробітників ---------- */
const ROLES = {
  owner: { name: 'Власник', money: true, cost: true, prices: true, coupons: true, settings: true, customers: true },
  manager: { name: 'Менеджер', money: true, cost: false, prices: true, coupons: true, settings: false, customers: true },
  storekeeper: { name: 'Комірник', money: false, cost: false, prices: false, coupons: false, settings: false, customers: false },
};
const role = () => ROLES[Settings.load().role] || ROLES.owner;
const can = (perm) => !!role()[perm];
function applyRole() { document.body.classList.toggle('no-money', !can('money')); }
async function askOwnerPin(reason = 'Потрібен PIN власника') {
  const pin = Settings.load().ownerPin;
  if (!pin) return true;
  const v = prompt(reason);
  if (v === pin) return true;
  if (v !== null) toast('Невірний PIN', true);
  return false;
}

/* ---------- theme ---------- */
function applyTheme() {
  const t = Settings.load().theme;
  const dark = t === 'dark' || (t === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  if (isNative && P.StatusBar) {
    P.StatusBar.setBackgroundColor({ color: dark ? '#191d24' : '#ffffff' }).catch(() => {});
    P.StatusBar.setStyle({ style: dark ? P.StatusStyle.Dark : P.StatusStyle.Light }).catch(() => {});
  }
}
window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);

/* ---------- WooCommerce API ---------- */
class ApiError extends Error {}

function authParts(cfg = Settings.load()) {
  return cfg.qauth
    ? { header: '', query: `consumer_key=${encodeURIComponent(cfg.ck)}&consumer_secret=${encodeURIComponent(cfg.cs)}` }
    : { header: 'Basic ' + btoa(`${cfg.ck}:${cfg.cs}`), query: '' };
}

/* Не більше 2 одночасних запитів до сайту — щоб хостинг не блокував */
let reqActive = 0;
const reqQueue = [];
function reqSlot() {
  if (reqActive < 2) { reqActive++; return Promise.resolve(); }
  return new Promise((r) => reqQueue.push(r));
}
function reqDone() {
  const next = reqQueue.shift();
  if (next) next(); else reqActive--;
}
function serverHint(res, text) {
  const t = (text || '').toLowerCase();
  const server = (res.headers.get('server') || '').toLowerCase();
  const title = ((text || '').match(/<title>([^<]{0,120})<\/title>/i) || [])[1];
  if (server.includes('cloudflare') || t.includes('cloudflare')) return ' Запит блокує Cloudflare — додайте виняток для /wp-json/wc/.';
  if (t.includes('imunify') || t.includes('bot-protection') || t.includes('anti-bot')) return ' Запит блокує захист хостингу від ботів — попросіть підтримку додати виняток для /wp-json/.';
  if (t.includes('mod_security') || t.includes('modsecurity')) return ' Запит блокує ModSecurity на хостингу.';
  if (t.includes('maintenance') || t.includes('обслуговуван')) return ' Сайт у режимі обслуговування.';
  return title ? ` Сервер: «${title.trim()}».` : ' Ймовірно, хостинг обмежив кількість запитів — спробуйте за хвилину.';
}

async function api(path, { method = 'GET', body, params = {} } = {}) {
  const cfg = Settings.load();
  if (!cfg.url || !cfg.ck) throw new ApiError('Не налаштовано підключення до магазину');
  const url = new URL(cfg.url.replace(/\/+$/, '') + '/wp-json/wc/v3' + path);
  Object.entries(params).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v); });
  const headers = { Accept: 'application/json' };
  const a = authParts(cfg);
  if (a.header) headers.Authorization = a.header;
  else { url.searchParams.set('consumer_key', cfg.ck); url.searchParams.set('consumer_secret', cfg.cs); }
  if (body) headers['Content-Type'] = 'application/json';

  const isWrite = method !== 'GET';
  let res, text = '', data = null;
  for (let attempt = 0; ; attempt++) {
    await reqSlot();
    try {
      res = await fetch(url.toString(), { method, headers, body: body ? JSON.stringify(body) : undefined });
      text = await res.text();
    } catch {
      logError('network', `${method} ${path}`); throw new ApiError('Немає зʼєднання з сайтом. Перевірте інтернет і адресу магазину.');
    } finally { reqDone(); }
    // хостинг тимчасово обмежує частоту запитів — чекаємо і пробуємо ще (лише для читання)
    if ([429, 502, 503, 504].includes(res.status) && !isWrite && attempt < 3) {
      await sleep([1500, 4000, 9000][attempt]);
      continue;
    }
    break;
  }
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!res.ok) {
    let msg = data?.message ? stripTags(data.message) : `Помилка ${res.status}`;
    if (res.status === 401) msg = 'Доступ заборонено (401). Перевірте ключі API або увімкніть «Ключі в адресі запиту» в налаштуваннях.';
    if (res.status === 404 && !data) msg = 'REST API не знайдено (404). Перевірте адресу сайту.';
    if ([429, 502, 503, 504].includes(res.status) && !data?.message) {
      msg = `Сайт тимчасово не відповідає (${res.status}).` + serverHint(res, text);
    }
    logError(`API ${res.status}`, `${method} ${path}: ${msg}`);
    throw new ApiError(msg);
  }
  if (data === null && text) throw new ApiError('Сайт повернув не JSON. Можливо, запит блокує захист сайту (кеш/фаєрвол).');
  return { data, total: Number(res.headers.get('x-wp-total') || 0), pages: Number(res.headers.get('x-wp-totalpages') || 0) };
}

async function apiAll(path, params = {}, maxPages = 20) {
  let page = 1, pages = 1;
  const out = [];
  do {
    const r = await api(path, { params: { ...params, per_page: 100, page } });
    out.push(...r.data);
    pages = r.pages || 1;
    page++;
  } while (page <= pages && page <= maxPages);
  return out;
}

async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); }
  }));
  return out;
}

/* ---------- order statuses ---------- */
const STATUS_NAMES = {
  'pending': 'Очікує оплати', 'processing': 'В обробці', 'on-hold': 'На утриманні', 'completed': 'Виконано',
  'cancelled': 'Скасовано', 'refunded': 'Повернено', 'failed': 'Не вдалося', 'checkout-draft': 'Чернетка',
};
let statusList = null;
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

/* ---------- inventory (усі товари й варіації) ---------- */
let inventory = null;
let inventoryAt = 0;
let inventoryP = null;
const PRODUCT_FIELDS = 'id,name,type,sku,status,price,regular_price,images,manage_stock,stock_quantity,stock_status,meta_data,global_unique_id,permalink,total_sales';
const VARIATION_FIELDS = 'id,attributes,sku,price,regular_price,sale_price,manage_stock,stock_quantity,stock_status,image,meta_data,global_unique_id';
function slimProduct(p) {
  return {
    id: p.id, name: p.name, type: p.type, sku: p.sku, status: p.status, price: p.price, permalink: p.permalink,
    images: (p.images || []).slice(0, 1).map((i) => ({ src: i.src })),
    meta_data: (p.meta_data || []).filter((m) => /^kolo_/.test(m.key)),
  };
}
function saveInventoryCache() {
  try { localStorage.setItem('kolo.inv', JSON.stringify({ at: inventoryAt, products: inventory.products.map(slimProduct), items: inventory.items })); }
  catch { /* переповнення — не критично */ }
}
function readInventoryCache() {
  try { const c = JSON.parse(localStorage.getItem('kolo.inv') || 'null'); if (c?.items) return c; } catch { /* */ }
  return null;
}
async function loadInventory(force = false) {
  if (!force && !inventory) {
    // одразу показуємо збережене з минулого разу, свіже підтягуємо у фоні
    const c = readInventoryCache();
    if (c && Date.now() - c.at < 24 * 3600 * 1000) {
      inventory = { products: c.products, items: c.items };
      inventoryAt = c.at;
    }
  }
  if (!force && inventory) {
    const age = Date.now() - inventoryAt;
    if (age < 5 * 60 * 1000) return inventory;
    if (age < 24 * 3600 * 1000) { if (!inventoryP) fetchInventory().catch(() => {}); return inventory; }
  }
  return fetchInventory();
}
async function fetchInventory() {
  if (inventoryP) return inventoryP;
  inventoryP = (async () => {
    const products = await apiAll('/products', { status: 'any', orderby: 'title', order: 'asc', _fields: PRODUCT_FIELDS });
    const items = [];
    const variable = products.filter((p) => p.type === 'variable');
    const vars = await pool(variable, 2, (p) => apiAll(`/products/${p.id}/variations`, { _fields: VARIATION_FIELDS }).catch(() => []));
    const varMap = new Map(variable.map((p, i) => [p.id, vars[i]]));
    for (const p of products) {
      if (p.type === 'variable') {
        for (const v of varMap.get(p.id) || []) {
          items.push({
            key: `${p.id}:${v.id}`, productId: p.id, variationId: v.id, product: p.name,
            label: (v.attributes || []).map((a) => a.option).join(' · ') || `#${v.id}`,
            sku: v.sku || '', gtin: v.global_unique_id || '', manage_stock: v.manage_stock === true,
            stock_quantity: v.stock_quantity, stock_status: v.stock_status, price: v.price,
            cost: Number(metaVal(v, 'kolo_cost') || metaVal(p, 'kolo_cost') || 0), color: metaVal(v, 'kolo_color') || '',
            image: v.image?.src || p.images?.[0]?.src || '',
          });
        }
      } else {
        items.push({
          key: `${p.id}`, productId: p.id, variationId: null, product: p.name, label: '',
          sku: p.sku || '', gtin: p.global_unique_id || '', manage_stock: !!p.manage_stock,
          stock_quantity: p.stock_quantity, stock_status: p.stock_status, price: p.price,
          cost: Number(metaVal(p, 'kolo_cost') || 0), color: metaVal(p, 'kolo_color') || '',
          image: p.images?.[0]?.src || '',
        });
      }
    }
    inventory = { products, items };
    inventoryAt = Date.now();
    saveInventoryCache();
    return inventory;
  })();
  try { return await inventoryP; } finally { inventoryP = null; }
}
const invalidateInventory = () => { inventoryAt = 0; try { localStorage.removeItem('kolo.inv'); } catch { /* */ } };
const itemByIds = (inv, pid, vid) => inv.items.find((i) => i.productId === Number(pid) && (vid ? i.variationId === Number(vid) : !i.variationId));
const itemTitle = (it) => it.label ? `${it.product} — ${it.label}` : it.product;
function isLow(it, thr = Settings.load().lowStock) {
  if (it.stock_status === 'outofstock') return true;
  return it.manage_stock && it.stock_quantity !== null && Number(it.stock_quantity) <= Number(thr);
}

function stockLabel(p) {
  if (p.stock_status === 'outofstock') return '<span class="stock-out">Немає</span>';
  if (p.stock_status === 'onbackorder') return '<span class="stock-low">Під замовлення</span>';
  if (p.manage_stock && p.stock_quantity !== null && p.stock_quantity !== undefined) {
    const q = Number(p.stock_quantity);
    const cls = q <= 0 ? 'stock-out' : q <= Number(Settings.load().lowStock) ? 'stock-low' : 'stock-ok';
    return `<span class="${cls}">${q} шт</span>`;
  }
  return '<span class="stock-ok">В наявності</span>';
}

/* ---------- navigation ---------- */
const stack = [];
let currentTab = 'dashboard';
const TAB_TITLES = { dashboard: 'Огляд', orders: 'Замовлення', products: 'Товари', stock: 'Склад', settings: 'Ще' };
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
  stack.push({ title, render });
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
const setTitle = (t) => { $('#title').textContent = t; if (stack.length) stack[stack.length - 1].title = t; };
const loading = (el = view) => { el.innerHTML = '<div class="loading">Завантаження…</div>'; };
const showError = (e, el = view) => {
  el.innerHTML = `<div class="error">${esc(e?.message || e)}</div><div class="center"><button class="btn small ghost" data-retry>Спробувати ще</button></div>`;
  const b = $('[data-retry]', el); if (b) b.onclick = refresh;
};

/* ---------- сповіщення ---------- */
const RUNNER_LABEL = 'ua.com.kolo3d.admin.orders';
async function syncRunnerConfig(resetCursor = false) {
  if (!isNative || !P.BackgroundRunner) return;
  const c = Settings.load();
  const a = authParts(c);
  try {
    await P.BackgroundRunner.dispatchEvent({
      label: RUNNER_LABEL, event: 'setConfig',
      details: { enabled: !!(c.notify && Settings.ok() && !(c.pushActive && c.pushPlugin === 'ok')), notifyPaid: c.notifyPaid, base: c.url.replace(/\/+$/, ''), auth: a.header, q: a.query, resetCursor, np: { key: c.np.key, auto: !!c.npAuto, complete: !!c.npAutoComplete } },
    });
  } catch (e) { console.warn('runner config', e); }
  // віджет на головному екрані
  if (P.KoloWidget) P.KoloWidget.setConfig({ base: c.url.replace(/\/+$/, ''), auth: a.header, q: a.query, money: can('money') }).catch(() => {});
}
async function ensureNotifyPermission() {
  if (!isNative || !P.LocalNotifications) return true;
  try {
    let s = await P.LocalNotifications.checkPermissions();
    if (s.display !== 'granted') s = await P.LocalNotifications.requestPermissions();
    return s.display === 'granted';
  } catch { return false; }
}
async function checkOrdersNow() {
  if (!isNative || !P.BackgroundRunner || !Settings.load().notify) return 0;
  try {
    const r = await P.BackgroundRunner.dispatchEvent({ label: RUNNER_LABEL, event: 'checkOrders', details: {} });
    return Number(r?.count || 0);
  } catch { return 0; }
}

/* ---------- сканер штрихкодів ---------- */
async function scanCode() {
  if (!isNative || !P.BarcodeScanner) {
    const v = prompt('Сканер доступний у застосунку на телефоні. Введіть код вручну:');
    return v ? v.trim() : null;
  }
  const S = P.BarcodeScanner;
  try {
    const { available } = await S.isGoogleBarcodeScannerModuleAvailable();
    if (!available) {
      toast('Завантажую модуль сканера Google… зачекайте кілька секунд');
      await S.installGoogleBarcodeScannerModule();
      for (let i = 0; i < 30; i++) {
        await sleep(1000);
        if ((await S.isGoogleBarcodeScannerModuleAvailable()).available) break;
      }
    }
    const { barcodes } = await S.scan();
    return barcodes?.[0]?.rawValue?.trim() || null;
  } catch (e) {
    if (/cancel/i.test(String(e?.message || e))) return null;
    toast('Сканер: ' + (e?.message || e), true);
    return null;
  }
}
async function findByCode(code) {
  const inv = await loadInventory();
  const c = String(code).trim().toLowerCase();
  const m = c.match(/^kolo:(\d+)(?::(\d+))?$/);
  if (m) return inv.items.find((it) => it.productId === Number(m[1]) && (m[2] ? it.variationId === Number(m[2]) : true));
  return inv.items.find((it) => it.sku.toLowerCase() === c || (it.gtin && it.gtin.toLowerCase() === c))
    || inv.items.find((it) => it.sku && c.includes(it.sku.toLowerCase()));
}

/* ---------- блокування відбитком ---------- */
let unlocked = false;
let pausedAt = 0;
async function requireUnlock() {
  const c = Settings.load();
  if (!c.lock || !isNative || !P.BiometricAuth) { unlocked = true; return; }
  const lock = $('#lock');
  lock.hidden = false;
  const tryAuth = async () => {
    try {
      await P.BiometricAuth.authenticate({
        reason: 'Вхід у Kolo Admin', androidTitle: 'Kolo Admin', androidSubtitle: 'Підтвердіть, що це ви',
        cancelTitle: 'Скасувати', allowDeviceCredential: true,
      });
      unlocked = true;
      lock.hidden = true;
    } catch { /* залишаємо екран блокування */ }
  };
  $('#unlockBtn').onclick = tryAuth;
  await tryAuth();
}
