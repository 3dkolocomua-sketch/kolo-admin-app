/* Звіт за місяць у PDF */
'use strict';

const MONTHS = ['січень', 'лютий', 'березень', 'квітень', 'травень', 'червень', 'липень', 'серпень', 'вересень', 'жовтень', 'листопад', 'грудень'];
const MONTHS_GEN = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];

async function collectReport(year, month) {
  const from = new Date(year, month, 1), to = new Date(year, month + 1, 1);
  const pFrom = new Date(year, month - 1, 1);
  const iso = (d) => `${ymd(d)}T00:00:00`;
  const [orders, prev, inv] = await Promise.all([
    apiAll('/orders', { status: 'any', after: iso(from), before: iso(to), _fields: 'id,number,status,total,date_created,line_items,payment_method_title,meta_data,shipping_total,discount_total,billing' }, 20),
    api('/reports/sales', { params: { date_min: ymd(pFrom), date_max: ymd(new Date(from - 86400000)) } }).then((r) => (Array.isArray(r.data) ? r.data[0] : r.data)).catch(() => null),
    loadInventory(true),
  ]);
  const good = orders.filter((o) => !BAD_STATUSES.includes(o.status));
  const revenue = good.reduce((a, o) => a + Number(o.total || 0), 0);
  const days = Math.round((to - from) / 86400000);
  const daily = Array.from({ length: days }, () => 0);
  good.forEach((o) => { const d = new Date(o.date_created).getDate() - 1; if (d >= 0 && d < days) daily[d] += Number(o.total || 0); });

  const items = new Map(), lines = new Map();
  let units = 0, itemsRevenue = 0, cost = 0;
  const noCost = new Set();
  for (const o of good) for (const li of o.line_items || []) {
    const q = Number(li.quantity || 0), t = Number(li.total || 0);
    units += q; itemsRevenue += t;
    const a = items.get(li.name) || { name: li.name, qty: 0, sum: 0 }; a.qty += q; a.sum += t; items.set(li.name, a);
    const line = String(li.name).split(/\s+[—-]\s+/)[0];
    const b = lines.get(line) || { name: line, qty: 0, sum: 0 }; b.qty += q; b.sum += t; lines.set(line, b);
    const it = itemByIds(inv, li.product_id, li.variation_id || null);
    if (it?.cost) cost += it.cost * q; else noCost.add(li.name);
  }
  const split = (fn) => { const m = new Map(); good.forEach((o) => { const k = fn(o) || '—'; const a = m.get(k) || { name: k, n: 0, sum: 0 }; a.n++; a.sum += Number(o.total || 0); m.set(k, a); }); return [...m.values()].sort((a, b) => b.sum - a.sum); };
  const customers = new Set(good.map((o) => phoneTail(o.billing?.phone) || o.billing?.email));

  // рух складу за місяць
  const moves = { in: 0, out: 0, count: 0, reasons: new Map() };
  for (const p of inv.products) {
    let log = []; try { log = JSON.parse(metaVal(p, LOG_KEY) || '[]'); } catch { log = []; }
    for (const e of log) {
      const t = new Date(e.t);
      if (t < from || t >= to) continue;
      if (e.type === 'in') moves.in += e.d;
      else if (e.type === 'out') { moves.out += e.d; moves.reasons.set(e.why || 'Інше', (moves.reasons.get(e.why || 'Інше') || 0) + e.d); }
      else moves.count += e.d;
    }
  }
  return {
    year, month, days, orders: orders.length, good: good.length, revenue, avg: good.length ? revenue / good.length : 0,
    cancelled: orders.filter((o) => ['cancelled', 'failed', 'refunded'].includes(o.status)).length,
    units, itemsRevenue, cost, noCost: noCost.size, profit: itemsRevenue - cost, daily,
    prevRevenue: prev ? Number(prev.total_sales || 0) : null,
    top: [...items.values()].sort((a, b) => b.qty - a.qty).slice(0, 12),
    lines: [...lines.values()].sort((a, b) => b.sum - a.sum).slice(0, 8),
    pays: split((o) => o.payment_method_title),
    sources: split((o) => metaVal(o, 'kolo_source') || 'Сайт'),
    customers: customers.size, moves,
    low: inv.items.filter((i) => isLow(i)).slice(0, 12),
  };
}

/* ---------- малювання сторінок A4 (150 dpi) ---------- */
function reportPages(R) {
  const W = 1240, H = 1754, M = 80;
  const showCost = can('cost') && R.cost > 0;
  const pages = [];
  const page = () => {
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    pages.push(cv); return g;
  };
  const font = (g, size, weight = 400, color = '#14181f') => { g.font = `${weight} ${size}px Roboto, Arial, sans-serif`; g.fillStyle = color; };
  const fitText = (g, t, maxW) => { let s = String(t); while (g.measureText(s).width > maxW && s.length > 3) s = s.slice(0, -2); return s === String(t) ? s : s + '…'; };
  const header = (g, sub) => {
    g.fillStyle = '#14181f'; g.fillRect(0, 0, W, 170);
    g.strokeStyle = '#e8572a'; g.lineWidth = 9; g.beginPath(); g.arc(M + 38, 85, 32, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = '#fff'; g.lineWidth = 8; g.beginPath(); g.arc(M + 38, 85, 11, 0, Math.PI * 2); g.stroke();
    font(g, 46, 700, '#fff'); g.fillText(`Звіт за ${MONTHS[R.month]} ${R.year}`, M + 100, 82);
    font(g, 24, 400, 'rgba(255,255,255,.65)'); g.fillText(sub, M + 100, 120);
  };
  const h2 = (g, t, y) => { font(g, 30, 700); g.fillText(t, M, y); return y + 24; };
  const table = (g, y, cols, rows) => {
    // cols: [{t, w, align}]
    font(g, 20, 500, '#6b7280');
    let x = M;
    cols.forEach((c) => { g.textAlign = c.align || 'left'; g.fillText(c.t, c.align === 'right' ? x + c.w : x, y); x += c.w; });
    y += 14;
    g.fillStyle = '#e7e3dc'; g.fillRect(M, y, W - 2 * M, 2); y += 36;
    rows.forEach((r, k) => {
      if (k % 2 === 1) { g.fillStyle = '#f7f5f1'; g.fillRect(M, y - 28, W - 2 * M, 40); }
      x = M;
      cols.forEach((c, i) => {
        font(g, 22, i === 0 ? 400 : 600);
        g.textAlign = c.align || 'left';
        g.fillText(fitText(g, r[i], c.w - 16), c.align === 'right' ? x + c.w : x, y);
        x += c.w;
      });
      y += 40;
    });
    g.textAlign = 'left';
    return y + 10;
  };

  /* Сторінка 1 */
  let g = page();
  header(g, `3dkolo.com.ua · сформовано ${new Date().toLocaleString('uk-UA')}${Settings.load().staff ? ` · ${Settings.load().staff}` : ''}`);
  let y = 230;
  const change = R.prevRevenue ? Math.round(((R.revenue - R.prevRevenue) / R.prevRevenue) * 100) : null;
  const tiles = [
    ['Виручка', money(R.revenue), change === null ? '' : `${change >= 0 ? '▲' : '▼'} ${Math.abs(change)}% до мин. місяця`, change !== null && change < 0 ? '#c0392b' : '#1f8a5b'],
    ['Замовлень', String(R.good), R.cancelled ? `скасовано ${R.cancelled}` : 'без скасувань', '#6b7280'],
    ['Середній чек', money(R.avg), '', '#6b7280'],
    ['Продано котушок', String(R.units), `${R.customers} покупців`, '#6b7280'],
    showCost ? ['Прибуток (товари)', money(R.profit), `маржа ${R.itemsRevenue ? Math.round((R.profit / R.itemsRevenue) * 100) : 0}%${R.noCost ? ' · не всі з собівартістю' : ''}`, '#1f8a5b'] : ['Оприбутковано', `${R.moves.in} шт`, `списано ${R.moves.out} шт`, '#6b7280'],
    ['На день у середньому', money(R.revenue / R.days), `${(R.good / R.days).toFixed(1)} зам./день`, '#6b7280'],
  ];
  const tw = (W - 2 * M - 40) / 3, th = 150;
  tiles.forEach((t, i) => {
    const x = M + (i % 3) * (tw + 20), ty = y + Math.floor(i / 3) * (th + 20);
    g.fillStyle = i === 0 ? '#14181f' : '#f4f2ee';
    g.beginPath(); g.roundRect(x, ty, tw, th, 22); g.fill();
    font(g, 22, 400, i === 0 ? 'rgba(255,255,255,.7)' : '#6b7280'); g.fillText(t[0], x + 26, ty + 44);
    font(g, 42, 700, i === 0 ? '#fff' : '#14181f'); g.fillText(fitText(g, t[1], tw - 40), x + 26, ty + 98);
    font(g, 19, 500, i === 0 ? '#9ee2bd' : t[3]); g.fillText(fitText(g, t[2], tw - 40), x + 26, ty + 132);
  });
  y += 2 * th + 90;

  // графік по днях
  y = h2(g, 'Виручка по днях', y) + 20;
  const ch = 300, cw = W - 2 * M, max = Math.max(1, ...R.daily);
  const bw = cw / R.days;
  R.daily.forEach((v, i) => {
    const h = Math.max(v ? 4 : 1, (v / max) * ch);
    g.fillStyle = v === max ? '#e8572a' : '#d9d3c8';
    g.beginPath(); g.roundRect(M + i * bw + 3, y + ch - h, bw - 6, h, 4); g.fill();
    if ((i + 1) % 5 === 0 || i === 0) { font(g, 17, 400, '#6b7280'); g.textAlign = 'center'; g.fillText(String(i + 1), M + i * bw + bw / 2, y + ch + 28); g.textAlign = 'left'; }
  });
  font(g, 18, 400, '#6b7280'); g.fillText(`макс. ${money(max)} за день`, M, y - 6);
  y += ch + 80;

  y = h2(g, 'Топ товарів', y) + 20;
  table(g, y, [{ t: 'Товар', w: 700 }, { t: 'Шт', w: 160, align: 'right' }, { t: 'Сума', w: W - 2 * M - 860, align: 'right' }],
    R.top.slice(0, 10).map((t) => [t.name, String(t.qty), money(t.sum)]));

  /* Сторінка 2 */
  g = page();
  header(g, 'Деталі: лінійки, оплата, джерела, склад');
  y = 240;
  y = h2(g, 'Продажі за лінійками', y) + 20;
  y = table(g, y, [{ t: 'Лінійка', w: 700 }, { t: 'Шт', w: 160, align: 'right' }, { t: 'Сума', w: W - 2 * M - 860, align: 'right' }],
    R.lines.map((l) => [l.name, String(l.qty), money(l.sum)])) + 30;
  y = h2(g, 'Способи оплати', y) + 20;
  y = table(g, y, [{ t: 'Оплата', w: 700 }, { t: 'Зам.', w: 160, align: 'right' }, { t: 'Сума', w: W - 2 * M - 860, align: 'right' }],
    R.pays.map((p) => [p.name, String(p.n), money(p.sum)])) + 30;
  y = h2(g, 'Звідки замовлення', y) + 20;
  y = table(g, y, [{ t: 'Джерело', w: 700 }, { t: 'Зам.', w: 160, align: 'right' }, { t: 'Сума', w: W - 2 * M - 860, align: 'right' }],
    R.sources.map((p) => [p.name, String(p.n), money(p.sum)])) + 30;
  y = h2(g, 'Склад за місяць', y) + 20;
  const mv = [['Оприбутковано', `+${R.moves.in} шт`], ['Списано', `−${R.moves.out} шт`], ...[...R.moves.reasons].map(([k, v]) => [`   ${k}`, `${v} шт`])];
  if (R.moves.count) mv.push(['Коригування інвентаризацією', `${R.moves.count > 0 ? '+' : ''}${R.moves.count} шт`]);
  if (showCost) mv.push(['Собівартість проданого', money(R.cost)]);
  y = table(g, y, [{ t: 'Показник', w: 860 }, { t: '', w: W - 2 * M - 860, align: 'right' }], mv) + 30;
  if (R.low.length && y < H - 300) {
    y = h2(g, 'Закінчується зараз', y) + 20;
    table(g, y, [{ t: 'Позиція', w: 860 }, { t: 'Залишок', w: W - 2 * M - 860, align: 'right' }],
      R.low.slice(0, Math.floor((H - y - 80) / 40)).map((i) => [itemTitle(i), i.stock_status === 'outofstock' ? 'немає' : `${Number(i.stock_quantity)} шт`]));
  }
  font(g, 18, 400, '#9aa0a6'); g.fillText('Kolo Admin · дані WooCommerce. Виручка — з урахуванням доставки і знижок; прибуток — лише по товарах.', M, H - 50);
  return pages;
}

async function renderReport() {
  const now = new Date();
  const def = now.getDate() < 6 ? new Date(now.getFullYear(), now.getMonth() - 1, 1) : new Date(now.getFullYear(), now.getMonth(), 1);
  const opts = Array.from({ length: 12 }, (_, i) => new Date(now.getFullYear(), now.getMonth() - i, 1));
  view.innerHTML = `<div class="card">
      <div class="field"><label>Місяць</label><select id="rpMonth">${opts.map((d) => `<option value="${d.getFullYear()}-${d.getMonth()}" ${d.getTime() === def.getTime() ? 'selected' : ''}>${MONTHS[d.getMonth()]} ${d.getFullYear()}${d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear() ? ' (поточний)' : ''}</option>`).join('')}</select></div>
      <button class="btn" id="rpMake">📊 Сформувати PDF</button>
      <div class="muted small mt">2 сторінки: виручка, замовлення, середній чек, графік по днях, топ товарів, лінійки, оплата, джерела, рух складу${can('cost') ? ', прибуток' : ''}.</div></div>
    <div id="rpPreview"></div>`;
  $('#rpMake').onclick = async () => {
    const [y, m] = $('#rpMonth').value.split('-').map(Number);
    const btn = $('#rpMake'); btn.disabled = true; btn.textContent = 'Збираю дані…';
    try {
      const R = await collectReport(y, m);
      btn.textContent = 'Малюю PDF…';
      await sleep(20);
      const pages = reportPages(R);
      const { jsPDF } = window.KoloLibs;
      const doc = new jsPDF({ unit: 'mm', format: 'a4' });
      pages.forEach((cv, i) => { if (i) doc.addPage('a4'); doc.addImage(cv.toDataURL('image/jpeg', 0.9), 'JPEG', 0, 0, 210, 297, undefined, 'FAST'); });
      $('#rpPreview').innerHTML = `<div class="card"><img src="${pages[0].toDataURL('image/jpeg', 0.7)}" style="width:100%;border-radius:8px;border:1px solid var(--line)"></div>`;
      await sharePdf(doc, `Kolo-zvit-${y}-${String(m + 1).padStart(2, '0')}.pdf`);
    } catch (e) { toast(e.message || String(e), true); }
    btn.disabled = false; btn.textContent = '📊 Сформувати PDF';
  };
}
