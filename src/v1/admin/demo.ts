/* Прототип единой админки (PUBLIC_ADMIN_DEMO=1): копия данных с боя из папки .demo-data (вне git – там персональные
   данные покупателей) встраивается в страницу админки вместе с подменой сервера demo-mock.js. Страница потом
   шифруется замком (scripts/lock-admin.mjs) – без входа данных не видно. Обычная сборка этот модуль не вызывает. */
import fs from 'node:fs';
import path from 'node:path';
import mockSrc from './demo-mock.js?raw';
import { asset } from '../site';
import { stageOf } from './orders-model';
import { anonymizer } from './demo-anon';

const DIR = path.join(process.cwd(), '.demo-data');
const read = (f: string) => JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
const has = (f: string) => fs.existsSync(path.join(DIR, f));

/** Копия с боя целиком (читается один раз за сборку). */
let cache: Record<string, any> | null = null;
export function demoData(): Record<string, any> {
  if (cache) return cache;
  const z = read('zayavki-merged.json');
  const at = fs.statSync(path.join(DIR, 'zayavki-merged.json')).mtime;
  const pv: Record<string, Record<string, number>> = {};
  for (const per of ['week', 'month', 'quarter', 'year']) {
    const raw = read(`pv-${per}.json`);
    pv[per] = {};
    for (const r of raw.data) {
      const p = '/' + String(r.dimensions[0].name).replace(/^\/+|\/+$/g, '');
      pv[per][p] = (pv[per][p] ?? 0) + r.metrics[0];
    }
  }
  // покупатели обезличены (demo-anon.ts): заявки и снимок админки магазина – одним проходом, чтобы имена сходились
  const anon = anonymizer();
  const [orders, shop] = anon([z.orders, read('shop/shop-snap.json')]);
  cache = {
    at: at.toLocaleString('ru-RU', { timeZone: 'Asia/Novosibirsk', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) + ' НСК',
    zayavki: { orders, at: at.toISOString() },
    metrika: read('metrika.json'),
    promo: has('promo.json') ? read('promo.json').promotions : [],
    shop,
    pv,
  };
  return cache;
}

/** Встраиваемый скрипт страницы и цифры для меню. keys – какие части копии нужны странице. */
export function demoBoot(keys: string[]) {
  const d = demoData();
  const orders = d.zayavki.orders as any[];
  const summary = d.shop['/api/admin/orders/summary']?.body ?? {};
  const toShip = Number(summary.paid ?? summary.columns?.paid ?? 0) || orders.filter((o) => o.status === 'paid').length;
  const payload: Record<string, any> = {
    files: {
      'src/data/v1/products.json': asset('v1/_demo/products.json'),
      'src/data/v1/sections.json': asset('v1/_demo/sections.json'),
      'src/data/v1/loyalty.json': asset('v1/_demo/loyalty.json'),
    },
  };
  for (const k of new Set(['zayavki', ...keys])) payload[k] = d[k];
  const json = JSON.stringify(payload).replace(/</g, '\\u003c');
  const newLeads = orders.filter((o) => !o.crm?.test && stageOf(o) === 'new').length;
  return {
    at: d.at as string,
    badges: { leads: newLeads ? String(newLeads) : undefined, orders: toShip ? String(toShip) : undefined, recs: undefined as string | undefined },
    script: `window.__AK_DEMO=${json};\n${mockSrc}`,
  };
}
