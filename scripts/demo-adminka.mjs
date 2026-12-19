// Сборка прототипа единой админки (владелец 19.12.2026: «отрисуй на тестовой, согласуем – потом в бой»).
// Данные – копия с боя в .demo-data (вне git, там персональные данные покупателей): встраиваются в страницы
// админки, страницы шифруются замком (scripts/lock-admin.mjs, входы владельца, СВЕРХ и студии). Сохранение
// выключено подменой сервера (src/v1/admin/demo-mock.js). Бой и сервер не трогаются.
//   node scripts/demo-adminka.mjs <папка-выдачи> <адрес-подпапки>
//   пример: node scripts/demo-adminka.mjs ~/Sites/razbory/alex-krown-adminka-proto-1219 /razbory/alex-krown-adminka-proto-1219
// Админка магазина (Заказы, Клиенты) – из ~/Sites/shop-modules/apps/admin: собирается под подпапку admin-shop/,
// исходники не меняются – после сборки прячется её шапка (меню даёт наша админка) и правятся жёсткие ссылки.
// Картинки товаров и логотип – с публичного показа /alex-krown/ того же домена, чтобы не возить 150 МБ фото.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const [outArg, baseArg] = process.argv.slice(2);
if (!outArg || !baseArg) { console.error('нужно: <папка-выдачи> <адрес-подпапки>'); process.exit(1); }
const OUT = path.resolve(outArg.replace(/^~/, os.homedir()));
const BASE = '/' + baseArg.replace(/^\/+|\/+$/g, '');
const SHOP = path.join(os.homedir(), 'Sites/shop-modules/apps/admin');
const PUBLIC = '/alex-krown'; // публичный показ магазина на том же github.io
const DIST = path.join(ROOT, 'dist');
const run = (cmd, cwd, env = {}) => execSync(cmd, { cwd, stdio: 'inherit', env: { ...process.env, ...env } });
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const edit = (f, fn) => fs.writeFileSync(f, fn(fs.readFileSync(f, 'utf8')));

if (!fs.existsSync(path.join(ROOT, '.demo-data/zayavki-merged.json'))) throw new Error('нет копии с боя в .demo-data');

// 1. админка сайта с данными
run('npx astro build', ROOT, { PUBLIC_ADMIN_DEMO: '1', TILDA_COPY: '0', PUBLIC_BASE: BASE, PUBLIC_SITE_URL: 'https://tema-mail.github.io' });

// 2. админка магазина под подпапку
const SHOP_OUT = path.join(DIST, 'admin-shop');
run(`npx astro build --base ${BASE}/admin-shop/ --outDir ${SHOP_OUT}`, SHOP, { PUBLIC_SHOP_NAME: 'ALEX KROWN' });
const mock = `${BASE}/admin-shop/demo-mock.js`;
fs.copyFileSync(path.join(ROOT, 'src/v1/admin/demo-mock.js'), path.join(SHOP_OUT, 'demo-mock.js'));
const EMBED_CSS = '.topnav{display:none!important}body{background:#f6f7f6}main{padding-top:0}';
for (const f of walk(SHOP_OUT)) {
  if (f.endsWith('.html')) edit(f, (h) => h.replace('<head>', `<head><script src="${mock}"></script><style>${EMBED_CSS}</style>`));
  if (f.endsWith('.js') && !f.endsWith('demo-mock.js')) edit(f, (s) => s.replace(/`\/(orders|customers)\//g, '`' + BASE + '/admin-shop/$1/'));
}

// 3. каталог для «Товаров» (файлы, которые остров читает у сервера через /ak-save/file)
fs.mkdirSync(path.join(DIST, 'v1/_demo'), { recursive: true });
for (const n of ['products', 'sections', 'loyalty']) fs.copyFileSync(path.join(ROOT, `src/data/v1/${n}.json`), path.join(DIST, `v1/_demo/${n}.json`));

// 4. картинки и логотип – с публичного показа
const ADMIN = path.join(DIST, 'v1/admin');
for (const f of walk(ADMIN).filter((x) => x.endsWith('.html'))) {
  edit(f, (h) => h.split(`${BASE}/v1/img`).join(`${PUBLIC}/v1/img`).split(`${BASE}/concepts/`).join(`${PUBLIC}/concepts/`));
}

// 5. замок: без входа страниц и данных не видно
run('node scripts/lock-admin.mjs', ROOT);

// 6. раскладка: только админка, её скрипты и админка магазина
const copy = (from, to) => fs.cpSync(path.join(DIST, from), path.join(OUT, to ?? from), { recursive: true });
for (const d of ['v1/admin', 'v1/_demo', '_astro', 'admin-shop']) fs.rmSync(path.join(OUT, d), { recursive: true, force: true });
copy('v1/admin'); copy('v1/_demo'); copy('_astro'); copy('admin-shop');
const leak = walk(OUT).filter((f) => /\.(html|js|json)$/.test(f) && !f.includes('/_demo/')).filter((f) => /"phone"\s*:\s*"\+?\d/.test(fs.readFileSync(f, 'utf8')));
if (leak.length) throw new Error('в открытом виде телефоны покупателей: ' + leak.join(', '));
console.log(`готово: ${OUT} → https://tema-mail.github.io${BASE}/v1/admin/`);
