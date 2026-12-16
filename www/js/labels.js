/* QR-наклейки для котушок: PDF для друку */
'use strict';

const LABEL_FORMATS = {
  'a4-3x8': { name: 'A4, 3×8 (70×37 мм)', page: 'a4', cols: 3, rows: 8, w: 70, h: 37.1 },
  'a4-2x7': { name: 'A4, 2×7 (105×42 мм)', page: 'a4', cols: 2, rows: 7, w: 105, h: 42.4 },
  'a4-4x10': { name: 'A4, 4×10 (48×25 мм)', page: 'a4', cols: 4, rows: 10, w: 48.5, h: 25.4 },
  't-58x40': { name: 'Термо 58×40 мм', page: [58, 40], cols: 1, rows: 1, w: 58, h: 40 },
  't-40x30': { name: 'Термо 40×30 мм', page: [40, 30], cols: 1, rows: 1, w: 40, h: 30 },
};
const labelCode = (it) => it.sku || (it.variationId ? `KOLO:${it.productId}:${it.variationId}` : `KOLO:${it.productId}`);

function drawLabel(it, f) {
  const PX = 12; // ~300 dpi
  const W = Math.round(f.w * PX), H = Math.round(f.h * PX);
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
  const pad = Math.round(2.5 * PX);
  // QR
  const qr = window.KoloLibs.qrcode(0, 'M');
  qr.addData(labelCode(it));
  qr.make();
  const n = qr.getModuleCount();
  const qs = Math.min(H - pad * 2, W * 0.45);
  const cell = qs / n;
  g.fillStyle = '#000';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    if (qr.isDark(r, c)) g.fillRect(pad + c * cell, (H - qs) / 2 + r * cell, Math.ceil(cell), Math.ceil(cell));
  }
  // текст
  const x = pad * 1.6 + qs, maxW = W - x - pad;
  const fit = (text, size, weight) => {
    let s = size;
    do { g.font = `${weight} ${s}px Roboto, Arial, sans-serif`; s -= 2; } while (g.measureText(text).width > maxW && s > 10);
    return s + 2;
  };
  const wrap = (text, size, weight, maxLines) => {
    g.font = `${weight} ${size}px Roboto, Arial, sans-serif`;
    const words = String(text).split(/\s+/); const lines = []; let cur = '';
    for (const w of words) {
      const t = cur ? cur + ' ' + w : w;
      if (g.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t;
    }
    if (cur) lines.push(cur);
    if (lines.length > maxLines) { lines.length = maxLines; lines[maxLines - 1] += '…'; }
    return lines;
  };
  const base = Math.min(H / 7, W / 12);
  let y = pad + base * 0.9;
  g.fillStyle = '#000'; g.textBaseline = 'alphabetic';
  const title = it.label ? it.product.replace(/\s*[—-]\s*$/, '') : it.product;
  for (const line of wrap(title, base * 0.85, '500', it.label ? 2 : 3)) { g.fillText(line, x, y); y += base * 1.05; }
  if (it.label) {
    const s = fit(it.label, base * 1.5, '700');
    g.font = `700 ${s}px Roboto, Arial, sans-serif`;
    y += s * 0.25;
    g.fillText(it.label, x, y);
    y += s * 0.9;
  }
  g.font = `400 ${base * 0.7}px Roboto, Arial, sans-serif`;
  g.fillStyle = '#444';
  if (it.sku) g.fillText(it.sku, x, Math.min(H - pad - base * 0.9, y + base * 0.2));
  g.fillText('3dkolo.com.ua', x, H - pad);
  return cv.toDataURL('image/png');
}

async function buildLabelsPdf(list, fmtId, skip = 0) {
  const f = LABEL_FORMATS[fmtId];
  const { jsPDF } = window.KoloLibs;
  const isA4 = f.page === 'a4';
  const doc = new jsPDF({ unit: 'mm', format: f.page, orientation: !isA4 && f.page[0] > f.page[1] ? 'landscape' : 'portrait' });
  const pw = isA4 ? 210 : f.page[0], ph = isA4 ? 297 : f.page[1];
  const mx = (pw - f.cols * f.w) / 2, my = (ph - f.rows * f.h) / 2;
  const per = f.cols * f.rows;
  let slot = isA4 ? skip % per : 0;
  let first = true;
  for (const it of list) {
    if (!first && slot % per === 0) doc.addPage(f.page, !isA4 && f.page[0] > f.page[1] ? 'landscape' : 'portrait');
    first = false;
    const k = slot % per;
    const cx = k % f.cols, cy = Math.floor(k / f.cols);
    doc.addImage(drawLabel(it, f), 'PNG', mx + cx * f.w, my + cy * f.h, f.w, f.h, undefined, 'FAST');
    slot++;
    if (!isA4) slot = per; // термо: кожна наклейка — окрема сторінка
  }
  return doc;
}

async function sharePdf(doc, fileName) {
  if (!isNative || !P.Filesystem) { doc.save(fileName); return; }
  const b64 = doc.output('datauristring').split(',')[1];
  const res = await P.Filesystem.writeFile({ path: fileName, data: b64, directory: P.Directory.Cache });
  await P.Share.share({ title: fileName, text: 'Наклейки Kolo', url: res.uri, dialogTitle: 'Друк або збереження' });
}

async function renderLabels() {
  loading();
  try {
    const inv = await loadInventory();
    const qty = new Map();
    const c = Settings.load();
    const draw = (q = '') => {
      const s = q.toLowerCase();
      const list = inv.items.filter((i) => !s || itemTitle(i).toLowerCase().includes(s) || i.sku.toLowerCase().includes(s));
      const total = [...qty.values()].reduce((a, b) => a + b, 0);
      $('#lbList').innerHTML = list.map((i) => `<div class="item">
        <div class="grow"><div class="title small">${itemDot(i)}${esc(itemTitle(i))}</div><div class="muted small">${esc(labelCode(i))}${i.manage_stock ? ` · на складі ${Number(i.stock_quantity)}` : ''}</div></div>
        <div class="stepper"><button data-k="${esc(i.key)}" data-d="-1">−</button><b class="cnt">${qty.get(i.key) || 0}</b><button data-k="${esc(i.key)}" data-d="1">+</button></div></div>`).join('') || '<div class="empty">Нічого не знайдено</div>';
      $('#lbMake').textContent = total ? `Створити PDF (${total} шт)` : 'Оберіть товари';
      $('#lbMake').disabled = !total;
      $$('#lbList [data-k]').forEach((b) => b.onclick = () => { qty.set(b.dataset.k, Math.max(0, (qty.get(b.dataset.k) || 0) + Number(b.dataset.d))); draw($('#lbSearch').value.trim()); });
    };
    view.innerHTML = `
      <div class="card">
        <div class="field"><label>Формат наклейок</label><select id="lbFmt">${Object.entries(LABEL_FORMATS).map(([k, f]) => `<option value="${k}" ${k === c.labelFormat ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}</select></div>
        <div class="field" id="lbSkipWrap"><label>Пропустити перших наклейок на аркуші (якщо аркуш уже початий)</label><input id="lbSkip" type="number" value="0" min="0"></div>
        <div class="btns"><button class="btn ghost small" id="lbStock">= Кількість на складі</button><button class="btn ghost small" id="lbOne">По 1 кожного</button></div>
        <div class="muted small mt">У QR записано SKU. Якщо SKU немає — внутрішній код Kolo; сканер у застосунку розпізнає обидва.</div>
      </div>
      <input class="search" id="lbSearch" type="search" placeholder="Пошук товару або кольору">
      <div class="list" id="lbList"></div>
      <div class="sticky-bottom"><button class="btn" id="lbMake" disabled>Оберіть товари</button></div>`;
    const syncFmt = () => { $('#lbSkipWrap').hidden = !$('#lbFmt').value.startsWith('a4'); Settings.patch({ labelFormat: $('#lbFmt').value }); };
    $('#lbFmt').onchange = syncFmt; syncFmt();
    $('#lbSearch').oninput = (e) => draw(e.target.value.trim());
    const visible = () => { const s = $('#lbSearch').value.trim().toLowerCase(); return inv.items.filter((i) => !s || itemTitle(i).toLowerCase().includes(s) || i.sku.toLowerCase().includes(s)); };
    $('#lbStock').onclick = () => { visible().forEach((i) => qty.set(i.key, i.manage_stock ? Math.max(0, Number(i.stock_quantity || 0)) : 0)); draw($('#lbSearch').value.trim()); };
    $('#lbOne').onclick = () => { visible().forEach((i) => qty.set(i.key, 1)); draw($('#lbSearch').value.trim()); };
    $('#lbMake').onclick = async () => {
      const list = [];
      inv.items.forEach((i) => { for (let k = 0; k < (qty.get(i.key) || 0); k++) list.push(i); });
      const btn = $('#lbMake'); btn.disabled = true; btn.textContent = 'Створюю PDF…';
      try {
        await sleep(30);
        const doc = await buildLabelsPdf(list, $('#lbFmt').value, Number($('#lbSkip').value || 0));
        await sharePdf(doc, `kolo-labels-${ymd(new Date())}.pdf`);
      } catch (e) { toast('PDF: ' + (e.message || e), true); }
      draw($('#lbSearch').value.trim());
    };
    draw();
  } catch (e) { showError(e); }
}
