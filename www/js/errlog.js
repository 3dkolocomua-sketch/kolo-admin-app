/* Журнал помилок і звіти в Telegram */
'use strict';

const ERR_KEY = 'kolo.errlog';
let errSentToday = 0;
const errRecent = new Map(); // повідомлення → час останньої відправки

function errList() { try { return JSON.parse(localStorage.getItem(ERR_KEY) || '[]'); } catch { return []; } }

function screenName() {
  const top = stack[stack.length - 1];
  return top ? top.title : (TAB_TITLES[currentTab] || currentTab);
}

function logError(kind, message) {
  try {
    const msg = String(message || '').replace(/consumer_(key|secret)=[^&\s]+/g, 'consumer_$1=***').slice(0, 500);
    const e = { t: new Date().toISOString(), kind, msg, screen: screenName(), ver: APP_VERSION };
    const list = errList();
    list.push(e);
    localStorage.setItem(ERR_KEY, JSON.stringify(list.slice(-60)));
    sendErrorToTelegram(e);
  } catch { /* журнал не повинен ламати застосунок */ }
}

function errText(e) {
  const c = Settings.load();
  return `⚠️ Kolo Admin ${e.ver}\n${e.kind}: ${e.msg}\nЕкран: ${e.screen}\nКористувач: ${c.staff || '—'} (${role().name})\n${new Date(e.t).toLocaleString('uk-UA')}`;
}

async function tgSend(text) {
  const c = Settings.load();
  if (!c.errTgToken || !c.errTgChat) throw new Error('Не вказано токен бота або chat_id');
  const res = await fetch(`https://api.telegram.org/bot${c.errTgToken}/sendMessage`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: c.errTgChat, text: text.slice(0, 4000), disable_web_page_preview: true }),
  });
  const d = await res.json().catch(() => ({}));
  if (!d.ok) throw new Error(d.description || `Telegram: ${res.status}`);
}

function sendErrorToTelegram(e) {
  const c = Settings.load();
  if (!c.errTgToken || !c.errTgChat || e.kind === 'network') return; // без інтернету відправити все одно не вийде
  const key = e.kind + e.msg;
  if (Date.now() - (errRecent.get(key) || 0) < 30 * 60 * 1000) return;
  if (errSentToday >= 30) return;
  errRecent.set(key, Date.now());
  errSentToday++;
  tgSend(errText(e)).catch(() => {});
}

window.addEventListener('error', (ev) => logError('JS', `${ev.message} @ ${String(ev.filename || '').split('/').pop()}:${ev.lineno}`));
window.addEventListener('unhandledrejection', (ev) => {
  const r = ev.reason;
  if (r instanceof ApiError) return; // уже записано в api()
  logError('Promise', r?.stack?.split('\n').slice(0, 2).join(' ') || r?.message || String(r));
});

function errSettingsCard() {
  const c = Settings.load();
  return `<div class="card"><h2>Звіти про помилки в Telegram</h2>
    <div class="muted small">Якщо щось зламається, застосунок сам надішле опис у ваш Telegram — його можна переслати мені.</div>
    <div class="field mt"><label>Токен бота (від @BotFather, напр. вашого @dkolostore_bot)</label>
      <input id="eTok" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="123456:ABC…" value="${esc(c.errTgToken)}"></div>
    <div class="field"><label>Chat ID (ваш — дізнатися в @userinfobot)</label><input id="eChat" inputmode="numeric" placeholder="123456789" value="${esc(c.errTgChat)}"></div>
    <div class="btns"><button class="btn small ghost" id="eTest">Надіслати тест</button><button class="btn small ghost" id="eLog">Журнал (${errList().length})</button></div>
    <div class="small mt" id="eRes"></div></div>`;
}
function bindErrSettings() {
  const save = () => Settings.patch({ errTgToken: $('#eTok').value.trim(), errTgChat: $('#eChat').value.trim() });
  $('#eTok').onchange = save; $('#eChat').onchange = save;
  $('#eTest').onclick = async () => {
    save();
    try { await tgSend(`✅ Kolo Admin ${APP_VERSION}: звіти про помилки підключено (${Settings.load().staff || 'без імені'})`); $('#eRes').innerHTML = '<span class="stock-ok">✓ Повідомлення надіслано — перевірте Telegram</span>'; }
    catch (e) { $('#eRes').innerHTML = `<span class="stock-out">${esc(e.message)}. Спершу напишіть боту /start.</span>`; }
  };
  $('#eLog').onclick = () => push('Журнал помилок', renderErrLog);
}
function renderErrLog() {
  const list = errList().reverse();
  view.innerHTML = `${list.length ? `<div class="list">${list.map((e) => `<div class="item"><div class="grow">
      <div class="title small">${esc(e.kind)} · ${esc(e.screen)}</div><div class="small">${esc(e.msg)}</div>
      <div class="muted small">${fmtDate(e.t)} · v${esc(e.ver)}</div></div></div>`).join('')}</div>
    <div class="btns mt"><button class="btn ghost" id="elCopy">Копіювати</button><button class="btn" id="elSend">Надіслати в Telegram</button></div>
    <button class="btn ghost mt" id="elClear">Очистити</button>` : '<div class="empty">Помилок немає 👍</div>'}`;
  if (!list.length) return;
  const text = `Kolo Admin ${APP_VERSION} — журнал помилок\n\n` + list.slice(0, 30).map((e) => `${fmtDate(e.t)} [${e.kind}] ${e.screen}: ${e.msg}`).join('\n');
  $('#elCopy').onclick = () => copyText(text);
  $('#elSend').onclick = async () => { try { await tgSend(text); toast('Надіслано'); } catch (e) { toast(e.message, true); } };
  $('#elClear').onclick = () => { localStorage.removeItem(ERR_KEY); renderErrLog(); };
}
