/* Замовлення: список, картка, статуси, ТТН, збірка зі сканером */
'use strict';

const ordersState = { status: 'any', search: '', page: 1, items: [], pages: 1 };

function orderRow(o) {
  const name = [o.billing?.first_name, o.billing?.last_name].filter(Boolean).join(' ') || o.billing?.email || 'Гість';
  const qty = (o.line_items || []).reduce((a, i) => a + Number(i.quantity || 0), 0);
  const ttn = findTTNs(o).length ? ' · 📦' : '';
  return `<div class="item tap" data-order="${o.id}">
    <div class="grow">
      <div class="row between"><span class="title">#${esc(o.number)}${ttn}</span>${badge(o.status)}</div>
      <div class="row between small" style="margin-top:4px">
        <span class="muted ellipsis">${esc(name)} · ${qty} шт · ${fmtDate(o.date_created)}</span>
        <span class="price money">${money(o.total, o.currency)}</span>
      </div>
    </div></div>`;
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
    <div id="oList"></div>
    <button class="fab" id="oNew" aria-label="Нове замовлення">+</button>`;
  $$('#oChips .chip').forEach((c) => {
    c.classList.toggle('on', c.dataset.s === ordersState.status);
    c.onclick = () => { ordersState.status = c.dataset.s; $$('#oChips .chip').forEach((x) => x.classList.toggle('on', x === c)); loadOrders(true); };
  });
  $('#oChips .chip.on')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  let t;
  $('#oSearch').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { ordersState.search = e.target.value.trim(); loadOrders(true); }, 450); };
  $('#oNew').onclick = () => push('Нове замовлення', () => renderNewOrder({}));
  loadOrders(true);
};

async function loadOrders(reset) {
  const box = $('#oList');
  if (!box) return;
  if (reset) { ordersState.page = 1; ordersState.items = []; loading(box); }
  try {
    const { data, pages } = await api('/orders', { params: { status: ordersState.status, search: ordersState.search, page: ordersState.page, per_page: 20 } });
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

function openOrder(id) { push('Замовлення', () => renderOrder(id)); }

function messengerLinks(phone) {
  const d = normPhone(phone);
  if (d.length < 11) return '';
  return `<div class="link-row">
    <a class="pill" href="tel:+${d}">📞 Подзвонити</a>
    <a class="pill viber" href="viber://chat?number=%2B${d}">Viber</a>
    <a class="pill tg" href="https://t.me/+${d}">Telegram</a>
  </div>`;
}

async function setOrderStatus(o, status) {
  const staff = Settings.load().staff;
  const meta = [];
  if (status === 'completed') {
    meta.push({ key: 'kolo_done_by', value: staff || '' }, { key: 'kolo_done_at', value: new Date().toISOString() });
  }
  await api(`/orders/${o.id}`, { method: 'PUT', body: { status, ...(meta.length ? { meta_data: meta } : {}) } });
  const who = staff ? ` — ${staff}` : '';
  await api(`/orders/${o.id}/notes`, { method: 'POST', body: { note: `Статус: «${statusName(status)}»${who} (Kolo Admin)`, customer_note: false } }).catch(() => {});
  statusList = null;
}

async function renderOrder(id) {
  loading();
  try {
    const [{ data: o }, notesRes] = await Promise.all([
      api(`/orders/${id}`),
      api(`/orders/${id}/notes`).catch(() => ({ data: [] })),
    ]);
    await loadStatuses();
    setTitle(`Замовлення #${o.number}`);
    const b = o.billing || {};
    const name = [b.first_name, b.last_name].filter(Boolean).join(' ');
    const shipName = [o.shipping?.first_name, o.shipping?.last_name].filter(Boolean).join(' ');
    const phone = b.phone || o.shipping?.phone || '';
    const ship = o.shipping_lines?.[0];
    const s = o.shipping?.address_1 || o.shipping?.city ? o.shipping : b;
    const addr = [s?.city, s?.address_1, s?.address_2].filter(Boolean).join(', ');
    const ttns = findTTNs(o);
    const notes = notesRes.data || [];
    const doneBy = metaVal(o, 'kolo_done_by'), doneAt = metaVal(o, 'kolo_done_at');
    const npReady = !!Settings.load().np.key;

    const shipText = [
      `Замовлення #${o.number}`, `Отримувач: ${shipName || name}`, phone && `Телефон: ${phone}`,
      ship?.method_title && `Доставка: ${ship.method_title}`, addr && `Адреса: ${addr}`,
      ...ttns.map((t) => `ТТН: ${t.num}`), '',
      ...(o.line_items || []).map((i) => `• ${i.name}${i.sku ? ` (${i.sku})` : ''} × ${i.quantity}`), '',
      `Сума: ${money(o.total, o.currency)} · ${o.payment_method_title || ''}${o.date_paid ? ' (оплачено)' : ''}`,
    ].filter((x) => x !== false && x !== undefined && x !== null).join('\n');

    view.innerHTML = `
      <div class="card">
        <div class="row between"><div><div style="font-size:21px;font-weight:700" class="money">${money(o.total, o.currency)}</div>
          <div class="muted small">${fmtDate(o.date_created)}</div></div>${badge(o.status)}</div>
        ${doneBy || doneAt ? `<div class="done-by mt">✓ Виконано${doneBy ? ` — <b>${esc(doneBy)}</b>` : ''}${doneAt ? `, ${fmtDate(doneAt)}` : ''}</div>` : ''}
        <div class="field mt" style="margin-bottom:0"><label>Змінити статус</label>
          <select id="stSel">${(statusList || []).map((st) => `<option value="${esc(st.slug)}" ${st.slug === o.status ? 'selected' : ''}>${esc(st.name)}</option>`).join('')}</select></div>
        ${o.status !== 'completed' ? '<button class="btn mt" id="doneBtn">✓ Позначити «Виконано»</button>' : ''}
      </div>

      <div class="card">
        <h2>Покупець</h2>
        <div class="title">${esc(name || 'Гість')}</div>
        ${phone ? `<div class="muted small">${esc(phone)}</div>${messengerLinks(phone)}` : ''}
        <div class="link-row"><button class="pill" id="msgBtn">💬 Шаблон повідомлення</button>${can('customers') ? '<button class="pill" id="custBtn">👤 Картка клієнта</button>' : ''}</div>
        ${metaVal(o, 'kolo_reminded_at') ? `<div class="muted small mt">Нагадування про оплату: ${fmtDate(metaVal(o, 'kolo_reminded_at'))}</div>` : ''}
        ${metaVal(o, 'kolo_source') ? `<div class="muted small mt">Джерело: ${esc(metaVal(o, 'kolo_source'))}${metaVal(o, 'kolo_created_by') ? ` · створив ${esc(metaVal(o, 'kolo_created_by'))}` : ''}</div>` : ''}
        ${b.email ? `<div class="mt small"><a href="mailto:${esc(b.email)}">✉️ ${esc(b.email)}</a></div>` : ''}
        ${o.customer_note ? `<div class="note cust mt">💬 ${esc(o.customer_note)}</div>` : ''}
      </div>

      <div class="card">
        <h2>Доставка</h2>
        <dl class="kv">
          ${ship?.method_title ? `<dt>Спосіб</dt><dd>${esc(ship.method_title)}</dd>` : ''}
          ${shipName && shipName !== name ? `<dt>Отримувач</dt><dd>${esc(shipName)}</dd>` : ''}
          ${addr ? `<dt>Адреса</dt><dd>${esc(addr)}</dd>` : ''}
          ${ship && Number(ship.total) ? `<dt>Вартість</dt><dd>${money(ship.total, o.currency)}</dd>` : ''}
        </dl>
        <div id="ttnBox">${ttns.map((t) => `
          <div class="note mt"><div class="row between"><b>ТТН ${esc(t.num)}</b><button class="btn small ghost" data-copy="${esc(t.num)}">Копіювати</button></div>
            <div class="small mt" data-track="${esc(t.num)}">${npReady ? '<span class="muted">Статус завантажується…</span>' : ''}</div>
            <div class="link-row">
              <a class="pill" href="https://novaposhta.ua/tracking/?cargo_number=${esc(t.num)}">Відстежити</a>
              ${npReady ? `<button class="pill" data-print="${esc(t.num)}" data-kind="mark">🏷 Наклейка</button><button class="pill" data-print="${esc(t.num)}" data-kind="ttn">📄 ЕН</button>` : ''}
            </div></div>`).join('')}</div>
        ${!ttns.length ? `<button class="btn dark mt" id="mkTtn">📦 Створити ТТН</button>` : ''}
        <div class="btns mt"><button class="btn ghost" id="copyShip">📋 Дані для відправки</button><button class="btn ghost" id="assemble">🔍 Зібрати</button></div>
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
        ${(o.line_items || []).map((i) => `
          <div class="item">
            <div class="thumb" style="${i.image?.src ? `background-image:url('${esc(i.image.src)}')` : ''}"></div>
            <div class="grow"><div class="title small">${lineDot(i)}${esc(i.name)}</div>
              <div class="muted small">${i.sku ? `${esc(i.sku)} · ` : ''}${i.quantity} шт<span class="money"> × ${money(i.price, o.currency)}</span></div></div>
            <div class="price money">${money(i.total, o.currency)}</div>
          </div>`).join('')}
        <div style="padding:10px 14px 14px" class="money"><dl class="kv">
          ${Number(o.discount_total) ? `<dt>Знижка</dt><dd>−${money(o.discount_total, o.currency)}</dd>` : ''}
          ${Number(o.shipping_total) ? `<dt>Доставка</dt><dd>${money(o.shipping_total, o.currency)}</dd>` : ''}
          <dt><b>Разом</b></dt><dd><b>${money(o.total, o.currency)}</b></dd></dl></div>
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
    $$('[data-print]').forEach((btn) => btn.onclick = () => openExternal(NP.printUrl(btn.dataset.print, btn.dataset.kind)));
    $('#copyShip').onclick = () => copyText(shipText);
    $('#msgBtn').onclick = () => openMessageSheet(o, ttns.length ? 'sent' : (o.date_paid ? null : 'pay'));
    const cb = $('#custBtn'); if (cb) cb.onclick = () => openCustomerFromOrder(o);
    $('#assemble').onclick = () => push(`Збірка #${o.number}`, () => renderAssembly(o));
    const mk = $('#mkTtn'); if (mk) mk.onclick = () => openCreateTTN(o);

    if (ttns.length && npReady) {
      NP.tracking(ttns.map((t) => t.num), phone).then((list) => {
        list.forEach((d) => {
          const el = $(`[data-track="${d.Number}"]`);
          if (el) el.innerHTML = `<b>${esc(d.Status)}</b>${d.ScheduledDeliveryDate ? ` · очікується ${esc(d.ScheduledDeliveryDate)}` : ''}${d.WarehouseRecipient ? `<div class="muted">${esc(d.WarehouseRecipient)}</div>` : ''}`;
        });
      }).catch((e) => $$('[data-track]').forEach((el) => { el.innerHTML = `<span class="muted">${esc(e.message)}</span>`; }));
    }

    const changeStatus = async (status) => {
      if (status === o.status) return;
      if (!confirm(`Змінити статус на «${statusName(status)}»?`)) { $('#stSel').value = o.status; return; }
      try { await setOrderStatus(o, status); toast('Статус оновлено'); renderOrder(id); }
      catch (e) { toast(e.message, true); $('#stSel').value = o.status; }
    };
    $('#stSel').onchange = (e) => changeStatus(e.target.value);
    const done = $('#doneBtn'); if (done) done.onclick = () => changeStatus('completed');

    $('#noteBtn').onclick = async () => {
      const note = $('#noteText').value.trim();
      if (!note) return;
      const btn = $('#noteBtn'); btn.disabled = true;
      const staff = Settings.load().staff;
      try {
        await api(`/orders/${id}/notes`, { method: 'POST', body: { note: $('#noteCust').checked || !staff ? note : `${note} — ${staff}`, customer_note: $('#noteCust').checked } });
        toast('Нотатку додано'); renderOrder(id);
      } catch (e) { toast(e.message, true); btn.disabled = false; }
    };
  } catch (e) { showError(e); }
}

/* Збірка замовлення: відмічаємо позиції сканером або вручну */
function renderAssembly(o) {
  const lines = (o.line_items || []).map((i) => ({ id: i.id, name: i.name, color: lineColor(i), sku: i.sku || '', need: Number(i.quantity), got: 0, img: i.image?.src }));
  const draw = () => {
    const doneAll = lines.every((l) => l.got >= l.need);
    view.innerHTML = `
      <button class="btn dark" id="scanBtn">📷 Сканувати товар</button>
      <div class="list mt">${lines.map((l, k) => `
        <div class="item ${l.got >= l.need ? 'ok-line' : ''}">
          <div class="thumb" style="${l.img ? `background-image:url('${esc(l.img)}')` : ''}"></div>
          <div class="grow"><div class="title small">${dot(l.color)}${esc(l.name)}</div><div class="muted small">${esc(l.sku)}</div></div>
          <div class="stepper"><button data-k="${k}" data-d="-1">−</button><b class="cnt ${l.got >= l.need ? 'stock-ok' : ''}">${l.got}/${l.need}</b><button data-k="${k}" data-d="1">+</button></div>
        </div>`).join('')}</div>
      <div class="card center ${doneAll ? '' : 'muted'}">${doneAll ? '✅ Усе зібрано' : `Залишилось: ${lines.reduce((a, l) => a + Math.max(0, l.need - l.got), 0)} шт`}</div>
      ${doneAll && !findTTNs(o).length ? '<button class="btn" id="toTtn">📦 Створити ТТН</button>' : ''}`;
    $$('[data-k]').forEach((b) => b.onclick = () => {
      const l = lines[b.dataset.k]; l.got = Math.max(0, l.got + Number(b.dataset.d)); draw();
    });
    $('#scanBtn').onclick = async () => {
      const code = await scanCode();
      if (!code) return;
      const c = code.toLowerCase();
      let l = lines.find((x) => x.sku && x.sku.toLowerCase() === c && x.got < x.need) || lines.find((x) => x.sku && x.sku.toLowerCase() === c);
      if (!l) {
        const it = await findByCode(code).catch(() => null);
        if (it) l = lines.find((x) => x.sku && x.sku === it.sku);
      }
      if (!l) { toast(`Код ${code} не з цього замовлення!`, true); navigator.vibrate?.([80, 60, 80]); return; }
      if (l.got >= l.need) { toast(`Зайве: ${l.name} вже зібрано`, true); return; }
      l.got++; navigator.vibrate?.(40); toast(`✓ ${l.name}`); draw();
    };
    const tt = $('#toTtn'); if (tt) tt.onclick = () => { stack.pop(); openCreateTTN(o); };
  };
  draw();
}
