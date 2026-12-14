/* Відгуки про товари */
'use strict';

let reviewFilter = 'hold';
const stars = (n) => '★'.repeat(Number(n) || 0) + '☆'.repeat(5 - (Number(n) || 0));

async function pendingReviewsCount() {
  try { return (await api('/products/reviews', { params: { status: 'hold', per_page: 1 } })).total; } catch { return 0; }
}

async function renderReviews() {
  view.innerHTML = `<div class="chips"><button class="chip" data-f="hold">На модерації</button><button class="chip" data-f="approved">Опубліковані</button><button class="chip" data-f="spam">Спам</button></div><div id="rvList"></div>`;
  $$('.chip[data-f]').forEach((c) => {
    c.classList.toggle('on', c.dataset.f === reviewFilter);
    c.onclick = () => { reviewFilter = c.dataset.f; renderReviews(); };
  });
  const box = $('#rvList');
  loading(box);
  try {
    const { data } = await api('/products/reviews', { params: { status: reviewFilter, per_page: 50 } });
    if (!data.length) { box.innerHTML = `<div class="empty">${reviewFilter === 'hold' ? 'Нових відгуків немає' : 'Порожньо'}</div>`; return; }
    box.innerHTML = data.map((r) => `<div class="card" data-rv="${r.id}">
      <div class="row between"><b>${esc(r.reviewer)}</b><span class="stars">${stars(r.rating)}</span></div>
      <div class="muted small">${esc(r.product_name || '')} · ${fmtDate(r.date_created)}${r.verified ? ' · ✓ купував' : ''}</div>
      <div class="mt">${esc(stripTags(r.review))}</div>
      <div class="link-row">
        ${r.status !== 'approved' ? '<button class="pill ok" data-act="approved">✓ Опублікувати</button>' : '<button class="pill" data-act="hold">Зняти з публікації</button>'}
        <button class="pill" data-act="reply">↩ Відповісти</button>
        ${r.status !== 'spam' ? '<button class="pill" data-act="spam">Спам</button>' : ''}
        <button class="pill bad" data-act="trash">Видалити</button>
      </div></div>`).join('');
    $$('[data-rv]', box).forEach((card) => {
      const id = card.dataset.rv;
      $$('[data-act]', card).forEach((b) => b.onclick = async () => {
        const act = b.dataset.act;
        if (act === 'reply') {
          openExternal(`${Settings.load().url}/wp-admin/edit.php?post_type=product&page=product-reviews`);
          return;
        }
        if (act === 'trash' && !confirm('Видалити відгук?')) return;
        try {
          if (act === 'trash') await api(`/products/reviews/${id}`, { method: 'DELETE' });
          else await api(`/products/reviews/${id}`, { method: 'PUT', body: { status: act } });
          card.remove();
          toast(act === 'approved' ? 'Опубліковано' : act === 'trash' ? 'Видалено' : 'Готово');
        } catch (e) { toast(e.message, true); }
      });
    });
  } catch (e) { showError(e, box); }
}
