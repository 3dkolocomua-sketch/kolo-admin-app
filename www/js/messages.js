/* Шаблони повідомлень, відправка у Viber / Telegram / SMS, нагадування про оплату */
'use strict';

const DEFAULT_TEMPLATES = [
  { id: 'sent', name: '📦 Відправлено', text: 'Вітаю, {імʼя}! Ваше замовлення #{номер} відправлено Новою Поштою.\nТТН: {ттн}\nВідстежити: {трекінг}\nДякуємо, що обрали 3Dkolo!' },
  { id: 'pay', name: '💳 Нагадування про оплату', text: 'Вітаю, {імʼя}! Нагадуємо про оплату замовлення #{номер} на суму {сума}.\n{реквізити}\nПісля оплати одразу відправимо замовлення 🙌' },
  { id: 'ready', name: '🏤 Чекає у відділенні', text: 'Вітаю, {імʼя}! Ваше замовлення #{номер} вже чекає у відділенні Нової Пошти (ТТН {ттн}). Будь ласка, заберіть його найближчим часом 🙏' },
  { id: 'thanks', name: '⭐ Подяка і відгук', text: '{імʼя}, дякуємо за покупку! Будемо дуже вдячні за відгук про філамент на сайті: {сайт}' },
  { id: 'coupon', name: '🎁 Промокод', text: '{імʼя}, даруємо вам промокод {промокод} на наступне замовлення на {сайт} 🎁' },
];

const Templates = {
  load() {
    try { const t = JSON.parse(localStorage.getItem('kolo.tpl') || 'null'); if (Array.isArray(t) && t.length) return t; } catch { /* */ }
    return DEFAULT_TEMPLATES.map((t) => ({ ...t }));
  },
  save(list) { localStorage.setItem('kolo.tpl', JSON.stringify(list)); },
};

function fillTemplate(text, o = {}, extra = {}) {
  const c = Settings.load();
  const ttn = (o.meta_data ? findTTNs(o)[0]?.num : '') || extra.ttn || '';
  const first = o.billing?.first_name || o.shipping?.first_name || extra.name || '';
  const map = {
    'імʼя': first, "ім'я": first, 'номер': o.number || '', 'сума': o.total ? money(o.total, o.currency) : '',
    'ттн': ttn, 'трекінг': ttn ? `https://novaposhta.ua/tracking/?cargo_number=${ttn}` : '',
    'реквізити': c.payDetails || '', 'сайт': c.url.replace(/^https?:\/\//, ''), 'промокод': extra.coupon || '',
  };
  return text.replace(/\{([^}]+)\}/g, (m, k) => (k in map ? map[k] : m)).replace(/\n{3,}/g, '\n\n').trim();
}

/** Нижня панель: вибір шаблону і каналу */
function openMessageSheet(o, presetId = null, extra = {}) {
  const phone = normPhone(o.billing?.phone || o.shipping?.phone || extra.phone);
  const list = Templates.load();
  const draw = (tpl) => {
    if (!tpl) {
      showSheet(`<h2>Написати клієнту</h2>
        <div class="muted small">${esc([o.billing?.first_name, o.billing?.last_name].filter(Boolean).join(' ') || extra.name || '')} · ${phone ? '+' + phone : 'немає телефона'}</div>
        <div class="tpl-list mt">${list.map((t, k) => `<button data-t="${k}">${esc(t.name)}</button>`).join('')}
          <button data-t="-1">✏️ Без шаблону</button></div>`);
      $$('[data-t]').forEach((b) => b.onclick = () => draw(b.dataset.t === '-1' ? { id: 'free', name: 'Повідомлення', text: '' } : list[b.dataset.t]));
      return;
    }
    if (tpl.id === 'pay' && !Settings.load().payDetails) toast('Додайте реквізити: Ще → Шаблони повідомлень', true);
    showSheet(`<h2>${esc(tpl.name)}</h2>
      <div class="field mt"><textarea id="msgText" rows="7">${esc(fillTemplate(tpl.text, o, extra))}</textarea></div>
      <div class="send-grid">
        <button class="pill viber" data-ch="viber">Viber</button>
        <button class="pill tg" data-ch="tg">Telegram</button>
        <button class="pill" data-ch="sms">SMS</button>
        <button class="pill" data-ch="copy">Копіювати</button>
      </div>
      <div class="muted small mt">Viber і Telegram не дозволяють вставити текст автоматично: текст скопіюється, у чаті натисніть «Вставити».</div>
      <button class="btn ghost mt" id="msgBack">← Інший шаблон</button>`);
    $('#msgBack').onclick = () => draw(null);
    $$('[data-ch]').forEach((b) => b.onclick = async () => {
      const text = $('#msgText').value;
      const ch = b.dataset.ch;
      if (ch !== 'copy' && phone.length < 11) return toast('У замовленні немає телефона', true);
      if (ch === 'sms') openExternal(`sms:+${phone}?body=${encodeURIComponent(text)}`);
      else {
        await copyText(text);
        if (ch === 'viber') openExternal(`viber://chat?number=%2B${phone}`);
        if (ch === 'tg') openExternal(`https://t.me/+${phone}`);
      }
      if (tpl.id === 'pay' && o.id) {
        const staff = Settings.load().staff;
        api(`/orders/${o.id}`, { method: 'PUT', body: { meta_data: [{ key: 'kolo_reminded_at', value: new Date().toISOString() }] } }).catch(() => {});
        api(`/orders/${o.id}/notes`, { method: 'POST', body: { note: `Надіслано нагадування про оплату (${ch})${staff ? ` — ${staff}` : ''}`, customer_note: false } }).catch(() => {});
      }
      hideSheet();
    });
  };
  draw(presetId ? list.find((t) => t.id === presetId) : null);
}

/* Редактор шаблонів */
function renderTemplates() {
  const list = Templates.load();
  const c = Settings.load();
  view.innerHTML = `
    <div class="card"><h2>Реквізити для оплати</h2>
      <div class="field"><textarea id="tplPay" rows="4" placeholder="Отримувач: ФОП …&#10;IBAN: UA…&#10;ЄДРПОУ: …&#10;Призначення: оплата замовлення">${esc(c.payDetails)}</textarea></div>
      <div class="muted small">Підставляються замість {реквізити}</div></div>
    ${list.map((t, k) => `<div class="card">
      <div class="field"><label>Назва</label><input data-n="${k}" value="${esc(t.name)}"></div>
      <div class="field"><label>Текст</label><textarea data-x="${k}" rows="5">${esc(t.text)}</textarea></div>
      <button class="btn small ghost" data-del="${k}">Видалити</button></div>`).join('')}
    <div class="card small muted">Змінні: {імʼя} {номер} {сума} {ттн} {трекінг} {реквізити} {сайт} {промокод}</div>
    <div class="btns"><button class="btn ghost" id="tplAdd">+ Шаблон</button><button class="btn" id="tplSave">Зберегти</button></div>
    <button class="btn ghost mt" id="tplReset">Відновити стандартні</button>`;
  const collect = () => list.map((t, k) => ({ ...t, name: $(`[data-n="${k}"]`).value, text: $(`[data-x="${k}"]`).value }));
  $('#tplSave').onclick = () => { Templates.save(collect()); Settings.patch({ payDetails: $('#tplPay').value.trim() }); toast('Збережено'); };
  $('#tplAdd').onclick = () => { const l = collect(); l.push({ id: 'c' + Date.now(), name: 'Новий шаблон', text: 'Вітаю, {імʼя}! ' }); Templates.save(l); Settings.patch({ payDetails: $('#tplPay').value.trim() }); renderTemplates(); };
  $$('[data-del]').forEach((b) => b.onclick = () => { const l = collect(); l.splice(Number(b.dataset.del), 1); Templates.save(l); renderTemplates(); });
  $('#tplReset').onclick = () => { if (confirm('Повернути стандартні шаблони?')) { localStorage.removeItem('kolo.tpl'); renderTemplates(); } };
}

/* Неоплачені замовлення старші за добу */
async function fetchUnpaid() {
  const before = new Date(Date.now() - 24 * 3600 * 1000).toISOString().slice(0, 19);
  const { data } = await api('/orders', { params: { status: 'pending,on-hold', before, per_page: 50 } });
  return data;
}
async function renderUnpaid() {
  loading();
  try {
    const list = await fetchUnpaid();
    if (!list.length) { view.innerHTML = '<div class="empty">Усі замовлення старші за добу оплачені 👍</div>'; return; }
    view.innerHTML = `<div class="list">${list.map((o) => {
      const rem = metaVal(o, 'kolo_reminded_at');
      const hours = Math.round((Date.now() - new Date(o.date_created_gmt + 'Z')) / 3600000);
      return `<div class="item">
        <div class="grow tap" data-order="${o.id}">
          <div class="row between"><span class="title">#${esc(o.number)}</span><span class="price money">${money(o.total)}</span></div>
          <div class="muted small">${esc([o.billing?.first_name, o.billing?.last_name].filter(Boolean).join(' '))} · ${hours >= 48 ? Math.floor(hours / 24) + ' дн.' : hours + ' год'} тому${rem ? ` · нагадано ${fmtDate(rem)}` : ''}</div>
        </div>
        <button class="btn small" data-remind="${o.id}">Нагадати</button></div>`;
    }).join('')}</div>`;
    bindOrderRows(view);
    $$('[data-remind]').forEach((b) => b.onclick = () => openMessageSheet(list.find((o) => o.id === Number(b.dataset.remind)), 'pay'));
  } catch (e) { showError(e); }
}
