/* Самооновлення: перевіряємо GitHub Releases і ставимо новий APK */
'use strict';

const UPDATE_REPO = '3dkolocomua-sketch/kolo-admin-app';
const TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new';

const buildOf = (tag) => Number((String(tag).match(/(\d+)$/) || [])[1] || 0);

async function currentBuild() {
  try { return Number((await P.App.getInfo()).build || 0); }
  catch { return buildOf(APP_VERSION); }
}

async function fetchLatestRelease() {
  const token = Settings.load().updToken;
  if (!token) throw new ApiError('Не вказано токен GitHub для оновлень');
  let res;
  try {
    res = await fetch(`https://api.github.com/repos/${UPDATE_REPO}/releases/latest`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
    });
  } catch { throw new ApiError('Немає зʼєднання з GitHub'); }
  if (res.status === 401) throw new ApiError('Токен GitHub недійсний або прострочений');
  if (res.status === 404) throw new ApiError('Немає доступу до релізів (перевірте права токена: Contents → Read)');
  if (!res.ok) throw new ApiError(`GitHub: помилка ${res.status}`);
  const r = await res.json();
  const asset = (r.assets || []).find((a) => a.name.endsWith('.apk'));
  return { tag: r.tag_name, build: buildOf(r.tag_name), version: String(r.tag_name).replace(/^v/, ''), notes: r.body || '', asset, date: r.published_at };
}

/** Повертає реліз, якщо він новіший за встановлену версію */
async function checkForUpdate() {
  const rel = await fetchLatestRelease();
  Settings.patch({ updCheckedAt: Date.now() });
  const cur = await currentBuild();
  return rel.build > cur && rel.asset ? rel : null;
}

function showSheet(html) {
  const s = $('#sheet');
  $('#sheetBody').innerHTML = html;
  s.hidden = false;
  return s;
}
const hideSheet = () => { $('#sheet').hidden = true; };

function offerUpdate(rel) {
  const size = rel.asset?.size ? ` · ${(rel.asset.size / 1048576).toFixed(0)} МБ` : '';
  showSheet(`
    <h2>Доступне оновлення ${esc(rel.version)}</h2>
    <div class="muted small">${rel.date ? fmtDate(rel.date) : ''}${size}</div>
    ${rel.notes ? `<div class="notes">${esc(rel.notes)}</div>` : ''}
    <div class="progress" id="updProg" hidden><span></span></div>
    <div class="small muted" id="updMsg"></div>
    <button class="btn mt" id="updGo">Оновити зараз</button>
    <button class="btn ghost mt" id="updLater">Пізніше</button>`);
  $('#updLater').onclick = () => { Settings.patch({ updSkip: rel.build }); hideSheet(); };
  $('#updGo').onclick = () => installUpdate(rel);
}

async function installUpdate(rel) {
  const U = P.ApkUpdater;
  if (!isNative || !U) return toast('Оновлення працює лише в застосунку на телефоні', true);
  const btn = $('#updGo');
  try {
    const { allowed } = await U.canInstall();
    if (!allowed) {
      $('#updMsg').innerHTML = 'Android попросить дозволити Kolo Admin встановлювати застосунки. Увімкніть перемикач, поверніться сюди й натисніть «Оновити зараз» ще раз.';
      await U.openInstallSettings();
      return;
    }
    btn.disabled = true; btn.textContent = 'Завантаження…';
    const prog = $('#updProg'); prog.hidden = false;
    const h = await U.addListener('progress', (e) => {
      $('span', prog).style.width = `${e.percent}%`;
      btn.textContent = `Завантаження… ${e.percent}%`;
    });
    await U.downloadAndInstall({
      url: rel.asset.url,
      headers: { Authorization: `Bearer ${Settings.load().updToken}`, Accept: 'application/octet-stream' },
    });
    h.remove();
    btn.textContent = 'Підтвердіть встановлення';
    $('#updMsg').textContent = 'Натисніть «Оновити» у вікні Android. Ваші налаштування збережуться.';
    btn.disabled = false;
  } catch (e) {
    toast(e.message || String(e), true);
    btn.disabled = false; btn.textContent = 'Спробувати ще';
  }
}

/** Тиха перевірка при запуску — не частіше ніж раз на 3 години */
async function autoCheckUpdate() {
  const c = Settings.load();
  if (!isNative || !c.updToken || Date.now() - (c.updCheckedAt || 0) < 3 * 3600 * 1000) return;
  try {
    const rel = await checkForUpdate();
    if (rel && rel.build !== Settings.load().updSkip) offerUpdate(rel);
  } catch (e) { console.warn('update check', e); }
}

/** Блок у налаштуваннях */
function updateSettingsCard() {
  const c = Settings.load();
  return `<div class="card">
    <h2>Оновлення застосунку</h2>
    <div class="field"><label>Токен GitHub (лише читання)</label>
      <input id="uTok" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="github_pat_…" value="${esc(c.updToken || '')}"></div>
    <button class="btn dark" id="uCheck">Перевірити оновлення</button>
    <div class="small mt" id="uRes">${c.updCheckedAt ? `<span class="muted">Остання перевірка: ${fmtDate(new Date(c.updCheckedAt).toISOString())}</span>` : ''}</div>
    <details class="mt small"><summary>Як отримати токен (1 раз)</summary>
      <ol class="steps mt">
        <li>Відкрийте <a href="${TOKEN_URL}">github.com → Fine-grained token</a></li>
        <li>Token name: <b>Kolo Admin</b>, Expiration — максимальний строк</li>
        <li>Repository access: <b>Only select repositories</b> → <b>kolo-admin-app</b></li>
        <li>Permissions → Repository permissions → <b>Contents: Read-only</b></li>
        <li><b>Generate token</b>, скопіюйте і вставте сюди</li>
      </ol></details>
  </div>`;
}
function bindUpdateSettings() {
  $('#uTok').onchange = (e) => Settings.patch({ updToken: e.target.value.trim() });
  $('#uCheck').onclick = async () => {
    Settings.patch({ updToken: $('#uTok').value.trim(), updSkip: 0 });
    const btn = $('#uCheck'); btn.disabled = true; btn.textContent = 'Перевіряю…';
    try {
      const rel = await checkForUpdate();
      if (rel) { $('#uRes').innerHTML = `<span class="stock-ok">Є нова версія ${esc(rel.version)}</span>`; offerUpdate(rel); }
      else $('#uRes').innerHTML = `<span class="stock-ok">✓ У вас остання версія (${esc(APP_VERSION)})</span>`;
    } catch (e) { $('#uRes').innerHTML = `<span class="stock-out">${esc(e.message)}</span>`; }
    btn.disabled = false; btn.textContent = 'Перевірити оновлення';
  };
}
