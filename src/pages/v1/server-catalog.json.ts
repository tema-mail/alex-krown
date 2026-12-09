/** Каталог для сервера магазина: позиция «товар:размер» с ценой – ровно то, что принимает
    `shop-cli.ts catalog import` (shop-modules). Нужен, чтобы цены в заказе и в оплате совпадали
    с ценами на сайте: правка цены в админке сайта уезжает на бой автовыкладкой, а каталог сервера
    до 09.12.2026 обновлялся только полной выкладкой – заказ считался по старой цене
    (владелец 09.12.2026: товар за 1 ₽ ушёл в заказ за 3 790 ₽).
    Забирает файл служба `ak-catalog-sync` на сервере (docs/server/ak-catalog-sync.sh).
    Скрытые товары не отдаём – сервер снимает их с продажи. Логика совпадает с полной выкладкой
    (`deploy/alexkrown/deploy.sh`, шаг 5). */
import type { APIRoute } from 'astro';
import { products } from '../../v1/site';

export const GET: APIRoute = () => {
  const lines = products.flatMap((p) =>
    (p.sizes.length ? p.sizes : [{ size: '', price: p.price }]).map((s) => ({
      id: `${p.uid}:${s.size}`,
      title: p.title + (s.size ? `, размер ${s.size}` : ''),
      priceRub: s.price,
    })),
  );
  return new Response(JSON.stringify(lines), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
};
