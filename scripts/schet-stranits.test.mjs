// Число страниц в ЛК – по сборке: сайт считаем, админку, кабинет и перенаправления – нет (владелец 11.12.2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { stranitsy, vpisat } from './schet-stranits.mjs';

function sborka() {
  const dist = mkdtempSync(join(tmpdir(), 'ak-stranitsy-'));
  const put = (p, html) => { mkdirSync(join(dist, 'v1', p), { recursive: true }); writeFileSync(join(dist, 'v1', p, 'index.html'), html); };
  put('', '<title>Главная</title>');
  put('catalog/man', '<h1>Мужское</h1>');
  put('novaya', '<h1>Новая страница</h1>');
  put('admin', '<span class="muted">1 страниц</span>');
  put('admin/products', '<h1>Товары</h1>');
  put('account', '<h1>Кабинет</h1>');
  put('privatepolicy', '<meta http-equiv="refresh" content="0;url=/v1/privacy-policy/">');
  writeFileSync(join(dist, '404.html'), '<h1>Нет такой страницы</h1>');
  return dist;
}

test('считает сайт и 404, не считает админку, кабинет и перенаправления', () => {
  const dist = sborka();
  const p = stranitsy(join(dist, 'v1'), dist).map((x) => x.path);
  assert.deepEqual(p, ['', '404', 'catalog/man', 'novaya']);
});

test('вписывает число и дописывает страницы, которых нет в списке раздела', () => {
  const dist = sborka();
  const pages = stranitsy(join(dist, 'v1'), dist);
  const html = '<main><div class="tools"><h1>Страницы сайта</h1><span class="muted">275 страниц</span><a class="btn" href="/v1/" target="_blank">Открыть сайт ↗</a></div><div>'
    + '<a class="purl" href="/v1/">x</a><a class="purl" href="/v1/catalog/man/">x</a></div></main>';
  const r = vpisat(html, pages);
  assert.match(r.html, /<span class="muted">4 страницы<\/span>/);
  assert.deepEqual(r.novye.map((x) => x.path), ['404', 'novaya']);
  assert.match(r.html, /Другие страницы сайта <span>2<\/span>.*Новая страница.*<\/div><\/main>$/);
});

test('на Pages (/alex-krown/v1/) и на бою (/) список узнаёт свои страницы', () => {
  const dist = sborka();
  const pages = stranitsy(join(dist, 'v1'), dist);
  for (const base of ['/alex-krown/v1/', '/']) {
    const html = `<main><span class="muted">1 страниц</span><a class="btn" href="${base}" target="_blank">Открыть сайт ↗</a><div>`
      + `<a class="purl" href="${base}">x</a><a class="purl" href="${base}catalog/man/">x</a><a class="purl" href="https://alex-krown.com${base}novaya/">x</a></div></main>`;
    assert.deepEqual(vpisat(html, pages).novye.map((x) => x.path), ['404'], base);
  }
});

test('без строки «N страниц» падает, а не молчит', () => {
  assert.throws(() => vpisat('<main></main>', []), /нет строки/);
});
