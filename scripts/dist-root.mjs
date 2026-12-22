/**
 * Сборка боевой папки сайта для домена бренда.
 *
 *   PUBLIC_BASE=/ PUBLIC_SITE_URL=https://alex-krown.com PUBLIC_LOYALTY=api \
 *   PUBLIC_METRIKA_ID=112281637 PUBLIC_SHOP_ROOT=1 TILDA_COPY=0 npm run build
 *   node scripts/dist-root.mjs
 *
 * Astro собирает магазин в dist/v1/ (страницы лежат в src/pages/v1/). На домене бренда магазин
 * отдаётся из корня: PUBLIC_SHOP_ROOT=1 убирает /v1 из адресов, а этот скрипт переносит страницы
 * dist/v1/* → dist/ и убирает из папки всё, чего на домене быть не должно.
 *
 * Чего скрипт НЕ трогает:
 *  – файлы из public/v1/ (фото товаров, картинки «О бренде», админка): код просит их по адресу
 *    /v1/… (asset('v1/img/…') в site.ts), перенос порвал бы картинки;
 *  – public/concepts/img и public/concepts/video: оттуда главная магазина берёт логотип и видео
 *    первого экрана. Сами страницы концептов удаляются – это рабочие материалы.
 *
 * Админку сайта (/v1/admin/) шифрует scripts/lock-admin.mjs логином и паролём владельца. Без них
 * папка из боевой сборки удаляется, иначе кабинет уехал бы на домен открытым.
 */
import { copyFileSync, existsSync, readdirSync, renameSync, rmSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const SHOP = join(DIST, 'v1');

if (!existsSync(SHOP)) {
  console.error('Нет dist/v1 – сначала сборка. Папка боевого сайта не собрана.');
  process.exit(1);
}

/** все файлы каталога, путями относительно него */
function filesOf(dir, base = dir, out = []) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) filesOf(p, base, out);
    else out.push(relative(base, p));
  }
  return out;
}

/* Копия Тильды и заглушка заявок – только для показа */
for (const p of ['_t', 'no-leads.js']) rmSync(join(DIST, p), { recursive: true, force: true });
/* Страница выбора версий, карта адресов и «Подиум» – рабочие материалы */
for (const p of ['karta', 'new', 'index.html']) rmSync(join(DIST, p), { recursive: true, force: true });
/* Страницы концептов – тоже материалы, а картинки и видео оттуда нужны главной магазина */
const concepts = join(DIST, 'concepts');
if (existsSync(concepts)) {
  for (const n of readdirSync(concepts)) {
    if (n === 'img' || n === 'video') continue;
    rmSync(join(concepts, n), { recursive: true, force: true });
  }
}

/* Файлы из public/v1/ остаются по адресам /v1/… – остальное из dist/v1 переезжает в корень */
const assets = new Set(filesOf(join(ROOT, 'public/v1')));
let moved = 0;
for (const rel of filesOf(SHOP)) {
  if (assets.has(rel)) continue;
  const from = join(SHOP, rel);
  const to = join(DIST, rel);
  if (existsSync(to)) {
    /* имя занято корневым маршрутом (robots.txt): корневой важнее – у него верные Sitemap и Disallow */
    rmSync(from, { force: true });
    continue;
  }
  mkdirSync(dirname(to), { recursive: true });
  renameSync(from, to);
  moved++;
}
/* опустевшие папки под dist/v1 убираем, сами файлы public/v1 остаются */
(function dropEmpty(dir) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (!statSync(p).isDirectory()) continue;
    dropEmpty(p);
    if (readdirSync(p).length === 0) rmSync(p, { recursive: true, force: true });
  }
})(SHOP);

/* Разделы статистики, которых нет в боевой админке (Артём 22.12.2026: как в прежней – SEO, ИИ видимость, Поведение,
   Рекомендации не нужны; данные у них только в прототипе), на бой не едут – иначе по прямому адресу видна пустая страница */
for (const base of [join(DIST, 'admin'), join(SHOP, 'admin')]) {
  for (const p of ['seo', 'ai', 'behavior', 'recs']) rmSync(join(base, p), { recursive: true, force: true });
}

/* Админка без замка на домен не едет: её страницы переезжают в dist/admin, сейфы остаются в dist/v1/admin */
if (!(process.env.ADMIN_LOGIN && process.env.ADMIN_PASS)) {
  let had = false;
  for (const p of [join(DIST, 'admin'), join(SHOP, 'admin')]) {
    if (!existsSync(p)) continue;
    rmSync(p, { recursive: true, force: true });
    had = true;
  }
  if (had) console.log('admin удалена: нет ADMIN_LOGIN и ADMIN_PASS – закрыть замком (scripts/lock-admin.mjs) и собрать заново');
}

/* Иконки в корне: браузеры и поисковики просят /favicon.ico и /apple-touch-icon.png сами, не читая <link>.
   Сам файл лежит в public/v1 (ссылки в разметке ведут туда) – в корень кладём его копии. */
const ICON = join(ROOT, 'public/v1/favicon.png');
if (existsSync(ICON)) {
  for (const name of ['favicon.ico', 'favicon.png', 'apple-touch-icon.png']) copyFileSync(ICON, join(DIST, name));
  console.log('иконки в корне: favicon.ico, favicon.png, apple-touch-icon.png');
}

writeFileSync(join(DIST, '.nojekyll'), '');
const pages = filesOf(DIST).filter((f) => f.endsWith('index.html')).length;
console.log(`боевая папка dist/: страниц ${pages}, перенесено из v1/ файлов ${moved}`);
