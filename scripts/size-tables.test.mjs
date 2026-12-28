/* Размерная сетка у товаров (28.12.2026): новые товары из админки выходили на сайт без сетки, у обуви её не было вовсе. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tableOf, buildTable, TABLE_OPTIONS } from '../src/v1/size-tables.ts';

const read = (f) => JSON.parse(readFileSync(new URL(`../src/data/v1/${f}.json`, import.meta.url), 'utf8'));
const products = read('products'), sections = read('sections');
const secsOf = (uid) => sections.filter((s) => s.path !== 'catalog' && s.uids.includes(uid)).map((s) => s.path);
const S = (...a) => a.map((size) => ({ size, price: 1, priceOld: null }));

/* По живому каталогу – только подсказка в журнал, не отказ: эти тесты идут и при выкладке правок владельца из админки,
   товар без сетки (перчатки, новый раздел) не должен останавливать обновление сайта. */
test('товары без сетки – подсказка', (t) => {
  const no = products.filter((p) => p.sizes?.length && !p.optLabel && p.sizeTable !== 'none' && !tableOf(p, secsOf(p.uid)))
    .filter((p) => !/шапк|бейсболк|гетр|носк|духи|сертификат/i.test(`${p.kind} ${p.title}`));
  if (no.length) t.diagnostic(`без размерной сетки: ${no.map((p) => p.title).join(', ')}`);
});

test('товар с картинкой размеров из Тильды не теряет сетку, даже если его размеров в ней нет', () => {
  assert.equal(tableOf({ title: 'Футболка унисекс (оверсайз)', kind: 'Футболка', sizes: S('L', 'XL'), sizeChart: { name: 'size-stor6335-x' } }, ['catalog/woman/t-shirts']), 'unisex-top');
});

test('обувь, верх и низ – разные сетки', () => {
  assert.equal(tableOf({ title: 'Кроссовки', sizes: S('38', '45') }, ['menshoes']), 'shoes');
  assert.equal(tableOf({ title: 'Худи', kind: 'Худи', sizes: S('S') }, ['catalog/man', 'catalog/man/hoodie']), 'man-top');
  assert.equal(tableOf({ title: 'Джоггеры “Cardiogram Black Woman”', kind: 'Джоггеры', sizes: S('XS') }, ['catalog/woman/joggers']), 'woman-bottom');
  assert.equal(tableOf({ title: 'Платье', kind: 'Платье', sizes: S('XS') }, ['catalog/woman/dresses']), 'woman-full');
  assert.equal(tableOf({ title: 'Кроп топ “Black”', kind: '', sizes: S('S') }, ['catalog/woman']), 'woman-top');
  assert.deepEqual(buildTable('man-top').head, ['Размер', 'RU', 'Грудь, см', 'Талия, см']);
  assert.deepEqual(buildTable('man-bottom').rows[1], ['M', '48-50', '88-92', '98-102']);
  assert.deepEqual(buildTable('shoes').rows[0], ['36', '24']);
});

test('шапки, духи, сертификат и товар без размеров – без сетки', () => {
  assert.equal(tableOf({ title: 'Бейсболка «НЕФТЬ»', kind: 'Бейсболка', sizes: S('S', 'XL') }, ['hats']), null);
  assert.equal(tableOf({ title: 'Гетры унисекс', kind: 'Гетры', sizes: S('36-40') }, ['catalog/man', 'socks']), null);
  assert.equal(tableOf({ title: 'Духи', kind: 'Духи', optLabel: 'Объём', sizes: S('30ml') }, ['perfume']), null);
  assert.equal(tableOf({ title: 'Сумка', kind: 'Сумка', sizes: [] }, ['accessories']), null);
});

test('выбор в админке главнее, «не показывать» убирает, мусор не ломает', () => {
  const p = { title: 'Худи', kind: 'Худи', sizes: S('S'), sizeChart: { name: 'size-stor3730-x' } };
  assert.equal(tableOf({ ...p, sizeTable: 'woman-full' }, ['catalog/man']), 'woman-full');
  assert.equal(tableOf({ ...p, sizeTable: 'none' }, ['catalog/man']), null);
  assert.equal(tableOf({ ...p, sizeTable: 'zzz' }, ['catalog/man']), 'man-top');
  for (const [id] of TABLE_OPTIONS) if (id !== 'none') assert.ok(buildTable(id).rows.every((r) => r.length === buildTable(id).head.length && r.every(Boolean)), id);
});

test('копия товара несёт ту же сетку', () => {
  // так копирует duplicate() в ProductsAdmin: весь товар + «(копия)», те же разделы
  for (const src of [...products, { ...products[0], sizeTable: 'woman-bottom' }]) {
    const copy = { ...JSON.parse(JSON.stringify(src)), uid: '1', title: `${src.title} (копия)`, hidden: true };
    assert.equal(tableOf(copy, secsOf(src.uid)), tableOf(src, secsOf(src.uid)), src.title);
  }
});

test('у топов “abstract” и “TRAPEZE” – своя шкала бренда, без строки с опечаткой', () => {
  assert.equal(tableOf({ title: 'Топ “abstract”', kind: 'Топ', sizes: S('S', 'M'), sizeChart: { name: 'size-stor6436-x' } }, ['catalog/woman/tops']), 'woman2-top');
  assert.deepEqual(buildTable('woman2-top', ['S', 'M']), { ...buildTable('woman2-top'), missing: ['S'] });
  assert.deepEqual(buildTable('woman2-top').rows[1], ['M', '46', '90-94', '68-74']);
});

test('размеры, которых у бренда в сетке нет, названы', () => {
  assert.deepEqual(buildTable('unisex-top', ['S', 'M', 'L']).missing, ['L']);
  assert.deepEqual(buildTable('man-top', ['S', 'XXXL']).missing, ['XXXL']);
});
