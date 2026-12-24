// Админка магазина внутри единой админки KROWN (Артём 22.12.2026: «одну админку, а не две», «один вход на всё»).
// Правит ГОТОВУЮ сборку админки магазина (shop-modules/apps/admin – исходники не меняются, основа для других магазинов):
// в каждую страницу – внешние embed/krown.css и embed/krown.js (CSP магазина: script-src 'self', style-src 'self' –
// встроенные <style>/<script> там не работают). Вне фрейма ничего не меняется: та же админка по своему адресу.
// Отдельной вкладкой: заказы, клиенты и главная перекидывают на ту же страницу единой админки (первый origin), ?direct=1 – нет.
// Во фрейме разрешённого родителя: вид KROWN (шрифты свои – font-src 'self'), тема – от родителя сообщением, шапка магазина
// без вкладок и бренда (меню даёт родитель), «Сменить пароль», «Приложение для входа», «Выйти», «Выйти везде» остаются.
// Один вход: родитель передаёт пару логин/пароль замка админки сайта, фрейм сам входит в магазин (/api/admin/login, тот же
// origin – проверка Origin магазина проходит). Не подошла или нужен код 2FA – обычная форма входа магазина, один раз.
//   node scripts/shop-embed.mjs <папка-сборки-админки-магазина> <origin родителя>[,<origin>…] [домен-почты]
//   домен-почты (deford.ru): логин замка без «@» (super_admin) пробуется в магазине как почта super_admin@deford.ru –
//   у СВЕРХ админа пароль в магазине тот же, а магазин принимает только почту (проверено 22.12.2026).
//   пример: node scripts/shop-embed.mjs /tmp/admin-dist https://alex-krown.com,https://crown.deford.ru
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const [distArg, originsArg, domainArg = ''] = process.argv.slice(2);
const DOMAIN = domainArg.replace(/^@/, '');
if (DOMAIN && !/^[\w.-]+\.[a-z]{2,}$/i.test(DOMAIN)) throw new Error('домен почты вида deford.ru');
if (!distArg || !originsArg) { console.error('нужно: <папка-сборки> <origin,…>'); process.exit(1); }
const DIST = path.resolve(distArg);
const ORIGINS = originsArg.split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean);
if (!ORIGINS.every((o) => /^https?:\/\/[\w.-]+(:\d+)?$/.test(o))) throw new Error('origin вида https://домен');
if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error('в папке нет index.html – это не сборка админки магазина');
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const OUT = path.join(DIST, 'embed');
fs.mkdirSync(path.join(OUT, 'fonts'), { recursive: true });

// шрифты сайта (Montserrat Variable, Playfair Display 400 и курсив) – кириллица и латиница
const NM = path.join(ROOT, 'node_modules');
const FONTS = [
  ['Montserrat Variable', '@fontsource-variable/montserrat/files/montserrat-cyrillic-wght-normal.woff2', 'normal', '100 900', 'U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116'],
  ['Montserrat Variable', '@fontsource-variable/montserrat/files/montserrat-latin-wght-normal.woff2', 'normal', '100 900', 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'],
  ['Playfair Display', '@fontsource/playfair-display/files/playfair-display-cyrillic-400-normal.woff2', 'normal', '400', 'U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116'],
  ['Playfair Display', '@fontsource/playfair-display/files/playfair-display-latin-400-normal.woff2', 'normal', '400', 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'],
  ['Playfair Display', '@fontsource/playfair-display/files/playfair-display-cyrillic-400-italic.woff2', 'italic', '400', 'U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116'],
  ['Playfair Display', '@fontsource/playfair-display/files/playfair-display-latin-400-italic.woff2', 'italic', '400', 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'],
];
const faces = FONTS.map(([family, file, style, weight, range]) => {
  fs.copyFileSync(path.join(NM, file), path.join(OUT, 'fonts', path.basename(file)));
  return `@font-face{font-family:'${family}';font-style:${style};font-display:swap;font-weight:${weight};src:url(fonts/${path.basename(file)}) format('woff2');unicode-range:${range}}`;
}).join('\n');

// переменные – как у каркаса KrownShell (.kr) и слоя разделов (--amb)
const VARS = `html.kt{--bg:#0b0b0b;--bg2:#121212;--card:#161616;--line:rgba(244,244,242,.09);--line2:rgba(244,244,242,.16);--tx:#f4f4f2;--soft:#c9c9c4;--mute:#8d8d88;--hi:rgba(255,255,255,.06);--acc:#f4f4f2;--warn:#e9a8a0;--ok:#a9d4b1;--amb:#d8b46a;--ease:cubic-bezier(.16,1,.3,1);--spring:cubic-bezier(.32,.72,0,1);--serif:'Playfair Display','Times New Roman',serif;--sans:'Montserrat Variable','Montserrat',sans-serif}
html.kt[data-theme=light]{--bg:#f4f4f2;--bg2:#ebebe7;--card:#fbfbf9;--line:rgba(13,13,13,.08);--line2:rgba(13,13,13,.14);--tx:#0d0d0d;--soft:#3a3a38;--mute:#77776f;--hi:rgba(255,255,255,.9);--acc:#0d0d0d;--warn:#a8473b;--ok:#2f7a45;--amb:#8a6420}`;
// шапка магазина во фрейме скрыта целиком (Артём 24.12.2026, мобилка, пункт 4): меню даёт родитель, а «Сменить пароль»,
// «Приложение для входа», «Выйти», «Выйти везде» – в его меню «≡» (ShopFrame.astro), нажатие приходит сюда сообщением ak-cmd.
// Плитки «Заказов» – в одну строку (пункт 7); «Выручка за месяц» скрыта: выручка одна – в «Продажах», по их правилу
// (без тестовых заказов, возвратов и отмен; пункт 11).
const FRAME = `html.kt,html.kt body{background:var(--bg)!important;color:var(--tx);font-family:var(--sans)}
html.kt .topnav{display:none!important}
html.kt main{padding-top:16px}
html.kt .kpi .panel:nth-child(4){display:none}
html.kt .kpi{grid-template-columns:repeat(3,minmax(0,1fr))}
@media(max-width:700px){html.kt main{padding-top:10px}html.kt .kpi{gap:8px;margin-bottom:12px}html.kt .kpi .panel{padding:10px 12px;border-radius:14px}html.kt .kpi p{font-size:10.5px;line-height:1.25;margin:0 0 4px}html.kt .kpi b{font-size:18px}}
html.kt-wait body{visibility:hidden}`;
const SHOP_CSS = fs.readFileSync(path.join(ROOT, 'src/styles/admin-krown-shop.css'), 'utf8');
fs.writeFileSync(path.join(OUT, 'krown.css'), `/* СГЕНЕРИРОВАНО scripts/shop-embed.mjs (alex-krown) – вид KROWN админки магазина во фрейме единой админки */\n${faces}\n${VARS}\n${FRAME}\n${SHOP_CSS}`);

const JS = `/* СГЕНЕРИРОВАНО scripts/shop-embed.mjs (alex-krown): админка магазина во фрейме единой админки KROWN */
(function () {
  var OK = ${JSON.stringify(ORIGINS)}, DOM = ${JSON.stringify(DOMAIN)}, d = document.documentElement;
  // открыли магазин отдельной вкладкой (старая ссылка, закладка) – на ту же страницу внутри единой админки: там меню и путь
  // назад (Артём 24.12.2026, пункт 1 мануала мобилки). ?direct=1 – остаться здесь; вход по ссылке из письма (/reset/) не трогаем
  if (window.top === window) {
    var q = new URLSearchParams(location.search), p = location.pathname, home = OK[0] + '/admin/shop/';
    if (q.get('direct') === '1') return;
    var id = q.get('id'), to = /^\\/orders\\/?$/.test(p) ? home + 'orders/' + (/^#[1-9]\\d{0,17}$/.test(location.hash) ? location.hash : '')
      : /^\\/customers\\/card\\/?$/.test(p) && id && /^[1-9]\\d{0,17}$/.test(id) ? home + 'clients/?id=' + id
      : /^\\/(customers\\/?)?$/.test(p) ? home + (p === '/' ? 'orders/' : 'clients/') : '';
    if (to) location.replace(to);
    return;
  }
  var anc = location.ancestorOrigins && location.ancestorOrigins.length ? location.ancestorOrigins[0] : (document.referrer ? new URL(document.referrer).origin : '');
  if (OK.indexOf(anc) < 0) return;
  var T = 'akk_theme';
  function theme(t) { if (t !== 'light' && t !== 'dark') return; d.dataset.theme = t; try { sessionStorage.setItem(T, t); } catch (e) {} }
  d.classList.add('kt');
  theme(new URLSearchParams(location.search).get('theme') || (function () { try { return sessionStorage.getItem(T); } catch (e) { return null; } })() || 'dark');
  // один вход: ждём пару от родителя не дольше 4 с, чтобы не мигала форма входа магазина
  var tried = false; try { tried = sessionStorage.getItem('ak_sso') === 'no'; } catch (e) {}
  if (!tried) { d.classList.add('kt-wait'); setTimeout(function () { d.classList.remove('kt-wait'); }, 4000); }
  function done() { d.classList.remove('kt-wait'); }
  function json(method, url, body) {
    return fetch(url, { method: method, credentials: 'same-origin', headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  }
  function login(l, p) {
    if (tried || !l || !p) return done();
    tried = true;
    if (l.indexOf('@') < 0) { if (!DOM) return done(); l = l + '@' + DOM; }
    json('GET', '/api/admin/me').then(function (r) {
      if (r.ok) return done();
      return json('POST', '/api/admin/login', { email: l, password: p, remember: true }).then(function (x) { return x.ok ? x.json() : null; }).then(function (a) {
        if (a && a.next === 'done') { location.reload(); return; }
        try { sessionStorage.setItem('ak_sso', 'no'); } catch (e) {} // другой пароль или код 2FA – форма магазина, без повторов
        done();
      });
    }).catch(done);
  }
  var CMD = { password: 'Сменить пароль', totp: 'Приложение для входа', logout: 'Выйти', all: 'Выйти везде' };
  addEventListener('message', function (e) {
    if (OK.indexOf(e.origin) < 0 || e.source !== parent || !e.data) return;
    if (e.data.t === 'ak-cmd' && CMD[e.data.cmd]) {
      var b = [].slice.call(document.querySelectorAll('.topnav .who button')).filter(function (x) { return x.textContent.trim() === CMD[e.data.cmd]; })[0];
      if (b) b.click();
      return;
    }
    if (e.data.t !== 'ak-krown') return;
    theme(e.data.theme);
    if (e.data.login !== undefined) login(e.data.login, e.data.pass);
  });
  parent.postMessage({ t: 'ak-ready' }, anc);
})();
`;
fs.writeFileSync(path.join(OUT, 'krown.js'), JS);

let n = 0;
for (const f of walk(DIST).filter((x) => x.endsWith('.html'))) {
  let h = fs.readFileSync(f, 'utf8');
  if (h.includes('/embed/krown.js')) { n++; continue; } // уже правлена – повторный запуск ничего не дублирует
  if (!h.includes('<head>')) throw new Error('нет <head>: ' + f);
  h = h.replace('<head>', '<head><link rel="stylesheet" href="/embed/krown.css"><script src="/embed/krown.js"></script>');
  fs.writeFileSync(f, h); n++;
}
console.log(`админка магазина: ${n} страниц с видом KROWN во фрейме, родители: ${ORIGINS.join(', ')}${DOMAIN ? `, логин без @ → @${DOMAIN}` : ''}`);
