/** Размерные сетки – один источник чисел для страницы /size-chart/, карточки товара и админки
    (владелец 28.12.2026: «в товарах нет размерной сетки, как в Тильде было… ботинки свои, верх свой, низ свой»).
    Числа – только бренда (alex-krown.com/size_chart и картинки размеров из Тильды), новых не придумываем.
    Без JSON и Astro – модуль нужен сборке, островам админки и тестам. */
export type Who = 'man' | 'woman' | 'woman2' | 'unisex';
export type Part = 'top' | 'bottom' | 'full';
type Measure = 'bust' | 'waist' | 'hips';

interface Body { title: string; sizes: string[]; ru?: string[]; bust: string[]; waist: string[]; hips?: string[] }
export const BODY: Record<Who, Body> = {
  man: {
    title: 'Мужское', sizes: ['S', 'M', 'L', 'XL', 'XXL'], ru: ['44-46', '48-50', '52-54', '56-58', '60-62'],
    bust: ['88-92', '96-100', '104-108', '112-116', '120-124'],
    waist: ['80-84', '88-92', '96-100', '104-108', '112-116'],
    hips: ['90-94', '98-102', '106-110', '114-118', '122-126'],
  },
  woman: {
    title: 'Женское', sizes: ['XS', 'S', 'M', 'L', 'XL'], ru: ['40', '42', '44', '46', '48'],
    bust: ['80-84', '82-86', '86-90', '90-94', '94-98'],
    waist: ['60-64', '62-66', '66-70', '70-74', '74-80'],
    hips: ['86-90', '90-94', '94-98', '98-102', '102-106'],
  },
  /* своя шкала двух топов (“abstract”, “TRAPEZE”, картинка size-stor6436): M = 46, а не 44. Строку S не показываем –
     на картинке бренда в ней опечатка (грудь и талия «46-48 см»), верных чисел нет */
  woman2: {
    title: 'Женское', sizes: ['XS', 'M', 'L'], ru: ['40-42', '46', '48'],
    bust: ['80-84', '90-94', '94-98'], waist: ['60-66', '68-74', '74-80'], hips: ['86-90', '94-98', '98-104'],
  },
  unisex: { title: 'Унисекс', sizes: ['S', 'M'], bust: ['88-96', '98-104'], waist: ['68-78', '80-90'] },
};
/** обувь: размер RU → длина стельки, см */
export const SHOES: [string, string][] = [
  ['36', '24'], ['37', '24.5'], ['38', '25'], ['39', '26'], ['40', '26.5'],
  ['41', '27.5'], ['42', '28'], ['43', '29'], ['44', '29.5'], ['45', '30.5'],
];
export const SHOES_HOW = [
  'Размер подбирается не по стопе, а по стельке из обуви.',
  'Достаньте стельку из обуви.',
  'Измерьте длину стельки от пятки до самого длинного края.',
  'Сопоставьте получившееся значение со значением в таблице.',
];
export const MEASURE: Record<Measure, [full: string, short: string]> = {
  bust: ['Обхват груди (см)', 'Грудь, см'], waist: ['Обхват талии (см)', 'Талия, см'], hips: ['Обхват бёдер (см)', 'Бёдра, см'],
};

/** Что выбирает владелец в админке. '' (поля нет) – сайт подставит сам, none – сетку не показывать */
export const TABLE_OPTIONS = [
  ['man-top', 'Мужская – верх (грудь, талия)'], ['man-bottom', 'Мужская – низ (талия, бёдра)'], ['man-full', 'Мужская – целиком (костюм, мантия)'],
  ['woman-top', 'Женская – верх (грудь, талия)'], ['woman-bottom', 'Женская – низ (талия, бёдра)'], ['woman-full', 'Женская – целиком (платье, костюм, боди)'],
  ['woman2-top', 'Женская – верх, шкала топов “abstract” и “TRAPEZE” (M = 46)'],
  ['unisex-top', 'Унисекс – верх (только S и M)'], ['unisex-bottom', 'Унисекс – низ (только S и M)'],
  ['shoes', 'Обувь (длина стельки)'], ['none', 'Не показывать'],
] as const;
export type TableId = (typeof TABLE_OPTIONS)[number][0];
const IDS = new Set<string>(TABLE_OPTIONS.map(([id]) => id));
export const tableLabel = (id: string | null) => TABLE_OPTIONS.find(([x]) => x === id)?.[1] ?? 'нет сетки';

/** картинки размеров из Тильды → чья таблица. 3238 и 3665 – одна и та же женская, у 6436 шкала своя */
const LEGACY: [string, Who][] = [
  ['size-stor3730', 'man'], ['size-stor3238', 'woman'], ['size-stor6436', 'woman2'], ['size-stor3665', 'woman'], ['size-stor6335', 'unisex'],
];
/** шапки, носки, духи, сумки, сертификаты – сетка одежды к ним не подходит */
const SKIP = /шапк|бейсболк|кепк|панам|гетр|носк|носоч|духи|парфюм|сумк|рюкзак|резинк|ремень|сертификат/i;
const SKIP_SEC = /^(hats|socks|perfume|accessories)(\/|$)/;
const SHOE = /кроссовк|ботин|ботильон|кеды|туфл|сапог|сандал|слипон|обувь/i;
const FULL = /костюм|плать|комбинезон|боди|манти|туник|накидк/i;
const BOTTOM = /брюк|джог+ер|шорт|бридж|юбк|лосин|легг?инс|штан|джинсы/i;
const TOP = /худи|футболк|майк|лонгслив|свитшот|пуловер|джемпер|свитер|рубашк|водолазк|топ(?![а-яё])|куртк|бомбер|жакет|пиджак|жилет|тренч|пальто|пуховик|корсет/i;
const FULL_SEC = /\/(costumes|dresses|overalls|bodysuit|robes|tunics|capes)$/;
const BOTTOM_SEC = /\/(trousers|joggers|shorts|breeches|skirts|leggings)$/;

export interface SizedProduct {
  title: string; kind?: string; path?: string; optLabel?: string;
  sizes: { size: string }[]; sizeChart?: { name: string } | null; sizeTable?: string;
}
const norm = (s: string) => s.trim().toUpperCase();

function partOf(p: SizedProduct, secs: string[]): Part {
  /* вид товара точнее названия, название точнее раздела */
  for (const t of [p.kind ?? '', p.title]) {
    if (FULL.test(t)) return 'full';
    if (BOTTOM.test(t)) return 'bottom';
    if (TOP.test(t)) return 'top';
  }
  return secs.some((s) => FULL_SEC.test(s)) ? 'full' : secs.some((s) => BOTTOM_SEC.test(s)) ? 'bottom' : 'top';
}
function whoOf(p: SizedProduct, secs: string[]): Who | null {
  const legacy = LEGACY.find(([n]) => p.sizeChart?.name.startsWith(n));
  if (legacy) return legacy[1];
  if (/унисекс|unisex/i.test(p.title)) return 'unisex';
  /* без lookbehind: Safari старше 16.4 на нём не открывает всю админку */
  if (/женск|(^|[^a-z])(woman|women|lady)([^a-z]|$)/i.test(p.title)) return 'woman';
  if (/мужск|(^|[^a-z])(man|men)([^a-z]|$)/i.test(p.title)) return 'man';
  const all = secs.length ? secs : [p.path?.split('/tproduct/')[0] ?? ''];
  const man = all.some((s) => /^catalog\/man(\/|$)/.test(s)), woman = all.some((s) => /^catalog\/woman(\/|$)/.test(s));
  return man && woman ? 'unisex' : man ? 'man' : woman ? 'woman' : null;
}
/** Сетка товара: выбор в админке → картинка бренда из Тильды → сами по виду товара и разделам.
    secs – пути разделов, где стоит товар. null – сетки нет. */
export function tableOf(p: SizedProduct, secs: string[]): TableId | null {
  if (p.sizeTable && IDS.has(p.sizeTable)) return p.sizeTable === 'none' ? null : (p.sizeTable as TableId);
  const sizes = p.sizes.map((s) => norm(s.size)).filter(Boolean);
  const what = p.kind || p.title;
  if (!sizes.length || p.optLabel || SKIP.test(what)) return null;
  if (SHOE.test(what) || secs.some((s) => /shoes(\/|$)/.test(s))) return sizes.some((s) => SHOES.some(([ru]) => ru === s)) ? 'shoes' : null;
  if (secs.length && secs.every((s) => SKIP_SEC.test(s))) return null;
  const who = whoOf(p, secs);
  /* у товара с картинкой из Тильды сетка остаётся всегда, у нового – если в ней есть хоть один его размер */
  if (!who || (!p.sizeChart && !sizes.some((s) => BODY[who].sizes.includes(s)))) return null;
  const part = partOf(p, secs);
  if (who === 'woman2') return 'woman2-top';
  return (who === 'unisex' ? `unisex-${part === 'bottom' ? 'bottom' : 'top'}` : `${who}-${part}`) as TableId;
}

export interface SizeTable { id: TableId; title: string; head: string[]; rows: string[][]; missing: string[] }
/** Готовая таблица: строка – размер, столбцы – замеры (узкая, помещается на телефон без прокрутки вбок).
    missing – размеры товара, которых в сетке бренда нет. */
export function buildTable(id: TableId, productSizes: string[] = []): SizeTable | null {
  if (id === 'none') return null;
  let title = 'Обувь', head = ['Размер RU', 'Длина стельки, см'], rows: string[][] = SHOES.map((r) => [...r]);
  if (id !== 'shoes') {
    const [who, part] = id.split('-') as [Who, Part];
    const b = BODY[who];
    const cols = (part === 'top' ? ['bust', 'waist'] : part === 'bottom' ? ['waist', 'hips'] : ['bust', 'waist', 'hips']).filter((m) => b[m as Measure]) as Measure[];
    title = `${b.title}${part === 'top' ? ' – верх' : part === 'bottom' ? ' – низ' : ''}`;
    head = ['Размер', ...(b.ru ? ['RU'] : []), ...cols.map((m) => MEASURE[m][1])];
    rows = b.sizes.map((s, i) => [s, ...(b.ru ? [b.ru[i]] : []), ...cols.map((m) => b[m]![i])]);
  }
  const have = new Set(rows.map((r) => r[0]));
  return { id, title, head, rows, missing: productSizes.map(norm).filter((s) => s && !have.has(s)) };
}
