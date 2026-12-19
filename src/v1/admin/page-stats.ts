/* Цифры страницы для раздела «Страницы сайта» (владелец 19.12.2026): заходы из Метрики и заявки/продажи по товарам
   в заказе. Карточка – заказы с этим товаром; раздел – сумма своих товаров (заказ с двумя товарами раздела – один
   раз); главная и текстовые страницы – прочерк. Заходы – просмотры нового адреса плюс старого тильдовского
   (/…/tproduct/<номер>-…), пока Яндекс ещё водит на старые. Четыре периода: неделя, месяц, квартал, год.
   Сейчас цифры есть только в прототипе (PUBLIC_ADMIN_DEMO=1, копия с боя); в обычной сборке – null. */
import { allProducts, pagePath } from '../site';
import { trimPath } from '../urls';
import { demoData } from './demo';
import { isPaid, splitSize } from './orders-model';

export const PERIODS = ['week', 'month', 'quarter', 'year'] as const;
const DAYS = [7, 30, 91, 365];
/** [неделя, месяц, квартал, год] */
export type Four = [number, number, number, number];
export interface Cell { v: Four; l: Four | null; s: Four | null }

const zero = (): Four => [0, 0, 0, 0];

export function pageStats() {
  if (import.meta.env.PUBLIC_ADMIN_DEMO !== '1') return null;
  const d = demoData();
  const pv = d.pv as Record<string, Record<string, number>>;
  // тестовые заказы (галочка «тест» в Заявках) не считаем – как в самих Заявках и Продажах
  const orders = (d.zayavki.orders as any[]).filter((o) => !o.crm?.test);
  const now = Math.max(...orders.map((o) => Date.parse(o.placedAt)), Date.parse(d.zayavki.at));
  const byTitle = new Map(allProducts.map((p) => [p.title.trim().toLowerCase(), p.uid]));
  /** заказы товара: uid → [номер заказа, индексы периодов, оплачен] */
  const ordersOf = new Map<string, { num: string; age: number; paid: boolean }[]>();
  for (const o of orders) {
    const age = (now - Date.parse(o.placedAt)) / 864e5;
    const uids = new Set(o.items.map((i: any) => byTitle.get(splitSize(i.title).title.trim().toLowerCase())).filter(Boolean));
    for (const u of uids) {
      if (!ordersOf.has(u as string)) ordersOf.set(u as string, []);
      ordersOf.get(u as string)!.push({ num: o.num, age, paid: isPaid(o) && o.crm?.status !== 'return' && o.crm?.status !== 'cancelled' });
    }
  }
  const views = (paths: string[]): Four => {
    const keys = new Set(paths.map((p) => '/' + trimPath(p)));
    return PERIODS.map((per) => [...keys].reduce((a, k) => a + (pv[per]?.[k === '/' ? '/' : k] ?? 0), 0)) as Four;
  };
  const count = (list: { num: string; age: number; paid: boolean }[], paidOnly: boolean): Four => {
    const out = zero();
    DAYS.forEach((days, i) => {
      out[i] = new Set(list.filter((x) => x.age <= days && (!paidOnly || x.paid)).map((x) => x.num)).size;
    });
    return out;
  };
  const product = (uid: string): Cell => {
    const p = allProducts.find((x) => x.uid === uid)!;
    const list = ordersOf.get(uid) ?? [];
    return { v: views([pagePath(p.path), p.path]), l: count(list, false), s: count(list, true) };
  };
  /** раздел: его страница + страницы товаров по заходам, заказы – уникальные по своим товарам */
  const section = (path: string, uids: string[]): Cell => {
    const own = views([pagePath(path), path]);
    const v = uids.reduce((a, u) => { const c = product(u).v; return a.map((x, i) => x + c[i]) as Four; }, own);
    const list = uids.flatMap((u) => ordersOf.get(u) ?? []);
    return { v, l: count(list, false), s: count(list, true) };
  };
  const plain = (path: string): Cell => ({ v: views([pagePath(path), path]), l: null, s: null });
  const all = (): { v: Four; l: Four; s: Four; rub: Four } => {
    const v = PERIODS.map((per) => Object.values(pv[per] ?? {}).reduce((a, x) => a + x, 0)) as Four;
    const l = zero(), s = zero(), rub = zero();
    DAYS.forEach((days, i) => {
      for (const o of orders) {
        if ((now - Date.parse(o.placedAt)) / 864e5 > days) continue;
        l[i]++;
        if (isPaid(o) && o.crm?.status !== 'return' && o.crm?.status !== 'cancelled') { s[i]++; rub[i] += Number(o.total) || 0; }
      }
    });
    return { v, l, s, rub };
  };
  return { product, section, plain, all };
}

/** Что считает магазин (владелец 19.12.2026): с эквайрингом – только «Продажи» (оплаченные заказы), без эквайринга –
    только «Заявки». ALEX KROWN принимает оплату на сайте; сайт без эквайринга собирается с PUBLIC_SHOP_ACQUIRING=0. */
export const MODE: 'sales' | 'leads' = import.meta.env.PUBLIC_SHOP_ACQUIRING === '0' ? 'leads' : 'sales';
export const MODE_NAME = MODE === 'sales' ? 'Продажи' : 'Заявки';
