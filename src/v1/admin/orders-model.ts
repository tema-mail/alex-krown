/* Модель заказа для «Заявок» и «Продаж» админки (11.12.2026, образец – доска и карточка заявки EV SIBIR).
   Заказ приходит с сервера магазина (ak-save /zayavki), а то, что с ним делали в админке, – в поле crm.

   Правила владельца 11.12.2026:
   – заявка в магазине – заказ без оплаты (сорванная корзина) или редкое обращение; оплаченный заказ
     сам ложится в «Выполнено» с отметкой «Оплачен», дальше его можно двигать руками;
   – продажа – оплаченный заказ, статус по умолчанию «Оплачен» (выигран), остальные ставятся руками,
     «Доставлен» – всегда руками в карточке (своя доставка, самовывоз, СДЭК);
   – в карточке обязательно «Вход» – откуда человек пришёл, товар и сумма. */
import type { ShopOrder } from './save';

/** «Заказы» магазина внутри единой админки (Артём 24.12.2026, пункт 1 мануала мобилки): кнопки «Оплаты и возвраты»
    ведут сюда в той же вкладке, а не на admin.alex-krown.com отдельно – там нет меню и пути назад. */
// import.meta.env нет под node --test (scripts/orders-model.test.mjs) – там адрес по умолчанию
const ENV: Partial<ImportMetaEnv> = import.meta.env ?? {};
const ADMIN = `${(ENV.BASE_URL || '/').replace(/\/$/, '')}${ENV.PUBLIC_SHOP_ROOT === '1' ? '' : '/v1'}/admin/shop/`.replace(/\/{2,}/g, '/');
export const SHOP_ORDERS = `${ADMIN}orders/`;
/** Карточка покупателя магазина – там же, во фрейме «Клиентов» (?id=номер, components/admin/ShopFrame.astro). */
export const SHOP_CLIENTS = `${ADMIN}clients/`;

export type Stage = 'new' | 'work' | 'done' | 'lost';
export type SaleStatus = 'paid' | 'sent' | 'delivered' | 'return' | 'cancelled';

export const STAGES: [Stage, string][] = [['new', 'Новые'], ['work', 'В работе'], ['done', 'Выполнено'], ['lost', 'Отказ']];
export const SALE_STATUSES: [SaleStatus, string][] = [
  ['paid', 'Оплачен'], ['sent', 'Отправлен'], ['delivered', 'Доставлен'], ['return', 'Возврат'], ['cancelled', 'Отменён'],
];
export const STAGE_NAME = Object.fromEntries(STAGES) as Record<Stage, string>;
export const SALE_NAME = Object.fromEntries(SALE_STATUSES) as Record<SaleStatus, string>;

const PAID = new Set(['paid', 'shipped', 'delivered', 'settled']);

/** прошёл ли заказ эквайринг */
export const isPaid = (o: ShopOrder) => Boolean(o.paidAt) || PAID.has(o.status);

/** этап на доске: что поставили руками, иначе оплаченный – «Выполнено», отменённый – «Отказ», остальные – «Новые» */
export function stageOf(o: ShopOrder): Stage {
  if (o.crm?.stage) return o.crm.stage;
  if (isPaid(o)) return 'done';
  if (o.status === 'cancelled') return 'lost';
  return 'new';
}

/** статус продажи: что поставили руками, иначе по статусу магазина, по умолчанию «Оплачен» */
export function saleStatusOf(o: ShopOrder): SaleStatus {
  if (o.crm?.status) return o.crm.status;
  if (o.status === 'delivered' || o.status === 'settled') return 'delivered';
  if (o.status === 'shipped') return 'sent';
  if (o.status === 'cancelled') return 'cancelled';
  return 'paid';
}

const TAGS: Record<string, string> = {
  ig: 'Instagram', instagram: 'Instagram', vk: 'ВКонтакте', tg: 'Telegram', telegram: 'Telegram',
  dzen: 'Дзен', avito: 'Авито', max: 'MAX',
};

/** «Вход» – откуда человек пришёл на сайт, словами (сайт пишет «Google поиск», «Метка: ig», «Прямой заход») */
export function entryOf(source: string | null | undefined): string {
  const s = (source || '').trim();
  if (!s || s === 'Прямой заход') return 'Прямой заход';
  const m = /^Метка:\s*(.+)$/i.exec(s);
  if (m) {
    const tag = m[1].trim();
    const name = TAGS[tag.toLowerCase()];
    return name ? `${name} (метка ${tag})` : `Метка в ссылке: ${tag}`;
  }
  return s;
}

/** «Платье B & W, размер L» → название и размер отдельно (на сайте размер входит в позицию заказа) */
export function splitSize(title: string): { title: string; size: string } {
  const m = /^(.*),\s*размер\s+(.+)$/i.exec(title);
  return m ? { title: m[1], size: m[2] } : { title, size: '' };
}

/** товары одной строкой для карточки на доске */
export const goodsLine = (o: ShopOrder) =>
  o.items.map((i) => {
    const { title, size } = splitSize(i.title);
    return `${title}${size ? `, ${size}` : ''}${i.qty > 1 ? ` × ${i.qty}` : ''}`;
  }).join('; ');

/** другие заказы с тем же телефоном (последние 10 цифр) – «уже обращался» */
export function samePhone(o: ShopOrder, all: ShopOrder[]): ShopOrder[] {
  const d = (s: string | null) => (s || '').replace(/\D/g, '').slice(-10);
  const me = d(o.phone);
  if (me.length < 10) return [];
  return all.filter((x) => x.num !== o.num && d(x.phone) === me);
}

export const rub = (n: number) => Math.round(n).toLocaleString('ru-RU').replace(/\s/g, ' ') + ' ₽';
export const when = (s: string) =>
  new Date(s).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
export const whenShort = (s: string) =>
  new Date(s).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
