/* Налаштування */
'use strict';

function renderSettings() {
  const c = Settings.load();
  const first = !Settings.ok();
  view.innerHTML = `
    ${first ? `<div class="hero"><div class="logo"><svg viewBox="0 0 24 24" width="36" height="36"><circle cx="12" cy="12" r="8.5" fill="none" stroke="#e8572a" stroke-width="2"/><circle cx="12" cy="12" r="3" fill="none" stroke="#fff" stroke-width="2"/></svg></div>
      <h2>Kolo Admin</h2><div class="muted">Підключіть магазин, щоб почати</div></div>` : ''}
    <div class="card">
      <h2>Підключення до магазину</h2>
      <div class="field"><label>Адреса сайту</label><input id="sUrl" type="url" value="${esc(c.url)}"></div>
      <div class="field"><label>Consumer key</label><input id="sCk" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="ck_…" value="${esc(c.ck)}"></div>
      <div class="field"><label>Consumer secret</label><input id="sCs" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="cs_…" value="${esc(c.cs)}"></div>
      <label class="check"><input type="checkbox" id="sQ" ${c.qauth ? 'checked' : ''}> Ключі в адресі запиту <span class="muted small">(якщо сервер не пропускає авторизацію)</span></label>
      <button class="btn" id="sSave">Зберегти і перевірити</button>
      <div id="sResult" class="small mt"></div>
    </div>
    ${first ? `<div class="card"><h2>Як отримати ключі</h2><ol class="steps">
        <li>Адмінка → <b>WooCommerce → Налаштування → Додатково → REST API</b></li>
        <li><b>Додати ключ</b>, опис «Kolo Admin», права <b>Читання/Запис</b></li>
        <li>Скопіюйте Consumer key і secret сюди</li></ol></div>` : `
    <div class="card">
      <h2>Співробітник</h2>
      <div class="field"><label>Ваше імʼя (видно в «Виконано», ТТН і журналі складу)</label><input id="sStaff" placeholder="Напр. Артур" value="${esc(c.staff)}"></div>
    </div>
    <div class="list">
      <div class="item tap" id="goNp"><div class="grow"><div class="title">📦 Нова Пошта</div>
        <div class="muted small">${c.np.key && c.np.whRef ? `${esc(c.np.senderName)} · ${esc(c.np.whName)}` : 'Не налаштовано — потрібно для створення ТТН'}</div></div><span class="muted">›</span></div>
    </div>
    <div class="card">
      <h2>Сповіщення</h2>
      <label class="check"><input type="checkbox" id="sNotify" ${c.notify ? 'checked' : ''}> Нові замовлення</label>
      <label class="check"><input type="checkbox" id="sNotifyPaid" ${c.notifyPaid ? 'checked' : ''}> Оплата замовлень</label>
      ${pushStatusHtml()}
      <div class="muted small mt">Перевірка у фоні приблизно раз на 15 хв (обмеження Android). Поки застосунок відкритий — щохвилини. Якщо на Xiaomi/Samsung сповіщення не приходять, вимкніть для Kolo Admin оптимізацію батареї.</div>
      <button class="btn small ghost mt" id="sTestN">Перевірити зараз</button>
    </div>
    <div class="card">
      <h2>Безпека</h2>
      <label class="check"><input type="checkbox" id="sLock" ${c.lock ? 'checked' : ''}> Вхід за відбитком / PIN телефона</label>
    </div>
    <div class="card">
      <h2>Вигляд і склад</h2>
      <div class="seg" id="sTheme"><button data-t="auto">Як у системі</button><button data-t="light">Світла</button><button data-t="dark">Темна</button></div>
      <div class="row between"><span>Поріг «закінчується», шт</span>
        <div class="stepper"><button data-ls="-1">−</button><input id="sLow" type="number" value="${c.lowStock}"><button data-ls="1">+</button></div></div>
    </div>
    ${updateSettingsCard()}
    ${errSettingsCard()}
    ${can('settings') ? `<div class="card"><h2>PIN власника</h2>
      <div class="muted small">Потрібен, щоб вийти з режиму «Менеджер» / «Комірник» і відкрити налаштування. Залиште порожнім, якщо не потрібно.</div>
      <div class="field mt"><input id="sPin" type="password" inputmode="numeric" maxlength="8" placeholder="Напр. 4 цифри" value="${esc(c.ownerPin)}"></div></div>` : ''}
    <button class="btn ghost" id="sLogout">Відʼєднати магазин</button>`}
    <div class="center muted small mt">Kolo Admin v${APP_VERSION}</div>`;

  $('#sSave').onclick = async () => {
    let url = $('#sUrl').value.trim();
    if (url && !/^https?:\/\//i.test(url)) url = 'https://' + url;
    const p = { url: url.replace(/\/+$/, ''), ck: $('#sCk').value.trim(), cs: $('#sCs').value.trim(), qauth: $('#sQ').checked };
    if (!p.url || !p.ck || !p.cs) { $('#sResult').innerHTML = '<span class="stock-out">Заповніть усі поля</span>'; return; }
    Settings.patch(p);
    const btn = $('#sSave'); btn.disabled = true; btn.textContent = 'Перевіряю…';
    try {
      const { total } = await api('/orders', { params: { per_page: 1 } });
      statusList = null; invalidateInventory();
      $('#sResult').innerHTML = `<span class="stock-ok">✓ Підключено. Замовлень у магазині: ${total}</span>`;
      toast('Магазин підключено');
      if (Settings.load().notify) await ensureNotifyPermission();
      await syncRunnerConfig(true);
      if (first) setTimeout(() => showTab('dashboard'), 700);
    } catch (e) { $('#sResult').innerHTML = `<span class="stock-out">${esc(e.message)}</span>`; }
    btn.disabled = false; btn.textContent = 'Зберегти і перевірити';
  };
  if (first) return;

  const pinEl = $('#sPin'); if (pinEl) pinEl.onchange = (e) => { Settings.patch({ ownerPin: e.target.value.trim() }); toast('PIN збережено'); };
  $('#sStaff').onchange = (e) => { Settings.patch({ staff: e.target.value.trim() }); toast('Збережено'); };
  $('#goNp').onclick = () => push('Нова Пошта', renderNpSettings);
  bindUpdateSettings();
  bindErrSettings();

  const notifyChanged = async () => {
    const notify = $('#sNotify').checked, notifyPaid = $('#sNotifyPaid').checked;
    Settings.patch({ notify, notifyPaid });
    if (notify && !(await ensureNotifyPermission())) toast('Дозвольте сповіщення в налаштуваннях Android', true);
    await syncRunnerConfig(false);
    initPush({ force: true });
  };
  $('#sNotify').onchange = notifyChanged;
  $('#sNotifyPaid').onchange = notifyChanged;
  $('#sTestN').onclick = async () => {
    if (!isNative) return toast('Працює лише в застосунку на телефоні');
    await ensureNotifyPermission();
    await syncRunnerConfig(false);
    const st = await initPush({ force: true });
    if (st === 'ok' && Settings.load().pushToken) {
      try { await api('/kolo-push/test', { method: 'POST', body: { token: Settings.load().pushToken } }); toast('Тестове push-сповіщення надіслано'); return; }
      catch (e) { toast('Push: ' + e.message, true); }
    }
    const n = await checkOrdersNow();
    toast(n ? `Нових подій: ${n}` : 'Перевірено — нових замовлень немає');
  };

  $('#sLock').onchange = async (e) => {
    if (e.target.checked) {
      if (!isNative || !P.BiometricAuth) { e.target.checked = false; return toast('Доступно лише на телефоні', true); }
      try {
        const r = await P.BiometricAuth.checkBiometry();
        if (!r.isAvailable && !r.deviceIsSecure) { e.target.checked = false; return toast('На телефоні не налаштовано відбиток або PIN', true); }
        await P.BiometricAuth.authenticate({ reason: 'Увімкнути вхід за відбитком', androidTitle: 'Kolo Admin', allowDeviceCredential: true, cancelTitle: 'Скасувати' });
      } catch { e.target.checked = false; return toast('Не підтверджено', true); }
    }
    Settings.patch({ lock: e.target.checked });
    toast(e.target.checked ? 'Вхід за відбитком увімкнено' : 'Вимкнено');
  };

  $$('#sTheme button').forEach((b) => {
    b.classList.toggle('on', b.dataset.t === c.theme);
    b.onclick = () => { Settings.patch({ theme: b.dataset.t }); applyTheme(); $$('#sTheme button').forEach((x) => x.classList.toggle('on', x === b)); };
  });
  const setLow = (v) => { const n = Math.max(0, Math.floor(Number(v) || 0)); $('#sLow').value = n; Settings.patch({ lowStock: n }); };
  $$('[data-ls]').forEach((b) => b.onclick = () => setLow(Number($('#sLow').value) + Number(b.dataset.ls)));
  $('#sLow').onchange = (e) => setLow(e.target.value);

  $('#sLogout').onclick = async () => {
    if (!confirm('Видалити ключі магазину з цього телефона?')) return;
    const keep = Settings.load();
    Settings.save({ theme: keep.theme, staff: keep.staff, np: keep.np, url: keep.url, updToken: keep.updToken });
    await syncRunnerConfig(true);
    showTab('settings');
  };
};

/* Вкладка «Ще»: меню розділів */
TABS.settings = function () {
  if (!Settings.ok()) return renderSettings();
  const c = Settings.load();
  const r = role();
  const counting = !!Count.load();
  const items = [
    ['newOrder', '➕', 'Нове замовлення', 'Instagram, Telegram, телефон', true],
    ['customers', '👥', 'Клієнти', 'Історія, нотатки, постійні покупці', can('customers')],
    ['reviews', '⭐', 'Відгуки', '<span id="rvBadge">модерація відгуків</span>', true],
    ['coupons', '🎁', 'Промокоди', 'Створити знижку клієнту', can('coupons')],
    ['report', '📊', 'Звіт за місяць (PDF)', 'Виручка, топ товарів, склад', can('money')],
    ['templates', '💬', 'Шаблони повідомлень', 'Відправлено, оплата, подяка…', true],
    ['deliveries', '🚚', 'Доставки НП', 'Автостатуси, відмови, не забрали', true],
    ['registry', '🗂', 'Реєстр відправлень НП', 'Один документ на всі ТТН', true],
    ['labels', '🏷', 'QR-наклейки', 'PDF для друку на котушки', true],
    ['stocktake', '📋', 'Інвентаризація', counting ? '<span class="stock-low">триває — продовжити</span>' : 'Перерахунок складу сканером', true],
    ['settings', '⚙️', 'Налаштування', 'Магазин, Нова Пошта, сповіщення, оновлення', true],
  ];
  view.innerHTML = `
    <div class="card row between"><div><div class="muted small">Режим</div><div class="title">${esc(r.name)}${c.staff ? ` · ${esc(c.staff)}` : ''}</div></div>
      <button class="btn small ghost" id="roleBtn">Змінити</button></div>
    <div class="list">${items.filter((i) => i[4]).map(([id, ic, t, sub]) => `<div class="item tap" data-go="${id}">
      <div class="menu-ic">${ic}</div><div class="grow"><div class="title">${t}</div><div class="muted small">${sub}</div></div><span class="muted">›</span></div>`).join('')}</div>
    <div class="center muted small mt">Kolo Admin v${APP_VERSION}</div>`;
  const go = {
    newOrder: () => push('Нове замовлення', () => renderNewOrder({})),
    customers: () => push('Клієнти', renderCustomers),
    reviews: () => push('Відгуки', renderReviews),
    coupons: () => push('Промокоди', renderCoupons),
    templates: () => push('Шаблони повідомлень', renderTemplates),
    report: () => push('Звіт за місяць', renderReport),
    deliveries: () => { if (!Settings.load().np.key) return push('Нова Пошта', renderNpSettings); push('Доставки НП', renderDeliveries); },
    registry: () => { if (!Settings.load().np.key) return push('Нова Пошта', renderNpSettings); push('Реєстр НП', renderRegistry); },
    labels: () => push('QR-наклейки', renderLabels),
    stocktake: () => push('Інвентаризація', renderStocktake),
    settings: async () => { if (!can('settings') && !(await askOwnerPin('PIN власника для налаштувань'))) return; push('Налаштування', renderSettings); },
  };
  $$('[data-go]').forEach((el) => el.onclick = () => go[el.dataset.go]());
  pendingReviewsCount().then((n) => { const b = $('#rvBadge'); if (b && n) b.innerHTML = `<span class="stock-low">${n} на модерації</span>`; });
  $('#roleBtn').onclick = () => {
    showSheet(`<h2>Режим роботи</h2><div class="muted small">Обмежує, що бачить співробітник на цьому телефоні</div>
      <div class="tpl-list mt">${Object.entries(ROLES).map(([k, v]) => `<button data-role="${k}" class="${k === c.role ? 'on' : ''}"><b>${v.name}</b><br><span class="muted small">${
        k === 'owner' ? 'усе, включно з прибутком і налаштуваннями' : k === 'manager' ? 'замовлення, клієнти, ціни, промокоди — без собівартості й налаштувань' : 'склад, збірка замовлень, ТТН — без грошей і цін'}</span></button>`).join('')}</div>`);
    $$('[data-role]').forEach((b) => b.onclick = async () => {
      const to = b.dataset.role;
      if (to === c.role) return hideSheet();
      if (c.role !== 'owner' && !(await askOwnerPin('PIN власника, щоб змінити режим'))) return;
      if (to !== 'owner' && !Settings.load().ownerPin) toast('Порада: задайте PIN власника в Налаштуваннях, інакше режим можна змінити без PIN');
      Settings.patch({ role: to });
      applyRole(); hideSheet(); syncRunnerConfig(false);
      showTab('settings');
    });
  };
};
