/* Акция −20 % на джоггеры (Артём 29.12.2026, до 31.01.2027): node scripts/aktsiya-dzhoggery.mjs on|off [--write]
   on  – у джоггеров без своей скидки 20 % и больше: старая цена = текущая, новая = −20 %; прежние цены – в снимок;
         включает баннер (promo-popup.json).
   off – возвращает цены из снимка (если их с тех пор не меняли в админке) и выключает баннер.
   Без --write только показывает, что изменится. */
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
const dir = new URL('../src/data/v1/', import.meta.url);
const P = new URL('products.json', dir), SNAP = new URL('promo-prices.json', dir), POP = new URL('promo-popup.json', dir);
const [mode, flag] = process.argv.slice(2);
if (mode !== 'on' && mode !== 'off') throw new Error('on или off');
const PCT = 20;
const list = JSON.parse(readFileSync(P, 'utf8'));
const cut = (n) => Math.round((n * (100 - PCT)) / 100);
const enough = (x) => x.priceOld && x.price <= cut(x.priceOld);
const lower = (x) => { if (x.price && !enough(x)) { x.priceOld = Math.max(x.price, x.priceOld ?? 0); x.price = cut(x.priceOld); } };
const pick = (p) => ({ price: p.price, priceOld: p.priceOld, sizes: p.sizes.map((s) => [s.size, s.price, s.priceOld]) });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const snap = existsSync(SNAP) ? JSON.parse(readFileSync(SNAP, 'utf8')) : {};
let n = 0;
for (const p of list) {
  if (mode === 'on') {
    if ((p.kind !== 'Джоггеры' && !/\/joggers\//.test(p.path)) || /^Брюки/.test(p.title)) continue; // «White Summer» – брюки, стоят не в джоггерах
    const was = pick(p);
    lower(p); p.sizes.forEach(lower);
    if (same(was, pick(p))) { console.log('без изменений', p.title, p.price, p.priceOld); continue; }
    snap[p.uid] = { was, now: pick(p) };
    console.log(p.title, was.price, '→', p.price);
  } else {
    const s = snap[p.uid];
    if (!s) continue;
    if (!same(s.now, pick(p))) { console.log('ЦЕНУ МЕНЯЛИ, не трогаю:', p.title); continue; }
    p.price = s.was.price; p.priceOld = s.was.priceOld;
    s.was.sizes.forEach(([, price, old], i) => { p.sizes[i].price = price; p.sizes[i].priceOld = old; });
    console.log(p.title, '→', p.price);
  }
  n++;
}
console.log('изменено:', n);
if (flag === '--write') {
  writeFileSync(P, JSON.stringify(list));
  if (mode === 'on') writeFileSync(SNAP, JSON.stringify(snap, null, 1) + '\n'); else rmSync(SNAP, { force: true });
  writeFileSync(POP, JSON.stringify({ ...JSON.parse(readFileSync(POP, 'utf8')), on: mode === 'on' }, null, 2) + '\n');
}
