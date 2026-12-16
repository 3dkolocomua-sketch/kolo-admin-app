/* Миттєві сповіщення через Firebase (потрібен плагін Kolo Push на сайті) */
'use strict';

const pushReady = () => isNative && window.KOLO_FCM === true && !!P.PushNotifications;
let pushListeners = false;

async function initPush({ force = false } = {}) {
  const c = Settings.load();
  if (!pushReady() || !Settings.ok()) return 'unavailable';
  const PN = P.PushNotifications;
  if (!c.notify) {
    if (c.pushToken) api('/kolo-push/register', { method: 'DELETE', body: { token: c.pushToken } }).catch(() => {});
    Settings.patch({ pushActive: false });
    return 'off';
  }
  try {
    await PN.createChannel({ id: 'orders', name: 'Замовлення', description: 'Нові та оплачені замовлення', importance: 5, visibility: 1, vibration: true });
    let perm = await PN.checkPermissions();
    if (perm.receive !== 'granted') perm = await PN.requestPermissions();
    if (perm.receive !== 'granted') return 'denied';
    if (!pushListeners) {
      pushListeners = true;
      PN.addListener('registration', (t) => registerPushToken(t.value));
      PN.addListener('registrationError', (e) => logError('Push', e?.error || JSON.stringify(e)));
      PN.addListener('pushNotificationReceived', (n) => {
        toast(n.title || 'Нове сповіщення');
        if (!stack.length && (currentTab === 'dashboard' || currentTab === 'orders')) { statusList = null; refresh(); }
      });
      PN.addListener('pushNotificationActionPerformed', (a) => {
        const id = Number(a?.notification?.data?.order_id);
        if (id) openOrder(id);
      });
    }
    if (force || !c.pushActive || Date.now() - (c.pushRegAt || 0) > 7 * 86400000) await PN.register();
    return 'ok';
  } catch (e) {
    logError('Push', e?.message || String(e));
    return 'error';
  }
}

async function registerPushToken(token) {
  const c = Settings.load();
  try {
    const r = await api('/kolo-push/register', { method: 'POST', body: {
      token, name: c.staff || 'Kolo Admin', role: c.role, money: can('money'),
      events: { new: c.notify, paid: c.notifyPaid },
    } });
    Settings.patch({ pushToken: token, pushActive: true, pushRegAt: Date.now(), pushPlugin: r.data?.configured ? 'ok' : 'nokey' });
  } catch (e) {
    Settings.patch({ pushToken: token, pushActive: false, pushPlugin: /не знайдено|No route|404/i.test(e.message) ? 'missing' : 'error' });
  }
  syncRunnerConfig(false);
}

function pushStatusHtml() {
  const c = Settings.load();
  if (!isNative) return '';
  if (window.KOLO_FCM !== true) return '<div class="note small">⏳ Миттєві сповіщення ще не підключені (потрібен Firebase). Зараз — перевірка раз на ~15 хв.</div>';
  if (c.pushActive && c.pushPlugin === 'ok') return '<div class="note small" style="background:var(--ok-soft);color:var(--ok)">⚡ Миттєві сповіщення працюють</div>';
  if (c.pushPlugin === 'missing') return '<div class="note cust small">Встановіть на сайті плагін <b>Kolo Push</b> — без нього миттєві сповіщення не працюють. Поки що — перевірка раз на ~15 хв.</div>';
  if (c.pushPlugin === 'nokey') return '<div class="note cust small">Плагін Kolo Push встановлено, але не вставлено ключ Firebase: адмінка → WooCommerce → Kolo Push.</div>';
  return '<div class="note small">Підключаю миттєві сповіщення…</div>';
}
