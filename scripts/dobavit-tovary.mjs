/**
 * Добавление товаров, которых нет в снимке магазина, по данным API Тильды.
 *
 *   node scripts/dobavit-tovary.mjs
 *
 * Зачем: снимок store-snapshot.mjs берёт товары из живых каталогов, и три видимых на Тильде товара
 * в него не попали (сверка 07.12.2026). Пересобирать весь снимок ради трёх карточек рискованно –
 * проще добавить их тем же форматом, что делает scripts/v1-data.mjs: запись в products.json,
 * uid в разделы sections.json, фото в public/v1/img (WebP 960 и 480 px).
 *
 * Данные взяты из store_get_products Тильды (MCP, 07.12.2026) и вписаны ниже дословно:
 * название, цена, размеры, вид товара, цвет, описание вкладки «Описание», таблица размеров.
 * Повторный запуск ничего не портит: уже добавленные товары пропускаются.
 *
 * Коммит с этими данными делается с префиксом «Админка:» – тогда v1-data.mjs не перезапишет
 * products.json без --overwrite-admin (защита в начале генератора).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'src/data/v1');
const IMG = join(ROOT, 'public/v1/img');
const UA = { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/141.0 Safari/537.36', Referer: 'https://alex-krown.com/' };

/** товары: uid, путь как на Тильде, цена, размеры, разделы (partuids Тильды), описание, фото */
const NEW = [
  {
    uid: '304946686663',
    path: 'catalog/woman/tproduct/304946686663-kurtka-bomber-black-rock-woman',
    title: 'Куртка бомбер “Black Rock Woman”',
    price: 22000,
    sizes: ['S', 'M', 'L', 'XL', 'XXL'],
    kind: 'Куртка',
    color: 'Черный',
    descr:
      'Бомбер выполнен из хлопковой итальянской плащевой ткани (BURBERRY).\nТкань не продувается и не пропускает влагу. Имеет утеплитель на основе шерсти горной козы. На рукавах манжеты и снизу куртки. Воротник стойка. Пришивной принт на спине',
    sizeChart: 'size-stor3730-3065-4761-b137-626165306639',
    parts: ['319168061712', '603335997233'],
    sort: 1002859,
    photos: [
      'stor3939-3863-4562-a162-346631656362/e5291cbb61acd576e2e767158f12e33a.jpg',
      'stor3131-3566-4135-b761-303439646361/3ad0d8183e8a32d63703d0782ff5cef0.jpg',
      'stor3237-3932-4663-b532-656631396562/c465b33a5a49491e7b7af37b8f938b7e.jpg',
      'stor3135-6536-4362-b661-336464386136/cf38a70d7c463c54590d1d7dec417b4b.jpg',
      'stor3766-3865-4434-b961-323037636661/fdad8bfd94ba0e6369d1ec3f66c4d2e3.jpg',
      'stor3630-3331-4663-b866-383133646162/362f57129567c7b1cca42428f36e43c0.jpg',
    ],
  },
  {
    uid: '370301050143',
    path: 'catalog/woman/tproduct/370301050143-top-black-mamba',
    title: 'Топ “Black Mamba”',
    price: 4200,
    sizes: ['S', 'M', 'L', 'XL'],
    kind: 'Топ',
    color: 'Черный',
    descr:
      'Выполнен в футуристическом стиле, черном цвете из плотного но эластичного трикотажа. Имеет асимметричный крой\nНаденьте этот топ с джоггерами и вы не останетесь без внимания окружающих.',
    sizeChart: 'size-stor3238-6432-4237-b231-633266383937',
    parts: ['319168061712', '777453004733'],
    sort: 1008650,
    photos: [
      'stor6463-6636-4464-b039-666232613861/86261d8a4e6783907d54f6c27ee91208.jpg',
      'stor6262-6565-4534-a336-376636363134/e6c3a5f432d4ae2c8ac8b9e268ca6196.jpg',
      'stor3830-6435-4339-b665-326265366137/0d0917e97b296ba48021fac75b548677.jpg',
      'stor6639-3062-4334-b232-663231303964/1d4339b7744126106e6a11d29daf6d69.jpg',
      'stor6430-3361-4535-b764-343634326133/dc996d1d423062123dbef6c06df52cb2.jpg',
      'stor6432-3732-4535-b236-366630646461/27954cdab18a191c51fbe5dd263910b5.jpg',
    ],
  },
  {
    uid: '584421581103',
    path: 'catalog/man/tproduct/584421581103-futbolka-art',
    title: 'Футболка “ART”',
    price: 4300,
    sizes: ['S', 'M', 'L', 'XL'],
    kind: 'Футболка',
    color: '',
    descr:
      'Футболка оверсайз.\nВыполнена из плотного хлопкового трикотажа, продублирована этой же тканью с разрезами.\nРазмеры от S до XL\nРазмер модели L',
    composition: '90% хлопок, 10% полиэстер',
    sizeChart: 'size-stor3730-3065-4761-b137-626165306639',
    parts: ['379061541892', '547400492743'],
    sort: 1021748,
    photos: [
      'stor6134-3138-4662-a335-346631653535/18221218bdb7c52d70a6a524088dd861.jpg',
      'stor3438-6264-4165-b533-643031363961/f1ac6a4d0f63805831c55ac8fb7af7d8.jpg',
      'stor3163-3531-4436-b833-393462373262/8a4a1017e8ff9c55e57608419df76385.jpg',
      'stor6132-6433-4131-b130-306130383234/d4ea1f365df6dea1df5efc8c5d32cae4.jpg',
      'stor3537-6136-4131-b337-326362366537/d8c239d14d103f8900f733d12cf64b6e.jpg',
      'stor3839-6134-4866-b431-316465633261/533431bddcfccde5121630585ea100bc.jpg',
    ],
  },
];

mkdirSync(IMG, { recursive: true });
const products = JSON.parse(readFileSync(join(OUT, 'products.json'), 'utf8'));
const sections = JSON.parse(readFileSync(join(OUT, 'sections.json'), 'utf8'));
const have = new Set(products.map((p) => p.uid));

async function photo(url, name) {
  const big = join(IMG, name + '.webp');
  const small = join(IMG, name + '-s.webp');
  if (!existsSync(big) || !existsSync(small)) {
    const r = await fetch(url, { headers: UA });
    if (!r.ok) throw new Error(`${url} – ${r.status}`);
    const buf = Buffer.from(await r.arrayBuffer());
    if (!existsSync(big)) await sharp(buf).rotate().resize({ width: 960, withoutEnlargement: true }).webp({ quality: 78 }).toFile(big);
    if (!existsSync(small)) await sharp(buf).rotate().resize({ width: 480, withoutEnlargement: true }).webp({ quality: 74 }).toFile(small);
  }
  const { width, height } = await sharp(big).metadata();
  return { name, w: width, h: height };
}

let added = 0;
for (const it of NEW) {
  if (have.has(it.uid)) {
    console.log(`уже есть: ${it.title}`);
    continue;
  }
  const photos = [];
  for (const [i, rel] of it.photos.entries()) photos.push(await photo(`https://static.tildacdn.com/${rel}`, `${it.uid}-${i + 1}`));
  const chartFile = join(IMG, it.sizeChart + '.webp');
  if (!existsSync(chartFile)) throw new Error(`нет таблицы размеров ${it.sizeChart}`);
  const { width, height } = await sharp(chartFile).metadata();
  products.push({
    uid: it.uid,
    path: it.path,
    title: it.title,
    price: it.price,
    priceOld: null,
    sizes: it.sizes.map((size) => ({ size, price: it.price, priceOld: null })),
    kind: it.kind,
    color: it.color,
    descr: it.descr,
    composition: it.composition ?? '',
    sizeChart: { name: it.sizeChart, w: width, h: height },
    parts: it.parts,
    sort: it.sort,
    photos,
  });
  for (const s of sections) if (it.parts.includes(s.storepart) && !s.uids.includes(it.uid)) s.uids.push(it.uid);
  added++;
  console.log(`добавлен: ${it.title} – ${photos.length} фото, разделы ${it.parts.join(', ')}`);
}

if (added) {
  writeFileSync(join(OUT, 'products.json'), JSON.stringify(products));
  writeFileSync(join(OUT, 'sections.json'), JSON.stringify(sections, null, 1));
}
console.log(`товаров в данных: ${products.length} (добавлено ${added})`);
