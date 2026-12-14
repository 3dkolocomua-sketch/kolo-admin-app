/* Клієнти: пошук, картка з історією замовлень і нотатками */
'use strict';

const BAD_STATUSES = ['cancelled', 'failed', 'refunded', 'checkout-draft'];
const phoneTail = (p) => normPhone(p).slice(-9);

function openCustomerFromOrder(o) {
  const b = o.billing || {};
  push('Клієнт', () => renderCustomer({
    id: o.customer_id || 0, phone: b.phone || o.shipping?.phone, email: b.email,
    name: [b.first_name, b.last_name].filter(Boolean).join(' '),
  }));
}

function guestNotes() { try { return JSON.parse(localStorage.getItem('kolo.cnotes') || '{}'); } catch { return {}; } }

async function customerOrders(c) {
  if (c.id) return apiAll('/orders', { customer: c.id }, 3);
  const tail = phoneTail(c.phone);
  const q = tail.length === 9 ? tail : (c.email || c.name);
  if (!q) return [];
  const list = await apiAll('/orders', { search: q }, 3);
  return list.filter((o) => (tail && phoneTail(o.billing?.phone || o.shipping?.phone) === tail) || (c.email && o.billing?.email === c.email));
}

async function renderCustomer(c) {
  loading();
  try {
    const [orders, cust] = await Promise.all([
      customerOrders(c),
      c.id ? api(`/customers/${c.id}`).then((r) => r.data).catch(() => null) : Promise.resolve(null),
    ]);
    const good = orders.filter((o) => !BAD_STATUSES.includes(o.status));
    const spent = good.reduce((a, o) => a + Number(o.total || 0), 0);
    const sorted = [...orders].sort((a, b) => (a.date_created < b.date_created ? 1 : -1));
    const last = sorted[0];
    const first = sorted[sorted.length - 1];
    const name = c.name || [cust?.first_name, cust?.last_name].filter(Boolean).join(' ') || 'Клієнт';
    setTitle(name);
    const items = new Map();
    good.forEach((o) => (o.line_items || []).forEach((li) => items.set(li.name, (items.get(li.name) || 0) + Number(li.quantity))));
    const fav = [...items.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
    const note = c.id ? (metaVal(cust, 'kolo_note') || '') : (guestNotes()[phoneTail(c.phone)] || '');
    const level = good.length >= 5 ? '💎 Постійний' : good.length >= 2 ? '🔁 Повторний' : good.length === 1 ? '🆕 Новий' : '—';
    const msgOrder = last || { billing: { first_name: name.split(' ')[0], phone: c.phone } };

    view.innerHTML = `
      <div class="card">
        <div class="row between"><div><div class="title" style="font-size:18px">${esc(name)}</div>
          <div class="muted small">${c.phone ? esc(c.phone) : ''}${c.email ? ` · ${esc(c.email)}` : ''}</div></div>
          <span class="badge">${level}</span></div>
        ${c.phone ? messengerLinks(c.phone) : ''}
        <div class="link-row"><button class="pill" id="cMsg">💬 Шаблон повідомлення</button>
          ${can('coupons') ? '<button class="pill" id="cCoupon">🎁 Промокод</button>' : ''}
          <button class="pill" id="cNew">➕ Нове замовлення</button></div>
      </div>
      <div class="stats">
        <div class="stat"><div class="v">${good.length}</div><div class="l">Замовлень</div></div>
        <div class="stat money"><div class="v">${money(spent)}</div><div class="l">Витратив</div></div>
        <div class="stat money"><div class="v">${good.length ? money(spent / good.length) : '—'}</div><div class="l">Середній чек</div></div>
        <div class="stat"><div class="v" style="font-size:16px">${first ? new Date(first.date_created).toLocaleDateString('uk-UA') : '—'}</div><div class="l">Перше замовлення</div></div>
      </div>
      ${fav.length ? `<div class="card"><h2>Найчастіше купує</h2>${fav.map(([n, q]) => `<div class="row between small" style="padding:4px 0"><span class="ellipsis grow">${esc(n)}</span><b>${q} шт</b></div>`).join('')}</div>` : ''}
      <div class="card"><h2>Нотатка про клієнта</h2>
        <div class="field"><textarea id="cNote" placeholder="Напр. друкує на Bambu, любить чорний PETG, просить дзвонити після 18:00">${esc(note)}</textarea></div>
        <button class="btn small dark" id="cNoteSave">Зберегти нотатку</button></div>
      <div class="card" style="padding:0"><h2 style="padding:14px 14px 0">Замовлення</h2>
        ${sorted.length ? sorted.map(orderRow).join('') : '<div class="empty">Замовлень не знайдено</div>'}</div>`;
    bindOrderRows(view);
    $('#cMsg').onclick = () => openMessageSheet(msgOrder);
    $('#cNew').onclick = () => push('Нове замовлення', () => renderNewOrder({ customer: { id: c.id, name, phone: c.phone, email: c.email, last } }));
    const cc = $('#cCoupon');
    if (cc) cc.onclick = () => push('Новий промокод', () => renderCouponForm({ email: c.email, name, order: msgOrder }));
    $('#cNoteSave').onclick = async () => {
      const v = $('#cNote').value.trim();
      try {
        if (c.id) await api(`/customers/${c.id}`, { method: 'PUT', body: { meta_data: [{ key: 'kolo_note', value: v }] } });
        else { const n = guestNotes(); n[phoneTail(c.phone)] = v; localStorage.setItem('kolo.cnotes', JSON.stringify(n)); }
        toast('Нотатку збережено');
      } catch (e) { toast(e.message, true); }
    };
  } catch (e) { showError(e); }
}

/* Пошук клієнтів */
function renderCustomers() {
  view.innerHTML = `<input class="search" id="cuSearch" type="search" placeholder="Імʼя, телефон або email">
    <div id="cuList"><div class="empty">Введіть щонайменше 3 символи</div></div>`;
  let t;
  $('#cuSearch').oninput = (e) => {
    clearTimeout(t);
    const q = e.target.value.trim();
    t = setTimeout(async () => {
      const box = $('#cuList');
      if (q.length < 3) { box.innerHTML = '<div class="empty">Введіть щонайменше 3 символи</div>'; return; }
      loading(box);
      try {
        const qq = /^\+?\d[\d\s()-]+$/.test(q) ? phoneTail(q) : q;
        const [custs, orders] = await Promise.all([
          api('/customers', { params: { search: q, per_page: 20, role: 'all' } }).then((r) => r.data).catch(() => []),
          api('/orders', { params: { search: qq, per_page: 50 } }).then((r) => r.data),
        ]);
        const people = new Map();
        custs.forEach((c) => people.set('id' + c.id, { id: c.id, name: [c.first_name, c.last_name].filter(Boolean).join(' ') || c.username, phone: c.billing?.phone, email: c.email, n: null }));
        orders.forEach((o) => {
          const key = o.customer_id ? 'id' + o.customer_id : 'p' + phoneTail(o.billing?.phone);
          const p = people.get(key) || { id: o.customer_id || 0, name: [o.billing?.first_name, o.billing?.last_name].filter(Boolean).join(' '), phone: o.billing?.phone, email: o.billing?.email, n: 0 };
          p.n = (p.n || 0) + 1;
          people.set(key, p);
        });
        const list = [...people.values()];
        box.innerHTML = list.length ? `<div class="list">${list.map((p, k) => `<div class="item tap" data-cu="${k}">
          <div class="grow"><div class="title small">${esc(p.name || 'Без імені')}</div><div class="muted small">${esc(p.phone || '')}${p.email ? ` · ${esc(p.email)}` : ''}</div></div>
          ${p.n ? `<span class="muted small">${p.n} зам.</span>` : ''}</div>`).join('')}</div>` : '<div class="empty">Нікого не знайдено</div>';
        $$('[data-cu]', box).forEach((r) => r.onclick = () => { const p = list[r.dataset.cu]; push('Клієнт', () => renderCustomer(p)); });
      } catch (err) { showError(err, box); }
    }, 450);
  };
}
