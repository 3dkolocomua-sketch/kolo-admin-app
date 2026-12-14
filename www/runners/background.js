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

/* ---- Нова Пошта: автостатуси (не частіше ніж раз на годину) ---- */
function findTtn(o) {
  for (const m of o.meta_data || []) {
    const k = String(m.key || '');
    if (!/ttn|invoice|express|np_|nova|morkva|tracking/i.test(k)) continue;
    const v = typeof m.value === 'object' ? JSON.stringify(m.value) : String(m.value);
    const r = v.match(/\b(20|59)\d{12}\b/);
    if (r) return r[0];
  }
  return null;
}
async function npSync(cfg) {
  if (!cfg.np || !cfg.np.key || !cfg.np.auto) return 0;
  const last = Number(kv('npAt') || 0);
  if (Date.now() - last < 55 * 60 * 1000) return 0;
  CapacitorKV.set('npAt', String(Date.now()));
  const orders = await getJSON(cfg, '/orders?per_page=50&status=processing,on-hold');
  if (!Array.isArray(orders)) return 0;
  const list = orders.map((o) => ({ o, ttn: findTtn(o) })).filter((x) => x.ttn);
  if (!list.length) return 0;
  const r = await fetch('https://api.novaposhta.ua/v2.0/json/', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ apiKey: cfg.np.key, modelName: 'TrackingDocument', calledMethod: 'getStatusDocuments',
      methodProperties: { Documents: list.map((x) => ({ DocumentNumber: x.ttn, Phone: String((x.o.billing && x.o.billing.phone) || '').replace(/\D/g, '') })) } }),
  });
  const d = JSON.parse(await r.text());
  if (!d.success) return 0;
  let seen = {};
  try { seen = JSON.parse(kv('npSeen') || '{}'); } catch (e) { seen = {}; }
  const today = new Date().toISOString().slice(0, 10);
  const notes = [];
  for (const s of d.data || []) {
    const x = list.find((y) => y.ttn === s.Number);
    if (!x) continue;
    const code = Number(s.StatusCode);
    if ([9, 10, 11, 106].indexOf(code) !== -1 && cfg.np.complete) {
      const sep = cfg.q ? '&' + cfg.q : '';
      const headers = { 'Content-Type': 'application/json' };
      if (cfg.auth) headers.Authorization = cfg.auth;
      await fetch(cfg.base + '/wp-json/wc/v3/orders/' + x.o.id + (cfg.q ? '?' + cfg.q : ''), { method: 'PUT', headers,
        body: JSON.stringify({ status: 'completed', meta_data: [{ key: 'kolo_done_by', value: 'Автоматично (НП)' }, { key: 'kolo_done_at', value: new Date().toISOString() }] }) });
      await fetch(cfg.base + '/wp-json/wc/v3/orders/' + x.o.id + '/notes' + (cfg.q ? '?' + cfg.q : ''), { method: 'POST', headers,
        body: JSON.stringify({ note: 'Нова Пошта: «' + s.Status + '». Статус змінено на «Виконано» автоматично (Kolo Admin)', customer_note: false }) });
    } else if ([102, 103, 108, 105].indexOf(code) !== -1 && seen[s.Number] !== 'refused') {
      seen[s.Number] = 'refused';
      notes.push({ id: 3000000 + x.o.id, title: 'Відмова: замовлення #' + x.o.number, body: s.Status });
    } else if ([7, 8].indexOf(code) !== -1) {
      const arr = new Date(String(s.ActualDeliveryDate || '').replace(' ', 'T'));
      const days = isNaN(arr) ? 0 : Math.floor((Date.now() - arr) / 86400000);
      if (days >= 3 && seen[s.Number] !== today) {
        seen[s.Number] = today;
        notes.push({ id: 4000000 + x.o.id, title: 'Не забирають #' + x.o.number + ' (' + days + ' дн.)', body: (s.WarehouseRecipient || '') + (s.DatePayedKeeping ? ' · платне зберігання з ' + s.DatePayedKeeping : '') });
      }
    }
  }
  CapacitorKV.set('npSeen', JSON.stringify(seen));
  if (notes.length) {
    CapacitorNotifications.schedule(notes.slice(0, 5).map((n) => ({ id: n.id, title: n.title, body: n.body, smallIcon: 'ic_stat_kolo', autoCancel: true })));
  }
  return notes.length;
}

addEventListener('checkOrders', async (resolve, reject, args) => {
  try {
    const r = await check();
    try {
      const raw = kv('cfg');
      if (raw) r.np = await npSync(JSON.parse(raw));
    } catch (e) { console.error('Kolo npSync: ' + e); }
    resolve(r);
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
