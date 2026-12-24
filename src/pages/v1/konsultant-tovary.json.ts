/** Товары для карточек ИИ-консультанта (islands/Konsultant.tsx): uid → название, цена «от», старая цена, фото, адрес
    страницы, размеры [размер, цена, старая цена]. Отдельный файл, чтобы не грузить в браузер весь каталог; чат берёт
    его при первом открытии. Скрытых товаров нет – карточка такого товара в чате просто не появится. */
import type { APIRoute } from 'astro';
import { products, v1, img, minPrice } from '../../v1/site';

export const GET: APIRoute = () =>
  new Response(
    JSON.stringify(
      Object.fromEntries(
        products.map((p) => {
          const ph = p.photos[0];
          return [p.uid, { t: p.title, p: minPrice(p), po: p.priceOld ?? null, i: ph ? img(ph.w > 480 ? ph.name + '-s' : ph.name) : '', u: v1(p.path), s: p.sizes.map((s) => [s.size, s.price, s.priceOld ?? null]), l: p.optLabel }];
        }),
      ),
    ),
    { headers: { 'Content-Type': 'application/json; charset=utf-8' } },
  );
