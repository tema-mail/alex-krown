/* Данные разделов «Статистика» прототипа единой админки (19.12.2026): SEO-позиции, ИИ видимость, Поведение,
   Рекомендации. Источники – копия с боя в .demo-data (вне git): Яндекс Вебмастер (аналитика запросов, 14 дней),
   Google Search Console (неделя–год), Метрика (устройства и страницы входа), Semantica BI (ответы нейросетей),
   заказы магазина. Только сборка прототипа (PUBLIC_ADMIN_DEMO=1); в обычной сборке функции не вызываются. */
import fs from 'node:fs';
import path from 'node:path';
import { allProducts, pagePath } from '../site';
import { posts } from '../blog';
import { demoData } from './demo';
import { splitSize } from './orders-model';

const DIR = path.join(process.cwd(), '.demo-data');
const read = (f: string) => JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
const has = (f: string) => fs.existsSync(path.join(DIR, f));
export const PER = ['week', 'month', 'quarter', 'year'] as const;
export const PER_NAME = ['Неделя', 'Месяц', 'Квартал', 'Год'];
const short = (u: string) => { try { return new URL(u).pathname; } catch { return u; } };
const pct = (a: number, b: number, d = 0) => (b ? ((a / b) * 100).toFixed(d).replace('.', ',') + ' %' : '–');
const plural = (n: number, one: string, few: string, many: string) => { const t = n % 100, d = n % 10; return `${n} ${t > 10 && t < 20 ? many : d === 1 ? one : d >= 2 && d <= 4 ? few : many}`; };
export const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

/* ---------- SEO ---------- */
export interface YQ { q: string; url: string; shows: number; clicks: number; demand: number; pos: number | null }
export interface GQ { q: string; url: string; clicks: number; shows: number; ctr: number; pos: number }
export function seoData() {
  const qa = has('wm-qa.json') ? (read('wm-qa.json') as any[]) : [];
  const dates = new Set<string>();
  const yandex: YQ[] = qa.map((r) => {
    const sum = (f: string) => r.statistics.filter((s: any) => s.field === f).reduce((a: number, s: any) => a + s.value, 0);
    const pos = r.statistics.filter((s: any) => s.field === 'POSITION' && s.value > 0);
    r.statistics.forEach((s: any) => dates.add(s.date));
    return {
      q: r.text_indicator.value, url: r.popular_complementary_indicator?.value ?? '',
      shows: sum('IMPRESSIONS'), clicks: sum('CLICKS'),
      demand: Math.max(0, ...r.statistics.filter((s: any) => s.field === 'DEMAND').map((s: any) => s.value)),
      pos: pos.length ? pos.reduce((a: number, s: any) => a + s.value, 0) / pos.length : null,
    };
  }).sort((a, b) => b.shows - a.shows || b.demand - a.demand);
  const d = [...dates].sort();
  const g = has('gsc.json') ? read('gsc.json') : {};
  const google = PER.map((per) => {
    const x = g[per] ?? { rows: [], total: null };
    const rows: GQ[] = x.rows.map((r: any) => ({ q: r.keys[0], url: short(r.keys[1]), clicks: r.clicks, shows: r.impressions, ctr: r.ctr, pos: r.position }))
      .sort((a: GQ, b: GQ) => b.clicks - a.clicks || b.shows - a.shows);
    return { from: x.from as string, to: x.to as string, total: x.total as { clicks: number; impressions: number; ctr: number; position: number } | null, rows };
  });
  const wm = has('wm-summary.json') ? read('wm-summary.json') : null;
  return { yandex, yFrom: d[0], yTo: d[d.length - 1], google, wm };
}

/* ---------- ИИ видимость ---------- */
const AI_NAME: Record<string, string> = {
  yandexgpt: 'Алиса (YandexGPT)', yandexaio: 'Нейро Яндекса', gigachat: 'GigaChat', chatgpt: 'ChatGPT', deepseek: 'DeepSeek',
  perplexity: 'Perplexity', gemini: 'Gemini', google_ai_mode: 'Google AI Mode', google_aio: 'Обзоры Google', claude: 'Claude', grok: 'Grok',
};
export function aiData() {
  const all = has('semantica-bi-full.json') ? (read('semantica-bi-full.json') as any[]) : [];
  const scans = [...new Set(all.map((r) => r.scan_id))].map((id) => all.filter((r) => r.scan_id === id)).sort((a, b) => b.length - a.length);
  const rows = (scans[0] ?? []).filter((r) => !r.is_error);
  const brand = /krown|crown|краун|кроун|алекс/i;
  const byProv = new Map<string, { n: number; m: number }>();
  const byPrompt = new Map<string, { n: number; m: string[]; branded: boolean }>();
  for (const r of rows) {
    const p = byProv.get(r.provider) ?? { n: 0, m: 0 };
    p.n++; if (r.has_mention) p.m++;
    byProv.set(r.provider, p);
    const q = byPrompt.get(r.prompt) ?? { n: 0, m: [], branded: brand.test(r.prompt) };
    q.n++; if (r.has_mention) q.m.push(AI_NAME[r.provider] ?? r.provider);
    byPrompt.set(r.prompt, q);
  }
  const prompts = [...byPrompt].map(([q, x]) => ({ q, ...x }));
  const mentions = rows.filter((r) => r.has_mention).length;
  return {
    date: rows[0]?.scan_date ? new Date(rows[0].scan_date).toLocaleDateString('ru-RU') : '',
    checks: rows.length, prompts: prompts.length, mentions,
    share: pct(mentions, rows.length, 1),
    unbranded: prompts.filter((p) => !p.branded),
    unbrandedHit: prompts.filter((p) => !p.branded && p.m.length).length,
    providers: [...byProv].map(([k, x]) => ({ name: AI_NAME[k] ?? k, ...x })).sort((a, b) => b.m - a.m || b.n - a.n),
    hits: prompts.filter((p) => p.m.length).sort((a, b) => b.m.length - a.m.length),
    miss: prompts.filter((p) => !p.m.length && !p.branded),
    second: scans[1] ? { checks: scans[1].length, prompts: new Set(scans[1].map((r) => r.prompt)).size, mentions: scans[1].filter((r) => r.has_mention).length } : null,
  };
}

/* ---------- Поведение ---------- */
const DEV: Record<string, string> = { mobile: 'Телефоны', desktop: 'Компьютеры', tablet: 'Планшеты', tv: 'ТВ' };
export function behaviorData() {
  return PER.map((per) => {
    const dev = has(`dev-${per}.json`) ? read(`dev-${per}.json`) : { data: [], totals: [0, 0, 0, 0, 0] };
    const beh = has(`beh-${per}.json`) ? read(`beh-${per}.json`) : { data: [] };
    const t = dev.totals as number[];
    const mob = dev.data.find((r: any) => r.dimensions[0].id === 'mobile')?.metrics[0] ?? 0;
    return {
      from: dev.query?.date1, to: dev.query?.date2,
      kpi: { visits: t[0], mobile: pct(mob, t[0]), time: mmss(t[2] || 0), depth: (t[3] || 0).toFixed(1).replace('.', ','), bounce: pct(t[1] || 0, 100) },
      devices: dev.data.map((r: any) => ({ name: DEV[r.dimensions[0].id] ?? r.dimensions[0].name, visits: r.metrics[0], bounce: r.metrics[1], time: r.metrics[2], depth: r.metrics[3], fresh: r.metrics[4] })),
      entries: beh.data.slice(0, 25).map((r: any) => ({ url: r.dimensions[0].name, visits: r.metrics[0], bounce: r.metrics[1], time: r.metrics[2], depth: r.metrics[3] })),
    };
  });
}

/* ---------- Рекомендации ---------- */
export type Level = 'urgent' | 'important' | 'maybe';
export interface Rec { level: Level; title: string; why: string; where: string; href: string }
let recCache: Rec[] | null = null;
export function recsData(): Rec[] {
  if (recCache) return recCache;
  const out: Rec[] = recCache = [];
  const d = demoData();
  const orders = (d.zayavki.orders as any[]).filter((o) => !o.crm?.test); // без тестовых, как в Заявках
  const cancelled = orders.filter((o) => o.status === 'cancelled').length;
  if (cancelled) out.push({ level: 'urgent', title: `${cancelled} из ${orders.length} заказов отменены без оплаты`, why: 'Покупатель дошёл до оплаты и не заплатил. Написать или позвонить в тот же день – часть заказов вернётся', where: 'Заявки', href: 'admin/leads' });
  const noComp = allProducts.filter((p) => !p.hidden && !p.composition).length;
  if (noComp) out.push({ level: 'important', title: `У ${plural(noComp, 'товара', 'товаров', 'товаров')} не указан состав`, why: 'Покупатели дорогих вещей смотрят ткань; поиск и нейросети не находят товар по «хлопок», «кожа», «шерсть»', where: 'Товары', href: 'admin/products' });
  const seo = seoData();
  const near = seo.google[1].rows.filter((r) => r.pos >= 4 && r.pos <= 15 && r.shows >= 5);
  if (near.length) out.push({ level: 'important', title: `${plural(near.length, 'запрос', 'запроса', 'запросов')} в Google на 4–15 месте`, why: `Например «${near.slice(0, 3).map((r) => r.q).join('», «')}». Дотянуть до топ-3 проще, чем выводить новые`, where: 'SEO-позиции', href: 'admin/seo' });
  const yDemand = seo.yandex.filter((r) => r.demand >= 50 && r.clicks === 0);
  if (yDemand.length) out.push({ level: 'important', title: `${plural(yDemand.length, 'запрос', 'запроса', 'запросов')} Яндекса со спросом – без кликов`, why: `Спрос есть, а сайт ниже первой страницы: «${yDemand.slice(0, 3).map((r) => r.q).join('», «')}»`, where: 'SEO-позиции', href: 'admin/seo' });
  const ai = aiData();
  if (ai.checks) out.push({ level: 'important', title: `Нейросети советуют бренд в ${ai.share} ответов`, why: `Без названия бренда в вопросе – ${ai.unbrandedHit} из ${ai.unbranded.length} вопросов. Нужны страницы с ответами: что за бренд, где купить, чем отличается`, where: 'ИИ видимость', href: 'admin/ai' });
  if (seo.wm?.excluded_pages_count) out.push({ level: 'important', title: `${plural(seo.wm.excluded_pages_count, 'страница исключена', 'страницы исключены', 'страниц исключены')} из поиска Яндекса`, why: `В поиске ${plural(seo.wm.searchable_pages_count, 'страница', 'страницы', 'страниц')}, ИКС ${seo.wm.sqi}. Проверить, нет ли среди исключённых товаров и разделов`, where: 'SEO-позиции', href: 'admin/seo' });
  // товары со заходами и без заказов
  const pv = (d.pv as any).month as Record<string, number>;
  const ordered = new Set(orders.flatMap((o) => o.items.map((i: any) => splitSize(i.title).title.trim().toLowerCase())));
  const idle = allProducts.filter((p) => !p.hidden && !ordered.has(p.title.trim().toLowerCase()))
    .map((p) => ({ p, v: (pv['/' + pagePath(p.path)] ?? 0) + (pv['/' + p.path] ?? 0) })).filter((x) => x.v >= 20).sort((a, b) => b.v - a.v);
  if (idle.length) out.push({ level: 'maybe', title: `${plural(idle.length, 'товар смотрят', 'товара смотрят', 'товаров смотрят')}, но не заказывают`, why: `За месяц: ${idle.slice(0, 3).map((x) => `${x.p.title} – ${x.v}`).join(', ')}. Проверить цену, фото, размеры в наличии`, where: 'Страницы сайта', href: 'admin' });
  const beh = behaviorData()[1];
  const mob = beh.devices.find((x: any) => x.name === 'Телефоны'), pc = beh.devices.find((x: any) => x.name === 'Компьютеры');
  if (mob && pc && pc.bounce > mob.bounce + 3) out.push({ level: 'maybe', title: `С компьютера уходят чаще: отказы ${Math.round(pc.bounce)} % против ${Math.round(mob.bounce)} % с телефона`, why: 'Посмотреть первый экран и каталог на широком экране', where: 'Поведение', href: 'admin/behavior' });
  const noCover = posts.filter((p) => !p.cover).length;
  if (noCover) out.push({ level: 'maybe', title: `${noCover} из ${posts.length} статей блога без обложки`, why: 'Без картинки статья хуже выглядит в выдаче, в Дзене и при отправке ссылки', where: 'Сайт', href: 'admin' });
  return out;
}
export const LEVEL_NAME: Record<Level, string> = { urgent: 'Срочно', important: 'Важно', maybe: 'Можно' };
