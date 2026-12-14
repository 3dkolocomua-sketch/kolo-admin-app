/* Автостатуси за Новою Поштою + реєстр відправлень */
'use strict';

const NP_RECEIVED = [9, 10, 11, 106];
const NP_REFUSED = [102, 103, 108, 105];
const NP_AT_BRANCH = [7, 8];

function npAlerts() { try { return JSON.parse(localStorage.getItem('kolo.npAlerts') || '{}'); } catch { return {}; } }
function saveNpAlerts(a) { localStorage.setItem('kolo.npAlerts', JSON.stringify(a)); }
const daysSince = (s) => {
  if (!s) return 0;
  const d = new Date(String(s).replace(' ', 'T'));
  return isNaN(d) ? 0 : Math.floor((Date.now() - d) / 86400000);
};

/** Перевіряє всі замовлення з ТТН у роботі. Повертає {completed, refused, waiting} */
async function syncDeliveries({ apply = true } = {}) {
  const c = Settings.load();
  if (!c.np.key) throw new ApiError('Не налаштовано Нову Пошту');
  const orders = (await apiAll('/orders', { status: 'processing,on-hold' }, 3))
    .map((o) => ({ o, ttn: findTTNs(o)[0]?.num })).filter((x) => x.ttn);
  const res = { completed: [], refused: [], waiting: [], checked: orders.length };
  if (!orders.length) { Settings.patch({ npSyncAt: Date.now() }); return res; }
  const statuses = [];
  for (let i = 0; i < orders.length; i += 90) {
    const chunk = orders.slice(i, i + 90);
    statuses.push(...await NP.call('TrackingDocument', 'getStatusDocuments', {
      Documents: chunk.map((x) => ({ DocumentNumber: x.ttn, Phone: normPhone(x.o.billing?.phone) })),
    }));
  }
  for (const s of statuses) {
    const x = orders.find((y) => y.ttn === s.Number);
    if (!x) continue;
    const code = Number(s.StatusCode);
    const info = { o: x.o, ttn: x.ttn, status: s.Status, days: daysSince(s.ActualDeliveryDate || s.DateFirstDayStorage), storage: s.DatePayedKeeping, wh: s.WarehouseRecipient };
    if (NP_RECEIVED.includes(code)) {
      if (apply && c.npAutoComplete) {
        try {
          await api(`/orders/${x.o.id}`, { method: 'PUT', body: { status: 'completed', meta_data: [{ key: 'kolo_done_by', value: 'Автоматично (НП)' }, { key: 'kolo_done_at', value: new Date().toISOString() }] } });
          await api(`/orders/${x.o.id}/notes`, { method: 'POST', body: { note: `Нова Пошта: «${s.Status}». Статус змінено на «Виконано» автоматично (Kolo Admin)`, customer_note: false } }).catch(() => {});
          res.completed.push(info);
        } catch { /* наступного разу */ }
      }
    } else if (NP_REFUSED.includes(code)) res.refused.push(info);
    else if (NP_AT_BRANCH.includes(code) && info.days >= 3) res.waiting.push(info);
  }
  Settings.patch({ npSyncAt: Date.now() });
  localStorage.setItem('kolo.npProblems', JSON.stringify({ at: Date.now(), refused: res.refused.map(slim), waiting: res.waiting.map(slim) }));
  if (res.completed.length) statusList = null;
  return res;
}
const slim = (i) => ({ id: i.o.id, number: i.o.number, name: [i.o.billing?.first_name, i.o.billing?.last_name].filter(Boolean).join(' '), phone: i.o.billing?.phone, ttn: i.ttn, status: i.status, days: i.days, storage: i.storage });
function npProblems() { try { return JSON.parse(localStorage.getItem('kolo.npProblems') || 'null'); } catch { return null; } }

async function autoSyncDeliveries() {
  const c = Settings.load();
  if (!c.np.key || !c.npAuto) return;
  if (Date.now() - (c.npSyncAt || 0) < 30 * 60 * 1000) return;
  try {
    const r = await syncDeliveries();
    if (r.completed.length) toast(`Нова Пошта: ${r.completed.length} замовл. отримано → «Виконано»`);
  } catch (e) { console.warn('np sync', e); }
}

function problemsCard() {
  const p = npProblems();
  if (!p || (!p.refused.length && !p.waiting.length)) return '';
  const row = (x, kind) => `<div class="item tap" data-order="${x.id}"><div class="grow">
    <div class="row between"><span class="title small">#${esc(x.number)} · ${esc(x.name)}</span><span class="badge ${kind === 'refused' ? 'st-cancelled' : 'st-on-hold'}">${kind === 'refused' ? 'Відмова' : `${x.days} дн. у відділенні`}</span></div>
    <div class="muted small">${esc(x.status)}${x.storage ? ` · платне зберігання з ${esc(x.storage)}` : ''}</div></div></div>`;
  return `<div class="card" style="padding:0"><h2 style="padding:14px 14px 0">⚠️ Доставка потребує уваги</h2>
    ${p.refused.map((x) => row(x, 'refused')).join('')}${p.waiting.map((x) => row(x, 'waiting')).join('')}</div>`;
}

async function renderDeliveries() {
  view.innerHTML = `<div class="card">
      <label class="check"><input type="checkbox" id="dlAuto" ${Settings.load().npAuto ? 'checked' : ''}> Перевіряти доставки автоматично</label>
      <label class="check"><input type="checkbox" id="dlComplete" ${Settings.load().npAutoComplete ? 'checked' : ''}> Отримано → статус «Виконано»</label>
      <button class="btn" id="dlRun">Перевірити зараз</button></div>
    <div id="dlRes">${problemsCard() || ''}</div>`;
  $('#dlAuto').onchange = (e) => { Settings.patch({ npAuto: e.target.checked }); syncRunnerConfig(false); };
  $('#dlComplete').onchange = (e) => { Settings.patch({ npAutoComplete: e.target.checked }); syncRunnerConfig(false); };
  bindOrderRows($('#dlRes'));
  $('#dlRun').onclick = async () => {
    const btn = $('#dlRun'); btn.disabled = true; btn.textContent = 'Перевіряю…';
    try {
      const r = await syncDeliveries();
      $('#dlRes').innerHTML = `<div class="card small">Перевірено ТТН: <b>${r.checked}</b> · отримано і закрито: <b>${r.completed.length}</b> · відмов: <b>${r.refused.length}</b> · довго у відділенні: <b>${r.waiting.length}</b></div>` + problemsCard();
      bindOrderRows($('#dlRes'));
    } catch (e) { toast(e.message, true); }
    btn.disabled = false; btn.textContent = 'Перевірити зараз';
  };
}

/* Реєстр відправлень (ScanSheet) */
const npDate = (d) => `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
async function renderRegistry() {
  loading();
  try {
    const from = new Date(); from.setDate(from.getDate() - 3);
    const docs = await NP.call('InternetDocument', 'getDocumentList', { DateTimeFrom: npDate(from), DateTimeTo: npDate(new Date()), GetFullList: '1' });
    const fresh = docs.filter((d) => Number(d.StateId) === 1 || /створив/i.test(d.StateName || ''));
    const sel = new Set(fresh.filter((d) => !d.ScanSheetNumber).map((d) => d.Ref));
    const draw = () => {
      view.innerHTML = `<div class="card small muted">ТТН за останні 3 дні, які ще не передані в НП. Оберіть і сформуйте реєстр — курʼєру або у відділенні передаєте один документ.</div>
        ${fresh.length ? `<div class="list">${fresh.map((d) => `<label class="item">
          <input type="checkbox" data-ref="${esc(d.Ref)}" ${sel.has(d.Ref) ? 'checked' : ''} style="width:20px;height:20px">
          <div class="grow"><div class="title small">${esc(d.IntDocNumber)}${d.ScanSheetNumber ? ` <span class="muted">· реєстр ${esc(d.ScanSheetNumber)}</span>` : ''}</div>
          <div class="muted small">${esc(d.RecipientContactPerson || d.RecipientDescription || '')} · ${esc(d.CityRecipientDescription || '')} · ${esc(d.Weight || '')} кг</div></div></label>`).join('')}</div>
          <button class="btn" id="rgMake" ${sel.size ? '' : 'disabled'}>Сформувати реєстр (${sel.size})</button>` : '<div class="empty">Нових ТТН немає</div>'}
        <div class="card mt"><h2>Курʼєр на забір</h2>
          <div class="muted small">Виклик курʼєра в API Нової Пошти недоступний — його замовляють у бізнес-кабінеті або за телефоном.</div>
          <div class="link-row"><a class="pill" href="https://my.novaposhta.ua/">Кабінет НП</a><a class="pill" href="tel:0800500609">📞 0 800 500 609</a></div></div>`;
      $$('[data-ref]').forEach((cb) => cb.onchange = () => { cb.checked ? sel.add(cb.dataset.ref) : sel.delete(cb.dataset.ref); $('#rgMake').disabled = !sel.size; $('#rgMake').textContent = `Сформувати реєстр (${sel.size})`; });
      const mk = $('#rgMake');
      if (mk) mk.onclick = async () => {
        mk.disabled = true; mk.textContent = 'Формую…';
        try {
          const [r] = await NP.call('ScanSheet', 'insertDocuments', { DocumentRefs: [...sel], Date: npDate(new Date()) });
          const ref = r?.Ref || r?.Data?.Ref, num = r?.Number || r?.Data?.Number;
          if (!ref) throw new ApiError('НП не повернула номер реєстру');
          const url = `https://my.novaposhta.ua/scanSheet/printScanSheet/refs[]/${ref}/type/pdf/apiKey/${Settings.load().np.key}`;
          view.innerHTML = `<div class="card center"><div style="font-size:40px">🗂</div><h2>Реєстр ${esc(num || '')}</h2>
            <div class="muted">${sel.size} ТТН</div><button class="btn mt" id="rgPrint">📄 Друкувати реєстр</button><button class="btn ghost mt" id="rgDone">Готово</button></div>`;
          $('#rgPrint').onclick = () => openExternal(url);
          $('#rgDone').onclick = back;
        } catch (e) { toast(e.message, true); mk.disabled = false; mk.textContent = `Сформувати реєстр (${sel.size})`; }
      };
    };
    draw();
  } catch (e) { showError(e); }
}
