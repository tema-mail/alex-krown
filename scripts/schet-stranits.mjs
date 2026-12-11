/**
 * Число страниц сайта в ЛК («Страницы сайта: N страниц») – по готовой сборке, а не по списку в коде.
 *
 * Правило владельца (11.12.2026): «весь фронтенд мы считаем; бэкенд, админки, личные кабинеты не надо –
 * только сам сайт». Раньше число складывалось из списка в src/pages/v1/admin/index.astro и отставало:
 * в ЛК 275, на бою 298 – новые страницы в список никто не добавлял.
 *
 * Что считаем: каждую HTML-страницу магазина в dist/v1 (…/index.html) и страницу 404.
 * Что не считаем: админку (admin/), личный кабинет (account/), страницы-перенаправления со старых
 * адресов (meta refresh – это не страницы, а 301 для старых ссылок Тильды), копию Тильды и концепты
 * вне dist/v1.
 *
 * Что делает: ставит число в шапку раздела «Страницы» (dist/v1/admin/index.html) и дописывает туда
 * группу «Другие страницы сайта» – страницы из сборки, которых нет в списке раздела. Новая страница
 * попадает и в число, и в список сама. Список всех страниц – dist/v1/admin/stranitsy.json.
 *
 * Запуск – часть `npm run build` (после astro build, до замка lock-admin.mjs). Отдельно:
 *   node scripts/schet-stranits.mjs [папка dist]
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = process.argv[2] || join(ROOT, 'dist');
const SHOP = join(DIST, 'v1');
const ADMIN = join(SHOP, 'admin', 'index.html');
/** папки магазина, которые не сайт: админка и личный кабинет */
const NE_SAYT = new Set(['admin', 'account']);

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const unesc = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/** HTML-страницы магазина: путь от корня магазина ('' – главная) и файл */
export function stranitsy(shop = SHOP, dist = DIST) {
  const out = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) {
        if (dir === shop && NE_SAYT.has(e.name)) continue;
        walk(p);
      } else if (e.name === 'index.html') {
        const html = readFileSync(p, 'utf8');
        if (/<meta[^>]+http-equiv=["']?refresh/i.test(html)) continue; // перенаправление со старого адреса
        out.push({ path: relative(shop, dirname(p)).split(sep).join('/'), html });
      }
    }
  };
  walk(shop);
  const p404 = join(dist, '404.html');
  if (existsSync(p404)) out.push({ path: '404', html: readFileSync(p404, 'utf8'), file404: true });
  return out.map(({ path, html, file404 }) => {
    const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1];
    const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
    const name = unesc(((h1 || title || path || 'Главная').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim());
    return { path, name, file404: !!file404 };
  }).sort((a, b) => a.path.localeCompare(b.path));
}

/** путь страницы из ссылки раздела «Страницы» без корня магазина base: /alex-krown/v1/catalog/x/ → catalog/x
    (base – ссылка «Открыть сайт»: /v1/ локально, /alex-krown/v1/ на Pages, / на бою) */
const norm = (href, base) => {
  let p = decodeURI(href).replace(/^https?:\/\/[^/]+/, '');
  if (p.startsWith(base)) p = p.slice(base.length);
  return p.replace(/^\/|\/$/g, '');
};

export function vpisat(html, pages) {
  const n = pages.length;
  const sklon = n % 10 === 1 && n % 100 !== 11 ? 'страница' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'страницы' : 'страниц';
  const re = /(<span class="muted">)\d+ страниц[аы]?/;
  if (!re.test(html)) throw new Error('в разделе «Страницы» нет строки «N страниц» – разметка index.astro поменялась');
  html = html.replace(re, `$1${n} ${sklon}`);

  const base = unesc(html.match(/<a class="btn" href="([^"]*)"[^>]*>Открыть сайт/)?.[1] || '/v1/');
  const est = new Set([...html.matchAll(/class="purl" href="([^"]+)"/g)].map((m) => norm(unesc(m[1]), base)));
  const novye = pages.filter((p) => !est.has(p.path));
  if (novye.length) {
    const href = (p) => (p.file404 ? '/404.html' : base + (p.path ? p.path + '/' : ''));
    const rows = novye.map((p) =>
      `<div class="prow"><span></span><span class="pname">${esc(p.name)}</span><a class="purl" href="${esc(href(p))}" target="_blank">${esc(href(p))}</a><span class="pkind">${p.file404 ? 'Техническая' : 'Страница'}</span></div>`).join('');
    const group = `<div class="pgroup">Другие страницы сайта <span>${novye.length}</span></div>${rows}`;
    const end = html.lastIndexOf('</div></main>');
    if (end < 0) throw new Error('в разделе «Страницы» не найден конец списка');
    html = html.slice(0, end) + group + html.slice(end);
  }
  return { html, novye };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (!existsSync(SHOP)) { console.error('Нет dist/v1 – сначала astro build.'); process.exit(1); }
  const pages = stranitsy();
  writeFileSync(join(SHOP, 'admin', 'stranitsy.json'), JSON.stringify({ vsego: pages.length, stranitsy: pages.map(({ path, name }) => ({ path, name })) }));
  if (!existsSync(ADMIN)) { console.log(`страниц сайта: ${pages.length} (раздела «Страницы» в сборке нет – число не вписано)`); process.exit(0); }
  const { html, novye } = vpisat(readFileSync(ADMIN, 'utf8'), pages);
  writeFileSync(ADMIN, html);
  console.log(`страниц сайта: ${pages.length} → ЛК «Страницы»; не было в списке раздела: ${novye.length}${novye.length ? ' – ' + novye.map((p) => '/' + p.path).join(', ') : ''}`);
}
