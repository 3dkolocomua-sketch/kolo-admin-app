/* Нова Пошта: API, пошук міст/відділень, створення ТТН, трекінг */
'use strict';

const NP = {
  async call(modelName, calledMethod, methodProperties = {}, key = Settings.load().np.key) {
    if (!key) throw new ApiError('Не вказано API-ключ Нової Пошти (Налаштування → Нова Пошта)');
    let res;
    try {
      res = await fetch('https://api.novaposhta.ua/v2.0/json/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey: key, modelName, calledMethod, methodProperties }),
      });
    } catch { throw new ApiError('Немає зʼєднання з Новою Поштою'); }
    const d = await res.json();
    if (!d.success) throw new ApiError('Нова Пошта: ' + ([...(d.errors || []), ...(d.warnings || [])].join('; ') || 'помилка'));
    return d.data || [];
  },
  cities(q) { return this.call('Address', 'getCities', { FindByString: q, Limit: '20', Page: '1' }); },
  warehouses(cityRef, q = '') { return this.call('AddressGeneral', 'getWarehouses', { CityRef: cityRef, FindByString: q, Limit: '50', Page: '1' }); },
  async sender(key) {
    const [cp] = await this.call('Counterparty', 'getCounterparties', { CounterpartyProperty: 'Sender', Page: '1' }, key);
    if (!cp) throw new ApiError('Не знайдено відправника в кабінеті НП');
    const [ct] = await this.call('Counterparty', 'getCounterpartyContactPersons', { Ref: cp.Ref, Page: '1' }, key);
    if (!ct) throw new ApiError('Не знайдено контактну особу відправника');
    return { senderRef: cp.Ref, senderName: cp.Description, contactRef: ct.Ref, senderPhone: ct.Phones };
  },
  async tracking(nums, phone) {
    return this.call('TrackingDocument', 'getStatusDocuments', {
      Documents: nums.map((n) => ({ DocumentNumber: n, Phone: normPhone(phone) || '' })),
    });
  },
  printUrl(num, kind) {
    const key = Settings.load().np.key;
    if (kind === 'ttn') return `https://my.novaposhta.ua/orders/printDocument/orders[]/${num}/type/pdf/apiKey/${key}`;
    return `https://my.novaposhta.ua/orders/printMarking100x100/orders[]/${num}/type/pdf/apiKey/${key}/zebra`;
  },
};

/* Знайти ТТН у метаданих замовлення */
function findTTNs(order) {
  const found = [];
  const seen = new Set();
  const add = (num, src) => { if (num && !seen.has(num)) { seen.add(num); found.push({ num, src }); } };
  (order.meta_data || []).forEach((m) => {
    const key = String(m.key || '');
    const val = typeof m.value === 'string' || typeof m.value === 'number' ? String(m.value) : JSON.stringify(m.value || '');
    if (/ttn|invoice|express|np_|nova|morkva|tracking|ттн/i.test(key)) {
      (val.match(/\b(20|59)\d{12}\b/g) || []).forEach((n) => add(n, key));
    }
  });
  return found;
}

/* Спробувати дістати Ref міста/відділення з мета-полів плагіна доставки */
function guessRefs(order) {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  let cityRef = '', whRef = '';
  const all = [...(order.meta_data || []), ...(order.shipping_lines || []).flatMap((s) => s.meta_data || [])];
  for (const m of all) {
    const v = String(m.value ?? '');
    if (!uuid.test(v)) continue;
    const k = String(m.key).toLowerCase();
    if (!cityRef && /city|settlement|місто/.test(k)) cityRef = v;
    else if (!whRef && /warehouse|branch|department|postomat|відділ/.test(k)) whRef = v;
  }
  return { cityRef, whRef };
}

/* Вибір міста й відділення (повторно використовується в налаштуваннях і в ТТН) */
function placePicker(root, prefix, initial = {}) {
  root.innerHTML = `
    <div class="field"><label>Місто</label>
      <input id="${prefix}City" placeholder="Почніть вводити назву" value="${esc(initial.cityName || '')}" autocomplete="off">
      <div class="picklist" id="${prefix}CityList"></div></div>
    <div class="field"><label>Відділення / поштомат</label>
      <input id="${prefix}Wh" placeholder="Номер або адреса" value="${esc(initial.whName || '')}" autocomplete="off" ${initial.cityRef ? '' : 'disabled'}>
      <div class="picklist" id="${prefix}WhList"></div></div>`;
  const st = { cityRef: initial.cityRef || '', cityName: initial.cityName || '', whRef: initial.whRef || '', whName: initial.whName || '', whCategory: initial.whCategory || '' };
  const cityIn = $(`#${prefix}City`, root), whIn = $(`#${prefix}Wh`, root);
  const cityList = $(`#${prefix}CityList`, root), whList = $(`#${prefix}WhList`, root);
  let t1, t2;

  const searchCities = async (q) => {
    if (q.length < 2) { cityList.innerHTML = ''; return; }
    try {
      const list = await NP.cities(q);
      cityList.innerHTML = list.map((c) => `<button type="button" data-ref="${esc(c.Ref)}" data-name="${esc(c.Description)}">${esc(c.Description)} <span class="muted small">${esc(c.AreaDescription || '')}</span></button>`).join('') || '<div class="muted small">Нічого не знайдено</div>';
      $$('button', cityList).forEach((b) => b.onclick = () => {
        st.cityRef = b.dataset.ref; st.cityName = b.dataset.name; st.whRef = ''; st.whName = '';
        cityIn.value = st.cityName; cityList.innerHTML = ''; whIn.disabled = false; whIn.value = ''; whIn.focus();
        searchWh('');
      });
    } catch (e) { cityList.innerHTML = `<div class="stock-out small">${esc(e.message)}</div>`; }
  };
  const searchWh = async (q) => {
    if (!st.cityRef) return;
    try {
      const list = await NP.warehouses(st.cityRef, q);
      whList.innerHTML = list.map((w) => `<button type="button" data-ref="${esc(w.Ref)}" data-name="${esc(w.Description)}" data-cat="${esc(w.CategoryOfWarehouse || '')}">${esc(w.Description)}</button>`).join('') || '<div class="muted small">Нічого не знайдено</div>';
      $$('button', whList).forEach((b) => b.onclick = () => {
        st.whRef = b.dataset.ref; st.whName = b.dataset.name; st.whCategory = b.dataset.cat;
        whIn.value = st.whName; whList.innerHTML = '';
      });
    } catch (e) { whList.innerHTML = `<div class="stock-out small">${esc(e.message)}</div>`; }
  };
  cityIn.oninput = () => { st.cityRef = ''; whIn.disabled = true; clearTimeout(t1); t1 = setTimeout(() => searchCities(cityIn.value.trim()), 350); };
  whIn.oninput = () => { st.whRef = ''; clearTimeout(t2); t2 = setTimeout(() => searchWh(whIn.value.trim()), 350); };
  whIn.onfocus = () => { if (!whList.innerHTML) searchWh(whIn.value.trim() && !st.whRef ? whIn.value.trim() : ''); };

  // автопошук за текстом із замовлення
  st.autofill = async (cityText, whText) => {
    if (!cityText || st.cityRef) return;
    try {
      const list = await NP.cities(cityText);
      const exact = list.find((c) => c.Description.toLowerCase() === cityText.toLowerCase()) || (list.length === 1 ? list[0] : null);
      if (!exact) { cityIn.value = cityText; searchCities(cityText); return; }
      st.cityRef = exact.Ref; st.cityName = exact.Description; cityIn.value = exact.Description; whIn.disabled = false;
      const num = (String(whText || '').match(/№\s*(\d+)|(?:відділення|поштомат|пункт)\D{0,5}(\d+)|^\s*(\d+)\b/i) || []).slice(1).find(Boolean);
      const whs = await NP.warehouses(exact.Ref, num || '');
      const w = num ? whs.find((x) => String(x.Number) === String(num)) : null;
      if (w) { st.whRef = w.Ref; st.whName = w.Description; st.whCategory = w.CategoryOfWarehouse; whIn.value = w.Description; }
      else { whIn.value = whText || ''; }
    } catch { /* залишаємо ручний вибір */ }
  };
  return st;
}

/* Екран створення ТТН для замовлення */
function openCreateTTN(order) {
  push(`ТТН для #${order.number}`, () => renderCreateTTN(order));
}

function renderCreateTTN(o) {
  const c = Settings.load();
  const np = c.np;
  if (!np.key || !np.senderRef || !np.whRef) {
    view.innerHTML = `<div class="card"><h2>Спочатку налаштуйте Нову Пошту</h2>
      <p class="muted">Потрібні API-ключ і відділення, з якого ви відправляєте.</p>
      <button class="btn" id="goNp">Відкрити налаштування НП</button></div>`;
    $('#goNp').onclick = () => push('Нова Пошта', renderNpSettings);
    return;
  }
  const s = o.shipping?.first_name ? o.shipping : o.billing;
  const qty = (o.line_items || []).reduce((a, i) => a + Number(i.quantity || 0), 0);
  const weight = Math.max(0.1, Math.round(qty * Number(np.weightPer) * 10) / 10);
  const phone = normPhone(o.shipping?.phone || o.billing?.phone);
  const unpaid = !o.date_paid;

  view.innerHTML = `
    <div class="card">
      <h2>Отримувач</h2>
      <div class="btns">
        <div class="field"><label>Прізвище</label><input id="tLast" value="${esc(s.last_name || '')}"></div>
        <div class="field"><label>Імʼя</label><input id="tFirst" value="${esc(s.first_name || '')}"></div>
      </div>
      <div class="field"><label>Телефон</label><input id="tPhone" inputmode="tel" value="${esc(phone)}" placeholder="380XXXXXXXXX"></div>
      <div id="tPlace"></div>
    </div>
    <div class="card">
      <h2>Посилка</h2>
      <div class="btns">
        <div class="field"><label>Вага, кг</label><input id="tWeight" type="number" inputmode="decimal" step="0.1" value="${weight}"></div>
        <div class="field"><label>Оголошена вартість, ₴</label><input id="tCost" type="number" inputmode="decimal" value="${Math.round(Number(o.total))}"></div>
      </div>
      <div class="field"><label>Габарити, см (Д × Ш × В)</label>
        <div class="dims"><input id="tL" type="number" value="${np.l}"><span>×</span><input id="tW" type="number" value="${np.w}"><span>×</span><input id="tH" type="number" value="${np.h}"></div></div>
      <div class="field"><label>Опис</label><input id="tDesc" value="${esc(np.desc)}"></div>
      <div class="field"><label>Доставку оплачує</label>
        <select id="tPayer"><option value="Recipient" ${np.payer === 'Recipient' ? 'selected' : ''}>Отримувач</option><option value="Sender" ${np.payer === 'Sender' ? 'selected' : ''}>Відправник (ви)</option></select></div>
      <label class="check"><input type="checkbox" id="tCod"> Накладений платіж на суму замовлення</label>
      ${unpaid ? '<div class="note cust small">Замовлення ще не оплачене — перевірте, чи потрібен накладений платіж.</div>' : ''}
    </div>
    <div class="card">
      <label class="check"><input type="checkbox" id="tNotify" ${np.notifyCustomer ? 'checked' : ''}> Надіслати покупцю номер ТТН на email</label>
      <button class="btn" id="tCreate">Створити ТТН</button>
      <div class="muted small mt">Відправник: ${esc(np.senderName)}, ${esc(np.cityName)}, ${esc(np.whName)}</div>
    </div>`;

  const place = placePicker($('#tPlace'), 'tp', {});
  const refs = guessRefs(o);
  if (refs.cityRef && refs.whRef) {
    Object.assign(place, refs, { cityName: s.city || '', whName: s.address_1 || '' });
    $('#tpCity').value = s.city || 'Місто з замовлення';
    $('#tpWh').value = s.address_1 || 'Відділення з замовлення';
    $('#tpWh').disabled = false;
  } else {
    place.autofill(s.city, s.address_1);
  }

  $('#tCreate').onclick = async () => {
    const btn = $('#tCreate');
    const first = $('#tFirst').value.trim(), last = $('#tLast').value.trim(), ph = normPhone($('#tPhone').value);
    if (!first || !last) return toast('Вкажіть імʼя та прізвище отримувача', true);
    if (ph.length !== 12) return toast('Телефон у форматі 380XXXXXXXXX', true);
    if (!place.cityRef || !place.whRef) return toast('Оберіть місто й відділення зі списку', true);
    btn.disabled = true; btn.textContent = 'Створюю…';
    try {
      const [rcp] = await NP.call('Counterparty', 'save', {
        FirstName: first, MiddleName: '', LastName: last, Phone: ph, Email: '',
        CounterpartyType: 'PrivatePerson', CounterpartyProperty: 'Recipient',
      });
      const contactRef = rcp?.ContactPerson?.data?.[0]?.Ref;
      if (!rcp?.Ref || !contactRef) throw new ApiError('НП не повернула дані отримувача');
      const w = Number($('#tWeight').value || 1);
      const L = Number($('#tL').value || 20), W = Number($('#tW').value || 20), H = Number($('#tH').value || 10);
      const d = new Date();
      const props = {
        PayerType: $('#tPayer').value, PaymentMethod: 'Cash',
        DateTime: `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`,
        CargoType: 'Parcel', Weight: String(w), SeatsAmount: '1',
        ServiceType: 'WarehouseWarehouse',
        Description: $('#tDesc').value.trim() || 'Товар', Cost: String(Math.max(1, Number($('#tCost').value || 1))),
        CitySender: np.cityRef, Sender: np.senderRef, SenderAddress: np.whRef, ContactSender: np.contactRef, SendersPhone: normPhone(np.senderPhone),
        CityRecipient: place.cityRef, Recipient: rcp.Ref, RecipientAddress: place.whRef, ContactRecipient: contactRef, RecipientsPhone: ph,
        OptionsSeat: [{ volumetricVolume: String((L * W * H) / 4000), volumetricLength: String(L), volumetricWidth: String(W), volumetricHeight: String(H), weight: String(w) }],
      };
      if ($('#tCod').checked) {
        props.BackwardDeliveryData = [{ PayerType: 'Recipient', CargoType: 'Money', RedeliveryString: String(Math.round(Number(o.total))) }];
      }
      const [doc] = await NP.call('InternetDocument', 'save', props);
      const num = doc?.IntDocNumber;
      if (!num) throw new ApiError('НП не повернула номер ТТН');

      const staff = Settings.load().staff;
      try {
        await api(`/orders/${o.id}`, { method: 'PUT', body: { meta_data: [
          { key: 'kolo_ttn', value: num }, { key: 'kolo_ttn_ref', value: doc.Ref },
          { key: 'kolo_ttn_by', value: staff || '' }, { key: 'kolo_ttn_at', value: new Date().toISOString() },
        ] } });
        await api(`/orders/${o.id}/notes`, { method: 'POST', body: { note: `Створено ТТН ${num}${staff ? ` — ${staff}` : ''} (Kolo Admin). Вартість доставки: ${doc.CostOnSite} грн.`, customer_note: false } });
        if ($('#tNotify').checked) {
          await api(`/orders/${o.id}/notes`, { method: 'POST', body: { note: `Ваше замовлення передано до Нової Пошти. Номер ТТН: ${num}. Відстежити: https://novaposhta.ua/tracking/?cargo_number=${num}`, customer_note: true } });
        }
      } catch (e) { toast('ТТН створено, але не збережено в замовленні: ' + e.message, true); }

      view.innerHTML = `<div class="card center">
        <div style="font-size:40px">✅</div>
        <h2>ТТН ${esc(num)}</h2>
        <div class="muted">Доставка ≈ ${money(doc.CostOnSite)} · прибуде ${esc(doc.EstimatedDeliveryDate || '')}</div>
        <div class="btns mt"><button class="btn ghost" id="pMark">🏷 Наклейка 100×100</button><button class="btn ghost" id="pTtn">📄 Бланк ЕН</button></div>
        <button class="btn ghost mt" id="cpTtn">Копіювати номер</button>
        <button class="btn mt" id="toOrder">До замовлення</button></div>`;
      $('#pMark').onclick = () => openExternal(NP.printUrl(num, 'mark'));
      $('#pTtn').onclick = () => openExternal(NP.printUrl(num, 'ttn'));
      $('#cpTtn').onclick = () => copyText(num);
      $('#toOrder').onclick = back;
    } catch (e) {
      toast(e.message, true);
      btn.disabled = false; btn.textContent = 'Створити ТТН';
    }
  };
}

/* Налаштування Нової Пошти */
function renderNpSettings() {
  const np = Settings.load().np;
  view.innerHTML = `
    <div class="card">
      <h2>API-ключ</h2>
      <div class="field"><input id="nKey" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Ключ з кабінету НП → Налаштування → Безпека" value="${esc(np.key)}"></div>
      <button class="btn dark" id="nCheck">Перевірити ключ</button>
      <div class="small mt" id="nSender">${np.senderRef ? `Відправник: <b>${esc(np.senderName)}</b>, ${esc(np.senderPhone)}` : ''}</div>
    </div>
    <div class="card"><h2>Звідки відправляєте</h2><div id="nPlace"></div></div>
    <div class="card">
      <h2>Типова посилка</h2>
      <div class="btns">
        <div class="field"><label>Вага 1 шт, кг</label><input id="nWeight" type="number" step="0.1" value="${np.weightPer}"></div>
        <div class="field"><label>Доставку оплачує</label><select id="nPayer"><option value="Recipient" ${np.payer === 'Recipient' ? 'selected' : ''}>Отримувач</option><option value="Sender" ${np.payer === 'Sender' ? 'selected' : ''}>Відправник</option></select></div>
      </div>
      <div class="field"><label>Габарити коробки, см</label><div class="dims"><input id="nL" type="number" value="${np.l}"><span>×</span><input id="nW" type="number" value="${np.w}"><span>×</span><input id="nH" type="number" value="${np.h}"></div></div>
      <div class="field"><label>Опис вантажу</label><input id="nDesc" value="${esc(np.desc)}"></div>
      <label class="check"><input type="checkbox" id="nNotify" ${np.notifyCustomer ? 'checked' : ''}> Типово надсилати покупцю номер ТТН</label>
      <button class="btn" id="nSave">Зберегти</button>
    </div>`;
  const place = placePicker($('#nPlace'), 'np', np);
  let sender = np.senderRef ? { senderRef: np.senderRef, senderName: np.senderName, contactRef: np.contactRef, senderPhone: np.senderPhone } : null;

  $('#nCheck').onclick = async () => {
    const key = $('#nKey').value.trim();
    if (!key) return;
    const btn = $('#nCheck'); btn.disabled = true;
    try {
      sender = await NP.sender(key);
      Settings.patch({ np: { key, ...sender } });
      $('#nSender').innerHTML = `<span class="stock-ok">✓ Відправник: <b>${esc(sender.senderName)}</b>, ${esc(sender.senderPhone)}</span>`;
    } catch (e) { $('#nSender').innerHTML = `<span class="stock-out">${esc(e.message)}</span>`; }
    btn.disabled = false;
  };
  $('#nSave').onclick = () => {
    const key = $('#nKey').value.trim();
    if (!key || !sender) return toast('Перевірте API-ключ', true);
    if (!place.cityRef || !place.whRef) return toast('Оберіть місто й відділення відправлення', true);
    Settings.patch({ np: {
      key, ...sender, cityRef: place.cityRef, cityName: place.cityName, whRef: place.whRef, whName: place.whName,
      weightPer: Number($('#nWeight').value || 1.3), payer: $('#nPayer').value,
      l: Number($('#nL').value || 22), w: Number($('#nW').value || 22), h: Number($('#nH').value || 8),
      desc: $('#nDesc').value.trim(), notifyCustomer: $('#nNotify').checked,
    } });
    toast('Налаштування НП збережено');
    syncRunnerConfig(false);
    back();
  };
}
