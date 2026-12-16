/* Товари: пошук, ціни, залишки, варіації */
'use strict';

const productsState = { search: '', stock: '', page: 1, items: [], pages: 1 };

function productRow(p) {
  const img = p.images?.[0]?.src;
  return `<div class="item tap" data-product="${p.id}">
    <div class="thumb" style="${img ? `background-image:url('${esc(img)}')` : ''}"></div>
    <div class="grow">
      <div class="title small ellipsis">${esc(p.name)}</div>
      <div class="row between small" style="margin-top:3px">
        <span class="muted">${p.type === 'variable' ? 'Варіації' : (p.sku ? esc(p.sku) : '')}${p.status !== 'publish' ? ' · чернетка' : ''}</span>
        ${stockLabel(p)}
      </div>
    </div>
    <div class="price small money">${p.price ? money(p.price) : ''}</div></div>`;
}

TABS.products = function () {
  view.innerHTML = `
    <div class="row" style="gap:8px;margin-bottom:10px">
      <input class="search" id="pSearch" type="search" style="margin:0" placeholder="Пошук товару або SKU" value="${esc(productsState.search)}">
      <button class="sq-btn" id="pScan" aria-label="Сканувати">📷</button>
    </div>
    <div class="chips" id="pChips">
      <button class="chip" data-s="">Всі</button><button class="chip" data-s="instock">В наявності</button>
      <button class="chip" data-s="outofstock">Немає</button><button class="chip" data-s="onbackorder">Під замовлення</button>
    </div>
    <div id="pList"></div>`;
  $$('#pChips .chip').forEach((c) => {
    c.classList.toggle('on', c.dataset.s === productsState.stock);
    c.onclick = () => { productsState.stock = c.dataset.s; $$('#pChips .chip').forEach((x) => x.classList.toggle('on', x === c)); loadProducts(true); };
  });
  let t;
  $('#pSearch').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { productsState.search = e.target.value.trim(); loadProducts(true); }, 450); };
  $('#pScan').onclick = scanAndOpenProduct;
  loadProducts(true);
};

async function scanAndOpenProduct() {
  const code = await scanCode();
  if (!code) return;
  try {
    const it = await findByCode(code);
    if (!it) return toast(`Товар з кодом ${code} не знайдено`, true);
    push('Товар', () => renderProduct(it.productId, it.variationId));
  } catch (e) { toast(e.message, true); }
}

async function loadProducts(reset) {
  const box = $('#pList');
  if (!box) return;
  if (reset) { productsState.page = 1; productsState.items = []; loading(box); }
  try {
    const { data, pages } = await api('/products', {
      params: { search: productsState.search, stock_status: productsState.stock, page: productsState.page, per_page: 30, status: 'any', orderby: 'title', order: 'asc' },
    });
    productsState.items.push(...data);
    productsState.pages = pages;
    if (!productsState.items.length) { box.innerHTML = '<div class="empty">Товарів не знайдено</div>'; return; }
    box.innerHTML = `<div class="list">${productsState.items.map(productRow).join('')}</div>` +
      (productsState.page < pages ? '<button class="btn ghost" id="pMore">Показати ще</button>' : '');
    $$('[data-product]', box).forEach((r) => r.onclick = () => push('Товар', () => renderProduct(Number(r.dataset.product))));
    const more = $('#pMore');
    if (more) more.onclick = () => { more.disabled = true; more.textContent = 'Завантаження…'; productsState.page++; loadProducts(false); };
  } catch (e) { showError(e, box); }
}

function stockEditor(prefix, item) {
  return `
    <label class="check"><input type="checkbox" id="${prefix}Manage" ${item.manage_stock === true ? 'checked' : ''}> Вести облік залишку</label>
    <div id="${prefix}QtyWrap" ${item.manage_stock === true ? '' : 'hidden'}>
      <div class="row between"><span class="muted small">Кількість</span>
        <div class="stepper"><button type="button" data-step="-1">−</button>
          <input type="number" inputmode="numeric" id="${prefix}Qty" value="${item.stock_quantity ?? 0}">
          <button type="button" data-step="1">+</button></div></div>
    </div>
    <div class="field mt" id="${prefix}StatusWrap" ${item.manage_stock === true ? 'hidden' : ''}>
      <label>Наявність</label>
      <select id="${prefix}Status">
        <option value="instock" ${item.stock_status === 'instock' ? 'selected' : ''}>В наявності</option>
        <option value="outofstock" ${item.stock_status === 'outofstock' ? 'selected' : ''}>Немає в наявності</option>
        <option value="onbackorder" ${item.stock_status === 'onbackorder' ? 'selected' : ''}>Під замовлення</option>
      </select></div>`;
}
function bindStockEditor(root, prefix) {
  const manage = $(`#${prefix}Manage`, root);
  manage.onchange = () => { $(`#${prefix}QtyWrap`, root).hidden = !manage.checked; $(`#${prefix}StatusWrap`, root).hidden = manage.checked; };
  $$(`#${prefix}QtyWrap [data-step]`, root).forEach((b) => b.onclick = () => {
    const inp = $(`#${prefix}Qty`, root);
    inp.value = Math.max(0, Number(inp.value || 0) + Number(b.dataset.step));
  });
}
function readStock(root, prefix) {
  return $(`#${prefix}Manage`, root).checked
    ? { manage_stock: true, stock_quantity: Number($(`#${prefix}Qty`, root).value || 0) }
    : { manage_stock: false, stock_status: $(`#${prefix}Status`, root).value };
}

async function renderProduct(id, focusVar = null) {
  loading();
  try {
    const { data: p } = await api(`/products/${id}`);
    setTitle(p.name);
    const img = p.images?.[0]?.src;
    const isVar = p.type === 'variable';
    view.innerHTML = `
      <div class="card">
        <div class="row">
          <div class="thumb" style="width:72px;height:72px;${img ? `background-image:url('${esc(img)}')` : ''}"></div>
          <div class="grow"><div class="title">${esc(p.name)}</div>
            <div class="muted small">${p.sku ? `SKU: ${esc(p.sku)} · ` : ''}${p.status === 'publish' ? 'Опубліковано' : esc(p.status)}</div>
            <div class="small" style="margin-top:3px">${stockLabel(p)} · продано ${Number(p.total_sales || 0)}</div></div>
        </div>
        <div class="link-row"><a class="pill" href="${esc(p.permalink)}">Відкрити на сайті</a><button class="pill" id="toStock">📦 Прихід / списання</button></div>
      </div>
      ${isVar ? '<div class="card" style="padding:0"><h2 style="padding:14px 14px 0">Варіації</h2><div id="vars"><div class="loading">Завантаження…</div></div></div>' : `
      <div class="card" id="pEdit">
        <div class="money"><h2>Ціна</h2>
        <div class="btns">
          <div class="field"><label>Звичайна, ₴</label><input type="number" inputmode="decimal" id="pReg" value="${esc(p.regular_price)}"></div>
          <div class="field"><label>Зі знижкою, ₴</label><input type="number" inputmode="decimal" id="pSale" value="${esc(p.sale_price)}" placeholder="—"></div>
        </div>
        ${can('cost') ? `<div class="field"><label>Собівартість 1 шт, ₴ <span class="muted">(бачите лише ви)</span></label><input type="number" inputmode="decimal" id="pCost" value="${esc(metaVal(p, 'kolo_cost') || '')}" placeholder="—"></div>` : ''}</div>
        <h2>Склад</h2>
        ${stockEditor('p', p)}
        <button class="btn mt" id="pSave">Зберегти</button>
      </div>`}`;
    $('#toStock').onclick = () => push('Прихід / списання', () => renderStockMove(p.id));

    if (!isVar) {
      const root = $('#pEdit');
      bindStockEditor(root, 'p');
      $('#pSave').onclick = async () => {
        const btn = $('#pSave'); btn.disabled = true;
        try {
          await api(`/products/${id}`, { method: 'PUT', body: { ...(can('prices') ? { regular_price: $('#pReg').value, sale_price: $('#pSale').value } : {}), ...(can('cost') && $('#pCost') ? { meta_data: [{ key: 'kolo_cost', value: $('#pCost').value }] } : {}), ...readStock(root, 'p') } });
          invalidateInventory(); toast('Збережено'); renderProduct(id);
        } catch (e) { toast(e.message, true); btn.disabled = false; }
      };
    } else {
      loadVariations(p, focusVar);
    }
  } catch (e) { showError(e); }
}

async function loadVariations(p, focusVar) {
  const box = $('#vars');
  try {
    const all = await apiAll(`/products/${p.id}/variations`);
    if (!all.length) { box.innerHTML = '<div class="empty">Варіацій немає</div>'; return; }
    box.innerHTML = all.map((v) => {
      const label = (v.attributes || []).map((a) => a.option).join(' · ') || `#${v.id}`;
      return `<div class="var ${v.id === focusVar ? 'focus' : ''}" data-var="${v.id}">
        <div class="row between"><div class="name">${dot(metaVal(v, 'kolo_color') || colorFromText(label))}${esc(label)}</div><div class="small">${stockLabel(v)}</div></div>
        ${v.sku ? `<div class="muted small" style="margin:-4px 0 8px">${esc(v.sku)}</div>` : ''}
        <div class="btns money">
          <div class="field" style="margin:0"><label>Ціна, ₴</label><input class="price" type="number" inputmode="decimal" data-f="reg" value="${esc(v.regular_price)}"></div>
          <div class="field" style="margin:0"><label>Знижка, ₴</label><input class="price" type="number" inputmode="decimal" data-f="sale" value="${esc(v.sale_price)}" placeholder="—"></div>
        </div>
        ${can('prices') ? `<div class="field mt" style="margin-bottom:0"><label>Колір котушки</label><div class="row" style="gap:8px">${dot(metaVal(v, 'kolo_color') || colorFromText(label), 22)}<input type="color" data-f="color" value="${esc(metaVal(v, 'kolo_color') || (colorFromText(label) && colorFromText(label) !== 'clear' ? colorFromText(label) : '#cccccc'))}" style="width:60px;height:36px;padding:2px"><span class="muted small">${metaVal(v, 'kolo_color') ? 'задано вручну' : 'визначено з назви'}</span></div></div>` : ''}
        ${can('cost') ? `<div class="field mt" style="margin-bottom:0"><label>Собівартість, ₴</label><input class="price" type="number" inputmode="decimal" data-f="cost" value="${esc(metaVal(v, 'kolo_cost') || '')}" placeholder="—"></div>` : ''}
        <div class="mt">${stockEditor('v' + v.id, v)}</div>
        <button class="btn small dark mt" data-save style="width:100%">Зберегти варіацію</button></div>`;
    }).join('');
    $$('[data-var]', box).forEach((row) => {
      const vid = row.dataset.var;
      const ci = $('[data-f=color]', row); if (ci) ci.oninput = () => { ci.dataset.touched = '1'; };
      bindStockEditor(row, 'v' + vid);
      $('[data-save]', row).onclick = async (e) => {
        const btn = e.currentTarget; btn.disabled = true;
        try {
          await api(`/products/${p.id}/variations/${vid}`, { method: 'PUT', body: { ...(can('prices') ? { regular_price: $('[data-f=reg]', row).value, sale_price: $('[data-f=sale]', row).value } : {}), meta_data: [
            ...(can('cost') ? [{ key: 'kolo_cost', value: $('[data-f=cost]', row).value }] : []),
            ...(can('prices') && $('[data-f=color]', row).dataset.touched ? [{ key: 'kolo_color', value: $('[data-f=color]', row).value }] : []),
          ], ...readStock(row, 'v' + vid) } });
          invalidateInventory(); toast('Варіацію збережено');
        } catch (err) { toast(err.message, true); }
        btn.disabled = false;
      };
    });
    $('.var.focus', box)?.scrollIntoView({ block: 'center' });
  } catch (e) { showError(e, box); }
}
