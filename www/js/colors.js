/* Кольори філаменту: кружечок кольору котушки біля кожної позиції */
'use strict';

// порядок важливий: складніші назви перед простими («темно-синій» раніше за «синій»)
const FILAMENT_COLORS = [
  [/прозор|transparent|clear|натурал.*прозор/, 'clear'],
  [/темно-?син|navy|темно-?голуб/, '#1f3a8a'],
  [/темно-?зел|dark ?green|смарагд|изумруд|emerald/, '#1f6b45'],
  [/темно-?сір|темно-?сер|графіт|графит|graphite|антрацит|dark ?gr[ae]y/, '#3a3d42'],
  [/світло-?сір|светло-?сер|light ?gr[ae]y/, '#c4c7cc'],
  [/світло-?зел|салат|лайм|lime/, '#9bd34a'],
  [/бірюз|бирюз|turquoise|teal/, '#18b6a5'],
  [/мʼят|м'ят|мят|mint/, '#98e0c4'],
  [/блакит|голуб|sky|light ?blue|cyan/, '#5bc0eb'],
  [/бордо|вишн|burgundy|wine/, '#7b1e2c'],
  [/помаранч|оранж|orange/, '#ff7a1a'],
  [/корич|brown|шоколад|chocolate|кава|кофе|coffee/, '#7a4a2a'],
  [/беж|beige|пісоч|песоч|sand|тілес|телес/, '#d9c2a0'],
  [/хакі|хаки|khaki|олив|olive/, '#7d7b4a'],
  [/срібл|серебр|silver/, '#c0c4c8'],
  [/золот|gold/, '#d4af37'],
  [/(^|[^а-яіїєґa-z])мідн|медн|copper|бронз|bronze/, '#b87333'],
  [/рожев|розов|pink|фукс|fuchsia|magenta|маджент/, '#ff6fa8'],
  [/фіолет|фиолет|purple|violet|бузк|сирен|лаванд|lavender/, '#7b4fd6'],
  [/червон|красн|(^|[^a-z])red([^a-z]|$)/, '#d62828'],
  [/жовт|желт|yellow|лимон/, '#ffd21f'],
  [/зелен|green/, '#3cb371'],
  [/(^|[^а-яіїєґa-z])син[іійя]|blue/, '#2f6fe0'],
  [/(^|[^а-яіїєґa-z])(сір|сер[иыоа])|gr[ae]y/, '#8a8f96'],
  [/чорн|черн|black/, '#1c1c1c'],
  [/(^|[^а-яіїєґa-z])(біл|бел[ыоа])|white|молоч|milk|слонов/, '#f4f4f2'],
  [/натурал|natural/, '#efe6d2'],
];

function colorFromText(text) {
  const t = String(text || '').toLowerCase();
  if (!t) return null;
  for (const [re, hex] of FILAMENT_COLORS) if (re.test(t)) return hex;
  return null;
}

/** Колір позиції складу: вручну заданий (kolo_color) → з назви варіації → з назви товару */
function itemColor(it) {
  if (!it) return null;
  return it.color || colorFromText(it.label) || colorFromText(it.product);
}

/** Колір рядка замовлення: з атрибутів або з назви */
function lineColor(li) {
  const attr = (li.meta_data || []).map((m) => m.display_value || m.value).filter((v) => typeof v === 'string').join(' ');
  const tail = String(li.name || '').split(/\s+[—-]\s+/).slice(1).join(' ');
  return colorFromText(attr) || colorFromText(tail) || colorFromText(li.name);
}

function dot(hex, size = 14) {
  if (!hex) return `<span class="cdot none" style="width:${size}px;height:${size}px"></span>`;
  if (hex === 'clear') return `<span class="cdot clear" style="width:${size}px;height:${size}px"></span>`;
  return `<span class="cdot" style="width:${size}px;height:${size}px;background:${esc(hex)}"></span>`;
}
const itemDot = (it, size) => dot(itemColor(it), size);
const lineDot = (li, size) => dot(lineColor(li), size);

/** Смуга «продано за кольорами» */
function colorStrip(groups) {
  const total = groups.reduce((a, g) => a + g.qty, 0) || 1;
  return `<div class="cstrip">${groups.map((g) => `<span title="${esc(g.name)}: ${g.qty}" style="flex:${g.qty / total};background:${g.hex === 'clear' ? 'repeating-linear-gradient(45deg,#e6e6e6 0 4px,#fff 4px 8px)' : (g.hex || '#d0d0d0')}"></span>`).join('')}</div>`;
}
