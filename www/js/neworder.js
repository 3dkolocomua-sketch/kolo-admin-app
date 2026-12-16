/* Нове замовлення з телефона (Instagram, Telegram, дзвінок…) */
'use strict';

const ORDER_SOURCES = ['Instagram', 'Telegram', 'Viber', 'Телефон', 'Особисто', 'Інше'];
const PAYMENTS = [
  { id: 'bacs', title: 'Оплата на IBAN', paid: false },
  { id: 'monobank', title: 'monobank', paid: false },
  { id: 'cod', title: 'Накладений платіж', paid: false },
  { id: 'paid', title: 'Вже оплачено', paid: true },
];

async function renderNewOrder(pre = {}) {
  loading();
  let inv;
  try { inv = await loadInventory(); } catch (e) { return showError(e); }
  const npOk = !!Settings.load().np.key;
  const cu = pre.customer || {};
  const lastShip = cu.last?.shipping?.city ? cu.last.shipping : cu.last?.billing || {};
  const st = {
    items: [], src: 'Instagram', pay: 'bacs',
  };
  const [fn, ...ln] = String(cu.name || '').split(' ');

  view.innerHTML = `
    <div class="card"><h2>Клієнт</h2>
      <div class="field"><label>Телефон</label><input id="noPhone" inputmode="tel" placeholder="0XX XXX XX XX" value="${esc(cu.phone || '')}"></div>
      <div id="noFound" class="small"></div>
      <div class="btns">
        <div class="field"><label>Імʼя</label><input id="noFirst" value="${esc(fn || '')}"></div>
        <div class="field"><label>Прізвище</label><input id="noLast" value="${esc(ln.join(' '))}"></div>
      </div>
      <div class="field"><label>Email (необовʼязково)</label><input id="noEmail" type="email" value="${esc(cu.email || '')}"></div>
      <div class="field"><label>Звідки замовлення</label><div class="chips wrap" id="noSrc">${ORDER_SOURCES.map((s) => `<button class="chip" data-s="${s}">${s}</button>`).join('')}</div></div>
    </div>
    <div class="card" style="padding:0"><div class="row between" style="padding:14px 14px 4px"><h2 style="margin:0">Товари</h2><span class="muted small money" id="noSum"></span></div>
      <div id="noItems"></div>
      <div class="btns" style="padding:10px 14px 14px"><button class="btn ghost" id="noAdd">+ Додати товар</button><button class="btn ghost" id="noScan">📷 Сканувати</button></div></div>
    <div class="card"><h2>Доставка Новою Поштою</h2>
      <div id="noPlace"></div>
      <div class="field money"><label>Вартість доставки для клієнта, ₴</label><input id="noShipCost" type="number" value="0"></div></div>
    <div class="card"><h2>Оплата</h2>
      <div class="chips wrap" id="noPay">${PAYMENTS.map((p) => `<button class="chip" data-p="${p.id}">${esc(p.title)}</button>`).join('')}</div>
      <div class="field mt"><label>Промокод (необовʼязково)</label><input id="noCoupon" style="text-transform:uppercase"></div>
      <div class="field"><label>Коментар</label><textarea id="noNote" placeholder="Побажання клієнта"></textarea></div>
      <button class="btn" id="noCreate">Створити замовлення</button></div>`;

  // доставка
  let place = null;
  if (npOk) {
    place = placePicker($('#noPlace'), 'nop', {});
    if (lastShip.city) place.autofill(lastShip.city, lastShip.address_1);
  } else {
    $('#noPlace').innerHTML = `<div class="field"><label>Місто</label><input id="noCity" value="${esc(lastShip.city || '')}"></div>
      <div class="field"><label>Відділення</label><input id="noWh" value="${esc(lastShip.address_1 || '')}"></div>`;
  }

  const drawItems = () => {
    const sum = st.items.reduce((a, i) => a + Number(i.price || 0) * i.qty, 0);
    $('#noSum').textContent = st.items.length ? money(sum) : '';
    $('#noItems').innerHTML = st.items.length ? st.items.map((i, k) => {
      const lack = i.manage_stock && Number(i.stock_quantity) < i.qty;
      return `<div class="item"><div class="grow"><div class="title small">${itemDot(i)}${esc(itemTitle(i))}</div>
        <div class="small"><span class="money muted">${money(i.price)} · </span>${lack ? `<span class="stock-out">на складі ${Number(i.stock_quantity)}</span>` : `<span class="muted">${i.manage_stock ? `на складі ${Number(i.stock_quantity)}` : ''}</span>`}</div></div>
        <div class="stepper"><button data-k="${k}" data-d="-1">−</button><b class="cnt">${i.qty}</b><button data-k="${k}" data-d="1">+</button></div></div>`;
    }).join('') : '<div class="empty small" style="padding:16px">Товари не додано</div>';
    $$('#noItems [data-k]').forEach((b) => b.onclick = () => {
      const i = st.items[b.dataset.k];
      i.qty += Number(b.dataset.d);
      if (i.qty <= 0) st.items.splice(Number(b.dataset.k), 1);
      drawItems();
    });
  };
  const addItem = (it) => {
    const ex = st.items.find((x) => x.key === it.key);
    if (ex) ex.qty++; else st.items.push({ ...it, qty: 1 });
    drawItems();
  };
  drawItems();

  const pick = () => {
    showSheet(`<h2>Додати товар</h2><input class="search mt" id="pkSearch" type="search" placeholder="Назва, колір або SKU"><div class="list" id="pkList" style="max-height:55vh;overflow:auto"></div>`);
    const draw = (q = '') => {
      const s = q.toLowerCase();
      const list = inv.items.filter((i) => !s || itemTitle(i).toLowerCase().includes(s) || i.sku.toLowerCase().includes(s)).slice(0, 80);
      $('#pkList').innerHTML = list.map((i) => `<div class="item tap" data-key="${esc(i.key)}"><div class="grow"><div class="small title">${itemDot(i)}${esc(itemTitle(i))}</div>
        <div class="small"><span class="muted money">${money(i.price)} · </span>${stockLabel(i)}</div></div></div>`).join('') || '<div class="empty">Нічого</div>';
      $$('[data-key]', $('#pkList')).forEach((r) => r.onclick = () => { addItem(inv.items.find((i) => i.key === r.dataset.key)); toast('Додано'); });
    };
    $('#pkSearch').oninput = (e) => draw(e.target.value.trim());
    draw();
  };
  $('#noAdd').onclick = pick;
  $('#noScan').onclick = async () => {
    const code = await scanCode(); if (!code) return;
    const it = await findByCode(code).catch(() => null);
    if (!it) return toast(`Товар з кодом ${code} не знайдено`, true);
    addItem(it); toast(`✓ ${itemTitle(it)}`);
  };

  const chipSel = (sel, attr, key) => $$(`${sel} .chip`).forEach((c) => {
    c.classList.toggle('on', c.dataset[attr] === st[key]);
    c.onclick = () => { st[key] = c.dataset[attr]; chipSel(sel, attr, key); };
  });
  chipSel('#noSrc', 's', 'src');
  chipSel('#noPay', 'p', 'pay');

  // пошук клієнта за телефоном
  $('#noPhone').onchange = async (e) => {
    const tail = phoneTail(e.target.value);
    if (tail.length !== 9) return;
    try {
      const { data } = await api('/orders', { params: { search: tail, per_page: 5 } });
      const o = data.find((x) => phoneTail(x.billing?.phone) === tail);
      if (!o) { $('#noFound').innerHTML = '<span class="muted">Новий клієнт</span>'; return; }
      const b = o.billing || {};
      if (!$('#noFirst').value) $('#noFirst').value = b.first_name || '';
      if (!$('#noLast').value) $('#noLast').value = b.last_name || '';
      if (!$('#noEmail').value) $('#noEmail').value = b.email || '';
      cu.id = o.customer_id || cu.id;
      const sh = o.shipping?.city ? o.shipping : b;
      if (place && !place.cityRef && sh.city) place.autofill(sh.city, sh.address_1);
      else if (!place && !$('#noCity').value) { $('#noCity').value = sh.city || ''; $('#noWh').value = sh.address_1 || ''; }
      $('#noFound').innerHTML = `<span class="stock-ok">✓ Знайдено клієнта: дані підставлено з замовлення #${esc(o.number)}</span>`;
    } catch { /* ignore */ }
  };

  $('#noCreate').onclick = async () => {
    const first = $('#noFirst').value.trim(), last = $('#noLast').value.trim();
    const phone = normPhone($('#noPhone').value);
    if (!first || phone.length !== 12) return toast('Вкажіть імʼя і телефон', true);
    if (!st.items.length) return toast('Додайте товари', true);
    const city = place ? place.cityName : $('#noCity').value.trim();
    const wh = place ? place.whName : $('#noWh').value.trim();
    if (!city || !wh) return toast('Вкажіть місто і відділення', true);
    const pay = PAYMENTS.find((p) => p.id === st.pay);
    const staff = Settings.load().staff;
    const btn = $('#noCreate'); btn.disabled = true; btn.textContent = 'Створюю…';
    try {
      const coupon = $('#noCoupon').value.trim();
      const meta = [{ key: 'kolo_source', value: st.src }, { key: 'kolo_created_by', value: staff || '' }];
      if (place?.cityRef) meta.push({ key: 'kolo_np_city_ref', value: place.cityRef }, { key: 'kolo_np_warehouse_ref', value: place.whRef });
      const { data: o } = await api('/orders', { method: 'POST', body: {
        status: pay.paid ? 'processing' : 'pending', set_paid: pay.paid,
        payment_method: pay.id === 'paid' ? 'other' : pay.id, payment_method_title: pay.title,
        customer_id: cu.id || 0,
        billing: { first_name: first, last_name: last, phone: '+' + phone, email: $('#noEmail').value.trim(), city },
        shipping: { first_name: first, last_name: last, phone: '+' + phone, city, address_1: wh, country: 'UA' },
        line_items: st.items.map((i) => ({ product_id: i.productId, ...(i.variationId ? { variation_id: i.variationId } : {}), quantity: i.qty })),
        shipping_lines: [{ method_id: 'flat_rate', method_title: 'Нова Пошта (відділення)', total: String(Number($('#noShipCost').value || 0)) }],
        ...(coupon ? { coupon_lines: [{ code: coupon }] } : {}),
        customer_note: $('#noNote').value.trim(),
        meta_data: meta,
      } });
      await api(`/orders/${o.id}/notes`, { method: 'POST', body: { note: `Замовлення з ${st.src} створено в Kolo Admin${staff ? ` — ${staff}` : ''}`, customer_note: false } }).catch(() => {});
      invalidateInventory();
      toast(`Замовлення #${o.number} створено`);
      stack.pop();
      openOrder(o.id);
    } catch (e) {
      toast(e.message, true);
      btn.disabled = false; btn.textContent = 'Створити замовлення';
    }
  };
}
