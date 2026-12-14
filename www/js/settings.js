/* Налаштування */
'use strict';

TABS.settings = function () {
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
      <div class="muted small">Перевірка у фоні приблизно раз на 15 хв (обмеження Android). Поки застосунок відкритий — щохвилини. Якщо на Xiaomi/Samsung сповіщення не приходять, вимкніть для Kolo Admin оптимізацію батареї.</div>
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

  $('#sStaff').onchange = (e) => { Settings.patch({ staff: e.target.value.trim() }); toast('Збережено'); };
  $('#goNp').onclick = () => push('Нова Пошта', renderNpSettings);
  bindUpdateSettings();

  const notifyChanged = async () => {
    const notify = $('#sNotify').checked, notifyPaid = $('#sNotifyPaid').checked;
    Settings.patch({ notify, notifyPaid });
    if (notify && !(await ensureNotifyPermission())) toast('Дозвольте сповіщення в налаштуваннях Android', true);
    await syncRunnerConfig(false);
  };
  $('#sNotify').onchange = notifyChanged;
  $('#sNotifyPaid').onchange = notifyChanged;
  $('#sTestN').onclick = async () => {
    if (!isNative) return toast('Працює лише в застосунку на телефоні');
    await ensureNotifyPermission();
    await syncRunnerConfig(false);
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
