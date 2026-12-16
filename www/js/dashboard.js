/* Огляд: продажі, графік, топ кольорів, залишки, необроблені замовлення */
'use strict';

let dashPeriod = 'week';

function barChart(points) {
  // points: [{label, value, sub}]
  const max = Math.max(1, ...points.map((p) => p.value));
  const n = points.length;
  const W = 340, H = 150, pad = 18, bw = Math.max(3, (W - 4) / n - (n > 15 ? 2 : 5));
  const step = (W - 4) / n;
  const bars = points.map((p, i) => {
    const h = Math.max(p.value ? 3 : 1, (p.value / max) * (H - pad - 14));
    const x = 2 + i * step + (step - bw) / 2;
    const showLabel = n <= 8 || i % Math.ceil(n / 7) === 0 || i === n - 1;
    return `<g><rect x="${x.toFixed(1)}" y="${(H - pad - h).toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="3" class="${i === n - 1 ? 'bar-now' : 'bar'}"><title>${esc(p.label)}: ${esc(p.sub)}</title></rect>
      ${showLabel ? `<text x="${(x + bw / 2).toFixed(1)}" y="${H - 3}" text-anchor="middle">${esc(p.label)}</text>` : ''}</g>`;
  }).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${bars}</svg>
    <div class="row between small muted"><span>макс. ${money(max)}</span><span>${n} дн.</span></div>`;
}

TABS.dashboard = async function () {
  view.innerHTML = `
    <div class="seg money" id="period">
      <button data-p="today">Сьогодні</button><button data-p="week">7 днів</button><button data-p="month">30 днів</button>
    </div>
    <div class="card" id="colorCard"><div class="row between"><h2 style="margin:0">Продано за кольорами</h2><span class="muted small" id="topSub"></span></div>
      <div id="dashTop"><div class="loading"></div></div></div>
    <div id="dashStats" class="money"><div class="loading">Завантаження…</div></div>
    <div class="card money"><h2>Продажі по днях</h2><div id="dashChart"><div class="loading"></div></div></div>
    <div class="card" style="padding:0">
      <h2 style="padding:14px 14px 0">Потребують обробки</h2>
      <div id="dashOrders"><div class="loading">Завантаження…</div></div>
    </div>
    <div id="dashNp"></div>
    <div id="dashUnpaid"></div>
    ${can('cost') ? '<div class="card" id="profitCard"><h2>Прибуток <span class="sub">за період</span></h2><div id="dashProfit"><div class="loading"></div></div></div>' : ''}
    <div class="card"><h2>Статуси замовлень</h2><div class="chips wrap" id="dashStatuses"></div></div>
    <div class="card" id="lowCard"><h2>Закінчується <span class="sub">≤ ${Settings.load().lowStock} шт</span></h2><div id="dashLow"><div class="loading"></div></div></div>
`;
  $$('#period button').forEach((b) => {
    b.classList.toggle('on', b.dataset.p === dashPeriod);
    b.onclick = () => { dashPeriod = b.dataset.p; TABS.dashboard(); };
  });

  const now = new Date();
  const from = new Date(now);
  if (dashPeriod === 'week') from.setDate(from.getDate() - 6);
  if (dashPeriod === 'month') from.setDate(from.getDate() - 29);
  const chartFrom = new Date(now); chartFrom.setDate(chartFrom.getDate() - (dashPeriod === 'month' ? 29 : 6));

  const statsP = api('/reports/sales', { params: { date_min: ymd(from), date_max: ymd(now) } }).then(({ data }) => {
    const r = Array.isArray(data) ? data[0] : data;
    const orders = Number(r?.total_orders || 0), sales = Number(r?.total_sales || 0);
    $('#dashStats').innerHTML = `<div class="stats">
      <div class="stat accent"><div class="v">${money(sales)}</div><div class="l">Продажі</div></div>
      <div class="stat"><div class="v">${orders}</div><div class="l">Замовлень</div></div>
      <div class="stat"><div class="v">${orders ? money(sales / orders) : '—'}</div><div class="l">Середній чек</div></div>
      <div class="stat"><div class="v">${Number(r?.total_items || 0)}</div><div class="l">Продано одиниць</div></div></div>`;
    if (dashPeriod === 'today' && P.KoloWidget && isNative) {
      P.KoloWidget.setData({ sales: money(sales).replace(/,\d+/, ''), orders, processing: (statusList || []).find((x) => x.slug === 'processing')?.total || 0 }).catch(() => {});
    }
  }).catch((e) => { $('#dashStats').innerHTML = `<div class="card error small">${esc(e.message)}</div>`; });

  const chartP = api('/reports/sales', { params: { date_min: ymd(chartFrom), date_max: ymd(now) } }).then(({ data }) => {
    const totals = (Array.isArray(data) ? data[0] : data)?.totals || {};
    const pts = [];
    for (let d = new Date(chartFrom); d <= now; d.setDate(d.getDate() + 1)) {
      const k = ymd(d), t = totals[k] || {};
      pts.push({ label: `${d.getDate()}.${String(d.getMonth() + 1).padStart(2, '0')}`, value: Number(t.sales || 0), sub: `${money(t.sales || 0)}, ${t.orders || 0} зам.` });
    }
    $('#dashChart').innerHTML = barChart(pts);
  }).catch((e) => { $('#dashChart').innerHTML = `<div class="error small">${esc(e.message)}</div>`; });

  const statusP = loadStatuses(true).then((list) => {
    $('#dashStatuses').innerHTML = list.filter((s) => s.total)
      .map((s) => `<button class="chip" data-s="${esc(s.slug)}">${esc(s.name)}<b>${s.total}</b></button>`).join('') || '<span class="muted small">Немає даних</span>';
    $$('#dashStatuses .chip').forEach((c) => c.onclick = () => { ordersState.status = c.dataset.s; showTab('orders'); });
  });

  const ordersP = api('/orders', { params: { status: 'processing,on-hold,pending', per_page: 10 } }).then(({ data }) => {
    $('#dashOrders').innerHTML = data.length ? data.map(orderRow).join('') : '<div class="empty">Все оброблено 🎉</div>';
    bindOrderRows($('#dashOrders'));
  }).catch((e) => showError(e, $('#dashOrders')));

  // важкий запит (усі товари й варіації) — після основних, щоб не перевантажувати хостинг
  const lowP = Promise.allSettled([statsP, chartP, statusP, ordersP]).then(() => loadInventory()).then((inv) => {
    const low = inv.items.filter((it) => isLow(it)).sort((a, b) => Number(a.stock_quantity ?? -1) - Number(b.stock_quantity ?? -1));
    $('#dashLow').innerHTML = low.length
      ? low.slice(0, 6).map((it) => `<div class="row between small" style="padding:5px 0"><span class="ellipsis grow">${itemDot(it)}${esc(itemTitle(it))}</span>${stockLabel(it)}</div>`).join('')
        + (low.length > 6 ? `<button class="btn small ghost mt" id="lowAll" style="width:100%">Усі ${low.length} позицій</button>` : '')
      : '<div class="muted small">Усе в наявності 👍</div>';
    const b = $('#lowAll'); if (b) b.onclick = () => { showTab('stock'); openLowStock(); };
  }).catch((e) => { $('#dashLow').innerHTML = `<div class="error small">${esc(e.message)}</div>`; });

  // проблеми з доставкою (з останньої перевірки НП)
  $('#dashNp').innerHTML = problemsCard();
  bindOrderRows($('#dashNp'));

  const unpaidP = fetchUnpaid().then((list) => {
    if (!list.length) return;
    $('#dashUnpaid').innerHTML = `<div class="card tap" id="unpaidCard"><div class="row between"><h2 style="margin:0">💳 Не оплачені понад добу</h2><span class="badge st-pending">${list.length}</span></div>
      <div class="muted small mt">${list.slice(0, 3).map((o) => `#${esc(o.number)} ${esc(o.billing?.first_name || '')}`).join(', ')}${list.length > 3 ? '…' : ''} — натисніть, щоб нагадати</div></div>`;
    $('#unpaidCard').onclick = () => push('Не оплачені', renderUnpaid);
  }).catch(() => {});

  const topP = Promise.allSettled([statsP, chartP, statusP, ordersP]).then(async () => {
    const orders = await apiAll('/orders', { status: 'processing,completed,on-hold', after: from.toISOString().slice(0, 10) + 'T00:00:00' }, 5);
    const inv = await loadInventory().catch(() => null);
    const agg = new Map();
    for (const o of orders) for (const li of o.line_items || []) {
      const k = li.variation_id ? `${li.product_id}:${li.variation_id}` : `${li.product_id}`;
      const a = agg.get(k) || { name: li.name, qty: 0, sum: 0, hex: lineColor(li), it: inv ? itemByIds(inv, li.product_id, li.variation_id || null) : null };
      a.qty += Number(li.quantity || 0); a.sum += Number(li.total || 0);
      agg.set(k, a);
    }
    const all = [...agg.values()].sort((a, b) => b.qty - a.qty);
    const top = all.slice(0, 8);
    const units = all.reduce((x, t) => x + t.qty, 0);
    $('#topSub').textContent = units ? `${units} шт · ${orders.length} зам.` : '';
    const short = (t) => {
      const parts = String(t.name).split(/\s+[—-]\s+/);
      const head = parts[0].split(/\s+/)[0];
      return parts.length > 1 ? `${head} ${parts.slice(1).join(' ')}` : t.name;
    };
    $('#dashTop').innerHTML = top.length ? colorStrip(all.map((t) => ({ name: t.name, qty: t.qty, hex: t.it ? itemColor(t.it) : t.hex })))
      + top.map((t) => `<div class="crow">${dot(t.it ? itemColor(t.it) : t.hex, 18)}<span class="grow ellipsis">${esc(short(t))}</span>
        <b>${t.qty} шт</b>${t.it && t.it.manage_stock ? `<span class="small cleft ${isLow(t.it) ? 'stock-out' : 'muted'}">залишок ${Number(t.it.stock_quantity)}</span>` : ''}</div>`).join('')
      : '<div class="muted small">Продажів за період ще немає</div>';

    if (can('cost') && $('#dashProfit')) {
      const inv = await loadInventory();
      let revenue = 0, cost = 0, missing = new Set();
      for (const o of orders) for (const li of o.line_items || []) {
        const it = itemByIds(inv, li.product_id, li.variation_id || null);
        revenue += Number(li.total || 0);
        if (it && it.cost) cost += it.cost * Number(li.quantity || 0);
        else { missing.add(li.name); cost += 0; }
      }
      const profit = revenue - cost;
      $('#dashProfit').innerHTML = missing.size === 0 || cost > 0 ? `
        <div class="row between"><span class="muted">Виручка (товари)</span><b>${money(revenue)}</b></div>
        <div class="row between"><span class="muted">Собівартість</span><b>−${money(cost)}</b></div>
        <div class="row between mt" style="font-size:18px"><span>Прибуток</span><b class="stock-ok">${money(profit)}</b></div>
        <div class="muted small">Маржа ${revenue ? Math.round((profit / revenue) * 100) : 0}% · без урахування доставки й реклами</div>
        ${missing.size ? `<div class="note cust small mt">Без собівартості: ${[...missing].slice(0, 3).map(esc).join(', ')}${missing.size > 3 ? ` і ще ${missing.size - 3}` : ''}. Вкажіть її в картці товару — інакше прибуток завищений.</div>` : ''}`
        : '<div class="muted small">Вкажіть собівартість у картках товарів (Товари → товар → «Собівартість»), і тут зʼявиться прибуток і маржа.</div>';
    }
  }).catch((e) => { $('#dashTop').innerHTML = `<div class="error small">${esc(e.message)}</div>`; });

  await Promise.allSettled([statsP, chartP, statusP, ordersP, lowP, topP, unpaidP]);
};
