/**
 * Превью товаров для ссылок в соцсетях и мессенджерах: public/v1/og/<фото>.jpg, 1200x630 JPEG.
 *
 * Фото товаров – вертикальные WebP (public/v1/img): WhatsApp такое превью не показывает вовсе,
 * остальные обрезают в квадратик. Здесь из первого фото каждого товара собирается горизонтальная
 * карточка: размытая подложка того же кадра, фото целиком по центру и логотип бренда в углу.
 *
 * Нужен ImageMagick (convert) и rsvg-convert. Запуск: node scripts/og-products.mjs
 * Картинки отдаёт site.ts (ogImg) – страницам товара и разделам каталога.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, existsSync, readFileSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'public/v1/img');
const OUT = join(ROOT, 'public/v1/og');
const LOGO = join(OUT, '.logo.png');

mkdirSync(OUT, { recursive: true });
execFileSync('rsvg-convert', ['-h', '64', join(ROOT, 'public/concepts/img/logo.svg'), '-o', LOGO]);
// мягкая тень – чтобы белый логотип читался и на светлом кадре
execFileSync('convert', [LOGO, '(', '+clone', '-background', 'black', '-shadow', '75x12+0+0', ')',
  '+swap', '-background', 'none', '-layers', 'merge', '+repage', LOGO]);

const products = JSON.parse(readFileSync(join(ROOT, 'src/data/v1/products.json'), 'utf8'));
/* первое фото каждого товара + отдельные кадры страниц (имя превью – без папки) */
const jobs = products
  .filter((p) => p.photos?.[0])
  .map((p) => ({ src: join(SRC, `${p.photos[0].name}.webp`), name: p.photos[0].name, what: `товар «${p.title}»` }));
jobs.push({ src: join(ROOT, 'public/v1/about/founder.webp'), name: 'about-founder', what: 'страница «О бренде»' });

let made = 0;
let skipped = 0;

for (const job of jobs) {
  const { src, name } = job;
  const out = join(OUT, `${name}.jpg`);
  if (!existsSync(src)) {
    console.warn(`нет исходника ${src} – ${job.what} без превью`);
    continue;
  }
  // уже собрано и не старше исходника – не пересобираем
  if (existsSync(out) && statSync(out).mtimeMs >= statSync(src).mtimeMs) {
    skipped++;
    continue;
  }
  execFileSync('convert', [
    // подложка: тот же кадр во всю ширину, сильно размытый и затемнённый
    // (размываем уменьшенную копию и растягиваем – результат тот же, считается в разы быстрее)
    '(', src, '-resize', '150x79^', '-gravity', 'center', '-extent', '150x79',
    '-blur', '0x3', '-resize', '1200x630!', '-fill', '#0d0d0d', '-colorize', '45%', ')',
    // само фото целиком, по центру
    '(', src, '-resize', 'x578', ')', '-gravity', 'center', '-composite',
    // логотип – левый нижний угол
    '(', LOGO, ')', '-gravity', 'southwest', '-geometry', '+34+30', '-composite',
    '-quality', '84', '-sampling-factor', '4:2:0', '-strip', '-interlace', 'Plane',
    out,
  ]);
  made++;
}
console.log(`превью товаров: собрано ${made}, без изменений ${skipped}`);
