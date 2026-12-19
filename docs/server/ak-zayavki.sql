-- Заявки и заказы боевого магазина для админки сайта: только чтение; из таблицы клиентов – только номер (customerId).
-- Имя, телефон и адрес берутся из самого заказа (recipient) – это то, что покупатель оставил в форме.
select coalesce(jsonb_agg(z order by i desc), '[]'::jsonb)::text from (
  select o.id as i, jsonb_build_object(
    'id', o.id::text,
    'num', coalesce(o.external_num, o.id::text),
    'placedAt', to_char(o.placed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'status', o.status,
    'total', round((o.quote -> 'total' ->> '$big')::numeric / 100, 2),
    'items', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'title', l ->> 'title',
               'qty', (l ->> 'qty')::int,
               'price', round((l -> 'price' ->> '$big')::numeric / 100, 2))), '[]'::jsonb)
      from jsonb_array_elements(o.quote -> 'lines') l),
    'name', o.recipient ->> 'name',
    'phone', o.recipient ->> 'phone',
    'email', o.recipient ->> 'email',
    'city', o.recipient ->> 'city',
    'address', o.recipient ->> 'address',
    'comment', o.recipient ->> 'comment',
    'payment', o.recipient ->> 'payment',
    'delivery', o.recipient ->> 'delivery',
    'source', o.attribution ->> 'source',
    'page', o.attribution ->> 'page',
    'paidAt', to_char(o.paid_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    -- промокод заказа (15.12.2026): код и скидка на товары; скидку на доставку расчёт хранит вместе с порогом
    'promoCode', o.quote ->> 'promoCode',
    'promoRub', round(coalesce((o.quote -> 'promoDiscount' ->> '$big')::numeric, 0) / 100, 2),
    -- скидка за сумму заказа (19.12.2026): у заказов до неё поля нет – 0
    'volumeRub', round(coalesce((o.quote -> 'volumeDiscount' ->> '$big')::numeric, 0) / 100, 2),
    'volumePercent', round(coalesce((o.quote -> 'volumeBp' ->> '$big')::numeric, 0) / 100, 2),
    -- номер покупателя для кнопки «Карточка клиента» (15.12.2026, владелец: «из заказа провалиться в клиента»);
    -- из таблицы клиентов – только номер и только у зарегистрированных: гостевой заказ заводит пустую запись guest-…
    'customerId', (select c.id::text from customers.customer c where c.id = o.customer_id and c.email not like '%@guest.invalid')
  ) as z
  from orders.orders o
  order by o.id desc
  limit 300
) t;
