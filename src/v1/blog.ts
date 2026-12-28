/** Блог /blog/ (Артём 16.12.2026: «сделай страницу alex-krown.com/blog и туда выкладывай»).
    Статьи – Markdown в src/data/blog/*.md: шапка «ключ: значение», текст – ##/### заголовки, абзацы,
    **жирный**, [ссылки](/путь/), списки, таблицы, капсула между <!-- kapsula --> и <!-- /kapsula -->,
    частые вопросы – раздел «## Вопросы и ответы» (### вопрос, следующая строка – ответ).
    Разбор свой, а не Astro: ссылки внутри текста идут через v1() (стенд и Pages – с /v1, бой – от корня),
    из раздела вопросов строится FAQPage, из ссылок на товары – блок «Вещи из статьи» с живыми фото. */
import { existsSync } from 'node:fs';
import { products, pagePath, v1, asset, type Product } from './site';

export interface Faq { q: string; a: string }
export interface Heading { id: string; text: string }
export interface Post {
  slug: string;
  nomer: number;
  title: string;
  description: string;
  h1: string;
  date: string;
  cover?: string;
  coverAlt: string;
  lead: string;
  html: string;
  headings: Heading[];
  faq: Faq[];
  items: Product[];
}

const files = import.meta.glob('../data/blog/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Внутренняя ссылка «/catalog/man/robes/» → адрес магазина с учётом /v1 и подпапки */
const href = (u: string) => (u.startsWith('/') ? v1(u.replace(/^\/+|\/+$/g, '')) : u);
const plain = (s: string) => s.replace(/\*\*/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
const inline = (s: string) =>
  esc(s)
    .replace(/(\d) (?=\d{3}(?!\d)|₽)/g, '$1\u00a0') // цена «6 900 ₽» не рвётся по строкам
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, u) => `<a href="${href(u)}">${t}</a>`)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');

function frontmatter(raw: string) {
  const m = raw.match(/^---\n([\s\S]*?)\n---\n/);
  const meta: Record<string, string> = {};
  for (const line of (m?.[1] ?? '').split('\n')) {
    const k = line.match(/^(\w+):\s*(.*)$/);
    if (k) meta[k[1]] = k[2].replace(/^"(.*)"$/, '$1');
  }
  return { meta, body: m ? raw.slice(m[0].length) : raw };
}

/** Markdown → HTML для набора конструкций статей; заголовки H2 получают id для содержания */
export function mdToHtml(md: string, headings: Heading[] = []) {
  const lines = md.replace(/<!-- kapsula -->/g, '\n@@KAP\n').replace(/<!-- \/kapsula -->/g, '\n@@/KAP\n').split('\n');
  const out: string[] = [];
  let para: string[] = [];
  const flush = () => { if (para.length) out.push(`<p>${inline(para.join(' '))}</p>`); para = []; };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trimEnd();
    if (!l.trim()) { flush(); continue; }
    if (l === '@@KAP') { flush(); out.push('<div class="blog-kap">'); continue; }
    if (l === '@@/KAP') { flush(); out.push('</div>'); continue; }
    const h = l.match(/^(#{2,3})\s+(.*)$/);
    if (h) {
      flush();
      if (h[1] === '##') {
        const id = `r${headings.length + 1}`;
        headings.push({ id, text: plain(h[2]) });
        out.push(`<h2 id="${id}">${inline(h[2])}</h2>`);
      } else out.push(`<h3>${inline(h[2])}</h3>`);
      continue;
    }
    if (l.startsWith('|')) {
      flush();
      const rows: string[][] = [];
      for (; i < lines.length && lines[i].trim().startsWith('|'); i++) rows.push(lines[i].trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim()));
      i--;
      const [head, , ...rest] = rows;
      out.push(`<div class="blog-table"><table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rest.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    const li = l.match(/^(-|\d+\.)\s+(.*)$/);
    if (li) {
      flush();
      const ordered = li[1] !== '-';
      const items: string[] = [];
      for (; i < lines.length; i++) {
        const m = lines[i].match(/^(-|\d+\.)\s+(.*)$/);
        if (!m || (m[1] !== '-') !== ordered) break;
        items.push(`<li>${inline(m[2])}</li>`);
      }
      i--;
      out.push(ordered ? `<ol>${items.join('')}</ol>` : `<ul>${items.join('')}</ul>`);
      continue;
    }
    para.push(l.trim());
  }
  flush();
  return out.join('\n');
}

const byPath = new Map(products.map((p) => [pagePath(p.path), p]));

function parse(raw: string): Post {
  const { meta, body: full } = frontmatter(raw);
  const body = full.replace(/^# .*\n/m, '');
  const [main, faqPart = ''] = body.split(/^## Вопросы и ответы\s*$/m);
  const [faqBlock, ...after] = faqPart.split(/^## /m);
  const faq = [...faqBlock.matchAll(/^### (.+)\n(.+)$/gm)].map((m) => ({ q: m[1].trim(), a: plain(m[2].trim()) }));
  const headings: Heading[] = [];
  const mainHtml = mdToHtml(main, headings);
  const faqId = `r${headings.length + 1}`;
  if (faq.length) headings.push({ id: faqId, text: 'Вопросы и ответы' });
  const faqHtml = faq.length
    ? `<h2 id="${faqId}">Вопросы и ответы</h2><div class="blog-faq">${faq.map((f) => `<details><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('')}</div>`
    : '';
  const afterHtml = after.length ? mdToHtml('## ' + after.join('## '), headings) : '';
  const lead = plain(main.trim().split(/\n\s*\n/)[0] ?? '');
  const links = [...new Set([...body.matchAll(/\]\((\/[^)\s]+)\)/g)].map((m) => m[1].replace(/^\/+|\/+$/g, '')))];
  const items = links.map((l) => byPath.get(l)).filter((p): p is Product => !!p);
  const slug = (meta.url ?? '').replace(/^\/blog\/|\/$/g, '');
  return {
    slug,
    nomer: Number(meta.nomer) || 0,
    title: meta.title,
    description: meta.description,
    h1: meta.h1 || meta.title,
    date: meta.date || '2026-12-16',
    // обложка – только если файл уже лежит в public/v1/img/blog – на бою /v1/img не перенаправляется (Артём 17.12: где картинок нет – статья чистым текстом)
    cover: meta.cover && existsSync(`public/v1/img/blog/${meta.cover}`) ? asset(`v1/img/blog/${meta.cover}`) : undefined,
    coverAlt: meta.coverAlt || meta.h1 || meta.title,
    lead,
    html: mainHtml + faqHtml + afterHtml,
    headings,
    faq,
    items,
  };
}

export const posts: Post[] = Object.values(files).map(parse).filter((p) => p.slug).sort((a, b) => b.date.localeCompare(a.date) || a.nomer - b.nomer);
export const blogPath = (slug = '') => (slug ? `blog/${slug}` : 'blog');
