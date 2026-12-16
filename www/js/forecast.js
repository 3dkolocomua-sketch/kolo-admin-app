/* Прогноз закупівлі: скільки днів вистачить і що замовити */
'use strict';

let fcFilter = 'need';

async function computeForecast() {
  const c = Settings.load();
  const period = Number(c.fcPeriod) || 60;
  const after = new Date(Date.now() - period * 86400000).toISOString().slice(0, 19);
  const [inv, orders] = await Promise.all([
    loadInventory(),
    apiAll('/orders', { status: 'processing,completed,on-hold', after, _fields: 'id,line_items' }, 15),
  ]);
  const sold = new Map();
  for (const o of orders) for (const li of o.line_items || []) {
    const key = li.variation_id ? `${li.product_id}:${li.variation_id}` : `${li.product_id}`;
    sold.set(key, (sold.get(key) || 0) + Number(li.quantity || 0));
  }
  const lead = Number(c.leadDays) || 7, cover = Number(c.coverDays) || 30;
  const rows = inv.items.filter((i) => i.manage_stock).map((i) => {
    const s = sold.get(i.key) || 0;
    const perDay = s / period;
    const stock = Math.max(0, Number(i.stock_quantity || 0));
    const daysLeft = perDay > 0 ? stock / perDay : Infinity;
    const need = Math.max(0, Math.ceil(perDay * (lead + cover) - stock));
    return { it: i, sold: s, perDay, stock, daysLeft, need };
  }).sort((a, b) => a.daysLeft - b.daysLeft || b.sold - a.sold);
  return { rows, period, lead, cover, orders: orders.length };
}

function daysLabel(d) {
  if (d === Infinity) return '<span class="muted">не продається</span>';
  if (d < 1) return '<span class="stock-out">закінчився</span>';
  const n = Math.floor(d);
  const cls = d <= Number(Settings.load().leadDays || 7) ? 'stock-out' : d <= 21 ? 'stock-low' : 'stock-ok';
  return `<span class="${cls}">≈ ${n} дн.</span>`;
}

async function renderForecast() {
  loading();
  try {
    const f = await computeForecast();
    const c = Settings.load();
    const draw = () => {
      const list = f.rows.filter((r) => fcFilter === 'all' || r.need > 0);
      const total = list.reduce((a, r) => a + r.need, 0);
      const cost = can('cost') ? list.reduce((a, r) => a + r.need * (r.it.cost || 0), 0) : 0;
      view.innerHTML = `
        <div class="card">
          <div class="btns">
            <div class="field"><label>Доставка від постачальника, дн.</label><input id="fcLead" type="number" value="${f.lead}"></div>
            <div class="field"><label>Запас на, дн.</label><input id="fcCover" type="number" value="${f.cover}"></div>
          </div>
          <div class="field"><label>Рахувати продажі за</label><select id="fcPeriod">${[30, 60, 90, 180].map((d) => `<option value="${d}" ${d === f.period ? 'selected' : ''}>${d} днів</option>`).join('')}</select></div>
          <div class="muted small">Враховано ${f.orders} замовлень. Рекомендація = продажі за день × (доставка + запас) − залишок.</div>
        </div>
        <div class="chips"><button class="chip" data-f="need">Треба замовити</button><button class="chip" data-f="all">Усі позиції</button></div>
        ${list.length ? `<div class="list">${list.map((r) => `<div class="item">
          <div class="grow"><div class="title small">${itemDot(r.it)}${esc(itemTitle(r.it))}</div>
            <div class="small muted">залишок ${r.stock} · продано ${r.sold} за ${f.period} дн. · ${daysLabel(r.daysLeft)}</div></div>
          ${r.need ? `<b class="fc-need">+${r.need}</b>` : '<span class="muted small">ок</span>'}</div>`).join('')}</div>` : '<div class="empty">Нічого замовляти не треба 👍</div>'}
        ${total ? `<div class="card"><div class="row between"><b>Разом замовити</b><b>${total} шт</b></div>
          ${cost ? `<div class="row between muted small"><span>За собівартістю</span><span>≈ ${money(cost)}</span></div>` : ''}
          <button class="btn mt" id="fcCopy">📋 Скопіювати список для постачальника</button></div>` : ''}`;
      $$('.chip[data-f]').forEach((ch) => { ch.classList.toggle('on', ch.dataset.f === fcFilter); ch.onclick = () => { fcFilter = ch.dataset.f; draw(); }; });
      const upd = (p) => { Settings.patch(p); renderForecast(); };
      $('#fcLead').onchange = (e) => upd({ leadDays: Number(e.target.value) || 7 });
      $('#fcCover').onchange = (e) => upd({ coverDays: Number(e.target.value) || 30 });
      $('#fcPeriod').onchange = (e) => upd({ fcPeriod: Number(e.target.value) || 60 });
      const cp = $('#fcCopy');
      if (cp) cp.onclick = () => {
        const groups = new Map();
        list.filter((r) => r.need).forEach((r) => { const g = groups.get(r.it.product) || []; g.push(r); groups.set(r.it.product, g); });
        const text = `Замовлення ${new Date().toLocaleDateString('uk-UA')}\n\n` + [...groups].map(([name, rs]) =>
          `${name}:\n` + rs.map((r) => `  • ${r.it.label || r.it.sku || name} — ${r.need} шт`).join('\n')).join('\n\n') + `\n\nРазом: ${total} шт`;
        copyText(text);
      };
    };
    draw();
  } catch (e) { showError(e); }
}
