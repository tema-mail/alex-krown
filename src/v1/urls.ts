/** Адреса разделов «каталог/раздел/подраздел» (владелец 17.11.2026): разделы, которые в данных лежат в корне
    (hats, menshoes…), на сайте живут внутри каталога – /catalog/hats/. Без JSON – модуль нужен и островам. */
export const TOP_SECTIONS = new Set(['accessories', 'hats', 'menshoes', 'womenshoes', 'perfume', 'socks', 'sale', 'firmware']);
export const trimPath = (p: string) => p.replace(/^\/+|\/+$/g, '');
export function sectionUrl(path: string) {
  const p = trimPath(path);
  return TOP_SECTIONS.has(p.split('/')[0]) ? `catalog/${p}` : p;
}
/** Хвост адреса товара – название без номера Тильды: 296025952292-beisbolka-… → beisbolka-… */
export const productSlug = (path: string) => trimPath(path).split('/').pop()!.replace(/^\d+-/, '');

/* Адрес товара на сайте – один расчёт для сайта (site.ts) и админки (кнопка «Открыть на сайте», 13.12.2026:
   кнопка вела на тильдовский путь /…/tproduct/<номер>-…, а такие адреса после 17.11 открываются только
   через старую таблицу перенаправлений – новые и переложенные товары давали 404). */
type UProduct = { uid: string; path: string; hidden?: boolean };
type USection = { path: string; uids: string[] };
/** Самый узкий раздел товара: сначала раздел из пути товара и его подразделы, нет – любой; «Каталог» и «Скидки» не в счёт.
    secs – разделы только с видимыми товарами. */
export function homeSectionOf<S extends USection>(p: UProduct, secs: S[]): S | undefined {
  const origin = p.path.split('/tproduct/')[0];
  const all = secs.filter((s) => s.uids.includes(p.uid) && s.path !== 'catalog' && s.path !== 'sale');
  const mine = all.filter((s) => s.path === origin || s.path.startsWith(origin + '/'));
  const own = mine.length ? mine : all;
  return [...own].sort((a, b) => b.path.split('/').length - a.path.split('/').length || a.uids.length - b.uids.length)[0];
}
/** Путь из данных → путь на сайте (без слэшей по краям) для всех товаров, скрытых тоже.
    Совпадение адреса с разделом или другим товаром – суффикс -2, -3. */
export function productUrlMap(all: UProduct[], secsRaw: USection[]): Map<string, string> {
  const visible = new Set(all.filter((p) => !p.hidden).map((p) => p.uid));
  const secs = secsRaw.map((s) => ({ ...s, uids: s.uids.filter((u) => visible.has(u)) }));
  const used = new Set(secs.map((s) => sectionUrl(s.path)));
  const out = new Map<string, string>();
  for (const p of all) {
    const home = p.hidden ? undefined : homeSectionOf(p, secs);
    const base = home ? sectionUrl(home.path) : sectionUrl(p.path.split('/tproduct/')[0]);
    const slug = productSlug(p.path);
    let url = `${base}/${slug}`;
    for (let k = 2; used.has(url); k++) url = `${base}/${slug}-${k}`;
    used.add(url);
    out.set(trimPath(p.path), url);
  }
  return out;
}
