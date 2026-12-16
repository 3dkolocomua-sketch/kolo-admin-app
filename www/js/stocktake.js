/* Інвентаризація: скануємо полицю, порівнюємо з сайтом, виправляємо */
'use strict';

const Count = {
  load() { try { return JSON.parse(localStorage.getItem('kolo.count') || 'null'); } catch { return null; } },
  save(s) { localStorage.setItem('kolo.count', JSON.stringify(s)); },
  clear() { localStorage.removeItem('kolo.count'); },
};

async function renderStocktake() {
  loading();
  try {
    const inv = await loadInventory(true);
    let st = Count.load();
    if (!st) {
      view.innerHTML = `<div class="card"><h2>Нова інвентаризація</h2>
        <p class="muted small">Скануйте кожну котушку на полиці (або рахуйте кнопками). Потім застосунок покаже розбіжності із сайтом і виправить залишки одним натисканням. Прогрес зберігається, навіть якщо закрити застосунок.</p>
        <div class="field"><label>Що рахуємо</label><select id="stScope"><option value="all">Увесь склад</option>
          ${inv.products.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></div>
        <button class="btn" id="stStart">Почати</button></div>`;
      $('#stStart').onclick = () => { Count.save({ scope: $('#stScope').value, counts: {}, started: new Date().toISOString() }); renderStocktake(); };
      return;
    }
    const scoped = inv.items.filter((i) => st.scope === 'all' || i.productId === Number(st.scope));
    let last = '';
    const draw = () => {
      const counted = Object.values(st.counts).reduce((a, b) => a + b, 0);
      const done = scoped.filter((i) => st.counts[i.key] !== undefined).length;
      view.innerHTML = `
        <button class="btn dark big" id="stScan">📷 Сканувати котушку</button>
        ${last ? `<div class="note mt center">${last}</div>` : ''}
        <div class="row between small muted mt"><span>Пораховано ${counted} шт · позицій ${done} з ${scoped.length}</span><span>з ${fmtDate(st.started)}</span></div>
        <div class="list mt">${scoped.map((i) => {
          const n = st.counts[i.key];
          const sys = i.manage_stock ? Number(i.stock_quantity || 0) : null;
          const diff = n === undefined || sys === null ? null : n - sys;
          return `<div class="item"><div class="grow"><div class="title small">${itemDot(i)}${esc(itemTitle(i))}</div>
            <div class="small muted">на сайті ${sys ?? '—'}${diff ? ` · <b class="${diff > 0 ? 'stock-ok' : 'stock-out'}">${diff > 0 ? '+' : ''}${diff}</b>` : diff === 0 ? ' · <span class="stock-ok">✓</span>' : ''}</div></div>
            <div class="stepper"><button data-k="${esc(i.key)}" data-d="-1">−</button><b class="cnt">${n ?? '·'}</b><button data-k="${esc(i.key)}" data-d="1">+</button></div></div>`;
        }).join('')}</div>
        <div class="sticky-bottom btns"><button class="btn ghost" id="stCancel">Скасувати</button><button class="btn" id="stFinish">Завершити</button></div>`;
      $$('[data-k]').forEach((b) => b.onclick = () => {
        const k = b.dataset.k;
        st.counts[k] = Math.max(0, (st.counts[k] || 0) + Number(b.dataset.d));
        Count.save(st); draw();
      });
      $('#stScan').onclick = async () => {
        const code = await scanCode(); if (!code) return;
        const it = await findByCode(code).catch(() => null);
        if (!it || !scoped.includes(it)) { last = `<span class="stock-out">Код ${esc(code)} не знайдено${it ? ' в обраному товарі' : ''}</span>`; navigator.vibrate?.([80, 60, 80]); draw(); return; }
        st.counts[it.key] = (st.counts[it.key] || 0) + 1;
        Count.save(st);
        navigator.vibrate?.(40);
        last = `✓ <b>${itemDot(it)}${esc(itemTitle(it))}</b> — ${st.counts[it.key]} шт`;
        draw();
      };
      $('#stCancel').onclick = () => { if (confirm('Скасувати інвентаризацію? Пораховане буде втрачено.')) { Count.clear(); back(); } };
      $('#stFinish').onclick = () => push('Розбіжності', () => renderStocktakeDiff(scoped, st));
    };
    draw();
  } catch (e) { showError(e); }
}

function renderStocktakeDiff(scoped, st) {
  const build = (zeroMissing) => scoped.map((i) => {
    const sys = i.manage_stock ? Number(i.stock_quantity || 0) : null;
    const n = st.counts[i.key] ?? (zeroMissing ? 0 : undefined);
    if (n === undefined || n === sys) return null;
    return { it: i, sys, n };
  }).filter(Boolean);
  const draw = (zero) => {
    const diffs = build(zero);
    view.innerHTML = `
      <label class="check"><input type="checkbox" id="sdZero" ${zero ? 'checked' : ''}> Не скановані позиції — це 0 шт</label>
      ${diffs.length ? `<div class="list">${diffs.map((d) => `<div class="item"><div class="grow"><div class="title small">${itemDot(d.it)}${esc(itemTitle(d.it))}</div>
        <div class="small muted">на сайті ${d.sys ?? 'без обліку'} → фактично <b>${d.n}</b></div></div>
        <b class="${d.sys === null || d.n > d.sys ? 'stock-ok' : 'stock-out'}">${d.sys === null ? '' : (d.n - d.sys > 0 ? '+' : '') + (d.n - d.sys)}</b></div>`).join('')}</div>
        <button class="btn" id="sdApply">Виправити ${diffs.length} позицій на сайті</button>` : '<div class="empty">Розбіжностей немає 🎉</div><button class="btn" id="sdClose">Завершити</button>'}`;
    $('#sdZero').onchange = (e) => draw(e.target.checked);
    const cl = $('#sdClose'); if (cl) cl.onclick = () => { Count.clear(); stack.length = 0; showTab('stock'); };
    const ap = $('#sdApply');
    if (ap) ap.onclick = async () => {
      if (!confirm(`Встановити фактичні залишки для ${diffs.length} позицій?`)) return;
      ap.disabled = true; ap.textContent = 'Зберігаю…';
      try {
        const byProduct = new Map();
        diffs.forEach((d) => { const a = byProduct.get(d.it.productId) || []; a.push(d); byProduct.set(d.it.productId, a); });
        const staff = Settings.load().staff;
        for (const [pid, list] of byProduct) {
          if (list[0].it.variationId) {
            await api(`/products/${pid}/variations/batch`, { method: 'POST', body: { update: list.map((d) => ({ id: d.it.variationId, manage_stock: true, stock_quantity: d.n })) } });
          } else {
            await api(`/products/${pid}`, { method: 'PUT', body: { manage_stock: true, stock_quantity: list[0].n } });
          }
          try {
            const { data: prod } = await api(`/products/${pid}`);
            let log = []; try { log = JSON.parse(metaVal(prod, LOG_KEY) || '[]'); } catch { log = []; }
            const t = new Date().toISOString();
            list.forEach((d) => log.push({ t, type: 'count', item: d.it.label, sku: d.it.sku, d: d.n - (d.sys || 0), from: d.sys ?? 0, to: d.n, by: staff, why: 'Інвентаризація', note: '' }));
            await api(`/products/${pid}`, { method: 'PUT', body: { meta_data: [{ key: LOG_KEY, value: JSON.stringify(log.slice(-300)) }] } });
          } catch { /* журнал не критичний */ }
        }
        Count.clear(); invalidateInventory();
        toast('Залишки виправлено');
        stack.length = 0; showTab('stock');
      } catch (e) { toast(e.message, true); ap.disabled = false; ap.textContent = 'Спробувати ще'; }
    };
  };
  draw(false);
}
