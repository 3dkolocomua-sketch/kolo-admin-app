/* Склад: прихід партії, списання, залишки, що закінчуються, журнал */
'use strict';

const LOG_KEY = 'kolo_stock_log';
const WRITE_OFF_REASONS = ['Брак', 'Пошкоджено при доставці', 'Для тестів / зразки', 'Пересорт', 'Інвентаризація', 'Інше'];
let stockMode = 'in';

TABS.stock = function () {
  view.innerHTML = `
    <div class="tiles">
      <button class="tile" id="sIn"><span>➕</span>Прихід партії</button>
      <button class="tile" id="sOut"><span>➖</span>Списання</button>
      <button class="tile" id="sScan"><span>📷</span>Сканувати</button>
      <button class="tile" id="sLog"><span>📜</span>Журнал</button>
      <button class="tile" id="sCount"><span>📋</span>Інвентаризація</button>
      <button class="tile" id="sLabels"><span>🏷</span>QR-наклейки</button>
    </div>
    <button class="tile wide" id="sFc"><span>📈</span>Прогноз закупівлі — що і скільки замовити</button>
    <div class="card" style="padding:0"><div class="row between" style="padding:14px 14px 4px"><h2 style="margin:0">Закінчується</h2><span class="muted small">≤ ${Settings.load().lowStock} шт</span></div>
      <div id="sLow"><div class="loading"></div></div></div>`;
  $('#sIn').onclick = () => { stockMode = 'in'; push('Прихід партії', () => renderStockPick()); };
  $('#sOut').onclick = () => { stockMode = 'out'; push('Списання', () => renderStockPick()); };
  $('#sLog').onclick = () => push('Журнал складу', renderStockLog);
  $('#sCount').onclick = () => push('Інвентаризація', renderStocktake);
  $('#sLabels').onclick = () => push('QR-наклейки', renderLabels);
  $('#sFc').onclick = () => push('Прогноз закупівлі', renderForecast);
  $('#sScan').onclick = async () => {
    const code = await scanCode();
    if (!code) return;
    const it = await findByCode(code).catch(() => null);
    if (!it) return toast(`Товар з кодом ${code} не знайдено`, true);
    push('Прихід / списання', () => renderStockMove(it.productId, it.key));
  };
  loadInventory().then((inv) => {
    const low = inv.items.filter((it) => isLow(it)).sort((a, b) => Number(a.stock_quantity ?? -1) - Number(b.stock_quantity ?? -1));
    $('#sLow').innerHTML = low.length ? lowRows(low) : '<div class="empty">Усе в наявності 👍</div>';
    bindLowRows($('#sLow'));
  }).catch((e) => showError(e, $('#sLow')));
};

function lowRows(items) {
  return items.map((it) => `<div class="item tap" data-pid="${it.productId}" data-key="${esc(it.key)}">
    <div class="thumb" style="${it.image ? `background-image:url('${esc(it.image)}')` : ''}"></div>
    <div class="grow"><div class="title small ellipsis">${esc(it.product)}</div><div class="muted small">${esc(it.label || it.sku)}</div></div>
    <div class="small">${stockLabel(it)}</div></div>`).join('');
}
function bindLowRows(el) {
  $$('[data-pid]', el).forEach((r) => r.onclick = () => { stockMode = 'in'; push('Прихід партії', () => renderStockMove(Number(r.dataset.pid), r.dataset.key)); });
}
function openLowStock() {
  push('Закінчується', async () => {
    loading();
    try {
      const inv = await loadInventory();
      const low = inv.items.filter((it) => isLow(it));
      view.innerHTML = low.length ? `<div class="list">${lowRows(low)}</div>` : '<div class="empty">Усе в наявності 👍</div>';
      bindLowRows(view);
    } catch (e) { showError(e); }
  });
}

/* Вибір товару */
async function renderStockPick() {
  loading();
  try {
    const inv = await loadInventory();
    const draw = (q = '') => {
      const s = q.toLowerCase();
      const list = inv.products.filter((p) => !s || p.name.toLowerCase().includes(s) || (p.sku || '').toLowerCase().includes(s));
      $('#spList').innerHTML = list.map((p) => `<div class="item tap" data-pid="${p.id}">
        <div class="thumb" style="${p.images?.[0]?.src ? `background-image:url('${esc(p.images[0].src)}')` : ''}"></div>
        <div class="grow"><div class="title small">${esc(p.name)}</div><div class="muted small">${p.type === 'variable' ? `${inv.items.filter((i) => i.productId === p.id).length} варіацій` : esc(p.sku || '')}</div></div></div>`).join('') || '<div class="empty">Нічого не знайдено</div>';
      $$('[data-pid]', $('#spList')).forEach((r) => r.onclick = () => push(stockMode === 'in' ? 'Прихід партії' : 'Списання', () => renderStockMove(Number(r.dataset.pid))));
    };
    view.innerHTML = `<div class="row" style="gap:8px;margin-bottom:10px">
        <input class="search" id="spSearch" type="search" style="margin:0" placeholder="Який товар?"><button class="sq-btn" id="spScan">📷</button></div>
      <div class="list" id="spList"></div>`;
    $('#spSearch').oninput = (e) => draw(e.target.value.trim());
    $('#spScan').onclick = async () => {
      const code = await scanCode(); if (!code) return;
      const it = await findByCode(code).catch(() => null);
      if (!it) return toast(`Товар з кодом ${code} не знайдено`, true);
      push(stockMode === 'in' ? 'Прихід партії' : 'Списання', () => renderStockMove(it.productId, it.key));
    };
    draw();
  } catch (e) { showError(e); }
}

/* Прихід / списання по одному товару (усі його варіації одним збереженням) */
async function renderStockMove(productId, focusKey = null) {
  loading();
  try {
    const inv = await loadInventory(true);
    const p = inv.products.find((x) => x.id === productId);
    const items = inv.items.filter((i) => i.productId === productId);
    if (!p || !items.length) throw new ApiError('Товар не знайдено');
    setTitle(p.name);
    const delta = new Map(items.map((i) => [i.key, focusKey && i.key === focusKey && items.length > 1 ? 1 : 0]));
    if (items.length === 1) delta.set(items[0].key, 1);

    const draw = () => {
      const isIn = stockMode === 'in';
      const total = [...delta.values()].reduce((a, b) => a + b, 0);
      view.innerHTML = `
        <div class="seg"><button data-m="in" class="${isIn ? 'on' : ''}">➕ Прихід</button><button data-m="out" class="${!isIn ? 'on' : ''}">➖ Списання</button></div>
        <div class="list">${items.map((i) => {
          const d = delta.get(i.key) || 0;
          const cur = i.manage_stock ? Number(i.stock_quantity || 0) : null;
          const next = cur === null ? (isIn ? d : null) : cur + (isIn ? d : -d);
          return `<div class="item ${i.key === focusKey ? 'focus' : ''}">
            <div class="grow"><div class="title small">${esc(i.label || p.name)}</div>
              <div class="muted small">${cur === null ? 'облік не ведеться' : `зараз ${cur}`}${d && next !== null ? ` → <b class="${next < 0 ? 'stock-out' : ''}">${next}</b>` : ''}</div></div>
            <div class="stepper"><button data-k="${esc(i.key)}" data-d="-1">−</button>
              <input type="number" inputmode="numeric" data-in="${esc(i.key)}" value="${d}">
              <button data-k="${esc(i.key)}" data-d="1">+</button></div></div>`;
        }).join('')}</div>
        <div class="card">
          ${!isIn ? `<div class="field"><label>Причина списання</label><select id="smWhy">${WRITE_OFF_REASONS.map((r) => `<option>${esc(r)}</option>`).join('')}</select></div>` : ''}
          <div class="field"><label>Коментар</label><input id="smNote" placeholder="${isIn ? 'Напр. партія від 14.12, постачальник' : 'Необовʼязково'}"></div>
          <button class="btn ${isIn ? '' : 'dark'}" id="smSave" ${total ? '' : 'disabled'}>${isIn ? `Оприбуткувати ${total} шт` : `Списати ${total} шт`}</button>
        </div>`;
      $$('.seg [data-m]').forEach((b) => b.onclick = () => { stockMode = b.dataset.m; draw(); });
      $$('[data-k]').forEach((b) => b.onclick = () => { delta.set(b.dataset.k, Math.max(0, (delta.get(b.dataset.k) || 0) + Number(b.dataset.d))); draw(); });
      $$('[data-in]').forEach((inp) => inp.onchange = () => { delta.set(inp.dataset.in, Math.max(0, Math.floor(Number(inp.value || 0)))); draw(); });
      $('.item.focus')?.scrollIntoView({ block: 'center' });
      $('#smSave').onclick = () => saveStockMove(p, items, delta);
    };
    draw();
  } catch (e) { showError(e); }
}

async function saveStockMove(p, items, delta) {
  const isIn = stockMode === 'in';
  const btn = $('#smSave'); btn.disabled = true; btn.textContent = 'Зберігаю…';
  const why = isIn ? '' : $('#smWhy').value;
  const note = $('#smNote').value.trim();
  const staff = Settings.load().staff;
  try {
    // свіжі залишки безпосередньо перед записом
    const fresh = p.type === 'variable' ? await apiAll(`/products/${p.id}/variations`) : [(await api(`/products/${p.id}`)).data];
    const changes = [];
    for (const it of items) {
      const d = delta.get(it.key) || 0;
      if (!d) continue;
      const f = fresh.find((x) => x.id === (it.variationId || it.productId));
      const cur = f && f.manage_stock === true ? Number(f.stock_quantity || 0) : 0;
      let next = isIn ? cur + d : cur - d;
      if (next < 0) {
        if (!confirm(`«${it.label || p.name}»: залишок ${cur}, списується ${d}. Встановити 0?`)) throw new ApiError('Скасовано');
        next = 0;
      }
      changes.push({ it, id: f.id, cur, next, d });
    }
    if (!changes.length) throw new ApiError('Нічого не змінено');

    if (p.type === 'variable') {
      await api(`/products/${p.id}/variations/batch`, { method: 'POST', body: { update: changes.map((c) => ({ id: c.id, manage_stock: true, stock_quantity: c.next })) } });
    } else {
      await api(`/products/${p.id}`, { method: 'PUT', body: { manage_stock: true, stock_quantity: changes[0].next } });
    }

    // журнал у мета-полі товару
    try {
      const { data: prod } = await api(`/products/${p.id}`);
      let log = [];
      try { log = JSON.parse(metaVal(prod, LOG_KEY) || '[]'); } catch { log = []; }
      const t = new Date().toISOString();
      for (const c of changes) log.push({ t, type: isIn ? 'in' : 'out', item: c.it.label || '', sku: c.it.sku, d: c.d, from: c.cur, to: c.next, by: staff, why, note });
      await api(`/products/${p.id}`, { method: 'PUT', body: { meta_data: [{ key: LOG_KEY, value: JSON.stringify(log.slice(-300)) }] } });
    } catch (e) { toast('Залишки оновлено, але журнал не записано: ' + e.message, true); }

    invalidateInventory();
    const sum = changes.reduce((a, c) => a + c.d, 0);
    toast(isIn ? `Оприбутковано ${sum} шт` : `Списано ${sum} шт`);
    back();
  } catch (e) {
    if (e.message !== 'Скасовано') toast(e.message, true);
    btn.disabled = false; btn.textContent = isIn ? 'Оприбуткувати' : 'Списати';
  }
}

/* Журнал складу */
let logFilter = 'all';
async function renderStockLog() {
  loading();
  try {
    const inv = await loadInventory(true);
    const all = [];
    for (const p of inv.products) {
      let log = [];
      try { log = JSON.parse(metaVal(p, LOG_KEY) || '[]'); } catch { log = []; }
      log.forEach((e) => all.push({ ...e, product: p.name, pid: p.id }));
    }
    all.sort((a, b) => (a.t < b.t ? 1 : -1));
    const draw = () => {
      const list = all.filter((e) => logFilter === 'all' || e.type === logFilter).slice(0, 150);
      view.innerHTML = `
        <div class="chips"><button class="chip" data-f="all">Всі</button><button class="chip" data-f="in">Прихід</button><button class="chip" data-f="out">Списання</button><button class="chip" data-f="count">Інвентаризація</button></div>
        ${list.length ? `<div class="list">${list.map((e) => `
          <div class="item"><div class="grow">
            <div class="row between"><span class="title small ellipsis">${esc(e.product)}${e.item ? ` — ${esc(e.item)}` : ''}</span>
              <b class="${e.type === 'in' || (e.type === 'count' && e.d > 0) ? 'stock-ok' : 'stock-out'}">${e.type === 'in' ? '+' + e.d : e.type === 'out' ? '−' + e.d : (e.d > 0 ? '+' : '') + e.d}</b></div>
            <div class="muted small">${fmtDate(e.t)} · ${e.from} → ${e.to}${e.by ? ` · ${esc(e.by)}` : ''}${e.why ? ` · ${esc(e.why)}` : ''}${e.note ? ` · ${esc(e.note)}` : ''}</div>
          </div></div>`).join('')}</div>` : '<div class="empty">Записів ще немає</div>'}`;
      $$('.chip[data-f]').forEach((c) => { c.classList.toggle('on', c.dataset.f === logFilter); c.onclick = () => { logFilter = c.dataset.f; draw(); }; });
    };
    draw();
  } catch (e) { showError(e); }
}
