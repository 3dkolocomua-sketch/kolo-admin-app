/* Промокоди WooCommerce */
'use strict';

const genCode = () => 'KOLO-' + Math.random().toString(36).slice(2, 7).toUpperCase().replace(/[O0I1]/g, 'X');

async function renderCoupons() {
  loading();
  try {
    const { data } = await api('/coupons', { params: { per_page: 50, orderby: 'date', order: 'desc' } });
    view.innerHTML = `<button class="btn" id="cpNew">+ Новий промокод</button>
      <div class="list mt">${data.length ? data.map((c) => {
        const expired = c.date_expires && new Date(c.date_expires) < new Date();
        const used = c.usage_limit && c.usage_count >= c.usage_limit;
        return `<div class="item tap" data-cp="${c.id}">
          <div class="grow"><div class="row between"><span class="title">${esc(c.code.toUpperCase())}</span>
            <b>${c.discount_type === 'percent' ? `−${Number(c.amount)}%` : `−${money(c.amount)}`}</b></div>
            <div class="muted small">Використано ${c.usage_count}${c.usage_limit ? ` з ${c.usage_limit}` : ''}${c.date_expires ? ` · до ${new Date(c.date_expires).toLocaleDateString('uk-UA')}` : ''}${c.email_restrictions?.length ? ` · ${esc(c.email_restrictions[0])}` : ''}
            ${expired ? ' · <span class="stock-out">прострочено</span>' : used ? ' · <span class="stock-low">вичерпано</span>' : ''}</div></div></div>`;
      }).join('') : '<div class="empty">Промокодів ще немає</div>'}</div>`;
    $('#cpNew').onclick = () => push('Новий промокод', () => renderCouponForm({}));
    $$('[data-cp]').forEach((r) => r.onclick = () => {
      const c = data.find((x) => x.id === Number(r.dataset.cp));
      showSheet(`<h2>${esc(c.code.toUpperCase())}</h2>
        <div class="muted small">${esc(c.description || '')}</div>
        <button class="btn mt" id="cpCopy">Копіювати код</button>
        <button class="btn ghost mt" id="cpDel">Видалити промокод</button>`);
      $('#cpCopy').onclick = () => { copyText(c.code.toUpperCase()); hideSheet(); };
      $('#cpDel').onclick = async () => {
        if (!confirm(`Видалити ${c.code}?`)) return;
        try { await api(`/coupons/${c.id}`, { method: 'DELETE', params: { force: true } }); hideSheet(); toast('Видалено'); renderCoupons(); }
        catch (e) { toast(e.message, true); }
      };
    });
  } catch (e) { showError(e); }
}

function renderCouponForm(pre = {}) {
  const exp = new Date(); exp.setDate(exp.getDate() + 30);
  view.innerHTML = `<div class="card">
    <div class="field"><label>Код</label><div class="row" style="gap:8px"><input id="cfCode" value="${genCode()}" style="text-transform:uppercase"><button class="sq-btn" id="cfGen">🎲</button></div></div>
    <div class="btns">
      <div class="field"><label>Тип</label><select id="cfType"><option value="percent">Відсоток, %</option><option value="fixed_cart">Сума, ₴</option></select></div>
      <div class="field"><label>Знижка</label><input id="cfAmount" type="number" inputmode="decimal" value="10"></div>
    </div>
    <div class="btns">
      <div class="field"><label>Скільки разів</label><input id="cfLimit" type="number" value="1"></div>
      <div class="field"><label>Діє до</label><input id="cfExp" type="date" value="${ymd(exp)}"></div>
    </div>
    <div class="field"><label>Лише для email (необовʼязково)</label><input id="cfEmail" type="email" value="${esc(pre.email || '')}" placeholder="client@gmail.com"></div>
    <div class="field"><label>Мінімальна сума замовлення, ₴</label><input id="cfMin" type="number" placeholder="—"></div>
    <label class="check"><input type="checkbox" id="cfFree"> Безкоштовна доставка</label>
    <button class="btn" id="cfSave">Створити промокод</button></div>`;
  $('#cfGen').onclick = () => { $('#cfCode').value = genCode(); };
  $('#cfSave').onclick = async () => {
    const code = $('#cfCode').value.trim().toUpperCase();
    if (!code) return;
    const btn = $('#cfSave'); btn.disabled = true;
    try {
      const email = $('#cfEmail').value.trim();
      await api('/coupons', { method: 'POST', body: {
        code, discount_type: $('#cfType').value, amount: String($('#cfAmount').value || 0),
        usage_limit: Number($('#cfLimit').value) || null, individual_use: true,
        date_expires: $('#cfExp').value ? $('#cfExp').value + 'T23:59:59' : null,
        email_restrictions: email ? [email] : [], minimum_amount: $('#cfMin').value || '',
        free_shipping: $('#cfFree').checked,
        description: `Kolo Admin${pre.name ? ` · ${pre.name}` : ''}${Settings.load().staff ? ` · створив ${Settings.load().staff}` : ''}`,
      } });
      view.innerHTML = `<div class="card center"><div style="font-size:40px">🎁</div><h2>${esc(code)}</h2>
        <div class="muted">Промокод створено</div>
        <button class="btn mt" id="cfSend">💬 Надіслати клієнту</button>
        <button class="btn ghost mt" id="cfCopy">Копіювати код</button>
        <button class="btn ghost mt" id="cfDone">Готово</button></div>`;
      $('#cfSend').onclick = () => openMessageSheet(pre.order || {}, 'coupon', { coupon: code, name: pre.name });
      $('#cfCopy').onclick = () => copyText(code);
      $('#cfDone').onclick = back;
    } catch (e) { toast(e.message, true); btn.disabled = false; }
  };
}
