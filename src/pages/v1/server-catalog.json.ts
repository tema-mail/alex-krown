/** Каталог для сервера магазина: позиция «товар:размер» с ценой – ровно то, что принимает
    `shop-cli.ts catalog import` (shop-modules). Нужен, чтобы цены в заказе и в оплате совпадали
    с ценами на сайте: правка цены в админке сайта уезжает на бой автовыкладкой, а каталог сервера
    до 09.12.2026 обновлялся только полной выкладкой – заказ считался по старой цене
    (владелец 09.12.2026: товар за 1 ₽ ушёл в заказ за 3 790 ₽).
    Забирает файл служба `ak-catalog-sync` на сервере (docs/server/ak-catalog-sync.sh).
    Скрытые товары не отдаём – сервер снимает их с продажи. Логика совпадает с полной выкладкой
    (`deploy/alexkrown/deploy.sh`, шаг 5).
    Метки `groups` (промокоды, 15.12.2026): пути разделов, где есть товар, – по ним промокод «на разделы» – и `sale`,
    если у размера есть старая цена выше текущей, – по ней «не действует на товары со скидкой». Те же пути выбирает
    админка в «Промокодах» (src/pages/v1/admin/bonus.astro). Сервер магазина принимает поле с shop-modules 360c199. */
import type { APIRoute } from 'astro';
import { products, sections } from '../../v1/site';
import { SALE_GROUP } from '../../v1/promo-groups';

/** Разделы товара – пути (до 50 меток, как принимает сервер). */
const sectionsOf = new Map<string, string[]>();
for (const s of sections) for (const uid of s.uids) sectionsOf.set(uid, [...(sectionsOf.get(uid) ?? []), s.path]);

export const GET: APIRoute = () => {
  const lines = products.flatMap((p) =>
    (p.sizes.length ? p.sizes : [{ size: '', price: p.price, priceOld: p.priceOld }]).map((s) => ({
      id: `${p.uid}:${s.size}`,
      title: p.title + (s.size ? `, размер ${s.size}` : ''),
      priceRub: s.price,
      groups: [...new Set(sectionsOf.get(p.uid) ?? [])].slice(0, 49).concat(s.priceOld && s.priceOld > s.price ? [SALE_GROUP] : []),
    })),
  );
  return new Response(JSON.stringify(lines), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
};
