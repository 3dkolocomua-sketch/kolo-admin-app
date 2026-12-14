// Фонова перевірка нових і оплачених замовлень (Capacitor Background Runner).
// Працює без WebView, тому тут немає DOM, localStorage і btoa — конфіг передає застосунок через CapacitorKV.

function kv(key) {
  try {
    const r = CapacitorKV.get(key);
    return r && r.value != null ? r.value : null;
  } catch (e) { return null; }
}

function money(v) {
  const n = Math.round(Number(v || 0));
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' ₴';
}

async function getJSON(cfg, path) {
  const sep = path.indexOf('?') === -1 ? '?' : '&';
  const url = cfg.base + '/wp-json/wc/v3' + path + (cfg.q ? sep + cfg.q : '');
  const headers = { Accept: 'application/json' };
  if (cfg.auth) headers.Authorization = cfg.auth;
  const res = await fetch(url, { headers });
  const text = await res.text();
  return JSON.parse(text);
}

function nowGmt() {
  return new Date().toISOString().slice(0, 19);
}

async function check() {
  const raw = kv('cfg');
  if (!raw) return { skipped: true };
  const cfg = JSON.parse(raw);
  if (!cfg.enabled || !cfg.base) return { skipped: true };

  const lastId = Number(kv('lastId') || 0);
  const lastPaid = kv('lastPaid') || nowGmt();
  const startedAt = nowGmt();
  const notes = [];

  // Нові замовлення
  const orders = await getJSON(cfg, '/orders?per_page=20&orderby=id&order=desc&status=any');
  let maxId = lastId;
  if (Array.isArray(orders)) {
    for (const o of orders) {
      if (o.id > maxId) maxId = o.id;
      if (lastId > 0 && o.id > lastId && o.status !== 'checkout-draft') {
        const name = [o.billing && o.billing.first_name, o.billing && o.billing.last_name].filter(Boolean).join(' ');
        notes.push({
          id: o.id,
          title: 'Нове замовлення #' + o.number,
          body: (name ? name + ' · ' : '') + money(o.total) + (o.payment_method_title ? ' · ' + o.payment_method_title : ''),
        });
      }
    }
  }

  // Оплачені з моменту останньої перевірки (тільки старі замовлення, щоб не дублювати «нові»)
  if (cfg.notifyPaid !== false && lastId > 0) {
    const paid = await getJSON(cfg, '/orders?per_page=20&status=processing&dates_are_gmt=true&modified_after=' + encodeURIComponent(lastPaid));
    if (Array.isArray(paid)) {
      for (const o of paid) {
        if (o.id <= lastId && o.date_paid_gmt && o.date_paid_gmt > lastPaid) {
          notes.push({ id: 1000000 + o.id, title: 'Оплачено замовлення #' + o.number, body: money(o.total) + ' · ' + (o.payment_method_title || '') });
        }
      }
    }
  }

  if (notes.length) {
    CapacitorNotifications.schedule(notes.slice(0, 6).map((n) => ({
      id: n.id % 2000000000,
      title: n.title,
      body: n.body,
      smallIcon: 'ic_stat_kolo',
      autoCancel: true,
    })));
  }

  CapacitorKV.set('lastId', String(maxId));
  CapacitorKV.set('lastPaid', startedAt);
  return { count: notes.length };
}

addEventListener('checkOrders', async (resolve, reject, args) => {
  try {
    resolve(await check());
  } catch (e) {
    console.error('Kolo checkOrders: ' + e);
    resolve({ error: String(e) });
  }
});

addEventListener('setConfig', (resolve, reject, args) => {
  try {
    CapacitorKV.set('cfg', JSON.stringify(args || {}));
    if (args && args.resetCursor) {
      CapacitorKV.remove('lastId');
      CapacitorKV.remove('lastPaid');
    }
    resolve({ ok: true });
  } catch (e) {
    reject(String(e));
  }
});
